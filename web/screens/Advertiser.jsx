'use client';
import { img } from '@/components/fx';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loading, useToast, Modal } from '@/components/ui';
import { PAL, fmt } from '@/lib/util';
import { advMeta, advCampaigns, advCampaign, advCreate, advAct, advEdit, advAnalytics, eMsg } from '@/lib/adm';

const useLoad = (fn, deps) => {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [n, setN] = useState(0);
  useEffect(() => { let ok = true; setErr(''); fn().then(r => ok && setD(r)).catch(e => ok && setErr(eMsg(e))); return () => { ok = false; }; }, [...deps, n]); // eslint-disable-line
  return [d, err, () => setN(x => x + 1)];
};
const Err = ({ m }) => <div className="card" style={{ borderColor: 'var(--rd)' }}><b className="dn">Could not load</b><div className="mu" style={{ marginTop: 4 }}>{m}</div></div>;
const ST = { active: ['Live', 'l'], pending: ['On moderation', 'o'], draft: ['Draft', ''], paused: ['Paused', 'v'], ended: ['Ended', ''], rejected: ['Rejected', 'r'] };
const TYPE = { quest: 'Quest', trade: 'Trade-to-Earn', predict: 'Prediction', tournament: 'Tournament' };
const TABS = [['Live', 'active'], ['Pending review', 'pending'], ['Drafts', 'draft'], ['Paused', 'paused'], ['Ended', 'ended'], ['Rejected', 'rejected']];
const pct = (a, b) => (b ? Math.round(a / b * 1000) / 10 : 0);
const dt = s => (s ? new Date(s).toISOString().slice(0, 10) : '—');

export function AdvCampaigns() {
  const [d, err, reload] = useLoad(() => advCampaigns(), []); const [tab, setTab] = useState('active'); const [open, setOpen] = useState(null); const [edit, setEdit] = useState(null); const [msg, setMsg, T] = useToast(); const [busy, setBusy] = useState('');
  if (err) return <Err m={err} />; if (!d) return <Loading />;
  const items = d.items.filter(c => c.status === tab); const cnt = k => d.items.filter(c => c.status === k).length;
  const act = async (c, a) => { setBusy(c.id + a); try { const r = await advAct(c.id, a); setMsg(a === 'end' && r.refund ? `Ended, ${fmt(r.refund, 0)} @TICK@ returned from escrow` : 'Done'); reload(); } catch (e) { setMsg(eMsg(e)); } setBusy(''); };
  return (<div>{T}
    <div className="row sp wrap" style={{ marginBottom: 12, gap: 8 }}><div className="qtabs" style={{ margin: 0, border: 0, gap: 16, flexWrap: 'wrap' }}>{TABS.map(([n, k]) => <span key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} style={{ cursor: 'pointer' }}>{n}{cnt(k) ? ` · ${cnt(k)}` : ''}</span>)}</div><Link className="btn" href="/advertiser/create/">+ Create Campaign</Link></div>
    <div className="grid g4" style={{ marginBottom: 14 }}>{[['Active campaigns', d.totals.active], ['Participants', fmt(d.totals.participants, 0)], ['Reward pool left', fmt(d.totals.poolLeft, 0) + ' @TICK@', 'li'], ['Avg. completion', d.totals.avgCompletion + '%']].map(k => <div className="card kpi" key={k[0]}><div className="l">{k[0]}</div><div className={'v ' + (k[2] || '')}>{k[1]}</div></div>)}</div>
    <div className="grid" style={{ gap: 10 }}>
      {items.map(c => <div className="card" key={c.id}>
        <div className="row sp wrap" style={{ gap: 10 }}>
          <div style={{ minWidth: 0, flex: '1 1 220px' }}><b style={{ cursor: 'pointer', fontSize: 16 }} onClick={() => setOpen(c.id)}>{c.title}</b> <span className={'tag ' + ST[c.status]?.[1]}>{ST[c.status]?.[0] || c.status}</span>
            <div className="mu" style={{ fontSize: 12, marginTop: 2 }}>{TYPE[c.type] || c.type} · {c.questsCount} steps · ends {dt(c.endsAt)}{c.modNote ? ' · ' + c.modNote : ''}</div></div>
          <div className="row" style={{ gap: 18, flex: '1 1 260px' }}>
            <div><div className="mu" style={{ fontSize: 11 }}>Participants</div><b>{fmt(c.participants, 0)}</b> <span className="mu" style={{ fontSize: 11 }}>/ {fmt(c.views, 0)} views</span></div>
            <div><div className="mu" style={{ fontSize: 11 }}>Completed</div><b>{c.participants ? pct(c.completed, c.participants) + '%' : '—'}</b></div>
            <div style={{ flex: 1, minWidth: 110 }}><div className="mu" style={{ fontSize: 11 }}>Pool used · {fmt(c.spent, 0)} / {fmt(c.rewardPool, 0)} @TICK@</div><div className="bar" style={{ marginTop: 6 }}><i style={{ width: Math.min(100, pct(c.spent, c.rewardPool)) + '%' }} /></div></div></div></div>
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
          {['draft', 'pending', 'active', 'paused'].includes(c.status) && <a className="btn sm gh" onClick={() => setEdit(c)}>✎ Edit</a>}
          {['active', 'paused', 'ended'].includes(c.status) && <Link className="btn sm gh" href={`/advertiser/analytics/?c=${c.id}`}>📊 Analytics</Link>}
          <a className="btn sm gh" onClick={() => setOpen(c.id)}>Details</a>
          {c.status === 'draft' && <a className="btn sm li" onClick={() => act(c, 'submit')}>{busy === c.id + 'submit' ? '…' : 'Submit for review'}</a>}
          {c.status === 'draft' && <a className="btn sm gh" onClick={() => confirm('Delete this draft?') && act(c, 'delete_draft')}>Delete</a>}
          {c.status === 'active' && <a className="btn sm gh" onClick={() => act(c, 'pause')}>⏸ Pause</a>}
          {c.status === 'paused' && <a className="btn sm li" onClick={() => act(c, 'resume')}>▶ Resume</a>}
          {['active', 'paused'].includes(c.status) && <a className="btn sm gh" onClick={() => { if (confirm('End campaign and return the unspent pool from escrow?')) act(c, 'end'); }}>End</a>}
        </div></div>)}
      {!items.length && <div className="card mu" style={{ textAlign: 'center' }}>No campaigns in this state.</div>}
    </div>
    {edit && <EditModal c={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); setMsg('Saved'); reload(); }} />}
    {open && <Detail id={open} onClose={() => setOpen(null)} />}
  </div>);
}
function EditModal({ c, onClose, onSaved }) {
  const [f, setF] = useState({ title: c.title, description: c.description || '', endsAt: c.endsAt ? new Date(new Date(c.endsAt).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '' }); const [e, setE] = useState(''); const [b, setB] = useState(false);
  const save = async () => { setB(true); try { await advEdit(c.id, { title: f.title, description: f.description, endsAt: f.endsAt ? new Date(f.endsAt).toISOString() : undefined }); onSaved(); } catch (x) { setE(eMsg(x)); setB(false); } };
  return (<Modal onClose={onClose} title="Edit campaign"><div className="fld"><label>Title</label><input className="in" value={f.title} onChange={x => setF({ ...f, title: x.target.value })} /></div><div className="fld"><label>Description</label><textarea className="in" rows={3} value={f.description} onChange={x => setF({ ...f, description: x.target.value })} /></div><div className="fld"><label>End</label><input className="in" type="datetime-local" value={f.endsAt} onChange={x => setF({ ...f, endsAt: x.target.value })} /></div>{e && <div className="dn" style={{ marginBottom: 8 }}>{e}</div>}<div className="mu" style={{ fontSize: 12, marginBottom: 10 }}>Pool and quest steps cannot be changed after the pool is locked in escrow.</div><a className="btn" onClick={() => !b && save()}>{b ? 'Saving…' : 'Save'}</a></Modal>);
}

function Detail({ id, onClose }) {
  const [c, err] = useLoad(() => advCampaign(id), [id]);
  return (<Modal onClose={onClose} title={c?.title || 'Campaign'}>{err ? <Err m={err} /> : !c ? <Loading /> : <div>
    <div className="mu" style={{ marginBottom: 10 }}>{c.description || '—'}</div>
    {[['Type', TYPE[c.type] || c.type], ['Status', ST[c.status]?.[0] || c.status], ['Period', dt(c.startsAt) + ' → ' + dt(c.endsAt)], ['Region', c.region || 'Global'], ['Pool', fmt(c.rewardPool, 0) + ' @CUR@ (+' + (c.feePct || 8) + '% fee)'], ['Escrow', c.escrow || 'not locked'], ['Views / joined / completed', `${c.views} / ${c.participants} / ${c.completed}`]].map(r => <div className="ptsrow" key={r[0]}><span>{r[0]}</span><b>{r[1]}</b></div>)}
    <h2 style={{ marginTop: 12 }}>Quest steps</h2>
    {(c.quests || []).map(z => <div className="ex" key={z.id} style={{ marginBottom: 6 }}>{z.title}<span className="mu" style={{ marginLeft: 'auto', fontSize: 11 }}>{z.rewardCrown} @TICK@ · {z.xpReward} XP · ✔{z.approved} ⏳{z.pending} ✖{z.rejected}</span></div>)}
  </div>}</Modal>);
}

const STEPS = ['Type', 'Campaign', 'Quests', 'Reward pool', 'Review'];
const KIND_BLURB = { quest: 'Verified social / on-chain quests', trade: 'Trade-to-Earn: reward trading activity', predict: 'Prediction cup: points for correct Up/Down calls', tournament: 'Leaderboard tournament with a prize pool' };
const loc = d => { const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return x.toISOString().slice(0, 16); };
export function AdvCreate() {
  const router = useRouter(); const [step, setStep] = useState(0); const [msg, setMsg, T] = useToast(); const [busy, setBusy] = useState(false);
  const [meta] = useLoad(() => advMeta(), []);
  const [f, setF] = useState({ type: 'quest', title: '', desc: '', start: loc(new Date()), end: loc(new Date(Date.now() + 14 * 864e5)), pool: 20000, maxP: 200, region: 'Global', minXp: 0, quests: [{ kind: 'follow_x', title: '', url: '', xp: 20, crown: '' }, { kind: 'first_prediction', title: '', url: '', xp: 30, crown: '' }] });
  const up = (k, v) => setF(o => ({ ...o, [k]: v })); const upQ = (i, k, v) => setF(o => ({ ...o, quests: o.quests.map((z, j) => j === i ? { ...z, [k]: v } : z) }));
  const fee = Math.round(f.pool * (meta?.feePct || 8)) / 100; const total = f.pool + fee; const per = Math.floor(f.pool / Math.max(1, f.maxP) / Math.max(1, f.quests.length) * 100) / 100;
  const bal = meta?.balanceCrown; const short = bal !== undefined && total > bal;
  const kinds = meta?.questKinds || [];
  const problem = () => (f.title.trim().length < 3 ? 'Enter a campaign title (min 3 characters)' : !f.quests.length ? 'Add at least one quest step' : !(f.pool >= 100 && f.pool <= 1000000) ? 'Pool must be 100–1,000,000 @TICK@' : new Date(f.end) <= new Date(f.start) ? 'End date must be after start date' : '');
  const go = n => { if (n > 1 && f.title.trim().length < 3) { setStep(1); setMsg('Enter a campaign title first'); return; } setStep(n); };
  const save = async draft => {
    const p = problem(); if (p && !(draft && f.title.trim().length >= 3)) { setMsg(p); return; }
    setBusy(true);
    try { const r = await advCreate({ type: f.type, title: f.title.trim(), description: f.desc, rewardPool: f.pool, startsAt: new Date(f.start).toISOString(), endsAt: new Date(f.end).toISOString(), region: f.region, minXp: f.minXp, maxParticipants: f.maxP, draft, quests: f.quests.map(z => ({ kind: z.kind, title: z.title || undefined, url: z.url || undefined, xp: z.xp, rewardCrown: z.crown === '' ? undefined : Number(z.crown) })) });
      setMsg(r.note || (draft ? 'Draft saved' : 'Sent to moderation')); setTimeout(() => router.push('/advertiser/campaigns/'), 1100); } catch (e) { setMsg(eMsg(e)); setBusy(false); }
  };
  return (<div>{T}
    <div className="banner"><img className="gl art-gl" src={img('a-advertiser-analytics')} alt="" width="150" height="112" /><div><h1>Create Campaign</h1><p>Launch a verified quest, Trade-to-Earn, prediction cup or tournament. The reward pool is locked in escrow (internal @CUR@) before moderation.</p></div></div>
    <div className="steps">{STEPS.map((s, i) => <div key={s} className={i < step ? 'done' : i === step ? 'on' : ''} onClick={() => go(i)} style={{ cursor: 'pointer' }}>{i + 1} · {s}{i < step ? ' ✔' : ''}</div>)}</div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1fr)' }} id="cgrid">
      <div className="card">
        {step === 0 && <><div className="fld"><label>Campaign type</label><div className="chips" style={{ margin: 0 }}>{Object.entries(TYPE).map(([k, t]) => <span key={k} className={'chip' + (f.type === k ? ' on' : '')} onClick={() => up('type', k)}>{t}</span>)}</div></div><div className="mu" style={{ fontSize: 13 }}>{KIND_BLURB[f.type]}</div></>}
        {step === 1 && <><div className="fld"><label>Title</label><input className="in" maxLength={120} placeholder="e.g. Trade ZORK — win 20,000 @TICK@" value={f.title} onChange={e => up('title', e.target.value)} /></div>
          <div className="fld"><label>Description</label><textarea className="in" rows={3} maxLength={1000} placeholder="What participants should do and why" value={f.desc} onChange={e => up('desc', e.target.value)} /></div>
          <div className="grid g2"><div className="fld"><label>Start</label><input className="in" type="datetime-local" value={f.start} onChange={e => up('start', e.target.value)} /></div><div className="fld"><label>End</label><input className="in" type="datetime-local" value={f.end} onChange={e => up('end', e.target.value)} /></div></div>
          <div className="grid g2"><div className="fld"><label>Region</label><select className="in" value={f.region} onChange={e => up('region', e.target.value)}>{['Global', 'Southeast Asia', 'Europe', 'LATAM', 'MENA', 'North America'].map(x => <option key={x}>{x}</option>)}</select></div><div className="fld"><label>Minimum XP</label><input className="in" type="number" min={0} value={f.minXp} onChange={e => up('minXp', +e.target.value || 0)} /></div></div></>}
        {step === 2 && <><div className="fld"><label>Quest steps (max 8). Manual steps go through moderation</label>
          {f.quests.map((z, i) => <div className="card" key={i} style={{ background: 'var(--card2)', marginBottom: 8 }}>
            <div className="row sp" style={{ gap: 8, marginBottom: 8 }}><select className="in" value={z.kind} onChange={e => upQ(i, 'kind', e.target.value)}>{kinds.map(k => <option key={k.kind} value={k.kind}>{k.title}{k.auto ? ' (auto-verified)' : ''}</option>)}</select><a className="btn sm gh" onClick={() => setF(o => ({ ...o, quests: o.quests.filter((_, j) => j !== i) }))}>✕</a></div>
            <input className="in" style={{ marginBottom: 8 }} placeholder="Step title (optional)" value={z.title} onChange={e => upQ(i, 'title', e.target.value)} />
            <input className="in" style={{ marginBottom: 8 }} placeholder="Link (optional)" value={z.url} onChange={e => upQ(i, 'url', e.target.value)} />
            <div className="grid g2"><div className="fld" style={{ margin: 0 }}><label>XP</label><input className="in" type="number" min={0} max={1000} value={z.xp} onChange={e => upQ(i, 'xp', +e.target.value || 0)} /></div><div className="fld" style={{ margin: 0 }}><label>@CUR@ (empty = auto {per})</label><input className="in" type="number" min={0} value={z.crown} onChange={e => upQ(i, 'crown', e.target.value)} /></div></div></div>)}
          {f.quests.length < 8 && <a className="btn sm gh" onClick={() => setF(o => ({ ...o, quests: [...o.quests, { kind: 'visit_link', title: '', url: '', xp: 20, crown: '' }] }))}>+ Add step</a>}</div></>}
        {step === 3 && <><div className="fld"><label>Reward pool (@CUR@)</label><input className="in" type="number" min={100} max={1000000} value={f.pool} onChange={e => up('pool', +e.target.value || 0)} /></div>
          <div className="fld"><label>Target number of participants</label><input className="in" type="number" min={1} value={f.maxP} onChange={e => up('maxP', +e.target.value || 1)} /></div>
          <div className="mu" style={{ fontSize: 12 }}>Escrow is internal @CUR@ (game balance). No real funds are accepted or paid out in this beta.</div></>}
        {step === 4 && <div><h2>Review</h2>{[['Type', TYPE[f.type]], ['Title', f.title || '—'], ['Period', f.start.replace('T', ' ') + ' → ' + f.end.replace('T', ' ')], ['Steps', f.quests.length], ['Pool', fmt(f.pool, 0) + ' @CUR@ + ' + fmt(fee, 0) + ' fee'], ['Audience', f.region + ' · XP ≥ ' + f.minXp]].map(r => <div className="ptsrow" key={r[0]}><span>{r[0]}</span><b style={{ textAlign: 'right' }}>{r[1]}</b></div>)}{short && <div className="dn" style={{ marginTop: 8 }}>Balance {fmt(bal, 0)} @TICK@ is not enough to lock {fmt(total, 0)} @TICK@. You can still save a draft.</div>}</div>}
        <div className="row wrap" style={{ marginTop: 12, gap: 8 }}><a className="btn gh" onClick={() => !busy && save(true)}>Save draft</a>{step > 0 && <a className="btn gh" onClick={() => setStep(step - 1)}>← Back</a>}{step < 4 ? <a className="btn" onClick={() => go(step + 1)}>Continue →</a> : <a className="btn li" onClick={() => !busy && !short && save(false)} style={short ? { opacity: .5 } : null}>{busy ? 'Sending…' : 'Submit for moderation'}</a>}</div></div>
      <div className="grid" style={{ alignContent: 'start' }}>
        <div className="card"><h2>Reward pool</h2><div className="row sp"><span className="mu">Pool</span><b>{fmt(f.pool, 0)} @TICK@</b></div><div className="row sp"><span className="mu">Platform fee {meta?.feePct || 8}%</span><b>{fmt(fee, 0)} @TICK@</b></div><div className="row sp"><span className="mu">Escrow</span><span className="tag l">Locked at submit</span></div><hr style={{ border: 0, borderTop: '1px solid var(--bd)', margin: '10px 0' }} /><div className="row sp"><span>Total to fund</span><b style={{ fontSize: 20 }} className="li">{fmt(total, 0)} @TICK@</b></div><div className="row sp" style={{ marginTop: 6 }}><span className="mu">Your balance</span><b className={short ? 'dn' : ''}>{bal === undefined ? '…' : fmt(bal, 0) + ' @TICK@'}</b></div></div>
        <div className="card neon"><h2>Per participant</h2><div style={{ fontSize: 26, fontWeight: 800 }}>{fmt(per * f.quests.length, 2)} @TICK@</div><div className="mu">≈ {fmt(per, 2)} per step · up to {fmt(f.maxP, 0)} participants</div></div>
        <div className="card"><h2>What happens next</h2><div className="mu" style={{ fontSize: 13 }}>1. Pool + fee are locked in escrow.<br />2. A moderator reviews the campaign.<br />3. After approval it goes live; unspent pool returns when you end it.</div></div></div>
    </div></div>);
}

function Area({ data, data2, col = '#2de6d0', col2 = '#8b5cff', labels }) {
  if (!data || !data.length) return <div className="mu" style={{ padding: 24, textAlign: 'center' }}>No activity in this period yet.</div>;
  const W = 640, H = 220, m = 40; const all = [...data, ...(data2 || [])]; const mx = Math.max(1, ...all), mn = 0;
  const P = d => d.map((v, i) => [m + i * (W - m - 10) / Math.max(1, d.length - 1), H - 28 - (v - mn) / (mx - mn || 1) * (H - 60)]);
  const pts = P(data), lp = pts[pts.length - 1]; const l = (p) => p.map(n => n.map(x => x.toFixed(1)).join(',')).join(' ');
  return <svg viewBox={`0 0 ${W} ${H}`} width="100%"><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={col} stopOpacity=".45" /><stop offset="1" stopColor={col} stopOpacity="0" /></linearGradient></defs>
    {[0, 1, 2, 3, 4].map(i => { const y = H - 28 - i * (H - 60) / 4; return <g key={i}><line x1={m} x2={W - 10} y1={y} y2={y} stroke="rgba(127,140,170,.2)" /><text x="2" y={y + 3} fill="var(--mu)" fontSize="10">{Math.round(mn + (mx - mn) * i / 4)}</text></g>; })}
    {labels && [0, Math.floor((labels.length - 1) / 2), labels.length - 1].map(i => <text key={i} x={pts[i][0]} y={H - 8} fill="var(--mu)" fontSize="10" textAnchor={i === labels.length - 1 ? "end" : i === 0 ? "start" : "middle"}>{labels[i].slice(5)}</text>)}
    {data2 && <polyline fill="none" stroke={col2} strokeWidth="2" strokeDasharray="5 4" points={l(P(data2))} />}
    <path d={`M${pts.map(p => p.join(',')).join(' L')} L${lp[0]},${H - 28} L${pts[0][0]},${H - 28}Z`} fill="url(#ga)" /><polyline fill="none" stroke={col} strokeWidth="2.5" strokeLinejoin="round" points={l(pts)} /><circle cx={lp[0]} cy={lp[1]} r="5" fill={col} /></svg>;
}
const Bars = ({ rows }) => rows.map((a, i) => <div key={a[0]} style={{ marginBottom: 10 }}><div className="row sp"><span>{a[0]}</span><b>{a[1]}</b></div><div className="bar"><i style={{ width: Math.max(2, a[2]) + '%', background: PAL[i % 6] }} /></div></div>);
export function AdvAnalytics() {
  const [rng, setRng] = useState(14); const [camp, setCamp] = useState('all'); const [msg, setMsg, T] = useToast(); const [ready, setReady] = useState(false);
  useEffect(() => { try { const c = new URLSearchParams(location.search).get('c'); if (c) setCamp(c); } catch (e) {} setReady(true); }, []);
  const [list] = useLoad(() => advCampaigns(), []);
  const [d, err] = useLoad(() => (ready ? advAnalytics(camp, rng) : new Promise(() => {})), [camp, rng, ready]);
  if (err) return <Err m={err} />; if (!d) return <Loading />;
  const csv = () => { const b = new Blob(['day,views,joined\n' + d.daily.map(r => `${r.day},${r.views},${r.joined}`).join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'arena-analytics.csv'; a.click(); setMsg('CSV exported'); };
  const k = d.kpi; const title = camp === 'all' ? 'all campaigns' : (d.campaigns[0]?.title || camp);
  return (<div>{T}
    <div className="banner"><img className="gl art-gl" src={img('a-advertiser-analytics')} alt="" width="150" height="112" /><div><h1>Analytics</h1><p>{title} · last {d.days} days. Funnel, cohorts and audience from real participants.</p></div></div>
    <div className="chips" style={{ alignItems: 'center' }}>{[7, 14, 30].map(r => <span key={r} className={'chip' + (rng === r ? ' on' : '')} onClick={() => setRng(r)}>{r}d</span>)}<span className="chip" onClick={csv}>Export CSV</span>
      <select className="in" style={{ width: 'auto', minWidth: 190, padding: '6px 10px' }} value={camp} onChange={e => setCamp(e.target.value)}><option value="all">All campaigns</option>{(list?.items || []).map(c => <option key={c.id} value={c.id}>{c.title}</option>)}</select></div>
    <div className="grid g4" style={{ marginBottom: 14 }}>{[['Unique viewers', fmt(k.views, 0), fmt(k.impressions, 0) + ' views'], ['Participants', fmt(k.participants, 0), pct(k.participants, k.views) + '% of viewers'], ['Completion rate', k.completionRate + '%', fmt(k.completed, 0) + ' completed'], ['Pool spent', fmt(k.spent, 0) + ' @TICK@', 'of ' + fmt(k.pool, 0)]].map(x => <div className="card kpi" key={x[0]}><div className="l">{x[0]}</div><div className="v">{x[1]}</div><div className="mu" style={{ fontSize: 12 }}>{x[2]}</div></div>)}</div>
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr)' }} id="angrid"><div className="card neon"><h2>Joined per day <span className="mu" style={{ fontSize: 11, fontWeight: 400 }}>· dashed: unique viewers</span></h2><Area data={d.daily.map(r => r.joined)} data2={d.daily.map(r => r.views)} labels={d.daily.map(r => r.day)} /></div>
      <div className="card"><h2>Audience by country</h2>{d.regions.length ? <Bars rows={d.regions.map(r => [r.country, r.pct + '%', r.pct])} /> : <div className="mu">No participants yet.</div>}</div></div>
    <div className="grid g2" style={{ marginTop: 14 }}><div className="card"><h2>Funnel</h2><Bars rows={d.funnel.map(s => [s.label, `${fmt(s.n, 0)} · ${s.pctTop}%`, s.pctTop])} /><div className="mu" style={{ fontSize: 12 }}>Step conversion: {d.funnel.slice(1).map(s => s.pctPrev + '%').join(' → ')}</div></div>
      <div className="card"><h2>Cohorts by join week</h2>{d.cohorts.length ? <div className="tw"><table><thead><tr><th>Week</th><th>Users</th><th>Completed</th><th>Active +1w</th><th>Active +2w</th></tr></thead><tbody>{d.cohorts.map(c => <tr key={c.week}><td>{c.week.slice(5)}</td><td>{c.size}</td><td>{c.completedPct}%</td><td>{c.w1Pct}%</td><td>{c.w2Pct}%</td></tr>)}</tbody></table></div> : <div className="mu">Not enough data.</div>}</div></div>
    <div className="card" style={{ marginTop: 14 }}><h2>Quest steps</h2><div className="tw"><table><thead><tr><th>Step</th><th>Campaign</th><th>Submitted</th><th>Approved</th><th>Rate</th></tr></thead><tbody>{d.quests.map(z => <tr key={z.id}><td>{z.title}</td><td className="mu">{z.campaign}</td><td>{z.submitted}</td><td>{z.approved}</td><td>{pct(z.approved, z.submitted)}%</td></tr>)}{!d.quests.length && <tr><td colSpan={5} className="mu">No data.</td></tr>}</tbody></table></div></div>
  </div>);
}
