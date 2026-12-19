// collector-market: живые цены Binance/Bybit/OKX (публичные WS + REST-фолбэк), оракул = медиана.
import { log } from './db.ts';

export const ASSETS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'TON', 'AVAX', 'LINK', 'ADA'];
type V = { p: number; t: number };
const venues: Record<string, Map<string, V>> = { binance: new Map(), bybit: new Map(), okx: new Map() };
const open24: Map<string, number> = new Map();           // Binance miniTicker open (24h)
export const lastMsg: Record<string, number> = { binance: 0, bybit: 0, okx: 0 };
const series: Map<string, [number, number][]> = new Map(); // ~5 минут по 2 c, для мини-графиков раунда
const FRESH = 15000;

function put(v: string, a: string, p: number) {
  if (!(p > 0)) return;
  venues[v].set(a, { p, t: Date.now() }); lastMsg[v] = Date.now();
}
export function oracle(asset: string): { price: number; venues: Record<string, number> } | null {
  const now = Date.now(); const vs: Record<string, number> = {};
  for (const k of Object.keys(venues)) { const x = venues[k].get(asset); if (x && now - x.t < FRESH) vs[k] = x.p; }
  const arr = Object.values(vs).sort((a, b) => a - b);
  if (!arr.length) return null;
  const m = arr.length % 2 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2;
  return { price: m, venues: vs };
}
export const price = (a: string) => oracle(a)?.price ?? null;
export const change24 = (a: string) => { const o = open24.get(a), p = price(a); return o && p ? (p / o - 1) * 100 : null; };
export function snapshot() {
  const out: Record<string, { p: number; ch: number | null }> = {};
  for (const a of ASSETS) { const p = price(a); if (p) out[a] = { p, ch: change24(a) !== null ? +change24(a)!.toFixed(2) : null }; }
  return out;
}
export const getSeries = (a: string) => series.get(a) || [];
export function feedAges() { const n = Date.now(); return { binance: n - lastMsg.binance, bybit: n - lastMsg.bybit, okx: n - lastMsg.okx }; }

function wsClient(name: string, url: string, onOpen: (w: WebSocket) => void, onMsg: (d: any) => void, ping?: () => any, pingMs = 20000) {
  let w: WebSocket | null = null, timer: any = null;
  const start = () => {
    try {
      w = new WebSocket(url);
      w.onopen = () => { try { onOpen(w!); } catch {} if (ping) { clearInterval(timer); timer = setInterval(() => { try { w!.send(ping()); } catch {} }, pingMs); } };
      w.onmessage = (e: any) => { try { const s = typeof e.data === 'string' ? e.data : String(e.data); if (s === 'pong') return; onMsg(JSON.parse(s)); } catch {} };
      const re = () => { clearInterval(timer); setTimeout(start, 3000); };
      w.onclose = re; w.onerror = () => { try { w!.close(); } catch {} };
    } catch { setTimeout(start, 5000); }
  };
  start();
}

async function jget(u: string) { const r = await fetch(u, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'arena-api/0.1' } }); if (!r.ok) throw new Error(String(r.status)); return r.json(); }

async function restPoll() {
  // фолбэк, если WS молчит > 8 c; только REST, без ключей
  const now = Date.now();
  try {
    if (now - lastMsg.binance > 8000) {
      const j: any[] = await jget(`https://api.binance.com/api/v3/ticker/price?symbols=${encodeURIComponent(JSON.stringify(ASSETS.map((a) => a + 'USDT')))}`);
      for (const x of j) put('binance', x.symbol.slice(0, -4), +x.price);
    }
  } catch {}
  try {
    if (now - lastMsg.bybit > 8000) for (const a of ASSETS) { const j: any = await jget(`https://api.bybit.com/v5/market/tickers?category=spot&symbol=${a}USDT`); put('bybit', a, +j.result.list[0].lastPrice); }
  } catch {}
  try {
    if (now - lastMsg.okx > 8000) for (const a of ASSETS) { const j: any = await jget(`https://www.okx.com/api/v5/market/ticker?instId=${a}-USDT`); put('okx', a, +j.data[0].last); }
  } catch {}
}

export function startMarket() {
  wsClient('binance', `wss://stream.binance.com:9443/stream?streams=${ASSETS.map((a) => a.toLowerCase() + 'usdt@miniTicker').join('/')}`, () => {},
    (m) => { const d = m.data; if (d?.s) { const a = d.s.slice(0, -4); put('binance', a, +d.c); if (+d.o > 0) open24.set(a, +d.o); } });
  wsClient('bybit', 'wss://stream.bybit.com/v5/public/spot',
    (w) => w.send(JSON.stringify({ op: 'subscribe', args: ASSETS.map((a) => `tickers.${a}USDT`) })),
    (m) => { if (m.topic?.startsWith('tickers.') && m.data) put('bybit', m.topic.slice(8, -4), +m.data.lastPrice); }, () => JSON.stringify({ op: 'ping' }));
  wsClient('okx', 'wss://ws.okx.com:8443/ws/v5/public',
    (w) => w.send(JSON.stringify({ op: 'subscribe', args: ASSETS.map((a) => ({ channel: 'tickers', instId: `${a}-USDT` })) })),
    (m) => { if (m.arg?.channel === 'tickers' && m.data?.[0]) put('okx', m.arg.instId.split('-')[0], +m.data[0].last); }, () => 'ping', 25000);
  setInterval(restPoll, 5000);
  setInterval(() => {
    const t = Date.now();
    for (const a of ASSETS) { const p = price(a); if (!p) continue; let s = series.get(a); if (!s) series.set(a, (s = [])); s.push([t, p]); if (s.length > 150) s.shift(); }
  }, 2000);
  log('[market] collector started');
}
