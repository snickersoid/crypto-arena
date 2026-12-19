'use client';
// Клиент Exchange Hub: живой arena-api (/exchange/*), в демо-режиме без API — локальная мок-биржа.
import { get, set } from './store';
import { detect } from './api';
const to = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
export const VENUES_FALLBACK = [['binance', 'Binance', '#f0b90b', false], ['okx', 'OKX', '#e9edff', true], ['bybit', 'Bybit', '#ffb23d', false], ['bitget', 'Bitget', '#00d4c8', true], ['mexc', 'MEXC', '#2b7fff', false], ['gate', 'Gate', '#2354e6', false], ['kucoin', 'KuCoin', '#23af91', true]];
export const EXERR = { perm_trade: 'This key can trade. Create a read-only key (no trade rights) and try again.', perm_withdraw: 'This key can withdraw funds. Create a read-only key (no withdraw rights) and try again.', perm_unknown: 'We could not confirm the key is read-only, so it was rejected.', key_invalid: 'The exchange rejected this key. Check key, secret and passphrase.', venue_unreachable: 'The exchange is unreachable right now, try again later.', uid_already_linked: 'This exchange account is already linked to another Arena user.', already_connected: 'This account is already connected.', too_many_accounts: 'Connection limit reached.', confirm_required: 'Please confirm the key has no trade/withdraw rights.', passphrase_required: 'This exchange needs the API passphrase.', bad_credentials: 'Key or secret looks invalid.', vault_unavailable: 'Key vault is unavailable, try later.', bad_signature: 'Signature does not match this wallet.', nonce_expired: 'Signature request expired, try again.', bad_address: 'Wrong wallet address.' };
const isLive = () => get().mode === 'live' && get().token && get().token !== 'demo';
async function call(path, method = 'GET', body) {
  const s = get(); const h = { 'content-type': 'application/json', authorization: 'Bearer ' + s.token };
  let r; try { r = await fetch(s.apiBase + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: to(45000) }); } catch (e) { throw Object.assign(new Error('network'), { code: 'network' }); }
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) throw Object.assign(new Error(j.message || j.error || 'http_' + r.status), { code: j.error || 'http_' + r.status });
  return j;
}
// ---- мок (без API)
const rnd = (a, b) => a + Math.random() * (b - a);
const mockDemo = () => { const now = Date.now(); const series = []; let v = 10000; for (let i = 30; i >= 0; i--) { v *= 1 + (Math.random() - 0.44) * 0.012; series.push({ t: new Date(now - i * 864e5).toISOString(), v: +v.toFixed(2) }); } return { id: 1, venue: 'demo', name: 'Arena Demo Exchange', kind: 'cex', demo: true, enabled: true, status: 'ok', perms: { read: true, trade: false, withdraw: false, withdrawVerified: true }, lastSyncAt: new Date(now - 90e3).toISOString(), label: 'Mock exchange (demo history)', stats: { volume30d: Math.round(rnd(12000, 18000)), trades30d: Math.round(rnd(60, 90)), pnl30d: +rnd(60, 340).toFixed(2), balanceUsd: +v.toFixed(2) }, _series: series }; };
const macc = () => { const e = get().exch; return Array.isArray(e?.accounts) ? e.accounts : []; };
const msave = a => set({ exch: { accounts: a } });
function mockSummary() { const a = macc().filter(x => x.enabled); const vol = a.reduce((s, x) => s + x.stats.volume30d, 0), pnl = a.reduce((s, x) => s + x.stats.pnl30d, 0), base = a.reduce((s, x) => s + (x._series?.[0]?.v || 0), 0); return { trades: a.reduce((s, x) => s + x.stats.trades30d, 0), volumeUsd: vol, pnlUsd: pnl, winRate: a.length ? 54.2 : 0, baselineUsd: base, returnPct: base ? +(pnl / base * 100).toFixed(2) : 0, accounts: a.length, window: '30d', series: a[0] ? a[0]._series : [] }; }
// ---- API
export async function exVenues() { await detect(); if (isLive()) { try { return await call('/exchange/venues'); } catch (e) {} } return { items: VENUES_FALLBACK.map(v => ({ id: v[0], name: v[1], color: v[2], passphrase: v[3], steps: [], withdrawCheck: 'auto' })), wallets: [{ id: 'evm', name: 'EVM wallet' }, { id: 'solana', name: 'Solana wallet' }], mock: true }; }
export async function exAccounts() { await detect(); if (isLive()) return call('/exchange/accounts'); return { items: macc(), mock: true }; }
export async function exSummary() { await detect(); if (isLive()) return call('/exchange/summary'); return mockSummary(); }
export async function exTrades(id) { await detect(); if (isLive()) return call(`/exchange/${id}/trades?limit=8`); const t = []; for (let i = 0; i < 8; i++) t.push({ id: 'm' + i, symbol: ['BTC/USDT', 'ETH/USDT', 'SOL/USDT'][i % 3], side: i % 3 ? 'buy' : 'sell', costUsd: +rnd(300, 2600).toFixed(2), pnlUsd: i % 3 ? null : +rnd(-30, 80).toFixed(2), ts: new Date(Date.now() - i * 3.4e6).toISOString() }); return { items: t }; }
export async function exConnect(b) {
  await detect();
  if (isLive()) return call('/exchange/connect', 'POST', b);
  if (b.venue === 'demo') { if (macc().some(x => x.venue === 'demo')) throw Object.assign(new Error('already_connected'), { code: 'already_connected' }); msave([...macc(), mockDemo()]); return { ok: true }; }
  throw Object.assign(new Error('Connecting real exchanges needs the live backend: sign in on the live app (this is the offline demo).'), { code: 'offline' });
}
export async function exRemove(id) { await detect(); if (isLive()) return call('/exchange/' + id, 'DELETE'); msave(macc().filter(x => x.id !== id)); return { ok: true }; }
export async function exToggle(id, enabled) { await detect(); if (isLive()) return call('/exchange/' + id, 'PATCH', { enabled }); msave(macc().map(x => x.id === id ? { ...x, enabled } : x)); return { ok: true }; }
export async function exSync(id) { await detect(); if (isLive()) return call(`/exchange/${id}/sync`, 'POST', {}); msave(macc().map(x => x.id === id ? { ...x, lastSyncAt: new Date().toISOString() } : x)); return { ok: true }; }
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bs) { let n = 0n; for (const b of bs) n = n * 256n + BigInt(b); let o = ''; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } for (const b of bs) { if (b === 0) o = '1' + o; else break; } return o; }
export async function exWallet(chain) {
  await detect();
  if (!isLive()) throw Object.assign(new Error('Wallet linking needs the live backend.'), { code: 'offline' });
  let address, sign;
  if (chain === 'evm') {
    const eth = window.ethereum; if (!eth) throw new Error('No EVM wallet found (MetaMask etc.)');
    address = (await eth.request({ method: 'eth_requestAccounts' }))[0];
    sign = async m => eth.request({ method: 'personal_sign', params: ['0x' + [...new TextEncoder().encode(m)].map(b => b.toString(16).padStart(2, '0')).join(''), address] });
  } else {
    const sol = window.solana || (window.phantom && window.phantom.solana); if (!sol) throw new Error('No Solana wallet found (Phantom / Solflare)');
    address = (await sol.connect()).publicKey.toString();
    sign = async m => b58((await sol.signMessage(new TextEncoder().encode(m), 'utf8')).signature);
  }
  const { message } = await call('/exchange/wallet/nonce', 'POST', { chain, address });
  return call('/exchange/wallet', 'POST', { chain, address, signature: await sign(message) });
}
