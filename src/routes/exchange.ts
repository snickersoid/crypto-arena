// Exchange Hub: подключения бирж (read-only API) и кошельков. Ключи шифруются (AES-256-GCM), расшифровка только в воркере exchange-sync.
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { q, q1, redis, log } from '../db.ts';
import { authHook } from '../auth.ts';
import { ensureExchangeSchema } from '../exchange/schema.ts';
import { seal, uidHash, vaultReady } from '../exchange/vault.ts';
import { VENUES, verifyKey, ExErr, clean } from '../exchange/venues.ts';
import { exchangeMetrics, seedDemoHistory } from '../exchange/core.ts';

const MAX_ACCOUNTS = 10;
const ERRTXT: Record<string, string> = {
  perm_trade: 'Key has trade permission: create a read-only key', perm_withdraw: 'Key has withdraw permission: create a read-only key',
  perm_unknown: 'Cannot confirm the key is read-only: rejected', key_invalid: 'Exchange rejected the key', venue_unreachable: 'Exchange is unreachable, try later',
};
function view(a: any, st: any) {
  return { id: a.id, venue: a.venue, name: a.venue === 'demo' ? 'Arena Demo Exchange' : a.venue === 'evm' ? 'EVM wallet' : a.venue === 'solana' ? 'Solana wallet' : (VENUES[a.venue]?.name || a.venue), kind: a.kind, label: a.label, keyHint: a.key_hint, address: a.address,
    demo: a.is_demo, enabled: a.enabled, status: a.status, perms: a.perms, lastSyncAt: a.last_sync_at, lastError: a.last_error, createdAt: a.created_at, uidSource: a.uid_source,
    stats: { volume30d: Number(st?.volume || 0), trades30d: st?.trades || 0, pnl30d: Number(st?.pnl || 0), balanceUsd: st?.bal === null || st?.bal === undefined ? null : Number(st.bal) } };
}
const STATS = `select a.id, count(t.id) filter (where t.ts>now()-interval '30 days')::int trades, coalesce(sum(t.cost_usd) filter (where t.ts>now()-interval '30 days'),0) volume,
  coalesce(sum(t.pnl_usd) filter (where t.ts>now()-interval '30 days'),0) pnl,
  (select total_usd from balance_snapshots s where s.account_id=a.id order by ts desc limit 1) bal
  from exchange_accounts a left join account_trades t on t.account_id=a.id where a.user_id=$1 group by a.id`;

export async function exchangeRoutes(app: any) {
  await ensureExchangeSchema();
  const S = (summary: string) => ({ schema: { tags: ['exchange'], summary } });
  const rl = (max: number) => ({ config: { rateLimit: { max, timeWindow: '1 minute' } } });

  app.get('/exchange/venues', S('Список поддерживаемых бирж и инструкция по созданию read-only ключа'), async () => ({
    vaultReady: vaultReady(), items: Object.entries(VENUES).map(([id, v]) => ({ id, name: v.name, color: v.color, passphrase: v.pass, steps: v.steps, withdrawCheck: ['binance', 'okx', 'bybit', 'bitget'].includes(id) ? 'auto' : 'probe' })),
    wallets: [{ id: 'evm', name: 'EVM wallet' }, { id: 'solana', name: 'Solana wallet' }] }));

  app.get('/exchange/accounts', { preHandler: authHook, ...S('Мои подключения: права, статус, последняя синхронизация, объём/PnL за 30д') }, async (req: any) => {
    const rows = await q('select * from exchange_accounts where user_id=$1 order by id', [req.uid]);
    const st = new Map((await q(STATS, [req.uid])).map((r: any) => [r.id, r]));
    return { items: rows.map((a) => view(a, st.get(a.id))) };
  });

  app.post('/exchange/connect', { preHandler: authHook, ...rl(10), ...S('Подключить биржу: {venue,key,secret,password?,confirmNoWithdraw?}. Права проверяются, ключи с trade/withdraw отклоняются') }, async (req: any, reply: any) => {
    const b = req.body || {}; const venue = String(b.venue || '').toLowerCase();
    if (!vaultReady()) return reply.code(503).send({ error: 'vault_unavailable' });
    if ((await q1('select count(*)::int n from exchange_accounts where user_id=$1', [req.uid])).n >= MAX_ACCOUNTS) return reply.code(409).send({ error: 'too_many_accounts' });
    if (venue === 'demo') {
      if (await q1('select 1 x from exchange_accounts where user_id=$1 and venue=$2', [req.uid, 'demo'])) return reply.code(409).send({ error: 'already_connected' });
      const a = await q1(`insert into exchange_accounts(user_id,venue,label,venue_uid_hash,perms,status,is_demo,uid_source) values($1,'demo','Mock exchange (demo history)',$2,$3,'ok',true,'demo') returning *`,
        [req.uid, uidHash('demo', String(req.uid)), JSON.stringify({ read: true, trade: false, withdraw: false })]);
      await seedDemoHistory(a.id); await q('update exchange_accounts set last_sync_at=now(), next_sync_at=now()+interval \'1 minute\' where id=$1', [a.id]);
      return { ok: true, id: a.id };
    }
    const v = VENUES[venue]; if (!v) return reply.code(400).send({ error: 'unknown_venue' });
    const key = String(b.key || '').trim(), secret = String(b.secret || '').trim(), password = b.password ? String(b.password).trim() : undefined;
    if (key.length < 8 || key.length > 200 || secret.length < 8 || secret.length > 400 || (v.pass && !password)) return reply.code(400).send({ error: v.pass && !password && key && secret ? 'passphrase_required' : 'bad_credentials' });
    let r;
    try { r = await verifyKey(venue, { key, secret, password }); }
    catch (e: any) { const code = e instanceof ExErr ? e.code : 'key_invalid'; log('[exch] connect rejected', venue, code); return reply.code(code === 'venue_unreachable' ? 502 : 422).send({ error: code, message: ERRTXT[code] || code, detail: e instanceof ExErr ? clean(e, { key, secret, password }) : undefined }); }
    if (!r.withdrawVerified && !b.confirmNoWithdraw) return reply.code(422).send({ error: 'confirm_required', message: 'This exchange does not expose key permissions. Confirm that the key has NO withdraw/trade rights.' });
    const h = uidHash(venue, r.uid);
    const lock = await q1('select user_id from exchange_uid_lock where venue=$1 and venue_uid_hash=$2', [venue, h]);
    if (lock && lock.user_id !== req.uid) return reply.code(409).send({ error: 'uid_already_linked', message: 'This exchange account is already linked to another Arena user' });
    if (await q1('select 1 x from exchange_accounts where venue=$1 and venue_uid_hash=$2', [venue, h])) return reply.code(409).send({ error: 'already_connected' });
    const enc = seal({ key, secret, password }, `acct:${venue}:${req.uid}`);
    const a = await q1(`insert into exchange_accounts(user_id,venue,key_hint,creds_enc,venue_uid_hash,uid_source,perms,status,next_sync_at) values($1,$2,$3,$4,$5,$6,$7,'pending',now()) returning *`,
      [req.uid, venue, '…' + key.slice(-4), enc, h, r.uidSource, JSON.stringify({ ...r.perms, withdrawVerified: r.withdrawVerified })]);
    await q('insert into exchange_uid_lock(venue,venue_uid_hash,user_id) values($1,$2,$3) on conflict do nothing', [venue, h, req.uid]);
    return { ok: true, id: a.id, perms: a.perms };
  });

  app.delete('/exchange/:id', { preHandler: authHook, ...S('Отозвать и удалить: ключи и история удаляются безвозвратно (UID остаётся привязанным к пользователю)') }, async (req: any, reply: any) => {
    const r = await q1('delete from exchange_accounts where id=$1 and user_id=$2 returning id', [Number(req.params.id) || 0, req.uid]);
    if (!r) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.patch('/exchange/:id', { preHandler: authHook, ...S('Переключатель: {enabled} (включить/выключить учёт в турнирах и синхронизацию)') }, async (req: any, reply: any) => {
    const en = !!req.body?.enabled;
    const r = await q1(`update exchange_accounts set enabled=$3, status=case when $3 and status='key_revoked' then 'pending' else status end, next_sync_at=case when $3 then now() else next_sync_at end where id=$1 and user_id=$2 returning *`, [Number(req.params.id) || 0, req.uid, en]);
    if (!r) return reply.code(404).send({ error: 'not_found' });
    return { ok: true, enabled: r.enabled };
  });

  app.post('/exchange/:id/sync', { preHandler: authHook, ...rl(6), ...S('Запросить синхронизацию сейчас (воркер подхватит в течение ~20с)') }, async (req: any, reply: any) => {
    const r = await q1(`update exchange_accounts set next_sync_at=now() where id=$1 and user_id=$2 and enabled returning id`, [Number(req.params.id) || 0, req.uid]);
    if (!r) return reply.code(404).send({ error: 'not_found' });
    return { ok: true };
  });

  app.get('/exchange/:id/trades', { preHandler: authHook, ...S('Последние сделки подключения') }, async (req: any, reply: any) => {
    const id = Number(req.params.id) || 0; if (!(await q1('select 1 x from exchange_accounts where id=$1 and user_id=$2', [id, req.uid]))) return reply.code(404).send({ error: 'not_found' });
    const lim = Math.min(200, Number(req.query.limit) || 50);
    return { items: await q('select trade_id "id", symbol, side, price, amount, cost_usd "costUsd", fee_usd "feeUsd", pnl_usd "pnlUsd", ts from account_trades where account_id=$1 order by ts desc limit $2', [id, lim]) };
  });

  app.get('/exchange/summary', { preHandler: authHook, ...S('Сводка: объём/PnL/сделки за 30д + ряд баланса для графика') }, async (req: any) => {
    const now = Date.now(); const m = await exchangeMetrics(req.uid, now - 30 * 864e5, now);
    const series = await q(`select date_trunc('day', ts) d, sum(last) v from (select distinct on (account_id, date_trunc('day', ts)) account_id, ts, total_usd last from balance_snapshots s join exchange_accounts a on a.id=s.account_id where a.user_id=$1 and a.enabled and ts>now()-interval '30 days' order by account_id, date_trunc('day', ts), ts desc) x group by 1 order by 1`, [req.uid]);
    return { ...m, window: '30d', series: series.map((r) => ({ t: r.d, v: Number(r.v) })) };
  });

  // метрики для турниров/кампаний: окно из query или из самого турнира
  app.get('/exchange/metrics', { preHandler: authHook, ...S('Метрики торговли за окно: ?from=ms&to=ms') }, async (req: any) => {
    const to = Number(req.query.to) || Date.now(), from = Number(req.query.from) || to - 7 * 864e5;
    return exchangeMetrics(req.uid, from, to);
  });
  app.get('/exchange/tournament/:id', { preHandler: authHook, ...S('Торговые метрики пользователя за окно турнира (id или slug) — вход в Trading Arena') }, async (req: any, reply: any) => {
    const id = String(req.params.id); let t: any = null;
    try { t = /^\d+$/.test(id) ? await q1('select * from tourn where id=$1', [id]) : await q1('select * from tourn where slug=$1', [id]); } catch {}
    if (!t) return reply.code(404).send({ error: 'not_found' });
    const e = await q1('select joined_at from tourn_entries where tournament_id=$1 and user_id=$2', [t.id, req.uid]);
    const from = Math.max(+new Date(t.starts_at), e ? +new Date(e.joined_at) : 0), to = Math.min(+new Date(t.ends_at), Date.now());
    return { tournament: { id: t.id, slug: t.slug, title: t.title }, joined: !!e, from, to, ...(await exchangeMetrics(req.uid, from, to)) };
  });

  // ---- кошельки (DEX): адрес + подпись; история через индексатор — заглушка (status indexer_pending)
  app.post('/exchange/wallet/nonce', { preHandler: authHook, ...rl(20), ...S('Nonce для подписи: {chain: evm|solana, address}') }, async (req: any, reply: any) => {
    const chain = String(req.body?.chain || ''), address = String(req.body?.address || '').trim();
    if (!['evm', 'solana'].includes(chain) || address.length < 20 || address.length > 100) return reply.code(400).send({ error: 'bad_address' });
    const nonce = crypto.randomBytes(12).toString('hex'); const message = `Crypto Arena: link ${chain} wallet ${address}\nUser ${req.uid}\nNonce ${nonce}\nNo funds are moved.`;
    await redis.set(`exwn:${req.uid}:${chain}:${address}`, message, 'EX', 600);
    return { message };
  });
  app.post('/exchange/wallet', { preHandler: authHook, ...rl(10), ...S('Подключить кошелёк: {chain,address,signature}') }, async (req: any, reply: any) => {
    const chain = String(req.body?.chain || ''), address = String(req.body?.address || '').trim(), sig = String(req.body?.signature || '');
    const message = await redis.get(`exwn:${req.uid}:${chain}:${address}`); if (!message) return reply.code(400).send({ error: 'nonce_expired' });
    let ok = false;
    try {
      if (chain === 'evm') ok = ethers.verifyMessage(message, sig).toLowerCase() === address.toLowerCase();
      else if (chain === 'solana') ok = nacl.sign.detached.verify(new TextEncoder().encode(message), bs58.decode(sig), bs58.decode(address));
    } catch {}
    if (!ok) return reply.code(422).send({ error: 'bad_signature' });
    await redis.del(`exwn:${req.uid}:${chain}:${address}`);
    const addr = chain === 'evm' ? address.toLowerCase() : address; const h = uidHash(chain, addr);
    const lock = await q1('select user_id from exchange_uid_lock where venue=$1 and venue_uid_hash=$2', [chain, h]);
    if (lock && lock.user_id !== req.uid) return reply.code(409).send({ error: 'uid_already_linked' });
    if (await q1('select 1 x from exchange_accounts where venue=$1 and venue_uid_hash=$2', [chain, h])) return reply.code(409).send({ error: 'already_connected' });
    const a = await q1(`insert into exchange_accounts(user_id,venue,kind,address,key_hint,venue_uid_hash,uid_source,perms,status,next_sync_at) values($1,$2,'wallet',$3,$4,$5,'signature',$6,'indexer_pending',now()) returning *`,
      [req.uid, chain, addr, addr.slice(0, 6) + '…' + addr.slice(-4), h, JSON.stringify({ read: true, trade: false, withdraw: false, withdrawVerified: true })]);
    await q('insert into exchange_uid_lock(venue,venue_uid_hash,user_id) values($1,$2,$3) on conflict do nothing', [chain, h, req.uid]);
    return { ok: true, id: a.id };
  });
}
