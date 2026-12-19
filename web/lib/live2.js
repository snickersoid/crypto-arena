'use client';
// Живые эндпоинты Tournament / Staking / Meme Hunter (arena-api). Без живого API бросают Error('offline').
import { get } from './store';
import { detect, refreshMe } from './api';
const to = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
export const ERR2 = { already_joined: 'You already joined this tournament', tournament_closed: 'This tournament is closed', insufficient_balance: 'Not enough @CUR@ balance', pool_full: 'This pool is full', no_position: 'No staked position in this pool', nothing_to_claim: 'Nothing to claim yet', bad_amount: 'Wrong amount', offline: 'API is offline. Live data is unavailable right now', unauthorized: 'Log in to continue', network: 'Network error' };
export const err2 = e => { const m = e.message || ''; if (m.startsWith('locked_until_')) return 'Locked until ' + m.slice(13); if (m.startsWith('min_stake_')) return 'Minimum stake is ' + m.slice(10) + ' @TICK@'; return ERR2[m] || m || 'Error'; };
async function call(path, method = 'GET', body) {
  await detect(); const s = get();
  let base = s.apiBase;
  if (s.mode !== 'live') { if (method !== 'GET') throw new Error('offline'); base = base || process.env.NEXT_PUBLIC_API_URL || 'https://api.arena.babayoga.pro'; }
  const h = { 'content-type': 'application/json' }; if (s.token && s.token !== 'demo') h.authorization = 'Bearer ' + s.token;
  let r; try { r = await fetch(base + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: to(9000), cache: 'no-store' }); } catch (e) { throw new Error('network'); }
  if (!r.ok) { let m = 'http_' + r.status; try { m = (await r.json()).error || m; } catch (e) {} throw new Error(m); }
  return r.json();
}
const qs = o => { const p = new URLSearchParams(); Object.entries(o || {}).forEach(([k, v]) => v !== undefined && v !== '' && v !== null && p.set(k, v)); const s = p.toString(); return s ? '?' + s : ''; };
export const isAuthed = () => { const s = get(); return !!s.token && s.token !== 'demo'; };
export const getTournaments = () => call('/tournaments');
export const getTournament = id => call('/tournament/' + id);
export const joinTournament = id => call('/tournament/join', 'POST', { tournamentId: id }).then(r => { refreshMe(); return r; });
export const getStakePools = () => call('/staking/pools');
export const getStakeMy = () => call('/staking/my');
export const stakeIn = (poolId, amount) => call('/staking/stake', 'POST', { poolId, amount }).then(r => { refreshMe(); return r; });
export const stakeOut = (poolId, amount) => call('/staking/unstake', 'POST', { poolId, amount }).then(r => { refreshMe(); return r; });
export const stakeClaim = () => call('/staking/claim', 'POST', {}).then(r => { refreshMe(); return r; });
export const getMeme = f => call('/discover/meme' + qs(f));
export const getMemeAlerts = () => call('/discover/meme/alerts?limit=12');
export const getMemePool = id => call('/discover/meme/' + encodeURIComponent(id));
