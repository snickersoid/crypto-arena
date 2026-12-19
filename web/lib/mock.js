// MOCK-сервер в браузере: отдаёт данные в ТОЧНО тех же формах, что arena-api. Включается, если API недоступен или выбран demo.
import { get, set } from './store';

export const ASSETS = { BTC: 68900, ETH: 1937, SOL: 79.9, BNB: 634, XRP: 1.02, DOGE: 0.0653 };
const CH = { BTC: -4.1, ETH: -4, SOL: -2.2, BNB: -3.4, XRP: -.9, DOGE: -1.2 };
const cur = { ...ASSETS };
let started = false;
const subsP = new Set();
export const onMockPrices = f => { subsP.add(f); return () => subsP.delete(f); };
export const mockPrices = () => Object.fromEntries(Object.keys(ASSETS).map(a => [a, { p: cur[a], ch: CH[a] + (cur[a] / ASSETS[a] - 1) * 100 }]));

// ---- раунды (зеркало логики arena-api) ----
const UD = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE'], LG = ['BTC', 'ETH', 'SOL'], KINDS = ['precision', 'target', 'classic'];
const TIMES = { '2m': { entry: 60, window: 120, fees: [10, 100], gap: 0 }, '1h': { entry: 300, window: 3600, fees: [10, 100, 1000], gap: 900 }, '1d': { entry: 1800, window: 86400, fees: [10, 100, 1000], gap: 21600 } };
const BASKET = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP'];
const SLOTS = [];
UD.forEach(a => [30, 60].forEach(w => SLOTS.push({ slot: `updown:${a}:${w}`, asset: a, kind: 'updown', tc: w + 's', window: w, entry: 15, fee: 0, gap: 0 })));
Object.entries(TIMES).forEach(([tc, T]) => T.fees.forEach(fee => { KINDS.forEach(k => LG.forEach(a => SLOTS.push({ slot: `${k}:${a}:${fee}:${tc}`, asset: a, kind: k, tc, window: T.window, entry: T.entry, fee, gap: T.gap }))); SLOTS.push({ slot: `selection:BASKET:${fee}:${tc}`, asset: 'BASKET', kind: 'selection', tc, window: T.window, entry: T.entry, fee, gap: T.gap }); }));
const NAMES = ['whale_alex', 'sol_queen', 'degen_mike', 'btc_maxi', 'pepe_hunter', 'alpha_leaker', 'ton_fan', 'moonshot', 'satoshi_jr', 'bull_rider', 'fomo_kate', 'bear_slayer', 'dex_ninja', 'onchain_ivan', 'hodl_anna', 'zk_enjoyer'];
let rounds = [], nid = 4000; const lastLock = {}; const hiLo = {};
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
function botEntries(r) {
  const n = Math.floor(rnd(1, r.kind === 'updown' ? 7 : 6)); const p = cur[r.asset] || 1; const out = [];
  for (let i = 0; i < n; i++) {
    const e = { handle: pick(NAMES), isDemo: true, choice: null, target: null, stake: r.kind === 'updown' ? pick([10, 25, 50, 100]) : r.entryFee, status: 'open', payout: null, points: 0 };
    if (r.kind === 'updown' || r.kind === 'classic') e.choice = Math.random() < .5 ? 'up' : 'down';
    else if (r.kind === 'precision') e.target = p * (1 + rnd(-.002, .002));
    else if (r.kind === 'target') { e.target = p * (1 + (Math.random() < .5 ? 1 : -1) * rnd(.001, .005)); e.choice = e.target > p ? 'above' : 'below'; }
    else e.choice = pick(BASKET);
    out.push(e);
  }
  return out;
}
const myE = r => (get().mockPreds || []).find(x => x.roundId === r.id);
function view(r) {
  const my = myE(r); const now = Date.now(); const all = [...r.bots, ...(my ? [my] : [])];
  const pool = all.reduce((s, e) => s + e.stake, 0);
  return { id: r.id, asset: r.asset, kind: r.kind, timeClass: r.tc, windowSec: r.window, entryFee: r.entryFee, pool, entries: all.length, prizePool: +(pool * .9).toFixed(2), openAt: new Date(r.openAt).toISOString(), lockAt: new Date(r.lockAt).toISOString(), closeAt: new Date(r.closeAt).toISOString(), openPrice: r.openPrice ?? null, oraclePrice: r.oraclePrice ?? null, price: r.asset === 'BASKET' ? null : cur[r.asset], status: r.status, params: r.kind === 'selection' ? { assets: BASKET } : {}, result: r.result || null, secondsToLock: Math.max(0, Math.round((r.lockAt - now) / 1000)), secondsToClose: Math.max(0, Math.round((r.closeAt - now) / 1000)), myEntry: my ? { choice: my.choice, target: my.target, stake: my.stake, status: my.status, payout: my.payout, points: my.points } : null };
}
function ensureRounds() {
  const now = Date.now();
  for (const s of SLOTS) {
    if (rounds.some(r => r.slot === s.slot && r.status === 'open')) continue;
    if (s.gap && (lastLock[s.slot] || 0) + s.gap * 1000 > now) continue;
    const r = { id: ++nid, slot: s.slot, asset: s.asset, kind: s.kind, tc: s.tc, window: s.window, entryFee: s.fee, openAt: now, lockAt: now + s.entry * 1000, closeAt: now + (s.entry + s.window) * 1000, status: 'open' };
    r.bots = Math.random() < (s.kind === 'updown' ? .8 : .5) ? botEntries(r) : []; rounds.push(r);
  }
}
function settle(r) {
  const my = myE(r); const entries = [...r.bots, ...(my ? [my] : [])]; const op = r.asset === 'BASKET' ? 1 : cur[r.asset]; const pool = entries.reduce((s, e) => s + e.stake, 0), net = pool * .9; let detail = {};
  const refundAll = () => entries.forEach(e => { e.status = 'refund'; e.payout = e.stake; });
  const split = w => { const l = entries.filter(e => !w.includes(e)); if (!w.length || !l.length) return refundAll(); const ws = w.reduce((s, e) => s + e.stake, 0); w.forEach(e => { e.status = 'won'; e.payout = +(net * e.stake / ws).toFixed(2); e.points = 10; }); l.forEach(e => { e.status = 'lost'; e.payout = 0; e.points = 1; }); };
  if (r.kind === 'updown' || r.kind === 'classic') { const d = op > r.openPrice ? 'up' : op < r.openPrice ? 'down' : 'flat'; d === 'flat' ? refundAll() : split(entries.filter(e => e.choice === d)); detail = { direction: d }; }
  else if (r.kind === 'precision') { const rk = entries.map(e => ({ e, err: Math.abs(e.target - op) })).sort((a, b) => a.err - b.err); const sh = rk.length >= 3 ? [.5, .3, .2] : rk.length === 2 ? [.65, .35] : [1]; rk.forEach((x, i) => { if (i < sh.length) { x.e.status = 'won'; x.e.payout = +(net * sh[i]).toFixed(2); x.e.points = [100, 50, 25][i]; } else { x.e.status = 'lost'; x.e.payout = 0; x.e.points = 1; } }); if (rk.length === 1) refundAll(); }
  else if (r.kind === 'target') { const h = hiLo[r.id] || { hi: op, lo: op }; split(entries.filter(e => e.target > r.openPrice ? h.hi >= e.target : h.lo <= e.target)); detail = { hi: h.hi, lo: h.lo }; }
  else { const perf = {}; BASKET.forEach(a => perf[a] = (cur[a] / r.base[a] - 1) * 100); const best = Object.entries(perf).sort((a, b) => b[1] - a[1])[0]; split(entries.filter(e => e.choice === best[0])); detail = { winner: best[0], perf }; }
  r.status = 'settled'; r.oraclePrice = op; r.result = { pool, net, rake: pool - net, winners: entries.filter(e => e.status === 'won').length, ...detail };
  if (my) {
    const mine = my; set(s => { const me = { ...s.me }; if (mine.payout) me.balanceCrown = Math.round((me.balanceCrown + mine.payout) * 100) / 100; if (mine.status !== 'refund') { me.xp += mine.status === 'won' ? 20 : 5; } return { me, mockPreds: [...s.mockPreds], mockLedger: [...(s.mockLedger || []), ...(mine.payout ? [{ id: Date.now(), amount: mine.payout, token: 'CROWN', kind: mine.status === 'refund' ? 'prediction_refund' : 'prediction_win', status: 'paid', reason: `${r.kind} ${r.asset} #${r.id}`, createdAt: new Date().toISOString() }] : [])] }; });
  }
}
function tick() {
  const now = Date.now();
  Object.keys(ASSETS).forEach(a => { const rev = (ASSETS[a] - cur[a]) / ASSETS[a] * .01; cur[a] *= 1 + rev + (Math.random() - .5) * .0007; });
  ensureRounds();
  for (const r of rounds) {
    if (r.status === 'open' && r.lockAt <= now) {
      const my = myE(r); if (!r.bots.length && !my) { r.status = 'void'; continue; }
      r.status = 'locked'; r.openPrice = r.asset === 'BASKET' ? 1 : cur[r.asset]; hiLo[r.id] = { hi: r.openPrice, lo: r.openPrice }; lastLock[r.slot] = now;
      if (r.kind === 'selection') r.base = { ...cur };
    } else if (r.status === 'locked') {
      const h = hiLo[r.id]; if (h && r.asset !== 'BASKET') { h.hi = Math.max(h.hi, cur[r.asset]); h.lo = Math.min(h.lo, cur[r.asset]); }
      if (r.closeAt <= now) settle(r);
    }
  }
  rounds = rounds.filter(r => r.status === 'open' || r.status === 'locked' || (r.status === 'settled' && now - r.closeAt < 3600e3));
  subsP.forEach(f => f(mockPrices()));
}
export function startMock() {
  if (started || typeof window === 'undefined') return; started = true;
  if (!get().mockPreds) set({ mockPreds: [], mockLedger: [] });
  ensureRounds(); setInterval(tick, 1000);
}
const wait = v => new Promise(r => setTimeout(() => r(v), 60));
export const M = {
  prices: async () => ({ t: Date.now(), data: mockPrices() }),
  rounds: async ({ kind, asset, status, limit = 100 } = {}) => {
    ensureRounds();
    let rs = rounds.filter(r => status === 'settled' ? r.status === 'settled' : (r.status === 'open' || r.status === 'locked'));
    if (kind) rs = rs.filter(r => r.kind === kind); if (asset) rs = rs.filter(r => r.asset === asset);
    if (status === 'settled') rs = rs.slice().reverse();
    return wait({ items: rs.slice(0, limit).map(view) });
  },
  leagues: async (f = {}) => {
    let rs = rounds.filter(r => r.kind !== 'updown' && (r.status === 'open' || r.status === 'locked'));
    if (f.kind) rs = rs.filter(r => r.kind === f.kind); if (f.asset) rs = rs.filter(r => r.asset === f.asset); if (f.time) rs = rs.filter(r => r.tc === f.time); if (f.fee) rs = rs.filter(r => r.entryFee === +f.fee);
    return wait({ items: rs.sort((a, b) => a.closeAt - b.closeAt).slice(0, 200).map(view), kinds: ['precision', 'target', 'selection', 'classic'], fees: [10, 100, 1000], times: ['2m', '1h', '1d'], assets: [...LG, 'BASKET'] });
  },
  round: async id => {
    const r = rounds.find(x => x.id === +id); if (!r) throw new Error('not_found');
    const series = (seriesBuf[r.asset] || []).filter(([t]) => t > r.openAt - 60000);
    return wait({ ...view(r), hi: hiLo[r.id]?.hi ?? null, lo: hiLo[r.id]?.lo ?? null, series, entrants: [...r.bots, ...(myE(r) ? [{ ...myE(r), handle: get().me?.handle || 'you' }] : [])].slice(0, 30) });
  },
  join: async (b) => {
    const r = rounds.find(x => x.id === +b.roundId); if (!r) throw new Error('round_not_found'); if (r.status !== 'open' || r.lockAt <= Date.now()) throw new Error('round_closed');
    if (myE(r)) throw new Error('already_joined');
    let stake = r.entryFee, choice = null, target = null; const p = cur[r.asset] || 1;
    if (r.kind === 'updown') { stake = +b.stake; if (!(stake >= 10 && stake <= 1000)) throw new Error('stake_10_1000'); }
    if (r.kind === 'updown' || r.kind === 'classic') { choice = String(b.choice || '').toLowerCase(); if (!['up', 'down'].includes(choice)) throw new Error('choice_up_or_down'); }
    else if (r.kind === 'precision') { target = +b.target; if (!(target > 0)) throw new Error('target_required'); }
    else if (r.kind === 'target') { target = +b.target; if (!(target > 0) || Math.abs(target / p - 1) < .0005) throw new Error('target_out_of_range'); choice = target > p ? 'above' : 'below'; }
    else { choice = String(b.choice || '').toUpperCase(); if (!BASKET.includes(choice)) throw new Error('choice_not_in_basket'); }
    const me = get().me; if (me.balanceCrown < stake) throw new Error('insufficient_balance');
    const e = { roundId: r.id, choice, target, stake, status: 'open', payout: null, points: 0, asset: r.asset, kind: r.kind, timeClass: r.tc, ts: new Date().toISOString(), closeAt: new Date(r.closeAt).toISOString() };
    set(s => ({ me: { ...s.me, balanceCrown: Math.round((s.me.balanceCrown - stake) * 100) / 100, xp: s.me.xp + 5 }, mockPreds: [...s.mockPreds, e] }));
    return wait({ ok: true, predictionId: e.ts, choice, target, stake, balanceCrown: get().me.balanceCrown });
  },
  my: async (limit = 30) => wait({ items: [...(get().mockPreds || [])].reverse().slice(0, limit).map(e => ({ id: e.ts, roundId: e.roundId, asset: e.asset, kind: e.kind, timeClass: e.timeClass, choice: e.choice, target: e.target, stake: e.stake, status: e.status, payout: e.payout, points: e.points, ts: e.ts, openPrice: rounds.find(r => r.id === e.roundId)?.openPrice ?? null, oraclePrice: rounds.find(r => r.id === e.roundId)?.oraclePrice ?? null, closeAt: e.closeAt })) }),
  me: async () => get().me,
};
const seriesBuf = {};
export function feedSeries(a, t, p) { const b = (seriesBuf[a] ||= []); b.push([t, p]); if (b.length > 400) b.shift(); }
// ---- остальное
const GR = ['linear-gradient(135deg,#3b3f9e,#1a1e55)', 'linear-gradient(135deg,#4a4a52,#1b1b20)', 'linear-gradient(135deg,#3446b8,#171c4e)', 'linear-gradient(135deg,#6a3bb3,#231045)', 'linear-gradient(135deg,#a8742c,#2c1e0c)', 'linear-gradient(135deg,#2f9a6a,#10382a)'];
export const gradFor = id => GR[Math.abs(String(id).split('').reduce((s, c) => s + c.charCodeAt(0), 0)) % GR.length];
const CAMP = [['a-1', 'Arena Genesis Quests', 'quest', 'Starter quests: connect a wallet, make a first prediction, invite a friend. Rewards: XP and internal @CUR@.', 10000, 'CROWN', 'arena'], ['a-2', 'Weekly Prediction Cup', 'predict', 'Weekly prediction cup: points for accurate Up/Down calls and leagues. Top 10 on the leaderboard get @CUR@.', 5000, 'CROWN', 'arena'], ['mr-79', 'Blockchain Life 2026 (Dubai): round 1', 'quest', '', 190, 'USDT', 'mr'], ['mr-83', 'Gates of Olympus promo', 'quest', '', 100, 'USDT', 'mr']];
const QS = { 'a-1': [['connect_wallet', 'Connect wallet (signature)', 50, 100, true], ['first_prediction', 'Make your first prediction', 30, 100, true], ['refer_friend', 'Invite a friend', 100, 200, true], ['follow_x', 'Follow the Arena X account', 40, 0, false], ['join_tg', 'Join the Telegram community', 40, 0, false]], 'a-2': [['first_prediction', 'Make a prediction', 30, 0, true], ['follow_x', 'Repost on X', 40, 0, false]] };
export const M2 = {
  campaigns: async () => wait({ items: CAMP.map((c, i) => ({ id: c[0], source: c[6], type: c[2], title: c[1], description: c[3], status: i === 3 ? 'completed' : 'active', rewardPool: c[4], rewardToken: c[5], chain: null, endsAt: new Date(Date.now() + (i + 3) * 86400e3).toISOString(), participants: 20 + i * 17, platforms: c[6] === 'mr' ? ['telegram', 'twitter'] : [], hero: null, questsCount: (QS[c[0]] || []).length, xpTotal: (QS[c[0]] || []).reduce((s, q) => s + q[2], 0) })), mrBridge: 'ok' }),
  campaign: async id => { const c = (await M2.campaigns()).items.find(x => x.id === id) || CAMP[0]; const st = get().quests; return { ...c, quests: (QS[id] || QS['a-1']).map((q, i) => ({ id: id + '-' + i, kind: q[0], title: q[1], xpReward: q[2], rewardCrown: q[3], auto: q[4], myStatus: st[id + '-' + i] || null })) }; },
  submit: async (id, proof) => { const q = get().quests; if (q[id]) throw new Error('already_submitted'); const auto = !/follow|join_tg/.test(id) && true; set(s => ({ quests: { ...s.quests, [id]: 'pending' } })); setTimeout(() => set(s => ({ quests: { ...s.quests, [id]: 'approved' }, me: { ...s.me, xp: s.me.xp + 40 } })), 3500); return wait({ ok: true, status: 'pending', xp: 0 }); },
  leaderboard: async (scope = 'season', board = 'xp') => { const k = { season: 1, weekly: .4, alltime: 3 }[scope] || 1; const items = NAMES.map((n, i) => ({ rank: i + 1, userId: i + 1, handle: n, country: ['US', 'DE', 'TR', 'KR', 'ID', 'PL', 'NG', 'IN'][i % 8], isDemo: true, score: Math.round((2100 - i * 110) * k), xp: Math.round((3200 - i * 150) * k), level: Math.max(2, 9 - Math.floor(i / 2)) })); const me = get().me; return wait({ scope, board, season: { id: 1, name: 'Season 1', endsAt: new Date(Date.UTC(2026, 11, 1)).toISOString() }, items, me: { rank: 21 + (me?.xp % 7), userId: me?.id, handle: me?.handle, score: me?.xp || 0, xp: me?.xp || 0, level: me?.level || 1 } }); },
  referral: async () => { const c = get().me?.referralCode || 'ESE-7TDH'; return wait({ code: c, link: `https://app.arena.babayoga.pro/?ref=${c}`, invited: 3, earnedXp: 100, earnedCrown: 50, heldCrown: 100, rules: { signupXp: 100, signupCrownHeld3d: 50, xpSharePct: 10 }, recent: [{ handle: 'fresh_ape', joinedAt: new Date(Date.now() - 86400e3).toISOString(), xp: 80 }, { handle: 'cryptokate', joinedAt: new Date(Date.now() - 3 * 86400e3).toISOString(), xp: 150 }, { handle: 'anon_77', joinedAt: new Date(Date.now() - 5 * 86400e3).toISOString(), xp: 40 }] }); },
  ledger: async () => { const l = [...(get().mockLedger || [])].reverse(); const base = [{ id: 1, amount: 1000, token: 'CROWN', kind: 'bonus', status: 'paid', reason: 'Welcome balance (internal @CUR@)', createdAt: new Date(Date.now() - 86400e3).toISOString() }]; const items = [...l, ...base]; const summary = {}; items.forEach(x => { const s = (summary[x.status] ||= { amount: 0, count: 0 }); s.amount += x.amount; s.count++; }); return wait({ items, summary, nextBefore: null }); },
  daily: async () => { const s = get(); const today = new Date().toISOString().slice(0, 10); if (s.mockDaily === today) throw new Error('already_claimed'); const streak = Math.min((s.me.streak || 0) + 1, 7); set(st => ({ mockDaily: today, me: { ...st.me, streak, balanceCrown: st.me.balanceCrown + 50 * streak, xp: st.me.xp + 10 * streak }, mockLedger: [...(st.mockLedger || []), { id: Date.now(), amount: 50 * streak, token: 'CROWN', kind: 'daily', status: 'paid', reason: 'Daily bonus', createdAt: new Date().toISOString() }] })); return wait({ ok: true, amount: 50 * streak, xp: 10 * streak, streak }); },
};
const TOK = [['BTC', 'Bitcoin', 68900, -4.2, 1.38e12, 2e9, 'low', null], ['ETH', 'Ethereum', 1937, -4, 2.3e11, 7.4e8, 'low', null], ['SOL', 'Solana', 79.9, -2.2, 4.4e10, 1.1e9, 'low', 'solana'], ['JUP', 'Jupiter', .31, 12.4, 4.3e8, 9e7, 'low', 'solana'], ['ZORK', 'Zork', .0312, 38.2, 3.1e7, 9e6, 'high', 'solana'], ['BONK', 'Bonk', .0000181, 9.8, 1.3e9, 3e8, 'medium', 'solana'], ['WIF', 'dogwifhat', .91, -4.1, 9e8, 2e8, 'medium', 'solana'], ['PEPE', 'Pepe', .0000072, 21.7, 3.1e9, 7e8, 'medium', 'ethereum'], ['MOONR', 'Moonrise', .00041, 144.3, 4.1e5, 8.8e4, 'high', 'solana'], ['RAY', 'Raydium', 1.82, 6.4, 5.1e8, 6e7, 'low', 'solana']];
export const M3 = {
  tokens: async list => { let it = TOK.map((t, i) => { let p = t[2] * .93; return { id: 100 + i, symbol: t[0], name: t[1], logo: null, price: t[2], ch1h: t[3] / 4, ch24: t[3], ch7d: t[3] * 1.7, mcap: t[4], vol24h: t[5], rank: i + 1, spark: Array.from({ length: 42 }, (_, k) => (p *= 1 + Math.sin(k * .5 + i) * .006 + (k % 5 - 2) * .001)), chain: t[7], address: null, liquidity: t[7] ? t[5] * .4 : null, risk: t[6], tags: t[6] === 'high' ? ['new', 'dex'] : [], listedAt: new Date().toISOString(), trendingRank: i + 1 }; }); if (list === 'gainers') it.sort((a, b) => b.ch24 - a.ch24); if (list === 'losers') it.sort((a, b) => a.ch24 - b.ch24); if (list === 'new') it = it.filter(x => x.tags.includes('new')); return wait({ list, items: it }); },
  token: async id => { const l = (await M3.tokens('top')).items; const t = l.find(x => x.id === +id) || l[0]; return { ...t, pools: t.chain ? [{ dex: 'Raydium', pair: t.symbol + '/SOL', liquidityUsd: t.liquidity * .6 }] : [], watching: false }; },
};
export const getSeries = a => seriesBuf[a] || [];
export function seedSeries(a, ser) { const b = (seriesBuf[a] ||= []); const first = b.length ? b[0][0] : Infinity; const older = (ser || []).filter(x => x[0] < first); if (older.length) seriesBuf[a] = older.concat(b); }
