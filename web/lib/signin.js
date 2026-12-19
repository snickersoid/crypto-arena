'use client';
// Все способы входа: Telegram (deep-link), Google, EVM (injected + WalletConnect v2), Solana, TON Connect, TRON.
import { get } from './store';
import { detect } from './api';

const api = async (path, body, method = 'POST') => {
  await detect(); const b = get().apiBase;
  if (!b) throw new Error('API unavailable. Please try again in a minute.');
  const tok = get().token && get().token !== 'demo' ? get().token : null;
  const r = await fetch(b + path, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined, cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
};
export { api };
let cfgP = null;
export const authConfig = () => (cfgP = cfgP || api('/auth/config', null, 'GET').catch(() => { cfgP = null; return {}; }));
const refCode = () => { try { return new URLSearchParams(location.search).get('ref') || undefined; } catch (e) { return undefined; } };

// ---- Telegram deep-link ----
export const tgStart = () => api('/auth/telegram/start', { ref: refCode() });
export const tgStatus = nonce => api('/auth/telegram/status?nonce=' + nonce, null, 'GET');

// ---- Google (Google Identity Services) ----
export function loadGis() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.id) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = res; s.onerror = () => rej(new Error('Google script blocked')); document.head.appendChild(s);
  });
}
export const googleLogin = credential => api('/auth/google', { credential, ref: refCode() });

// ---- EVM ----
const hex = s => '0x' + Array.from(new TextEncoder().encode(s)).map(b => b.toString(16).padStart(2, '0')).join('');
const evmFinish = async (request, addr) => {
  const n = await api('/auth/wallet/nonce', { chain: 'evm', address: addr });
  const sig = await request({ method: 'personal_sign', params: [hex(n.message), addr] });
  return api('/auth/wallet/verify', { nonce: n.nonce, signature: sig, ref: refCode() });
};
export async function evmInjected() {
  const eth = window.ethereum; if (!eth) throw new Error('No EVM wallet found in this browser. Install MetaMask / open in your wallet app browser, or use WalletConnect.');
  const [addr] = await eth.request({ method: 'eth_requestAccounts' });
  return evmFinish(a => eth.request(a), addr);
}
export async function evmWalletConnect() {
  const cfg = await authConfig();
  if (!cfg.wcProjectId) throw new Error('WalletConnect is being set up (project ID pending). Use an injected wallet, Solana, TON or email for now.');
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider');
  const p = await EthereumProvider.init({
    projectId: cfg.wcProjectId, showQrModal: true, chains: [1],
    optionalChains: [56, 137, 8453, 42161, 10, 43114, 250, 324, 59144, 100, 42220, 1101, 534352, 81457, 7777777, 5000, 1329],
    metadata: { name: 'Crypto Arena', description: 'Predictions, quests and tournaments', url: location.origin, icons: [location.origin + '/icon-192.png'] },
  });
  try { await p.disconnect(); } catch (e) {}
  await p.connect();
  const addr = p.accounts[0]; if (!addr) throw new Error('No account selected');
  try { return await evmFinish(a => p.request(a), addr); } finally { try { await p.disconnect(); } catch (e) {} }
}

// ---- Solana ----
export async function solana(which) {
  const p = which === 'solflare' ? window.solflare : (window.phantom?.solana || window.solana);
  if (!p) throw new Error(which === 'solflare' ? 'Solflare not detected. Install Solflare or use Phantom.' : 'Phantom not detected. Install Phantom (or open this page in its in-app browser).');
  await p.connect(); const addr = p.publicKey.toString();
  const n = await api('/auth/wallet/nonce', { chain: 'solana', address: addr });
  const r = await p.signMessage(new TextEncoder().encode(n.message), 'utf8');
  const sig = r.signature || r;
  return api('/auth/wallet/verify', { nonce: n.nonce, signature: btoa(String.fromCharCode(...sig)), ref: refCode() });
}

// ---- TON Connect (ton_proof) ----
let tonUi = null;
export async function ton() {
  const { TonConnectUI } = await import('@tonconnect/ui');
  if (!tonUi) tonUi = new TonConnectUI({ manifestUrl: location.origin + '/tonconnect-manifest.json' });
  if (tonUi.connected) { try { await tonUi.disconnect(); } catch (e) {} }
  const { payload } = await api('/auth/ton/payload', {});
  tonUi.setConnectRequestParameters({ state: 'ready', value: { tonProof: payload } });
  const w = await new Promise((res, rej) => {
    const unsub = tonUi.onStatusChange(wal => { if (wal?.connectItems?.tonProof?.proof) { unsub(); res(wal); } else if (wal) { unsub(); rej(new Error('Wallet did not return a TON proof. Try another wallet.')); } });
    const un2 = tonUi.onModalStateChange(s => { if (s.status === 'closed' && s.closeReason === 'action-cancelled') { un2(); unsub(); rej(new Error('Cancelled')); } });
    tonUi.openModal();
  });
  const pr = w.connectItems.tonProof.proof;
  const d = await api('/auth/ton/verify', { account: w.account, proof: pr, ref: refCode() });
  try { await tonUi.disconnect(); } catch (e) {}
  return d;
}

// ---- TRON (TronLink) ----
export async function tron() {
  const tl = window.tronLink; if (!tl) throw new Error('TronLink not detected. Install TronLink (or open this page in its in-app browser).');
  const r = await tl.request({ method: 'tron_requestAccounts' });
  if (r && r.code && r.code !== 200) throw new Error('TronLink: connection rejected');
  const tw = window.tronWeb; const addr = tw?.defaultAddress?.base58; if (!addr) throw new Error('TronLink: unlock your wallet and try again');
  const n = await api('/auth/tron/nonce', { address: addr });
  const sig = await tw.trx.signMessageV2(n.message);
  return api('/auth/tron/verify', { nonce: n.nonce, signature: sig, ref: refCode() });
}
