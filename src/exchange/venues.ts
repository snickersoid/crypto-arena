// Коннекторы бирж (CCXT, ТОЛЬКО чтение). Нигде нет вызовов создания ордеров/вывода.
// Единственный «пишущий» метод — проба cancelOrder с несуществующим id для площадок без эндпоинта прав (MEXC/Gate/KuCoin): отмена ордера '0' ничего не меняет.
export const VENUES: Record<string, { name: string; color: string; pass: boolean; cls: string; steps: string[] }> = {
  binance: { name: 'Binance', color: '#f0b90b', pass: false, cls: 'binance', steps: ['Account > API Management > Create API > System generated', 'Leave ONLY "Enable Reading" ticked. Untick Spot & Margin Trading, Futures, Withdrawals, Transfers', 'Copy API key and Secret'] },
  okx: { name: 'OKX', color: '#e9edff', pass: true, cls: 'okx', steps: ['Profile > API > Create V5 API key', 'Permission: Read only. Set a passphrase', 'Copy API key, Secret and Passphrase'] },
  bybit: { name: 'Bybit', color: '#ffb23d', pass: false, cls: 'bybit', steps: ['Profile > API > Create New Key > System-generated', 'Permissions: Read-Only', 'Copy API key and Secret'] },
  bitget: { name: 'Bitget', color: '#00d4c8', pass: true, cls: 'bitget', steps: ['Profile > API Keys > Create API key', 'Permissions: Read only. Set a passphrase', 'Copy API key, Secret and Passphrase'] },
  mexc: { name: 'MEXC', color: '#2b7fff', pass: false, cls: 'mexc', steps: ['Profile > API Management > Create', 'Tick ONLY "Account: Read" (no Trade, no Withdraw)', 'Copy Access key and Secret key'] },
  gate: { name: 'Gate', color: '#2354e6', pass: false, cls: 'gate', steps: ['Profile > API Management > Create API Key', 'Mode: Read-only, no Withdrawal', 'Copy API key and Secret'] },
  kucoin: { name: 'KuCoin', color: '#23af91', pass: true, cls: 'kucoin', steps: ['Profile > API Management > Create API', 'Permission: General only (no Trade, no Transfer, no Withdraw)', 'Copy API key, Secret and Passphrase'] },
};
export const STABLES = new Set(['USDT', 'USDC', 'FDUSD', 'USD', 'BUSD', 'DAI', 'TUSD', 'USDE']);
export type Creds = { key: string; secret: string; password?: string };
export class ExErr extends Error { code: string; constructor(code: string, msg?: string) { super(msg || code); this.code = code; } }

let ccxtMod: any;
export async function ccxt() { if (!ccxtMod) { const m: any = await import('ccxt'); ccxtMod = m.default && m.default.binance ? m.default : m; } return ccxtMod; }
export async function makeEx(venue: string, c: Creds) {
  const v = VENUES[venue]; if (!v) throw new ExErr('unknown_venue');
  const X = await ccxt();
  return new X[v.cls]({ apiKey: c.key, secret: c.secret, password: c.password, enableRateLimit: true, timeout: 20000, options: { defaultType: 'spot' } });
}
export function clean(e: any, c?: Creds): string {
  let m = String(e?.message || e || 'error'); for (const s of [c?.key, c?.secret, c?.password]) if (s && s.length > 3) m = m.split(s).join('***');
  return m.replace(/[\r\n]+/g, ' ').slice(0, 220);
}
export const isAuthErr = (e: any) => /AuthenticationError|PermissionDenied|AccountSuspended/.test(e?.constructor?.name || '') || /invalid.?(api|key|sign)|permission|forbidden|unauthori[sz]ed|not allowed|access.?denied|read.?only|apikey|api-key|-2015|-2014|10003|10004|10005|50111|50113|40006|40012|40014|40017|40018/i.test(String(e?.message || ''));

const kids = (o: any) => (o && typeof o === 'object' ? Object.entries(o) : []);
// возвращает {uid, perms, uidSource, withdrawVerified}; бросает ExErr('perm_trade'|'perm_withdraw'|'perm_unknown'|'key_invalid'|'venue_unreachable')
export async function verifyKey(venue: string, c: Creds) {
  const ex = await makeEx(venue, c);
  try {
    if (venue === 'binance') {
      const r = await ex.sapiGetAccountApiRestrictions();
      if (r.enableWithdrawals) throw new ExErr('perm_withdraw', 'Key has WITHDRAW permission');
      const bad = ['enableSpotAndMarginTrading', 'enableMargin', 'enableFutures', 'enableInternalTransfer', 'permitsUniversalTransfer', 'enableVanillaOptions', 'enablePortfolioMarginTrading', 'enableFixApiTrade'].filter((k) => r[k]);
      if (bad.length) throw new ExErr('perm_trade', 'Key has trade/transfer permissions: ' + bad.join(', '));
      if (!r.enableReading) throw new ExErr('key_invalid', 'Reading is not enabled');
      const a = await ex.privateGetAccount();
      return { uid: String(a.uid || ''), uidSource: a.uid ? 'api' : 'apikey', perms: { read: true, trade: false, withdraw: false }, withdrawVerified: true };
    }
    if (venue === 'okx') {
      const r = (await ex.privateGetAccountConfig()).data?.[0] || {};
      const perm = String(r.perm || '').split(',').map((s: string) => s.trim()).filter(Boolean);
      if (perm.includes('withdraw')) throw new ExErr('perm_withdraw', 'Key has WITHDRAW permission');
      if (perm.some((p: string) => p !== 'read_only')) throw new ExErr('perm_trade', 'Key has trade permission');
      if (!perm.includes('read_only')) throw new ExErr('perm_unknown', 'Cannot confirm read-only');
      return { uid: String(r.uid || ''), uidSource: 'api', perms: { read: true, trade: false, withdraw: false }, withdrawVerified: true };
    }
    if (venue === 'bybit') {
      const r = (await ex.privateGetV5UserQueryApi()).result || {};
      const flat = JSON.stringify(r.permissions || {});
      if (/withdraw/i.test(flat)) throw new ExErr('perm_withdraw', 'Key has WITHDRAW permission');
      if (Number(r.readOnly) !== 1) throw new ExErr('perm_trade', 'Key is not read-only');
      const hasWrite = kids(r.permissions).some(([k, v]: any) => k !== 'ReadOnly' && Array.isArray(v) && v.length);
      if (hasWrite) throw new ExErr('perm_trade', 'Key has write permissions');
      return { uid: String(r.userID || r.parentUid || ''), uidSource: 'api', perms: { read: true, trade: false, withdraw: false }, withdrawVerified: true };
    }
    if (venue === 'bitget') {
      const r = (await ex.privateSpotGetV2SpotAccountInfo()).data || {};
      const auth: string[] = (r.authorities || []).map((s: string) => String(s).toLowerCase());
      if (auth.some((s) => /withdraw|transfer/.test(s))) throw new ExErr('perm_withdraw', 'Key has withdraw/transfer permission');
      if (auth.some((s) => /trade|order|margin|copy/.test(s))) throw new ExErr('perm_trade', 'Key has trade permission');
      if (!auth.length || !auth.every((s) => /read|query|view/.test(s))) throw new ExErr('perm_unknown', 'Cannot confirm read-only: ' + auth.join(','));
      return { uid: String(r.userId || ''), uidSource: 'api', perms: { read: true, trade: false, withdraw: false }, withdrawVerified: true };
    }
    // MEXC / Gate / KuCoin: нет эндпоинта прав -> безопасная проба записи (cancelOrder несуществующего ордера) + чтение баланса.
    // Вывод автоматически не проверить (withdrawVerified=false): на экране честная пометка, пользователь подтверждает.
    await ex.fetchBalance();
    let probe: 'denied' | 'allowed' | 'unclear' = 'unclear';
    try { await ex.cancelOrder('0', 'BTC/USDT'); probe = 'allowed'; } catch (e: any) {
      if (/OrderNotFound|InvalidOrder/.test(e?.constructor?.name || '') || /not.?found|not.?exist|unknown order|no such order|ORDER_NOT_FOUND|invalid order/i.test(String(e?.message))) probe = 'allowed';
      else if (isAuthErr(e)) probe = 'denied';
    }
    if (probe !== 'denied') throw new ExErr(probe === 'allowed' ? 'perm_trade' : 'perm_unknown', probe === 'allowed' ? 'Key appears to have trade permission' : 'Cannot confirm read-only on this venue');
    let uid = '';
    try { if (venue === 'gate') { const d = await ex.privateAccountGetDetail(); uid = String(d.user_id || ''); } else if (venue === 'kucoin') { const d = await ex.privateGetUserInfo(); uid = String(d?.data?.uid || d?.data?.userId || ''); } } catch {}
    return { uid: uid || c.key, uidSource: uid ? 'api' : 'apikey', perms: { read: true, trade: false, withdraw: null as any }, withdrawVerified: false };
  } catch (e: any) {
    if (e instanceof ExErr) throw e;
    if (isAuthErr(e) || /AuthenticationError|ExchangeError|BadRequest|PermissionDenied/.test(e?.constructor?.name || '')) throw new ExErr('key_invalid', clean(e, c));
    throw new ExErr('venue_unreachable', clean(e, c));
  }
}

// ---- синхронизация: только fetchBalance / fetchMyTrades / fetchTickers
export async function pullBalance(ex: any) {
  const b = await ex.fetchBalance(); const tot: Record<string, number> = {};
  for (const [k, v] of Object.entries(b.total || {})) if (Number(v) > 0) tot[k] = Number(v);
  const need = Object.keys(tot).filter((k) => !STABLES.has(k)); let tick: any = {};
  const syms = need.map((k) => `${k}/USDT`).filter((s) => ex.markets?.[s]);
  if (syms.length) { try { tick = await ex.fetchTickers(syms); } catch { for (const s of syms.slice(0, 15)) { try { tick[s] = await ex.fetchTicker(s); } catch {} } } }
  let total = 0; const detail: any[] = [];
  for (const [k, v] of Object.entries(tot)) { const px = STABLES.has(k) ? 1 : Number(tick[`${k}/USDT`]?.last || 0); const usd = v * px; total += usd; if (usd >= 1) detail.push({ a: k, n: +v.toPrecision(8), usd: +usd.toFixed(2) }); }
  detail.sort((a, b) => b.usd - a.usd);
  return { total: +total.toFixed(2), detail: detail.slice(0, 12), held: Object.keys(tot) };
}
const NOSYM = new Set(['okx', 'bybit', 'bitget', 'gate', 'kucoin']);
export async function pullTrades(ex: any, venue: string, since: number, symbols: string[]) {
  const out: any[] = []; const seen = new Set<string>();
  const run = async (sym?: string) => {
    let s = since;
    for (let p = 0; p < 6; p++) {
      const r: any[] = await ex.fetchMyTrades(sym, s, 200); if (!r.length) break;
      let mx = s; for (const t of r) { const k = sym + '|' + t.id; if (!seen.has(k)) { seen.add(k); out.push(t); } mx = Math.max(mx, t.timestamp || 0); }
      if (r.length < 200 || mx <= s) break; s = mx + 1;
    }
  };
  let done = false;
  if (NOSYM.has(venue)) { try { await run(undefined); done = true; } catch (e: any) { if (!/ArgumentsRequired|symbol/i.test(String(e?.constructor?.name) + String(e?.message))) throw e; } }
  if (!done) for (const s of symbols.slice(0, 40)) { try { await run(s); } catch (e: any) { if (isAuthErr(e)) throw e; } }
  const rate: Record<string, number> = {}; for (const q of STABLES) rate[q] = 1;
  const res: any[] = [];
  for (const t of out) {
    if (!t.symbol || !t.timestamp) continue;
    const [base, quote] = t.symbol.split('/'); const qq = (quote || '').split(':')[0];
    let r = rate[qq]; if (r === undefined) { try { r = Number((await ex.fetchTicker(`${qq}/USDT`)).last) || 0; } catch { r = 0; } rate[qq] = r; }
    const cost = Number(t.cost ?? t.price * t.amount) * r;
    let fee = 0; if (t.fee?.cost) { const fc = t.fee.currency; fee = fc === qq || STABLES.has(fc) ? Number(t.fee.cost) * (rate[fc] ?? r) : fc === base ? Number(t.fee.cost) * Number(t.price) * r : 0; }
    res.push({ id: `${t.id}`, symbol: t.symbol, side: t.side === 'sell' ? 'sell' : 'buy', price: Number(t.price), amount: Number(t.amount), cost_usd: +cost.toFixed(6), fee_usd: +fee.toFixed(6), ts: t.timestamp });
  }
  return res;
}
