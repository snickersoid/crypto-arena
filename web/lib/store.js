'use client';
import { useSyncExternalStore, useEffect, useState } from 'react';
const KEY = 'ca-state-v1';
const PERSIST = ['token', 'theme', 'me', 'forceMock', 'mockPreds', 'mockLedger', 'mockDaily', 'seenCamps', 'quests', 'stake', 'tournamentJoined', 'advDrafts', 'advCampaigns', 'adminItems', 'exch', 'refCode'];
const initial = {
  token: null, theme: 'dark', mode: 'detecting', apiBase: null,
  me: null,
  forceMock: false, mockPreds: null, mockLedger: null, mockDaily: null, seenCamps: {}, wallet: { winnings: 0, referral: 0, refAvail: 0, refHeld: 0 },
  prices: null, tick: 0,
  quests: {}, stake: { staked: 25000, hold: 50000, claimed: 0, pending: 5000 },
  tournamentJoined: false, advDrafts: [], advCampaigns: null, adminItems: null, exch: null, refCode: null,
};
let state = { ...initial };
try { const raw = typeof localStorage !== 'undefined' && localStorage.getItem(KEY); if (raw) state = { ...state, ...JSON.parse(raw) }; } catch (e) {}
const subs = new Set();
let saveT = null;
function save() {
  if (saveT) return;
  saveT = setTimeout(() => { saveT = null; try { const o = {}; PERSIST.forEach(k => o[k] = state[k]); localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }, 300);
}
export const get = () => state;
export function set(patch) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  save(); subs.forEach(f => f());
}
const sub = f => { subs.add(f); return () => subs.delete(f); };
export function useS(sel) { return useSyncExternalStore(sub, () => sel(state), () => sel(initial)); }
export function useMounted() { const [m, s] = useState(false); useEffect(() => s(true), []); return m; }
export function addBal() {}
