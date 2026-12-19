import { CUR, TICK } from '../currency.ts';
// Внутренние турниры на CROWN-очки. Рейтинг = результат прогнозов (predictions) за окно турнира. Реальной торговли нет (Exchange Hub = фаза 2).
import { q, q1, tx, log } from '../db.ts';
import { authHook, optAuthHook } from '../auth.ts';
import { addXp, creditCrown } from '../xp.ts';

const DDL = `
create table if not exists tourn(
  id bigserial primary key, slug text unique not null, kind text not null default 'special', title text not null, descr text,
  starts_at timestamptz not null, ends_at timestamptz not null, entry_fee numeric not null default 0, base_pool numeric not null default 0,
  fee_pool numeric not null default 0, ladder jsonb not null default '[0.35,0.2,0.12,0.08,0.06,0.05,0.04,0.04,0.03,0.03]',
  status text not null default 'active', result jsonb, created_at timestamptz not null default now());
create table if not exists tourn_entries(
  tournament_id bigint not null references tourn(id) on delete cascade, user_id bigint not null references users(id),
  joined_at timestamptz not null default now(), bot jsonb, primary key(tournament_id, user_id));
create index if not exists tourn_entries_user on tourn_entries(user_id);
`;
const pointsOf = (trades: number, ret: number) => Math.max(0, Math.round(trades * 4 + ret * 8));
const KIND_LEN: Record<string, number> = { daily: 86400, weekly: 7 * 86400 };

type Row = { userId: number; handle: string; isDemo: boolean; trades: number; ret: number; win: number; points: number; rank?: number; prize?: number };

async function standings(t: any): Promise<Row[]> {
  const es = await q(`select e.user_id "userId", e.bot, e.joined_at, u.handle, u.is_demo "isDemo" from tourn_entries e join users u on u.id=e.user_id where e.tournament_id=$1`, [t.id]);
  const real = es.filter((e) => !e.bot).map((e) => e.userId);
  const agg = real.length ? new Map((await q(`select p.user_id, count(*)::int trades, coalesce(sum(p.stake),0) stake, coalesce(sum(coalesce(p.payout,0)),0) payout, count(*) filter (where p.status='won')::int wins
    from predictions p join tourn_entries e on e.user_id=p.user_id and e.tournament_id=$1
    where p.user_id=any($2) and p.status in ('won','lost') and p.ts>=greatest(e.joined_at,$3) and p.ts<=$4 group by p.user_id`, [t.id, real, t.starts_at, t.ends_at])).map((r) => [r.user_id, r])) : new Map();
  const dur = +new Date(t.ends_at) - +new Date(t.starts_at);
  const prog = Math.max(0.02, Math.min(1, (Date.now() - +new Date(t.starts_at)) / dur));
  const rows: Row[] = es.map((e) => {
    if (e.bot) { const b = e.bot; const trades = Math.round(b.trades * prog); const ret = +(b.ret * Math.sqrt(prog)).toFixed(2); return { userId: e.userId, handle: e.handle, isDemo: true, trades, ret, win: b.win, points: pointsOf(trades, ret) }; }
    const a = agg.get(e.userId); const trades = a?.trades || 0; const ret = a && a.stake > 0 ? +(((a.payout - a.stake) / a.stake) * 100).toFixed(2) : 0; const win = trades ? +((a.wins / trades) * 100).toFixed(1) : 0;
    return { userId: e.userId, handle: e.handle, isDemo: e.isDemo, trades, ret, win, points: pointsOf(trades, ret) };
  });
  rows.sort((a, b) => b.points - a.points || b.ret - a.ret || a.userId - b.userId);
  const pool = Number(t.base_pool) + Number(t.fee_pool); const lad: number[] = t.ladder;
  rows.forEach((r, i) => { r.rank = i + 1; r.prize = i < lad.length && r.points > 0 ? Math.round(pool * lad[i]) : 0; });
  return rows;
}
const status = (t: any) => (t.status === 'settled' ? 'finished' : Date.now() < +new Date(t.starts_at) ? 'upcoming' : Date.now() >= +new Date(t.ends_at) ? 'finished' : 'live');
async function view(t: any, uid?: number) {
  const n = await q1('select count(*)::int n from tourn_entries where tournament_id=$1', [t.id]);
  const joined = uid ? !!(await q1('select 1 x from tourn_entries where tournament_id=$1 and user_id=$2', [t.id, uid])) : false;
  const pool = Number(t.base_pool) + Number(t.fee_pool);
  return { id: t.id, slug: t.slug, kind: t.kind, title: t.title, description: t.descr, venue: 'ARENA', status: status(t), startsAt: t.starts_at, endsAt: t.ends_at,
    endsInSec: Math.max(0, Math.round((+new Date(t.ends_at) - Date.now()) / 1000)), startsInSec: Math.max(0, Math.round((+new Date(t.starts_at) - Date.now()) / 1000)),
    entryFee: Number(t.entry_fee), prizePool: pool, currency: TICK, participants: n.n, joined, ladder: t.ladder, metric: 'Points = 4 x trades + 8 x return %' };
}

async function settle(t: any) {
  const rows = await standings(t);
  await tx(async (c) => {
    const lock = (await c.query(`update tourn set status='settled' where id=$1 and status='active' returning id`, [t.id])).rows[0];
    if (!lock) return;
    for (const r of rows) {
      if (r.isDemo || !r.trades) continue;
      if (r.prize) await creditCrown(c, r.userId, r.prize, 'tournament', `t${t.id}`, { reason: `Tournament «${t.title}», place ${r.rank}` });
      await addXp(c, r.userId, r.rank! <= 3 ? 150 : 40, 'tournament', `t${t.id}`);
    }
    await c.query('update tourn set result=$2 where id=$1', [t.id, JSON.stringify(rows.slice(0, 30))]);
  });
  log('[tourn] settled', t.slug);
}
async function nextOf(t: any) {
  const len = KIND_LEN[t.kind]; if (!len) return;
  if (await q1(`select 1 x from tourn where kind=$1 and status='active' and ends_at>now()`, [t.kind])) return;
  const st = new Date(); const slug = `${t.kind}-${st.toISOString().slice(0, 13).replace(/[-T:]/g, '')}`;
  const r = await q1(`insert into tourn(slug,kind,title,descr,starts_at,ends_at,entry_fee,base_pool,ladder) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning id`,
    [slug, t.kind, t.title, t.descr, st, new Date(+st + len * 1000), t.entry_fee, t.base_pool, JSON.stringify(t.ladder)]);
  if (r) await addBots(r.id, 24, st, new Date(+st + len * 1000));
}
async function addBots(tid: number, n: number, st?: Date, en?: Date) {
  const us = await q(`select id from users where is_demo order by random() limit $1`, [n]);
  const dur = st && en ? (+en - +st) / 86400e3 : 3;
  for (const u of us) {
    const bot = { trades: Math.round((8 + Math.random() * 40) * Math.min(6, Math.max(1, dur))), ret: +(4 + Math.random() * 38).toFixed(1), win: +(50 + Math.random() * 28).toFixed(1) };
    await q('insert into tourn_entries(tournament_id,user_id,bot) values($1,$2,$3) on conflict do nothing', [tid, u.id, JSON.stringify(bot)]);
  }
}
async function seedTourn() {
  if (await q1('select 1 x from tourn limit 1')) return;
  if (!(await q1('select 1 x from users where is_demo limit 1'))) return;   // демо-игроки ещё не созданы
  const H = 3600e3, D = 86400e3, now = Date.now();
  const defs: any[] = [
    ['daily-sprint', 'daily', 'Daily Sprint', '24 hours: most points for accurate Up/Down calls. Free entry.', now - 6 * H, now + 18 * H, 0, 5000, 26],
    ['weekly-cup', 'weekly', 'Weekly Prediction Cup', 'Weekly cup across leagues and Up/Down. The 50 ' + TICK + ' entry fee goes to the prize pool.', now - 2 * D, now + 5 * D, 50, 20000, 30],
    ['meme-masters', 'special', 'Meme Masters', 'Three-day special event. Starts soon, register now.', now + 1 * D, now + 4 * D, 25, 10000, 9],
    ['weekend-blitz', 'special', 'Weekend Blitz', 'Finished tournament: prizes were paid out in ' + CUR + '.', now - 5 * D, now - 2 * D, 0, 4000, 22],
  ];
  for (const d of defs) {
    const r = await q1(`insert into tourn(slug,kind,title,descr,starts_at,ends_at,entry_fee,base_pool,fee_pool) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing returning *`,
      [d[0], d[1], d[2], d[3], new Date(d[4]), new Date(d[5]), d[6], d[7], d[6] * d[8]]);
    if (r) await addBots(r.id, d[8], new Date(d[4]), new Date(d[5]));
  }
  log('[tourn] демо-турниры созданы');
}
async function tick() {
  for (const t of await q(`select * from tourn where status='active' and ends_at<=now()`)) { await settle(t); await nextOf(t); }
}

export async function tournamentRoutes(app: any) {
  await q(DDL);
  await seedTourn().catch((e) => log('[tourn] seed', e.message));
  setInterval(() => tick().catch((e) => log('[tourn]', e.message)), 60e3); tick().catch(() => {});
  const S = (summary: string) => ({ schema: { tags: ['tournament'], summary } });
  app.get('/tournaments', { preHandler: optAuthHook, ...S('Список турниров: ?status=live|upcoming|finished (призовой пул ' + CUR + ', окна, участники)') }, async (req: any) => {
    const rows = await q('select * from tourn order by ends_at desc limit 60');
    let items = await Promise.all(rows.map((t) => view(t, req.uid)));
    if (req.query.status) items = items.filter((i) => i.status === String(req.query.status));
    const ord: any = { live: 0, upcoming: 1, finished: 2 };
    items.sort((a, b) => ord[a.status] - ord[b.status] || (a.status === 'finished' ? +new Date(b.endsAt) - +new Date(a.endsAt) : +new Date(a.endsAt) - +new Date(b.endsAt)));
    return { items, exchangeHub: 'coming_soon' };
  });
  app.get('/tournament/:id', { preHandler: optAuthHook, ...S('Турнир: окно, пул, лидерборд (Return/Winrate/очки), моя строка') }, async (req: any, reply: any) => {
    const id = String(req.params.id);
    const t = /^\d+$/.test(id) ? await q1('select * from tourn where id=$1', [id]) : await q1('select * from tourn where slug=$1', [id]);
    if (!t) return reply.code(404).send({ error: 'not_found' });
    const rows = t.status === 'settled' && t.result ? t.result : await standings(t);
    const v = await view(t, req.uid);
    const mine = req.uid ? rows.find((r: any) => r.userId === req.uid) || null : null;
    return { ...v, standings: rows.slice(0, 100).map((r: any) => ({ rank: r.rank, handle: r.handle, trades: r.trades, ret: r.ret, win: r.win, points: r.points, prize: r.prize, me: r.userId === req.uid })), me: mine ? { rank: mine.rank, trades: mine.trades, ret: mine.ret, win: mine.win, points: mine.points, prize: mine.prize } : null };
  });
  app.post('/tournament/join', { preHandler: authHook, ...S('Вход в турнир: {tournamentId}; взнос списывается в ' + CUR + ' и идёт в призовой пул') }, async (req: any, reply: any) => {
    const id = Number(req.body?.tournamentId); const t = id ? await q1('select * from tourn where id=$1', [id]) : null;
    if (!t) return reply.code(404).send({ error: 'not_found' });
    if (status(t) === 'finished') return reply.code(409).send({ error: 'tournament_closed' });
    return tx(async (c) => {
      if ((await c.query('select 1 from tourn_entries where tournament_id=$1 and user_id=$2', [t.id, req.uid])).rowCount) { throw Object.assign(new Error('already_joined'), { statusCode: 409 }); }
      const fee = Number(t.entry_fee);
      if (fee > 0) {
        const r = await c.query('update users set balance_crown=balance_crown-$2 where id=$1 and balance_crown>=$2 returning balance_crown', [req.uid, fee]);
        if (!r.rows[0]) throw Object.assign(new Error('insufficient_balance'), { statusCode: 402 });
        await c.query('update tourn set fee_pool=fee_pool+$2 where id=$1', [t.id, fee]);
      }
      await c.query('insert into tourn_entries(tournament_id,user_id) values($1,$2)', [t.id, req.uid]);
      await addXp(c, req.uid, 20, 'tournament_join', `t${t.id}`);
      const b = (await c.query('select balance_crown from users where id=$1', [req.uid])).rows[0];
      return { ok: true, tournamentId: t.id, fee, balanceCrown: b.balance_crown };
    });
  });
}
