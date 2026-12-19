import { CUR, TICK } from '../currency.ts';
// Внутренний CROWN-стейкинг под награды и XP. Условный APR, реальных денег нет.
import { q, q1, tx, log } from '../db.ts';
import { authHook, optAuthHook } from '../auth.ts';
import { addXp, creditCrown } from '../xp.ts';

const DDL = `
create table if not exists stake_pools(
  id serial primary key, slug text unique not null, name text not null, descr text, lock_days int not null default 0, apr numeric not null,
  min_amount numeric not null default 10, cap numeric, tag text, active boolean not null default true, tvl_base numeric not null default 0, stakers_base int not null default 0, sort int not null default 0);
create table if not exists stake_positions(
  user_id bigint not null references users(id), pool_id int not null references stake_pools(id), amount numeric(20,4) not null default 0 check (amount >= 0),
  locked_until timestamptz, last_accrual timestamptz not null default now(), pending numeric(20,6) not null default 0, claimed numeric(20,4) not null default 0,
  created_at timestamptz not null default now(), primary key(user_id, pool_id));
`;
const YEAR = 365 * 86400;
const accrued = (p: any, apr: number) => Number(p.pending) + Number(p.amount) * (apr / 100) * ((Date.now() - +new Date(p.last_accrual)) / 1000 / YEAR);
const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const TIERS: [number, string][] = [[50000, 'Platinum'], [10000, 'Gold'], [1000, 'Silver'], [0, 'Bronze']];
const tierOf = (n: number) => TIERS.find((t) => n >= t[0])![1];

async function seedPools() {
  if (await q1('select 1 x from stake_pools limit 1')) return;
  const P: any[] = [
    ['flex', 'Flexible', 'No lock: withdraw any time.', 0, 6, 10, null, 'Flex', 1200000, 340, 1],
    ['silver-30', 'Silver 30d', '30-day lock.', 30, 14, 100, null, 'Popular', 3400000, 612, 2],
    ['gold-90', 'Gold 90d', '90-day lock, boosted APR.', 90, 24, 500, 8000000, 'Boost', 5100000, 418, 3],
    ['platinum-180', 'Platinum 180d', '180-day lock, maximum APR.', 180, 38, 2000, 5000000, 'Max APR', 2700000, 133, 4],
  ];
  for (const p of P) await q('insert into stake_pools(slug,name,descr,lock_days,apr,min_amount,cap,tag,tvl_base,stakers_base,sort) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict do nothing', p);
  log('[staking] пулы созданы');
}
async function poolViews(uid?: number) {
  const pools = await q('select * from stake_pools where active order by sort');
  const real = new Map((await q('select pool_id, coalesce(sum(amount),0) tvl, count(*) filter (where amount>0)::int n from stake_positions group by pool_id')).map((r) => [r.pool_id, r]));
  const mine = uid ? new Map((await q('select * from stake_positions where user_id=$1', [uid])).map((r) => [r.pool_id, r])) : new Map();
  return pools.map((p) => {
    const r = real.get(p.id), m = mine.get(p.id), apr = Number(p.apr);
    return { id: p.id, slug: p.slug, name: p.name, description: p.descr, lockDays: p.lock_days, apr, minAmount: Number(p.min_amount), cap: p.cap ? Number(p.cap) : null, tag: p.tag,
      tvl: Number(p.tvl_base) + Number(r?.tvl || 0), stakers: p.stakers_base + (r?.n || 0),
      my: m && Number(m.amount) > 0 ? { amount: Number(m.amount), pending: r4(accrued(m, apr)), claimed: Number(m.claimed), lockedUntil: m.locked_until, locked: !!m.locked_until && +new Date(m.locked_until) > Date.now() } : null };
  });
}

export async function stakingRoutes(app: any) {
  await q(DDL); await seedPools().catch((e) => log('[staking] seed', e.message));
  const S = (summary: string) => ({ schema: { tags: ['staking'], summary } });
  app.get('/staking/pools', { preHandler: optAuthHook, ...S('Пулы стейкинга ' + CUR + ': APR (условный), блокировка, TVL, моя позиция') }, async (req: any) => {
    const items = await poolViews(req.uid); return { items, currency: TICK, note: 'Internal ' + CUR + ', rewards in play points. No real money.' };
  });
  app.get('/staking/my', { preHandler: authHook, ...S('Мой стейкинг: позиции, награды к получению, уровень') }, async (req: any) => {
    const items = (await poolViews(req.uid)).filter((p) => p.my);
    const staked = items.reduce((s, p) => s + p.my!.amount, 0), pending = r4(items.reduce((s, p) => s + p.my!.pending, 0)), claimed = items.reduce((s, p) => s + p.my!.claimed, 0);
    const daily = items.reduce((s, p) => s + p.my!.amount * p.apr / 100 / 365, 0);
    const b = await q1('select balance_crown from users where id=$1', [req.uid]);
    const lvl = TIERS.findIndex((t) => staked >= t[0]);
    return { positions: items, staked, pending, claimed, dailyReward: r4(daily), tier: tierOf(staked), nextTier: lvl > 0 ? { name: TIERS[lvl - 1][1], at: TIERS[lvl - 1][0] } : null, balanceCrown: Number(b.balance_crown) };
  });
  app.post('/staking/stake', { preHandler: authHook, ...S('Застейкать ' + CUR + ': {poolId, amount}') }, async (req: any) => {
    const poolId = Number(req.body?.poolId), amount = r4(Number(req.body?.amount));
    return tx(async (c) => {
      const p = (await c.query('select * from stake_pools where id=$1 and active', [poolId])).rows[0];
      if (!p) throw Object.assign(new Error('not_found'), { statusCode: 404 });
      if (!(amount > 0) || amount < Number(p.min_amount)) throw Object.assign(new Error('min_stake_' + p.min_amount), { statusCode: 400 });
      if (p.cap) { const t = (await c.query('select coalesce(sum(amount),0) s from stake_positions where pool_id=$1', [poolId])).rows[0].s; if (Number(t) + amount > Number(p.cap)) throw Object.assign(new Error('pool_full'), { statusCode: 409 }); }
      const u = await c.query('update users set balance_crown=balance_crown-$2 where id=$1 and balance_crown>=$2 returning balance_crown', [req.uid, amount]);
      if (!u.rows[0]) throw Object.assign(new Error('insufficient_balance'), { statusCode: 402 });
      const ex = (await c.query('select * from stake_positions where user_id=$1 and pool_id=$2 for update', [req.uid, poolId])).rows[0];
      const lock = p.lock_days ? new Date(Date.now() + p.lock_days * 86400e3) : null;
      if (ex) await c.query('update stake_positions set pending=$3, amount=amount+$4, last_accrual=now(), locked_until=coalesce($5,locked_until) where user_id=$1 and pool_id=$2', [req.uid, poolId, r4(accrued(ex, Number(p.apr))), amount, lock]);
      else await c.query('insert into stake_positions(user_id,pool_id,amount,locked_until) values($1,$2,$3,$4)', [req.uid, poolId, amount, lock]);
      const xp = await addXp(c, req.uid, 30, 'stake', `pool${poolId}`);
      return { ok: true, staked: amount, lockedUntil: lock, xp: xp ? 30 : 0, balanceCrown: Number(u.rows[0].balance_crown) };
    });
  });
  app.post('/staking/unstake', { preHandler: authHook, ...S('Снять стейк: {poolId, amount}; накопленные награды выплачиваются сразу; в период блокировки нельзя') }, async (req: any) => {
    const poolId = Number(req.body?.poolId), amount = r4(Number(req.body?.amount));
    return tx(async (c) => {
      const p = (await c.query('select * from stake_pools where id=$1', [poolId])).rows[0];
      const ex = p && (await c.query('select * from stake_positions where user_id=$1 and pool_id=$2 for update', [req.uid, poolId])).rows[0];
      if (!ex || !(Number(ex.amount) > 0)) throw Object.assign(new Error('no_position'), { statusCode: 404 });
      if (ex.locked_until && +new Date(ex.locked_until) > Date.now()) throw Object.assign(new Error('locked_until_' + new Date(ex.locked_until).toISOString().slice(0, 10)), { statusCode: 409 });
      if (!(amount > 0) || amount > Number(ex.amount) + 1e-6) throw Object.assign(new Error('bad_amount'), { statusCode: 400 });
      const take = Math.min(amount, Number(ex.amount)); const reward = r4(accrued(ex, Number(p.apr)));
      await c.query('update stake_positions set amount=amount-$3, pending=0, last_accrual=now(), claimed=claimed+$4 where user_id=$1 and pool_id=$2', [req.uid, poolId, take, reward]);
      await c.query('update users set balance_crown=balance_crown+$2 where id=$1', [req.uid, take]);
      if (reward > 0) await creditCrown(c, req.uid, reward, 'stake_reward', `u${poolId}:${Date.now()}`, { reason: `Staking reward «${p.name}»` });
      const b = (await c.query('select balance_crown from users where id=$1', [req.uid])).rows[0];
      return { ok: true, unstaked: take, reward, balanceCrown: Number(b.balance_crown) };
    });
  });
  app.post('/staking/claim', { preHandler: authHook, ...S('Забрать накопленные награды по всем пулам') }, async (req: any) => {
    return tx(async (c) => {
      const rows = (await c.query('select sp.*, p.apr from stake_positions sp join stake_pools p on p.id=sp.pool_id where sp.user_id=$1 and sp.amount>0 for update of sp', [req.uid])).rows;
      let total = 0;
      for (const r of rows) { const a = r4(accrued(r, Number(r.apr))); total += a; await c.query('update stake_positions set pending=0, last_accrual=now(), claimed=claimed+$3 where user_id=$1 and pool_id=$2', [req.uid, r.pool_id, a]); }
      total = r4(total);
      if (total < 0.01) throw Object.assign(new Error('nothing_to_claim'), { statusCode: 400 });
      await creditCrown(c, req.uid, total, 'stake_reward', `c${Date.now()}`, { reason: 'Staking rewards' });
      const b = (await c.query('select balance_crown from users where id=$1', [req.uid])).rows[0];
      return { ok: true, claimed: total, balanceCrown: Number(b.balance_crown) };
    });
  });
}
