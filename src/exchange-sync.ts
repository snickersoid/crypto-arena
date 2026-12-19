// Воркер exchange-sync: ЕДИНСТВЕННОЕ место, где расшифровываются ключи. Только чтение (fetchBalance/fetchMyTrades).
import { q, q1, log, sleep } from './db.ts';
import { ensureExchangeSchema } from './exchange/schema.ts';
import { open } from './exchange/vault-open.ts';
import { makeEx, pullBalance, pullTrades, clean, isAuthErr, VENUES } from './exchange/venues.ts';
import { recomputePnl, tickDemo } from './exchange/core.ts';

const EVERY_MIN = Number(process.env.EXCH_SYNC_MIN || 10); const LOOKBACK_D = 30;

async function syncOne(a: any) {
  if (a.is_demo) { await tickDemo(a.id); return; }
  if (a.kind === 'wallet') { return; } // индексатор DEX: заглушка (история через индексатор подключается на следующем шаге)
  let creds: any = null; let ex: any;
  try {
    creds = open(a.creds_enc, `acct:${a.venue}:${a.user_id}`);
    ex = await makeEx(a.venue, creds); await ex.loadMarkets();
    const bal = await pullBalance(ex);
    const hasBase = await q1(`select 1 x from balance_snapshots where account_id=$1 and kind='baseline'`, [a.id]);
    const recent = await q1(`select 1 x from balance_snapshots where account_id=$1 and ts>now()-interval '50 minutes'`, [a.id]);
    if (!hasBase) await q(`insert into balance_snapshots(account_id,total_usd,kind,detail) values($1,$2,'baseline',$3)`, [a.id, bal.total, JSON.stringify(bal.detail)]);
    else if (!recent) await q(`insert into balance_snapshots(account_id,total_usd,kind,detail) values($1,$2,'periodic',$3)`, [a.id, bal.total, JSON.stringify(bal.detail)]);
    const lastT = await q1('select extract(epoch from max(ts))*1000 m from account_trades where account_id=$1', [a.id]);
    const since = Math.max(Number(lastT?.m || 0) - 60e3, Date.now() - LOOKBACK_D * 864e5);
    const known = (await q('select distinct symbol from account_trades where account_id=$1', [a.id])).map((r) => r.symbol);
    const syms = [...new Set([...known, ...bal.held.filter((h) => !['USDT', 'USDC', 'USD'].includes(h)).map((h) => `${h}/USDT`).filter((s) => ex.markets?.[s])])];
    const tr = await pullTrades(ex, a.venue, since, syms);
    for (const t of tr) await q('insert into account_trades(account_id,trade_id,symbol,side,price,amount,cost_usd,fee_usd,ts) values($1,$2,$3,$4,$5,$6,$7,$8,to_timestamp($9/1000.0)) on conflict do nothing', [a.id, t.id, t.symbol, t.side, t.price, t.amount, t.cost_usd, t.fee_usd, t.ts]);
    await recomputePnl(a.id);
  } catch (e: any) {
    if (e && e.message) e.message = clean(e, creds || undefined);
    throw e;
  } finally { creds = null; try { await ex?.close?.(); } catch {} }
}

async function tick() {
  const list = await q(`select * from exchange_accounts where enabled and status<>'key_revoked' and (next_sync_at is null or next_sync_at<=now()) order by next_sync_at nulls first limit 8`);
  for (const a of list) {
    try {
      await syncOne(a);
      await q(`update exchange_accounts set last_sync_at=now(), status=$2, last_error=null, next_sync_at=now()+($3||' minutes')::interval where id=$1`, [a.id, a.kind === 'wallet' ? 'indexer_pending' : 'ok', String(a.is_demo ? 1 : EVERY_MIN)]);
    } catch (e: any) {
      const revoked = isAuthErr(e); log('[exch-sync]', a.venue, a.id, String(e?.message || e).slice(0, 120));
      await q(`update exchange_accounts set status=$2, last_error=$3, enabled=case when $4 then false else enabled end, next_sync_at=now()+interval '15 minutes' where id=$1`, [a.id, revoked ? 'key_revoked' : 'error', String(e?.message || 'error').slice(0, 200), revoked]);
    }
    await sleep(500);
  }
}
await ensureExchangeSchema();
log('[exchange-sync] started, every', EVERY_MIN, 'min');
for (;;) { try { await tick(); } catch (e: any) { log('[exch-sync] tick', e?.message); } await sleep(20000); }
void VENUES;
