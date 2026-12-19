'use client';
import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Loading, useToast, Modal } from '@/components/ui';
import { fmt } from '@/lib/util';
import { img, ErrorState } from '@/components/fx';
import { admModeration, admDecide, admFraud, admScan, admUserAct, eMsg } from '@/lib/adm';

const useLoad = (fn, deps = []) => {
  const [d, setD] = useState(null); const [err, setErr] = useState(''); const [n, setN] = useState(0);
  useEffect(() => { let ok = true; setErr(''); fn().then(r => ok && setD(r)).catch(e => ok && setErr(eMsg(e))); return () => { ok = false; }; }, [...deps, n]); // eslint-disable-line
  return [d, err, () => setN(x => x + 1)];
};
const Err = ({ m }) => <div className="card" style={{ borderColor: 'var(--rd)' }}><b className="dn">Could not load</b><div className="mu" style={{ marginTop: 4 }}>{m}</div></div>;
const ACT = { approve: ['Approve', 'li', 'Approved'], reject: ['Reject', 'gh', 'Rejected'], ban: ['Reject + strike', 'gh', 'Rejected, strike added'] };
const tag = t => ({ campaign: 'v', submission: '' }[t]);
const riskCls = r => (r === 'High' ? 'dn' : r === 'Low' ? 'up' : '');
const ago = ts => { const s = (Date.now() - new Date(ts)) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + 'm ago' : s < 129600 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
const Banner = ({ icon, h, p }) => <div className="banner"><img className="gl art-gl sq" src={img(icon === shield ? 'i-admin' : 'i-settings')} alt="" width="104" height="104" /><div><h1>{h}</h1><p>{p}</p></div></div>;
const shield = <><path d="M50 8 L86 22 V52 C86 74 68 88 50 94 C32 88 14 74 14 52 V22Z" fill="none" stroke="#8b5cff" strokeWidth="6" /><path d="M34 50 L46 62 L68 38" fill="none" stroke="#2bff9a" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /></>;
const eye = <><circle cx="50" cy="50" r="12" fill="#ff3d8b" /><path d="M8 50 C24 22 76 22 92 50 C76 78 24 78 8 50Z" fill="none" stroke="#2de6d0" strokeWidth="6" /></>;

const PAGE = 15;
export default function Admin() {
  const [st, setSt] = useState('open'); const [type, setType] = useState(''); const [risk, setRisk] = useState(''); const [qq, setQq] = useState(''); const [q, setQ] = useState(''); const [off, setOff] = useState(0);
  const [msg, setMsg, T] = useToast(); const [busy, setBusy] = useState(false); const [dlg, setDlg] = useState(null); const [reason, setReason] = useState('');
  useEffect(() => { const t = setTimeout(() => { setQ(qq); setOff(0); }, 350); return () => clearTimeout(t); }, [qq]);
  const [d, err, reload] = useLoad(() => admModeration(st, type, { risk, q, limit: PAGE, offset: off }), [st, type, risk, q, off]);
  if (err) return <Err m={err} />; if (!d) return <Loading />;
  const decide = async () => {
    const { it, dec } = dlg; if (dec !== 'approve' && reason.trim().length < 3) { setMsg('Enter a reason (min 3 characters)'); return; }
    setBusy(true);
    try { await admDecide(it.id, dec, reason.trim() || undefined); setMsg(it.item + ': ' + ACT[dec][2]); setDlg(null); setReason(''); reload(); } catch (e) { setMsg(eMsg(e)); if (e.status === 409) { setDlg(null); reload(); } }
    setBusy(false);
  };
  const k = d.kpi; const pages = Math.max(1, Math.ceil(d.total / PAGE)), page = Math.floor(off / PAGE) + 1;
  const flt = setter => v => { setter(v); setOff(0); };
  return (<div>{T}
    <Banner icon={shield} h="Moderation" p="Campaign approvals and quest-proof checks. Every decision is written to the backend and the audit log." />
    <div className="grid g4" style={{ marginBottom: 14 }}>{[['Pending campaigns', k.pendingCampaigns], ['Pending quest proofs', k.pendingSubmissions], ['Flagged accounts', k.flaggedAccounts, 'dn'], ['Payouts on hold', fmt(k.heldPayouts || 0, 0) + ' @TICK@']].map(x => <div className="card kpi" key={x[0]}><div className="l">{x[0]}</div><div className={'v ' + (x[2] || '')}>{x[1]}</div></div>)}</div>
    <div className="chips" style={{ alignItems: 'center' }}>{[['Open', 'open'], ['Decided', 'done']].map(([n, v]) => <span key={v} className={'chip' + (st === v ? ' on' : '')} onClick={() => flt(setSt)(v)}>{n}</span>)}<span className="mu">|</span>{[['All', ''], ['Campaigns', 'campaign'], ['Quest proofs', 'submission']].map(([n, v]) => <span key={v} className={'chip' + (type === v ? ' on' : '')} onClick={() => flt(setType)(v)}>{n}</span>)}<span className="mu">|</span>{[['Any risk', ''], ['High', 'High'], ['Mid', 'Mid'], ['Low', 'Low']].map(([n, v]) => <span key={n} className={'chip' + (risk === v ? ' on' : '')} onClick={() => flt(setRisk)(v)}>{n}</span>)}<Link className="chip" href="/admin/fraud/">🕵️ Anti-fraud →</Link></div>
    <input className="in" placeholder="Search by user, campaign or reason…" value={qq} onChange={e => setQq(e.target.value)} style={{ marginBottom: 12 }} />
    <div className="grid" style={{ gap: 8 }}>
      {d.items.map(it => <div className="card" key={it.id} style={{ padding: 14 }}>
        <div className="row sp wrap" style={{ gap: 8 }}>
          <div style={{ minWidth: 0, flex: '1 1 240px' }}><span className={'tag ' + tag(it.type)}>{it.type === 'submission' ? 'quest proof' : it.type}</span> <b>{it.item}</b>
            <div className="mu" style={{ fontSize: 11, marginTop: 3 }}>{it.type === 'submission' ? it.campaign + ' · ' : it.by ? 'by ' + it.by + ' · ' : ''}{ago(it.createdAt)}</div></div>
          <div style={{ flex: '0 0 auto' }} className={riskCls(it.risk)}><b>{it.risk} {it.score}</b></div></div>
        <div className="mu" style={{ fontSize: 12.5, marginTop: 6 }}>{it.reason}{it.note ? ' · note: ' + it.note : ''}</div>
        {(it.proof?.url || it.type === 'campaign') && <div style={{ fontSize: 12.5, marginTop: 4, wordBreak: 'break-all' }}>{it.proof?.url ? <a href={it.proof.url} target="_blank" rel="noreferrer noopener" style={{ textDecoration: 'underline', color: 'var(--cy)' }}>{String(it.proof.url).replace(/^https?:\/\//, '')}</a> : <span className="mu">Pool {fmt(it.detail?.pool || 0, 0)} @TICK@ + fee {fmt(it.detail?.fee || 0, 0)}</span>}</div>}
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>{it.status === 'done' ? <span className={'tag ' + (it.decision === 'approved' ? 'l' : 'r')}>{it.decision}</span> : it.actions.map(a => <a key={a} className={'btn sm ' + ACT[a][1]} onClick={() => { setReason(''); setDlg({ it, dec: a }); }}>{ACT[a][0]}</a>)}</div></div>)}
      {!d.items.length && <div className="card mu" style={{ textAlign: 'center', padding: 22 }}>{st === 'open' ? 'Nothing to review for these filters.' : 'No decisions yet.'}</div>}
    </div>
    {d.total > PAGE && <div className="row" style={{ gap: 10, justifyContent: 'center', marginTop: 12 }}><a className="btn sm gh" style={off ? null : { opacity: .4 }} onClick={() => off && setOff(off - PAGE)}>← Prev</a><span className="mu">Page {page} / {pages} · {d.total} items</span><a className="btn sm gh" style={page < pages ? null : { opacity: .4 }} onClick={() => page < pages && setOff(off + PAGE)}>Next →</a></div>}
    {dlg && <Modal onClose={() => setDlg(null)} title={ACT[dlg.dec][0] + '?'}>
      <div style={{ marginBottom: 8 }}><b>{dlg.it.item}</b></div>
      {dlg.dec === 'ban' && <div className="mu" style={{ fontSize: 12.5, marginBottom: 8 }}>The proof is rejected, the user gets a strike, pending rewards are voided. 3 strikes put payouts on hold.</div>}
      {dlg.dec === 'approve' && dlg.it.type === 'submission' && <div className="mu" style={{ fontSize: 12.5, marginBottom: 8 }}>XP and @CUR@ reward will be credited to the user.</div>}
      {dlg.dec === 'approve' && dlg.it.type === 'campaign' && <div className="mu" style={{ fontSize: 12.5, marginBottom: 8 }}>The campaign goes live immediately.</div>}
      {dlg.dec === 'reject' && dlg.it.type === 'campaign' && <div className="mu" style={{ fontSize: 12.5, marginBottom: 8 }}>The escrow is returned to the advertiser.</div>}
      <div className="fld"><label>{dlg.dec === 'approve' ? 'Comment (optional)' : 'Reason (required, visible in the audit log)'}</label><textarea className="in" rows={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></div>
      <div className="row" style={{ gap: 8 }}><a className={'btn ' + (dlg.dec === 'approve' ? 'li' : 'gh')} onClick={() => !busy && decide()}>{busy ? '…' : 'Confirm'}</a><a className="btn gh" onClick={() => setDlg(null)}>Cancel</a></div></Modal>}
  </div>);
}

const KIND = { device_cluster: ['Same device + IP', 'p'], ip_cluster: ['Shared IP', 'o'], wallet_farm: ['Many wallets', 'v'], burst: ['Submission burst', 'r'], dup_proof: ['Duplicate proof', 'r'] };
export function AdminFraud() {
  const [msg, setMsg, T] = useToast(); const [busy, setBusy] = useState('');
  const [d, err, reload] = useLoad(() => admFraud());
  if (err) return <Err m={err} />; if (!d) return <Loading />;
  const run = async (fn, ok) => { setBusy('x'); try { const r = await fn(); setMsg(typeof ok === 'function' ? ok(r) : ok); reload(); } catch (e) { setMsg(eMsg(e)); } setBusy(''); };
  const ua = (u, a, ok) => run(() => admUserAct(u.id, a, 'admin'), ok || 'Done');
  const k = d.kpi;
  return (<div>{T}
    <Banner icon={eye} h="Anti-fraud" p={d.rules} />
    <div className="grid g4" style={{ marginBottom: 14 }}>{[['Flagged accounts', k.flagged, 'dn'], ['Clusters', k.clusters], ['With strikes', k.struck], ['Payouts held / banned', k.held + ' / ' + k.banned]].map(x => <div className="card kpi" key={x[0]}><div className="l">{x[0]}</div><div className={'v ' + (x[2] || '')}>{x[1]}</div></div>)}</div>
    <div className="row wrap" style={{ marginBottom: 12, gap: 8 }}><a className="btn" onClick={() => !busy && run(admScan, r => `Scan done: ${r.newFlags} new flags`)}>{busy ? '…' : '🔍 Run detection now'}</a><Link className="btn gh" href="/admin/moderation/">← Moderation</Link><span className="mu" style={{ fontSize: 12 }}>Detection runs automatically every 15 minutes: device / IP / wallets / bursts / duplicate proofs.</span></div>
    <div className="grid g2" style={{ alignItems: 'start' }}>
      {d.clusters.map(c => <div className="card" key={c.key}><div className="row sp" style={{ marginBottom: 6 }}><span className={'tag ' + (KIND[c.kind]?.[1] || '')}>{KIND[c.kind]?.[0] || c.kind}</span><b className={c.score >= 60 ? 'dn' : ''}>score {c.score}</b></div>
        <div className="mu" style={{ fontSize: 12, marginBottom: 8, wordBreak: 'break-all' }}>{Object.entries(c.evidence || {}).map(([a, b]) => `${a}: ${b}`).join(' · ')}</div>
        {c.users.map(u => <div className="row sp wrap" key={u.id} style={{ padding: '7px 0', borderTop: '1px solid var(--bd)', gap: 6 }}><span><b>{u.handle}</b> <span className="mu" style={{ fontSize: 11 }}>{u.country || ''} · strikes {u.strikes}{u.banned ? ' · banned' : ''}{u.payoutsHeld ? ' · payouts held' : ''}</span></span>
          <span className="row" style={{ gap: 6 }}><a className="btn sm gh" onClick={() => !busy && ua(u, 'dismiss', 'Marked as clean')}>Clean</a><a className="btn sm gh" onClick={() => !busy && ua(u, 'strike', 'Strike added: pending rewards voided')}>Strike</a><a className="btn sm dn" onClick={() => !busy && confirm('Ban ' + u.handle + '?') && ua(u, 'ban', 'Banned')}>Ban</a></span></div>)}</div>)}
      {!d.clusters.length && <div className="card mu">No open flags. Everything looks clean.</div>}
    </div>
    <div className="card" style={{ marginTop: 14 }}><h2>Accounts with strikes</h2><div className="tw"><table><thead><tr><th>Account</th><th>Strikes</th><th>Status</th><th>Note</th><th /></tr></thead><tbody>
      {d.strikes.map(s => <tr key={s.id}><td><b>{s.handle}</b></td><td className={s.strikes >= k.maxStrikes ? 'dn' : ''}>{s.strikes} / {k.maxStrikes}</td><td>{s.banned ? <span className="tag r">banned</span> : s.payoutsHeld ? <span className="tag o">payouts held</span> : <span className="tag">watch</span>}</td><td className="mu" style={{ whiteSpace: 'normal' }}>{s.note}</td>
        <td><div className="row" style={{ gap: 6 }}><a className="btn sm gh" onClick={() => !busy && ua(s, 'clear', 'Strikes cleared')}>Clear strikes</a>{s.banned && <a className="btn sm gh" onClick={() => !busy && ua(s, 'unban', 'Unbanned')}>Unban</a>}</div></td></tr>)}
      {!d.strikes.length && <tr><td colSpan={5} className="mu">No strikes.</td></tr>}</tbody></table></div></div>
  </div>);
}
