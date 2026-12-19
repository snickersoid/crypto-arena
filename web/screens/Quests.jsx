'use client';
import { useState } from 'react';
import { tk } from '@/lib/currency';
import { getCampaigns, getCampaign, submitQuest, errMsg } from '@/lib/api';
import { gradFor } from '@/lib/mock';
import { Skin, usePoll, useAsync, Loading, Modal, useToast } from '@/components/ui';
import { useS, set } from '@/lib/store';
import { fmt } from '@/lib/util';
import { Cr, Empty, ErrorState, img } from '@/components/fx';

export const card = c => ({ ...c, bg: gradFor(c.id), logo: (c.title || '?')[0].toUpperCase(), steps: c.questsCount ?? c.platforms?.length ?? 1, badges: [c.source === 'mr' ? 'MemberRewards' : 'Arena', c.type].concat(c.status === 'completed' ? ['Ended'] : []), blurb: c.description || `Pool ${fmt(c.rewardPool, 0)} ${tk(c.rewardToken)} · ${c.participants} participants` });
export function QCard({ q, onClick, action, mine }) {
  return <div className="qc" style={{ background: q.bg, cursor: 'pointer' }} onClick={onClick} tabIndex={0} role="button" data-kb="1" onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onClick())}><img className="qart" src={img('a-quests')} alt="" aria-hidden="true" /><div className="bg">{q.badges.slice(0, 2).map(b => <span key={b}>{b}</span>)}</div><div className="lg">{q.logo}<sup>{q.steps}</sup></div><h4>{q.title}</h4><p>{q.blurb}</p>
    <div className="ac">{action ?? <span className="rw-pill">{q.rewardToken === 'CROWN' && <Cr s={16} />} {fmt(q.rewardPool, 0)} {tk(q.rewardToken)}</span>}{mine ? <span className="qj dn">Joined ✓</span> : <span className="qj">+ Join</span>}</div></div>;
}
export default function Quests() {
  const [cs] = usePoll(() => getCampaigns(), 15000, []); const seen = useS(s => s.seenCamps); const [tab, setTab] = useState('Live'); const [f, setF] = useState('All'); const [cur, setCur] = useState('All'); const [q, setQ] = useState(''); const [open, setOpen] = useState(null);
  const items = (cs?.items || []);
  let rows = items.filter(c => tab === 'Live' ? c.status === 'active' : tab === 'Expired' ? c.status !== 'active' : tab === 'My Campaigns' ? seen[c.id] : seen[c.id] === 'done');
  if (f === 'New') rows = rows.slice(0, 4); if (f === 'Recommended') rows = rows.filter(c => c.source === 'arena');
  if (cur !== 'All') rows = rows.filter(c => c.rewardToken === cur);
  const curs = ['All', ...new Set(items.map(c => c.rewardToken).filter(Boolean))];
  rows = rows.filter(c => !q || c.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <Skin k="s-quest">
      <div className="row" style={{ marginBottom: 14 }}><input className="in" style={{ maxWidth: 520, margin: '0 auto', borderRadius: 10 }} placeholder="Search campaigns" aria-label="Search campaigns" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="qtabs">{['Live', 'My Campaigns', 'Qualified', 'Expired'].map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
      <div className="fil">{['All', 'New', 'Recommended'].map(t => <button key={t} className={f === t ? 'on' : ''} onClick={() => setF(t)}>{t}</button>)}<span className="fsep" />{curs.map(t => <button key={t} className={cur === t ? 'on' : ''} onClick={() => setCur(t)}>{t === 'All' ? 'Any reward' : tk(t)}</button>)}</div>
      <h2 style={{ fontSize: 21, margin: '6px 0 14px' }}>Campaigns <span style={{ color: '#52f0d0' }}>{rows.length}</span></h2>
      {!cs ? <Loading rows={3} cards={3} /> : <div className="qcards">{rows.map(c => <QCard key={c.id} q={card(c)} mine={!!seen[c.id]} onClick={() => setOpen(c)} />)}{!rows.length && <div style={{ gridColumn: '1/-1' }}><Empty icon="quests" title="No campaigns here yet" hint="Try another tab or filter. New campaigns appear regularly." /></div>}</div>}
      {open && <CampaignModal id={open.id} onClose={() => setOpen(null)} />}
    </Skin>
  );
}
function CampaignModal({ id, onClose }) {
  const [c, , err] = useAsync(() => getCampaign(id), [id]); const [msg, setMsg, T] = useToast(); const [done, setDone] = useState({}); const [pf, setPf] = useState({});
  const st = x => done[x.id] || x.myStatus;
  const go = async x => { try { const r = await submitQuest(x.id, pf[x.id] ? { url: pf[x.id] } : {}); setDone(d => ({ ...d, [x.id]: r.status })); set(s => ({ seenCamps: { ...s.seenCamps, [id]: r.status === 'approved' ? 'done' : 'in' } })); setMsg(r.status === 'approved' ? `+${r.xp} XP` : r.note || 'Submitted'); } catch (e) { setMsg(errMsg(e)); } };
  return <Modal onClose={onClose} title={c?.title || 'Campaign'}>{T}{!c ? (err ? <div className="dn">{err}</div> : <Loading />) : <>
    {c.description && <p className="mu" style={{ marginBottom: 10 }}>{c.description}</p>}
    <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}><span className="tag">{c.source === 'mr' ? 'MemberRewards' : 'Arena'}</span><span className="tag l">Pool {fmt(c.rewardPool, 0)} {tk(c.rewardToken)}</span><span className="tag v">{c.participants} participants</span></div>
    {c.brief && <p style={{ fontSize: 12, marginBottom: 10 }}>{String(c.brief).slice(0, 300)}</p>}
    {c.url && <a className="btn gh sm" href={c.url} target="_blank" rel="noreferrer" style={{ marginBottom: 10 }}>Open on MemberRewards ↗</a>}
    {(c.quests || []).map(x => <div className="ex" key={x.id} style={{ marginBottom: 8, flexWrap: 'wrap' }}><div style={{ flex: 1, minWidth: 140 }}><b>{x.title}</b><div className="mu" style={{ fontSize: 11 }}>{x.auto ? 'auto-verified' : 'manual proof'} · +{x.xpReward} XP{x.rewardCrown ? ` · +${x.rewardCrown} @TICK@` : ''}</div>
      {!x.auto && !st(x) && <input className="in" style={{ marginTop: 6, padding: '6px 10px' }} placeholder="proof link" value={pf[x.id] || ''} onChange={e => setPf(p => ({ ...p, [x.id]: e.target.value }))} />}</div>
      <a className={'btn sm' + (st(x) ? ' gh' : '')} onClick={() => !st(x) && go(x)}>{st(x) === 'approved' ? 'Done ✓' : st(x) ? 'In review' : 'Submit'}</a></div>)}</>}</Modal>;
}
