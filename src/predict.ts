import { CUR, TICK } from './currency.ts';
// Price Prediction + Up/Down + Leagues. ТОЛЬКО внутренняя валюта (CROWN-очки), реальных денег нет.
import type { PoolClient } from 'pg';
import { q, q1, tx, log } from './db.ts';
import { authHook, optAuthHook } from './auth.ts';
import { addXp, creditCrown } from './xp.ts';
import { oracle, price, getSeries } from './market.ts';

const UD_ASSETS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE'];
const UD_WINDOWS = [30, 60];
const LG_ASSETS = ['BTC', 'ETH', 'SOL'];
const LG_KINDS = ['precision', 'target', 'classic'];
const BASKET = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'];
const FEES = [10, 100, 1000];
const TIMES: Record<string, { entry: number; window: number; fees: number[]; gap: number }> = {
  '2m': { entry: 60, window: 120, fees: [10, 100], gap: 0 },
  '1h': { entry: 300, window: 3600, fees: FEES, gap: 900 },
  '1d': { entry: 1800, window: 86400, fees: FEES, gap: 21600 },
};
const RAKE = 0.1;
export const UD_STAKES = { min: 10, max: 1000 };

type Slot = { slot: string; asset: string; kind: string; tc: string; window: number; entry: number; fee: number; gap: number; params: any };
function allSlots(): Slot[] {
  const s: Slot[] = [];
  for (const a of UD_ASSETS) for (const w of UD_WINDOWS) s.push({ slot: `updown:${a}:${w}`, asset: a, kind: 'updown', tc: `${w}s`, window: w, entry: 15, fee: 0, gap: 0, params: {} });
  for (const [tc, T] of Object.entries(TIMES)) for (const fee of T.fees) {
    for (const k of LG_KINDS) for (const a of LG_ASSETS) s.push({ slot: `${k}:${a}:${fee}:${tc}`, asset: a, kind: k, tc, window: T.window, entry: T.entry, fee, gap: T.gap, params: {} });
    s.push({ slot: `selection:BASKET:${fee}:${tc}`, asset: 'BASKET', kind: 'selection', tc, window: T.window, entry: T.entry, fee, gap: T.gap, params: { assets: BASKET } });
  }
  return s;
}
const SLOTS = allSlots();

const hiLo: Map<number, { hi: number; lo: number }> = new Map();
const baseMem: Map<number, Record<string, number>> = new Map();   // selection: цены корзины на старте

async function ensureRounds() {
  const open = new Set((await q(`select slot from prediction_rounds where status='open'`)).map((r) => r.slot));
  const lastLock = new Map((await q(`select slot, max(lock_at) l from prediction_rounds where time_class in ('1h','1d') group by slot`)).map((r) => [r.slot, +new Date(r.l)]));
  const now = Date.now();
  for (const s of SLOTS) {
    if (open.has(s.slot)) continue;
    if (s.gap && (lastLock.get(s.slot) || 0) + s.gap * 1000 > now) continue;
    if (s.asset !== 'BASKET' && !price(s.asset)) continue;
    const t0 = Date.now(); const t1 = new Date(t0 + s.entry * 1000), t2 = new Date(t0 + (s.entry + s.window) * 1000);
    await q(`insert into prediction_rounds(slot,asset,kind,time_class,window_sec,entry_fee,open_at,lock_at,close_at,params) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [s.slot, s.asset, s.kind, s.tc, s.window, s.fee, new Date(t0), t1, t2, JSON.stringify(s.params)]);
  }
}

async function lockRounds(): Promise<any[]> {
  const due = await q(`select * from prediction_rounds where status='open' and lock_at<=now()`);
  const events: any[] = [];
  for (const r of due) {
    if (!r.entries) { await q(`update prediction_rounds set status='void', settled_at=now() where id=$1 and status='open'`, [r.id]); continue; }
    const p = r.asset === 'BASKET' ? 1 : price(r.asset);
    if (!p) continue;
    let params = r.params;
    if (r.kind === 'selection') {
      const b: Record<string, number> = {}; for (const a of params.assets) { const x = price(a); if (x) b[a] = x; }
      if (Object.keys(b).length < params.assets.length) continue;
      params = { ...params, base: b }; baseMem.set(r.id, b);
    }
    await q(`update prediction_rounds set status='locked', open_price=$2, hi=$2, lo=$2, params=$3 where id=$1 and status='open'`, [r.id, p, JSON.stringify(params)]);
    hiLo.set(r.id, { hi: p, lo: p });
    events.push({ type: 'locked', roundId: r.id });
  }
  return events;
}

let lastFlush = 0;
async function trackAndSettle(): Promise<any[]> {
  const locked = await q(`select * from prediction_rounds where status='locked'`);
  const events: any[] = [];
  const flush = Date.now() - lastFlush > 5000; if (flush) lastFlush = Date.now();
  for (const r of locked) {
    if (r.asset !== 'BASKET') {
      const p = price(r.asset);
      if (p) {
        let h = hiLo.get(r.id); if (!h) h = { hi: r.hi ?? p, lo: r.lo ?? p };
        if (p > h.hi) h.hi = p; if (p < h.lo) h.lo = p; hiLo.set(r.id, h);
        if (flush && r.kind === 'target') await q('update prediction_rounds set hi=$2,lo=$3 where id=$1', [r.id, h.hi, h.lo]);
      }
    }
    if (new Date(r.close_at).getTime() <= Date.now()) {
      try { const ev = await settle(r.id); if (ev) events.push(ev); } catch (e: any) { log('[predict] settle err', r.id, e.message); }
    }
  }
  return events;
}

async function settle(roundId: number) {
  return tx(async (c: PoolClient) => {
    const r = (await c.query(`select * from prediction_rounds where id=$1 for update`, [roundId])).rows[0];
    if (!r || r.status !== 'locked') return null;
    const op = r.asset === 'BASKET' ? 1 : oracle(r.asset)?.price;
    if (r.asset !== 'BASKET' && !op) return null;                      // оракул недоступен: ждём
    const preds: any[] = (await c.query(`select * from predictions where round_id=$1 for update`, [roundId])).rows;
    const h = hiLo.get(r.id) || { hi: r.hi ?? r.open_price, lo: r.lo ?? r.open_price };
    const pool = preds.reduce((s, p) => s + Number(p.stake), 0), net = pool * (1 - RAKE);
    const res: Record<number, { st: 'won' | 'lost' | 'refund'; payout: number; points: number }> = {};
    let detail: any = {};
    const refundAll = () => { for (const p of preds) res[p.id] = { st: 'refund', payout: Number(p.stake), points: 0 }; };
    const poolSplit = (winners: any[]) => {
      const losers = preds.filter((p) => !winners.includes(p));
      if (!winners.length || !losers.length) return refundAll();
      const ws = winners.reduce((s, p) => s + Number(p.stake), 0);
      for (const p of winners) res[p.id] = { st: 'won', payout: +(net * Number(p.stake) / ws).toFixed(4), points: 10 };
      for (const p of losers) res[p.id] = { st: 'lost', payout: 0, points: 1 };
    };
    if (r.kind === 'updown' || r.kind === 'classic') {
      const up = op! > r.open_price, down = op! < r.open_price;
      if (!up && !down) refundAll(); else poolSplit(preds.filter((p) => p.choice === (up ? 'up' : 'down')));
      detail = { direction: up ? 'up' : down ? 'down' : 'flat' };
    } else if (r.kind === 'precision') {
      const ranked = [...preds].map((p) => ({ p, err: Math.abs(Number(p.target) - op!) })).sort((a, b) => a.err - b.err || +new Date(a.p.ts) - +new Date(b.p.ts));
      const shares = ranked.length >= 3 ? [0.5, 0.3, 0.2] : ranked.length === 2 ? [0.65, 0.35] : [1];
      const pts = [100, 50, 25];
      ranked.forEach((x, i) => { res[x.p.id] = i < shares.length ? { st: 'won', payout: +(net * shares[i]).toFixed(4), points: pts[i] } : { st: 'lost', payout: 0, points: 1 }; });
      if (ranked.length === 1) res[ranked[0].p.id] = { st: 'refund', payout: Number(ranked[0].p.stake), points: 0 };
      detail = { best: ranked[0] ? { userId: ranked[0].p.user_id, err: ranked[0].err } : null };
    } else if (r.kind === 'target') {
      const hits = preds.filter((p) => (Number(p.target) > r.open_price ? h.hi >= Number(p.target) : h.lo <= Number(p.target)));
      poolSplit(hits); detail = { hi: h.hi, lo: h.lo };
    } else if (r.kind === 'selection') {
      const base: Record<string, number> = r.params.base || baseMem.get(r.id) || {};
      const perf: Record<string, number> = {};
      for (const a of r.params.assets) { const x = price(a); if (x && base[a]) perf[a] = (x / base[a] - 1) * 100; }
      const best = Object.entries(perf).sort((a, b) => b[1] - a[1])[0];
      if (!best) return null;
      poolSplit(preds.filter((p) => p.choice === best[0])); detail = { winner: best[0], perf };
    }
    for (const p of preds) {
      const x = res[p.id] || { st: 'lost', payout: 0, points: 1 };
      await c.query(`update predictions set status=$2,payout=$3,points=$4 where id=$1`, [p.id, x.st === 'refund' ? 'refund' : x.st, x.payout, x.points]);
      if (x.payout > 0) await creditCrown(c, p.user_id, x.payout, x.st === 'refund' ? 'prediction_refund' : 'prediction_win', `r${r.id}`, { reason: `${r.kind} ${r.asset} #${r.id}` });
      if (x.st !== 'refund') {
        await c.query(`update user_stats set pred_total=pred_total+1, pred_wins=pred_wins+$2, volume_30d=volume_30d+$3 where user_id=$1`, [p.user_id, x.st === 'won' ? 1 : 0, p.stake]);
        await addXp(c, p.user_id, x.st === 'won' ? 20 : 5, x.st === 'won' ? 'pred_win' : 'pred_play', String(r.id));
      }
    }
    await c.query(`update prediction_rounds set status='settled', oracle_price=$2, settled_at=now(), result=$3, hi=$4, lo=$5 where id=$1`,
      [r.id, op, JSON.stringify({ pool, net, rake: pool - net, winners: Object.values(res).filter((x) => x.st === 'won').length, ...detail, venues: oracle(r.asset)?.venues }), h.hi, h.lo]);
    hiLo.delete(r.id); baseMem.delete(r.id);
    return { type: 'settled', roundId: r.id };
  });
}

export async function join(userId: number, roundId: number, body: any, expectKind?: 'league' | 'updown') {
  return tx(async (c) => {
    const r = (await c.query('select * from prediction_rounds where id=$1 for update', [roundId])).rows[0];
    if (!r) throw httpErr(404, 'round_not_found');
    if (r.status !== 'open' || new Date(r.lock_at).getTime() <= Date.now()) throw httpErr(409, 'round_closed');
    if (expectKind === 'league' && r.kind === 'updown') throw httpErr(400, 'use_predict_join');
    if (expectKind === 'updown' && r.kind !== 'updown') throw httpErr(400, 'use_leagues_join');
    let choice: string | null = null, target: number | null = null, stake = r.entry_fee;
    if (r.kind === 'updown' || r.kind === 'classic') {
      choice = String(body.choice || '').toLowerCase(); if (!['up', 'down'].includes(choice)) throw httpErr(400, 'choice_up_or_down');
    } else if (r.kind === 'precision') {
      target = Number(body.target); if (!(target > 0)) throw httpErr(400, 'target_required');
      const p = price(r.asset); if (p && Math.abs(target / p - 1) > 0.5) throw httpErr(400, 'target_out_of_range');
    } else if (r.kind === 'target') {
      target = Number(body.target); if (!(target > 0)) throw httpErr(400, 'target_required');
      const p = price(r.asset); if (!p || Math.abs(target / p - 1) > 0.5 || Math.abs(target / p - 1) < 0.0005) throw httpErr(400, 'target_out_of_range');
      choice = target > p ? 'above' : 'below';
    } else if (r.kind === 'selection') {
      choice = String(body.choice || '').toUpperCase(); if (!r.params.assets.includes(choice)) throw httpErr(400, 'choice_not_in_basket');
    }
    if (r.kind === 'updown') { stake = Number(body.stake); if (!(stake >= UD_STAKES.min && stake <= UD_STAKES.max)) throw httpErr(400, `stake_${UD_STAKES.min}_${UD_STAKES.max}`); }
    if (r.kind === 'classic') { /* вход фиксированный */ }
    const dup = (await c.query('select 1 from predictions where user_id=$1 and round_id=$2', [userId, roundId])).rows[0];
    if (dup) throw httpErr(409, 'already_joined');
    const dbt = await c.query('update users set balance_crown=balance_crown-$2 where id=$1 and balance_crown>=$2 and not banned returning balance_crown', [userId, stake]);
    if (!dbt.rows[0]) throw httpErr(402, 'insufficient_balance');
    const pr = (await c.query(`insert into predictions(user_id,round_id,choice,target,stake) values($1,$2,$3,$4,$5) returning id`, [userId, roundId, choice, target, stake])).rows[0];
    await c.query(`insert into reward_ledger(user_id,amount,token,kind,status,reason,ref) values($1,$2,'CROWN','prediction_stake','paid',$3,$4)`, [userId, -stake, `${r.kind} ${r.asset} #${r.id}`, `r${r.id}`]);
    await c.query('update prediction_rounds set pool=pool+$2, entries=entries+1 where id=$1', [roundId, stake]);
    await addXp(c, userId, 5, 'pred_join', String(roundId));
    return { ok: true, predictionId: pr.id, choice, target, stake, balanceCrown: dbt.rows[0].balance_crown };
  });
}
const httpErr = (code: number, msg: string) => Object.assign(new Error(msg), { statusCode: code });

export function roundView(r: any, my?: any) {
  const now = Date.now();
  return {
    id: r.id, asset: r.asset, kind: r.kind, timeClass: r.time_class, windowSec: r.window_sec, entryFee: r.entry_fee, pool: r.pool, entries: r.entries,
    prizePool: +(r.pool * (1 - RAKE)).toFixed(2), openAt: r.open_at, lockAt: r.lock_at, closeAt: r.close_at, openPrice: r.open_price, oraclePrice: r.oracle_price,
    price: r.asset === 'BASKET' ? null : price(r.asset), status: r.status, params: r.params?.assets ? { assets: r.params.assets } : {}, result: r.result,
    secondsToLock: Math.max(0, Math.round((new Date(r.lock_at).getTime() - now) / 1000)), secondsToClose: Math.max(0, Math.round((new Date(r.close_at).getTime() - now) / 1000)),
    ...(my !== undefined ? { myEntry: my ? { choice: my.choice, target: my.target, stake: my.stake, status: my.status, payout: my.payout, points: my.points } : null } : {}),
  };
}

export async function liveRounds(filter: { asset?: string; kind?: string; limit?: number } = {}) {
  const w: string[] = [`status in ('open','locked')`]; const p: any[] = [];
  if (filter.asset) { p.push(filter.asset.toUpperCase()); w.push(`asset=$${p.length}`); }
  if (filter.kind) { p.push(filter.kind); w.push(`kind=$${p.length}`); }
  return q(`select * from prediction_rounds where ${w.join(' and ')} order by (status='open') desc, close_at limit ${Math.min(filter.limit || 300, 500)}`, p);
}

// ---- фоновые игроки (демо-контент): помечены is_demo, играют на своём внутреннем балансе ----
let demoIds: number[] = [];
export async function botTick() {
  if (!demoIds.length) demoIds = (await q('select id from users where is_demo')).map((r) => r.id);
  if (!demoIds.length) return;
  const rounds = await q(`select * from prediction_rounds where status='open' and lock_at>now()+interval '3 seconds' order by (kind='updown' and random()<0.7) desc, random() limit 8`);
  for (const r of rounds) {
    const cap = r.kind === 'updown' ? 14 : 9;
    if (r.entries >= cap) continue;
    const uid = demoIds[Math.floor(Math.random() * demoIds.length)];
    const p = price(r.asset) || 1;
    const body: any = {};
    if (r.kind === 'updown' || r.kind === 'classic') {
      const cnt = await q1(`select count(*) filter (where choice='up')::int u, count(*) filter (where choice='down')::int d from predictions where round_id=$1`, [r.id]);
      body.choice = cnt.u < cnt.d ? 'up' : cnt.d < cnt.u ? 'down' : (Math.random() < 0.5 ? 'up' : 'down');   // демо-боты балансируют стороны
      if (r.kind === 'updown') body.stake = [10, 25, 50, 100, 250][Math.floor(Math.random() * 5)];
    }
    else if (r.kind === 'precision') body.target = p * (1 + (Math.random() - 0.5) * 0.004);
    else if (r.kind === 'target') body.target = p * (1 + (Math.random() < 0.5 ? 1 : -1) * (0.001 + Math.random() * 0.004));
    else if (r.kind === 'selection') body.choice = r.params.assets[Math.floor(Math.random() * r.params.assets.length)];
    try { await q('update users set balance_crown=5000 where id=$1 and balance_crown<2000', [uid]); await join(uid, r.id, body); } catch {}
  }
}

export async function houseKeeping() {
  await q(`delete from prediction_rounds where status='void' and settled_at<now()-interval '1 hour'`);
  await q(`delete from prediction_rounds where status='settled' and settled_at<now()-interval '14 days'`);
}

type Broadcast = (msg: any) => void;
export function startPredict(emit: Broadcast) {
  let busy = false;
  setInterval(async () => {
    if (busy) return; busy = true;
    try { await ensureRounds(); const a = await lockRounds(); const b = await trackAndSettle(); for (const e of [...a, ...b]) emit({ ch: 'round', ...e }); }
    catch (e: any) { log('[predict] tick', e.message); } finally { busy = false; }
  }, 1000);
  setInterval(() => botTick().catch(() => {}), 2000);
  setInterval(() => houseKeeping().catch(() => {}), 10 * 60e3);
}

export function predictRoutes(app: any) {
  const S = (summary: string, tags = ['predict']) => ({ schema: { tags, summary } });
  app.get('/predict/rounds', { preHandler: optAuthHook, ...S('Раунды: ?asset=BTC&kind=updown|precision|target|classic|selection&status=live|settled') }, async (req: any) => {
    const { asset, kind, status } = req.query;
    let rows: any[];
    if (status === 'settled') {
      const p: any[] = []; const w = [`status='settled'`];
      if (asset) { p.push(String(asset).toUpperCase()); w.push(`asset=$${p.length}`); } if (kind) { p.push(kind); w.push(`kind=$${p.length}`); }
      rows = await q(`select * from prediction_rounds where ${w.join(' and ')} order by settled_at desc limit ${Math.min(+req.query.limit || 20, 100)}`, p);
    } else rows = await liveRounds({ asset, kind, limit: +req.query.limit || 100 });
    const mine = req.uid && rows.length ? new Map((await q('select * from predictions where user_id=$1 and round_id=any($2)', [req.uid, rows.map((r) => r.id)])).map((p) => [p.round_id, p])) : null;
    return { items: rows.map((r) => roundView(r, mine ? mine.get(r.id) || null : undefined)) };
  });
  app.get('/predict/round/:id', { preHandler: optAuthHook, ...S('Раунд: состояние, мини-график, участники, мой прогноз') }, async (req: any, reply: any) => {
    const r = await q1('select * from prediction_rounds where id=$1', [req.params.id]);
    if (!r) return reply.code(404).send({ error: 'not_found' });
    const my = req.uid ? await q1('select * from predictions where user_id=$1 and round_id=$2', [req.uid, r.id]) : undefined;
    const ent = await q(`select u.handle,u.is_demo "isDemo",p.choice,p.target,p.stake,p.status,p.payout,p.points from predictions p join users u on u.id=p.user_id where p.round_id=$1 order by p.stake desc, p.id limit 30`, [r.id]);
    const h = hiLo.get(r.id);
    return { ...roundView(r, my === undefined ? undefined : my || null), hi: h?.hi ?? r.hi, lo: h?.lo ?? r.lo, series: r.asset === 'BASKET' ? [] : getSeries(r.asset).filter(([t]) => t > +new Date(r.open_at) - 60000), entrants: ent };
  });
  app.post('/predict/join', { preHandler: authHook, ...S('Up/Down и другие раунды: {roundId, choice|target, stake} (очки ' + CUR + ')') }, async (req: any) => {
    const b = req.body || {}; return join(req.uid, Number(b.roundId), b);
  });
  app.get('/leagues', { preHandler: optAuthHook, ...S('Лиги: ?asset=BTC&fee=100&time=2m|1h|1d&kind=', ['leagues']) }, async (req: any) => {
    const { asset, fee, time, kind } = req.query; const w = [`kind<>'updown'`, `status in ('open','locked')`]; const p: any[] = [];
    if (asset) { p.push(String(asset).toUpperCase()); w.push(`asset=$${p.length}`); } if (fee) { p.push(+fee); w.push(`entry_fee=$${p.length}`); }
    if (time) { p.push(String(time)); w.push(`time_class=$${p.length}`); } if (kind) { p.push(String(kind)); w.push(`kind=$${p.length}`); }
    const rows = await q(`select * from prediction_rounds where ${w.join(' and ')} order by (status='open') desc, close_at limit 200`, p);
    const mine = req.uid && rows.length ? new Map((await q('select * from predictions where user_id=$1 and round_id=any($2)', [req.uid, rows.map((r) => r.id)])).map((x) => [x.round_id, x])) : null;
    return { items: rows.map((r) => roundView(r, mine ? mine.get(r.id) || null : undefined)), kinds: ['precision', 'target', 'selection', 'classic'], fees: FEES, times: Object.keys(TIMES), assets: [...LG_ASSETS, 'BASKET'] };
  });
  app.post('/leagues/join', { preHandler: authHook, ...S('Вход в лигу: {roundId, choice|target}; entry fee списывается в ' + CUR + '', ['leagues']) }, async (req: any) => {
    const b = req.body || {}; return join(req.uid, Number(b.roundId), b, 'league');
  });
  app.get('/predict/my', { preHandler: authHook, ...S('Мои прогнозы') }, async (req: any) => ({
    items: await q(`select p.id,p.round_id "roundId",r.asset,r.kind,r.time_class "timeClass",p.choice,p.target,p.stake,p.status,p.payout,p.points,p.ts,r.open_price "openPrice",r.oracle_price "oraclePrice",r.close_at "closeAt"
      from predictions p join prediction_rounds r on r.id=p.round_id where p.user_id=$1 order by p.id desc limit $2`, [req.uid, Math.min(+req.query.limit || 30, 100)]),
  }));
}
