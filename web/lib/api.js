'use client';
// Слой данных: живой arena-api; если недоступен (или выбран demo) — браузерный мок в тех же формах.
import { get, set } from './store';
import { M, M2, M3, startMock, onMockPrices, feedSeries, mockPrices } from './mock';
const BASES = [process.env.NEXT_PUBLIC_API_URL || 'https://api.arena.babayoga.pro', 'https://babayoga.pro/arena-api'];
const to = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
let detecting = null, ws = null, wsTimer = null, poll = null;

function pushPrices(data) {
  const prices = {}; Object.entries(data).forEach(([a, v]) => { prices[a] = { p: v.p, ch: v.ch }; feedSeries(a, Date.now(), v.p); });
  set(s => ({ prices, tick: s.tick + 1 }));
}
function connectWS(base) {
  try {
    ws = new WebSocket(base.replace(/^http/, 'ws') + '/ws');
    ws.onopen = () => { clearInterval(poll); poll = null; ws.send(JSON.stringify({ op: 'sub', ch: ['prices'] })); };
    ws.onmessage = ev => { try { const m = JSON.parse(ev.data); if (m.ch === 'prices' && m.data) pushPrices(m.data); } catch (e) {} };
    ws.onclose = () => { startPoll(); clearTimeout(wsTimer); wsTimer = setTimeout(() => get().mode === 'live' && connectWS(base), 5000); };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
  } catch (e) { startPoll(); }
}
function startPoll() {
  if (poll) return;
  poll = setInterval(async () => { try { const r = await fetch(get().apiBase + '/prices', { signal: to(4000) }); pushPrices((await r.json()).data); } catch (e) {} }, 2500);
}
function goMock() {
  set({ mode: 'mock', apiBase: null });
  if (!get().me || !get().me.handle) set({ me: baseMe() });
  startMock(); onMockPrices(d => pushPrices(d)); pushPrices(mockPrices());
}
const baseMe = () => ({ id: 0, handle: 'demo', role: 'user', xp: 120, level: 2, levelXp: 50, nextLevelXp: 200, xpToNext: 80, balanceCrown: 1000, referralCode: 'DEMO-0000', country: null, streak: 0 });
export function enterDemo() { set({ forceMock: true, token: 'demo', me: baseMe(), mockPreds: [], mockLedger: [] }); goMock(); }
export function detect() {
  if (detecting) return detecting;
  detecting = (async () => {
    let force = null; try { force = new URLSearchParams(location.search).get('api'); } catch (e) {}
    if (force === 'mock' || get().forceMock) { goMock(); return; }
    for (const b of (force ? [force] : BASES)) {
      try {
        const r = await fetch(b + '/health', { signal: to(4000), cache: 'no-store' });
        if (r.ok && (await r.json()).ok) { set({ mode: 'live', apiBase: b }); connectWS(b); startPoll(); return; }
      } catch (e) {}
    }
    goMock();
  })();
  return detecting;
}
export function logout() { set({ token: null, me: null, forceMock: false, mockPreds: null, mockLedger: null, wallet: { winnings: 0, referral: 0, refAvail: 0, refHeld: 0 } }); }
async function req(path, { method = 'GET', body } = {}) {
  const s = get(); const h = { 'content-type': 'application/json' }; if (s.token && s.token !== 'demo') h.authorization = 'Bearer ' + s.token;
  let r; try { r = await fetch(s.apiBase + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: to(9000) }); } catch (e) { throw Object.assign(new Error('network'), { net: true }); }
  if (r.status === 401 && s.token) { logout(); }
  if (!r.ok) { let m = 'http_' + r.status; try { m = (await r.json()).error || m; } catch (e) {} throw Object.assign(new Error(m), { status: r.status, net: r.status >= 502 }); }
  return r.json();
}
const live = () => get().mode === 'live';
async function rd(path, mock) { await detect(); if (live()) { try { return await req(path); } catch (e) { if (!e.net) throw e; } } return mock(); }
async function wr(path, body, mock, method = 'POST') { await detect(); if (live()) return req(path, { method, body }); return mock(); }
const qs = o => { const p = new URLSearchParams(); Object.entries(o || {}).forEach(([k, v]) => v !== undefined && v !== '' && v !== null && p.set(k, v)); const s = p.toString(); return s ? '?' + s : ''; };
export const ERR = { insufficient_balance: 'Not enough @CUR@ balance', round_closed: 'Entry is closed for this round', already_joined: 'You already joined this round', stake_10_1000: 'Stake must be 10–1000 @TICK@', target_out_of_range: 'Target price is out of allowed range', already_submitted: 'Already submitted', already_claimed: 'Already claimed today', condition_not_met: 'Condition not met yet', too_many_requests: 'Too many requests, slow down', network: 'Network error' };
export const errMsg = e => ERR[e.message] || e.message || 'Error';
// ---- auth
export const authEmailStart = email => wr('/auth/email/start', { email }, async () => ({ ok: true }));
export const authEmailVerify = (email, code, ref) => wr('/auth/email/verify', { email, code, ref }, async () => { throw new Error('API unavailable'); });
export const authTelegram = p => wr('/auth/telegram', p, async () => { throw new Error('API unavailable'); });
export const walletNonce = (chain, address) => wr('/auth/wallet/nonce', { chain, address }, async () => { throw new Error('API unavailable'); });
export const walletVerify = (nonce, signature) => wr('/auth/wallet/verify', { nonce, signature }, async () => { throw new Error('API unavailable'); });
export async function refreshMe() { if (!get().token) return; try { const me = await rd('/me', async () => get().me); if (me) set({ me }); } catch (e) {} }
export async function refreshWallet() {
  try {
    const [my, rf] = await Promise.all([getMy(100), getReferral().catch(() => null)]);
    const win = (my.items || []).filter(x => x.status === 'won').reduce((s, x) => s + Number(x.payout || 0), 0);
    set({ wallet: { winnings: win, referral: rf ? Number(rf.earnedCrown || 0) + Number(rf.heldCrown || 0) : 0, refAvail: rf ? Number(rf.earnedCrown || 0) : 0, refHeld: rf ? Number(rf.heldCrown || 0) : 0 } });
  } catch (e) {}
}
// ---- data (формы = arena-api)
export const getPrices = () => rd('/prices', () => M.prices());
export const getRounds = f => rd('/predict/rounds' + qs(f), () => M.rounds(f));
export const getLeagues = f => rd('/leagues' + qs(f), () => M.leagues(f));
export const getRound = id => rd('/predict/round/' + id, () => M.round(id));
export const getMy = (limit = 30) => rd('/predict/my?limit=' + limit, () => M.my(limit));
export const joinPredict = b => wr('/predict/join', b, () => M.join(b)).then(r => { refreshMe(); return r; });
export const joinLeague = b => wr('/leagues/join', b, () => M.join(b)).then(r => { refreshMe(); return r; });
export const getTokens = (list, q) => rd('/discover/tokens' + qs({ list, q }), () => M3.tokens(list));
export const getToken = id => rd('/discover/token/' + id, () => M3.token(id));
export const getCampaigns = f => rd('/campaigns' + qs(f), () => M2.campaigns());
export const getCampaign = id => rd('/campaign/' + id, () => M2.campaign(id));
export const submitQuest = (id, proof) => wr(`/quest/${id}/submit`, { proof }, () => M2.submit(id, proof)).then(r => { refreshMe(); return r; });
export const getLeaderboard = (scope, board) => rd('/leaderboard' + qs({ scope, board }), () => M2.leaderboard(scope, board));
export const getReferral = () => rd('/referral', () => M2.referral());
export const getLedger = () => rd('/rewards/ledger?limit=30', () => M2.ledger());
export const claimDaily = () => wr('/rewards/daily', {}, () => M2.daily()).then(r => { refreshMe(); return r; });
// локальные (бэкенд пока не имеет эндпоинтов): турнир/стейкинг/биржи/кабинет рекламодателя/модерация
