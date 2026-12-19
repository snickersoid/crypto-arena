// Общая логика: пересчёт PnL, метрики для турниров, мок-биржа (демо).
import { q, q1 } from '../db.ts';

// Реализованный PnL по среднему издержек (average cost) на каждую продажу; комиссия вычитается.
export async function recomputePnl(accountId: number) {
  const rows = await q('select id,symbol,side,amount,cost_usd,fee_usd,pnl_usd from account_trades where account_id=$1 order by ts,id', [accountId]);
  const inv = new Map<string, { qty: number; cost: number }>(); const ids: number[] = []; const vals: (number | null)[] = [];
  for (const r of rows) {
    const s = inv.get(r.symbol) || { qty: 0, cost: 0 }; inv.set(r.symbol, s); const amt = Number(r.amount), cost = Number(r.cost_usd), fee = Number(r.fee_usd || 0);
    let pnl: number | null = null;
    if (r.side === 'buy') { s.qty += amt; s.cost += cost + fee; }
    else if (s.qty > 0) { const avg = s.cost / s.qty; const m = Math.min(amt, s.qty); pnl = +(cost * (m / amt) - avg * m - fee).toFixed(6); s.qty -= m; s.cost -= avg * m; }
    if ((r.pnl_usd === null ? null : Number(r.pnl_usd)) !== pnl) { ids.push(r.id); vals.push(pnl); }
  }
  if (ids.length) await q('update account_trades t set pnl_usd=v.p from (select unnest($1::bigint[]) id, unnest($2::numeric[]) p) v where t.id=v.id', [ids, vals]);
}

// Метрики пользователя за окно [from,to] по всем включённым аккаунтам: объём, сделки, PnL, winrate, ROI% от стартового баланса окна (baseline).
export async function exchangeMetrics(userId: number, fromMs: number, toMs: number) {
  const r = await q1(`select count(*)::int trades, coalesce(sum(t.cost_usd),0) volume, coalesce(sum(t.pnl_usd),0) pnl,
      count(*) filter (where t.pnl_usd>0)::int wins, count(*) filter (where t.pnl_usd is not null)::int closed
    from account_trades t join exchange_accounts a on a.id=t.account_id
    where a.user_id=$1 and a.enabled and t.ts>=to_timestamp($2/1000.0) and t.ts<=to_timestamp($3/1000.0)`, [userId, fromMs, toMs]);
  const b = await q1(`select coalesce(sum(x.total_usd),0) base from (select distinct on (s.account_id) s.total_usd from balance_snapshots s join exchange_accounts a on a.id=s.account_id
      where a.user_id=$1 and a.enabled order by s.account_id, abs(extract(epoch from s.ts - to_timestamp($2/1000.0)))) x`, [userId, fromMs]);
  const base = Number(b.base), pnl = Number(r.pnl), volume = Number(r.volume);
  return { trades: r.trades, volumeUsd: +volume.toFixed(2), pnlUsd: +pnl.toFixed(2), winRate: r.closed ? +((r.wins / r.closed) * 100).toFixed(1) : 0,
    baselineUsd: +base.toFixed(2), returnPct: base > 0 ? +((pnl / base) * 100).toFixed(2) : 0, accounts: (await q1('select count(*)::int n from exchange_accounts where user_id=$1 and enabled', [userId])).n };
}

// ---- мок-биржа: детерминированная история на 30 дней
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const PAIRS: [string, number, number][] = [['BTC/USDT', 98000, 0.0015], ['ETH/USDT', 3300, 0.04], ['SOL/USDT', 190, 1.2], ['TON/USDT', 5.4, 30]];
export async function seedDemoHistory(accountId: number) {
  const R = rng(accountId * 7919 + 13); const now = Date.now(); const rows: any[] = []; const px: Record<string, number> = {};
  PAIRS.forEach(([s, p]) => (px[s] = p * (0.9 + R() * 0.1)));
  let bal = 10000; const snaps: [number, number][] = [[now - 30 * 864e5, 10000]];
  for (let i = 0; i < 70; i++) {
    const ts = now - 30 * 864e5 + (i / 70) * 30 * 864e5 + R() * 3e5; const [sym, , size] = PAIRS[Math.floor(R() * PAIRS.length)];
    px[sym] *= 1 + (R() - 0.42) * 0.05; const side = i % 3 === 2 ? 'sell' : R() > 0.55 ? 'sell' : 'buy'; const amt = size * (0.5 + R() * 1.5);
    const cost = amt * px[sym]; rows.push([accountId, `demo-${i}`, sym, side, px[sym], amt, cost, cost * 0.001, new Date(ts)]);
    bal += (side === 'sell' ? 1 : -0.2) * cost * (R() - 0.38) * 0.04; snaps.push([ts, bal]);
  }
  for (const r of rows) await q('insert into account_trades(account_id,trade_id,symbol,side,price,amount,cost_usd,fee_usd,ts) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict do nothing', r);
  for (let k = 0; k < snaps.length; k += 3) await q(`insert into balance_snapshots(account_id,ts,total_usd,kind) values($1,$2,$3,$4)`, [accountId, new Date(snaps[k][0]), +snaps[k][1].toFixed(2), k === 0 ? 'baseline' : 'periodic']);
  await recomputePnl(accountId);
}
// «живая» мок-биржа: раз в синхронизацию добавляет сделку и снимок
export async function tickDemo(accountId: number) {
  const last = await q1('select total_usd from balance_snapshots where account_id=$1 order by ts desc limit 1', [accountId]);
  const R = Math.random; const [sym, p0, size] = PAIRS[Math.floor(R() * PAIRS.length)]; const px = p0 * (0.93 + R() * 0.12); const amt = size * (0.5 + R() * 1.5); const cost = amt * px;
  const prev = await q1(`select count(*)::int n from account_trades where account_id=$1`, [accountId]);
  await q('insert into account_trades(account_id,trade_id,symbol,side,price,amount,cost_usd,fee_usd,ts) values($1,$2,$3,$4,$5,$6,$7,$8,now()) on conflict do nothing', [accountId, `demo-live-${Date.now()}`, sym, prev.n % 2 ? 'sell' : 'buy', px, amt, cost, cost * 0.001]);
  const total = Number(last?.total_usd || 10000) * (1 + (R() - 0.46) * 0.01);
  await q(`insert into balance_snapshots(account_id,total_usd,kind,detail) values($1,$2,'periodic',$3)`, [accountId, +total.toFixed(2), JSON.stringify([{ a: 'USDT', n: +(total * 0.5).toFixed(2), usd: +(total * 0.5).toFixed(2) }, { a: 'BTC', n: 0.2, usd: +(total * 0.3).toFixed(2) }, { a: 'ETH', n: 1.8, usd: +(total * 0.2).toFixed(2) }])]);
  await recomputePnl(accountId);
}
