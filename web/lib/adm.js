'use client';
// Слой данных кабинета рекламодателя и админки: живой arena-api (роль advertiser/admin); в демо-режиме — локальные образцы тех же форм.
import { get } from './store';
import { detect } from './api';

const to = ms => { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; };
export async function isLive() { await detect(); const s = get(); return s.mode === 'live' && s.token && s.token !== 'demo'; }
export const ERRS = {
  insufficient_balance: 'Not enough @CUR@ balance to lock the pool + fee', bad_title: 'Title must be 3–120 characters', 'bad_pool_100_1000000': 'Pool must be 100–1,000,000 @TICK@', bad_dates: 'End date must be after start date',
  ends_in_past: 'End date is in the past', quests_required: 'Add at least one quest step', bad_type: 'Unknown campaign type', forbidden: 'Your account has no access to this section', already_decided: 'Already decided by someone else',
  reason_required: 'Please enter a reason (min 3 characters)', bad_transition: 'Action is not available in this status', staff_account: 'Staff accounts cannot be penalised', not_found: 'Not found',
};
export const eMsg = e => ERRS[e.message] || e.message || 'Error';
async function call(path, method = 'GET', body) {
  const s = get(); const h = { 'content-type': 'application/json', authorization: 'Bearer ' + s.token };
  let r; try { r = await fetch(s.apiBase + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: to(12000) }); } catch (e) { throw new Error('Network error'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'http_' + r.status), { status: r.status, data: j });
  return j;
}
const qs = o => { const p = new URLSearchParams(); Object.entries(o || {}).forEach(([k, v]) => v !== undefined && v !== '' && v !== null && p.set(k, v)); const s = p.toString(); return s ? '?' + s : ''; };

// ---------- демо-образцы (когда нет живой авторизации) ----------
const day = i => new Date(Date.now() - (13 - i) * 86400e3).toISOString().slice(0, 10);
const D = {
  meta: { feePct: 8, types: ['quest', 'trade', 'predict', 'tournament'], questKinds: [{ kind: 'follow_x', title: 'Follow on X', auto: false }, { kind: 'join_tg', title: 'Join Telegram', auto: false }, { kind: 'visit_link', title: 'Open a link / complete a step', auto: false }, { kind: 'custom_proof', title: 'Custom task (with proof)', auto: false }, { kind: 'connect_wallet', title: 'Connect wallet', auto: true }, { kind: 'first_prediction', title: 'Make a prediction', auto: true }], balanceCrown: 250000, minPool: 100, maxPool: 1000000 },
  camps: [
    { id: 'a-1', title: 'ZORK Launch Quest', type: 'quest', status: 'active', rewardPool: 20000, spent: 2840, participants: 214, completed: 81, views: 3120, questsCount: 4, endsAt: new Date(Date.now() + 9 * 864e5).toISOString() },
    { id: 'a-2', title: 'JupX Trade-to-Earn', type: 'trade', status: 'active', rewardPool: 50000, spent: 6120, participants: 168, completed: 49, views: 2210, questsCount: 3, endsAt: new Date(Date.now() + 14 * 864e5).toISOString() },
    { id: 'a-3', title: 'MoonR Prediction Cup', type: 'predict', status: 'pending', rewardPool: 8000, spent: 0, participants: 0, completed: 0, views: 0, questsCount: 2, endsAt: new Date(Date.now() + 7 * 864e5).toISOString() },
    { id: 'a-4', title: 'ZORK Season 2 (draft)', type: 'tournament', status: 'draft', rewardPool: 30000, spent: 0, participants: 0, completed: 0, views: 0, questsCount: 2, endsAt: null },
  ],
  analytics: () => ({ days: 14, campaigns: [{ id: 'a-1', title: 'ZORK Launch Quest' }], kpi: { views: 3120, impressions: 4210, participants: 382, completed: 130, completionRate: 34, spent: 8960, pool: 70000 },
    funnel: [['Viewed', 3120, 100, 100], ['Joined', 382, 12.2, 12.2], ['Completed ≥1 quest', 301, 9.6, 78.8], ['Completed all', 130, 4.2, 43.2]].map(([label, n, pctTop, pctPrev]) => ({ label, n, pctTop, pctPrev })),
    daily: Array.from({ length: 14 }, (_, i) => ({ day: day(i), views: 120 + i * 14 + (i % 3) * 20, joined: 8 + i * 2 + (i % 4) * 3 })),
    cohorts: [['2026-11-09', 41, 30, 0, 0], ['2026-11-02', 88, 61, 52, 0], ['2026-10-26', 96, 70, 61, 44], ['2026-10-19', 64, 55, 38, 30]].map(([week, size, c, w1, w2]) => ({ week, size, completedPct: Math.round(c / size * 100), w1Pct: Math.round(w1 / size * 100), w2Pct: Math.round(w2 / size * 100) })),
    regions: [['KR', 31], ['DE', 24], ['BR', 18], ['US', 14], ['AE', 8], ['IN', 5]].map(([country, pct]) => ({ country, pct, n: pct * 4 })), quests: [] }),
};
let demoMod = null, demoFraud = null;
const demoModItems = () => demoMod || (demoMod = [
  { id: 'c-3', type: 'campaign', item: 'MoonR Prediction Cup', by: 'jupx_team', risk: 'Low', score: 20, reason: 'escrow locked · 2 steps', status: 'open', actions: ['approve', 'reject'], createdAt: new Date().toISOString() },
  { id: 's-1', type: 'submission', item: 'degen_mike · Follow @ZORK', by: 'degen_mike', risk: 'High', score: 80, reason: 'same proof used by another account', proof: { url: 'https://x.com/someone/status/1234567890' }, status: 'open', actions: ['approve', 'reject', 'ban'], createdAt: new Date().toISOString() },
  { id: 's-2', type: 'submission', item: 'sol_queen · Swap ZORK', by: 'sol_queen', risk: 'Low', score: 20, reason: 'clean proof', proof: { url: 'https://x.com/sol/status/99' }, status: 'open', actions: ['approve', 'reject', 'ban'], createdAt: new Date().toISOString() }]);
const demoFraudData = () => demoFraud || (demoFraud = { kpi: { flagged: 9, struck: 1, held: 0, banned: 0, dupProof: 1, clusters: 3, maxStrikes: 3 }, rules: 'Cheating = 0 and rejected; 3 strikes = payouts on hold; ban = account blocked',
  clusters: [{ key: 'k1', kind: 'device_cluster', score: 95, evidence: { fp: 'dev-7f3a91c2', ip: '203.0.113.7', accounts: 3 }, users: ['airdrop_ace', 'yield_farmer', 'orderflow'].map((h, i) => ({ id: 100 + i, handle: h, country: 'BR', strikes: 0 })) }, { key: 'k2', kind: 'wallet_farm', score: 83, evidence: { wallets: 4 }, users: [{ id: 120, handle: 'token_sniper', country: 'ES', strikes: 0 }] }], strikes: [{ id: 121, handle: 'diamond_hands', strikes: 1, note: 'suspicious quest series', payoutsHeld: false }] });

export async function advMeta() { return (await isLive()) ? call('/advertiser/meta') : D.meta; }
export async function advCampaigns(status) { return (await isLive()) ? call('/advertiser/campaigns' + qs({ status })) : { items: D.camps, totals: { active: 2, participants: 382, poolLeft: 61200, avgCompletion: 34 } }; }
export async function advCampaign(id) { return (await isLive()) ? call('/advertiser/campaign/' + id) : { ...D.camps.find(c => c.id === id), quests: [] }; }
export async function advCreate(b) { if (await isLive()) return call('/advertiser/campaigns', 'POST', b); D.camps.unshift({ id: 'a-' + Date.now(), title: b.title, type: b.type, status: b.draft ? 'draft' : 'pending', rewardPool: b.rewardPool, spent: 0, participants: 0, completed: 0, views: 0, questsCount: b.quests.length, endsAt: b.endsAt }); return { ok: true, note: 'demo' }; }
export async function advAct(id, action) { if (await isLive()) return call('/advertiser/campaign/' + id, 'PATCH', { action }); const c = D.camps.find(x => x.id === id); if (c) { if (action === 'delete_draft') D.camps = D.camps.filter(x => x !== c); else c.status = { submit: 'pending', pause: 'paused', resume: 'active', end: 'ended' }[action]; } return { ok: true }; }
export async function advEdit(id, fields) { if (await isLive()) return call('/advertiser/campaign/' + id, 'PATCH', { action: 'edit', fields }); const c = D.camps.find(x => x.id === id); if (c) Object.assign(c, { title: fields.title ?? c.title }); return { ok: true }; }
export async function advAnalytics(campaign, days) { return (await isLive()) ? call('/advertiser/analytics' + qs({ campaign, days })) : D.analytics(); }
export async function admModeration(status, type, x = {}) { if (await isLive()) return call('/admin/moderation' + qs({ status, type, ...x })); const all = demoModItems(); const items = all.filter(x => (status === 'done') === (x.status === 'done') && (!type || x.type === type)); return { items: items.filter(i => (!x.risk || i.risk === x.risk) && (!x.q || i.item.toLowerCase().includes(x.q.toLowerCase()))), total: items.length, limit: 20, offset: 0, kpi: { pendingCampaigns: all.filter(x => x.type === 'campaign' && x.status === 'open').length, pendingSubmissions: all.filter(x => x.type === 'submission' && x.status === 'open').length, flaggedAccounts: 9, heldPayouts: 0 } }; }
export async function admDecide(id, decision, note) { if (await isLive()) return call('/admin/moderation/' + id, 'PATCH', { decision, note }); const it = demoModItems().find(x => x.id === id); if (it) { it.status = 'done'; it.decision = decision === 'approve' ? 'approved' : 'rejected'; } return { ok: true }; }
export async function admFraud() { return (await isLive()) ? call('/admin/fraud') : demoFraudData(); }
export async function admScan() { return (await isLive()) ? call('/admin/fraud/scan', 'POST', {}) : { ok: true, newFlags: 0 }; }
export async function admUserAct(id, action, note) { if (await isLive()) return call('/admin/fraud/user/' + id, 'PATCH', { action, note }); const f = demoFraudData(); f.clusters.forEach(c => { c.users.forEach(u => { if (u.id === id && (action === 'strike' || action === 'ban')) u.strikes++; }); if (action === 'dismiss') c.users = c.users.filter(u => u.id !== id); }); f.clusters = f.clusters.filter(c => c.users.length); return { ok: true }; }
