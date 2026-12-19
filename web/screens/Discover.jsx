'use client';
import { useState } from 'react';
import { tk } from '@/lib/currency';
import { getCampaign, getTokens, getToken, submitQuest, claimDaily, errMsg } from '@/lib/api';
import { Skin, Countdown, useAsync, usePoll, Loading, Modal, Spark, useToast } from '@/components/ui';
import MemeHunter from "@/components/MemeHunter";
import { set } from '@/lib/store';
import { big, px, fmt } from '@/lib/util';
import { Cr, Ic, Empty, ErrorState, img } from '@/components/fx';

const LISTS = [['trending', 'Trending'], ['new', 'New pairs'], ['gainers', 'Gainers'], ['losers', 'Losers'], ['top', 'Top']];
const RISK = { low: 'l', medium: 'o', high: 'r' };
export default function Discover() {
  const [camp, setCamp] = usePoll(() => getCampaign('a-1'), 8000, []); const [list, setList] = useState('trending'); const [q, setQ] = useState(''); const [tokId, setTokId] = useState(null);
  const [toks] = usePoll(() => getTokens(list, q.length > 1 ? q : ''), 20000, [list, q]); const [msg, setMsg, T] = useToast(); const [proof, setProof] = useState(null);
  const rows = (toks?.items || []).filter(t => !q || (t.symbol + t.name).toLowerCase().includes(q.toLowerCase()));
  const c = camp; const qs = c?.quests || [];
  const act = async a => {
    if (a.myStatus) return;
    if (!a.auto && !proof) return setProof(a);
    try { const r = await submitQuest(a.id, proof?.url ? { url: proof.url } : {}); setProof(null); setMsg(r.status === 'approved' ? `Done! +${r.xp} XP` : 'Submitted for review'); } catch (e) { setMsg(errMsg(e)); }
  };
  return (
    <Skin k="s-gray">{T}<style>{`@media(max-width:760px){.l3t{grid-template-columns:minmax(0,1fr)!important}.l3b{flex-wrap:wrap;gap:8px}}`}</style>
      <div className="row wrap" style={{ marginBottom: 14 }}><input className="in" style={{ maxWidth: 340, borderRadius: 99 }} placeholder="Search tokens" aria-label="Search tokens" value={q} onChange={e => setQ(e.target.value)} />
        <div className="row" style={{ marginLeft: 'auto' }}><div className="ex" style={{ padding: '8px 14px', background: 'linear-gradient(90deg,rgba(18,217,138,.22),var(--sk2))' }}><div><small className="mu">Daily bonus</small><div><b>50–350 @TICK@</b></div></div><span className="tag" style={{ marginLeft: 14, cursor: 'pointer' }} onClick={async () => { try { const r = await claimDaily(); setMsg(`+${r.amount} @TICK@, streak ${r.streak}`); } catch (e) { setMsg(errMsg(e)); } }}>Claim</span></div></div></div>
      <div className="l3b"><div><small className="mu">Campaign</small><h1>{c?.title || '…'}</h1></div><div className="row"><button className="btn gh sm" onClick={() => setMsg(c?.description || 'Complete activations to earn XP and @CUR@')}>Rules</button><button className="btn gh sm" onClick={() => { navigator.clipboard?.writeText(location.href); setMsg('Link copied'); }}>Share</button></div></div>
      <div className="l3t"><div><div className="dt">ENDS<b>{c?.endsAt ? new Date(c.endsAt).getUTCDate() : '–'}</b></div><div><b>{c?.endsAt ? new Date(c.endsAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</b><div className="mu" style={{ fontSize: 12 }}>{c?.endsAt ? <Countdown ts={new Date(c.endsAt).getTime()} fmt="dhm" /> : ''}</div></div><span className="tag l" style={{ marginLeft: 'auto' }}>● {c?.status === 'active' ? 'Live' : c?.status}</span></div>
        <div><div className="dots" style={{ gap: 0 }}><span style={{ background: '#2de6d0', marginRight: -8 }}>A</span><span style={{ background: '#8b5cff' }}>B</span></div><div><small className="mu">Participants</small><div><b style={{ fontSize: 20 }}>{c?.participants ?? 0}</b></div></div></div>
        <div><Cr s={30} /><div><small className="mu">Total Rewards Pool</small><div><b>{c ? fmt(c.rewardPool, 0) + ' ' + tk(c.rewardToken) : ''}</b></div></div><img style={{ marginLeft: 'auto' }} src={img('b-season')} alt="" width="56" height="56" /></div></div>
      <h2 style={{ fontSize: 20, margin: '6px 0 12px' }}>{qs.length} Activations</h2>
      {!c ? <Loading rows={3} cards={3} /> : <div className="acts">{qs.map((a, ai) => <div className="act" key={a.id}><div className="im" style={{ background: `radial-gradient(circle at 50% 40%,hsla(${(ai * 67 + 20) % 360},90%,58%,.45),transparent 60%),var(--sk3)` }}><span className="tg">{a.auto ? 'Auto' : 'Manual'}</span><img className="actart" src={img('a-quests')} alt="" style={{ filter: `hue-rotate(${(ai * 47) % 360}deg) saturate(1.1)` }} /></div>
        <div className="row" style={{ margin: '12px 0 4px' }}><span className="tag o">Arena</span>{a.myStatus && <span className={'tag ' + (a.myStatus === 'approved' ? 'l' : 'v')}>{a.myStatus}</span>}</div><b style={{ fontSize: 17 }}>{a.title}</b>
        <div className="seg">{[0, 1, 2].map(i => <i key={i} style={a.myStatus === 'approved' || (a.myStatus && i === 0) ? { background: 'var(--ok)' } : null} />)}</div>
        <div className="ft"><div><b>+{a.xpReward} XP</b><div className="mu" style={{ fontSize: 11 }}>{a.rewardCrown ? '+' + a.rewardCrown + ' @TICK@' : 'XP only'}</div></div>
          <a className={'btn sm' + (a.myStatus ? ' gh' : '')} onClick={() => act(a)}>{a.myStatus === 'approved' ? 'Done ✓' : a.myStatus ? 'In review' : 'Start'}</a></div></div>)}</div>}

      <MemeHunter />
      <h2 style={{ fontSize: 20, margin: '26px 0 6px' }}>Token discovery</h2>
      <div className="pills" style={{ marginBottom: 10 }}>{LISTS.map(([k, n]) => <span key={k} className={'pl bd' + (list === k ? ' on' : '')} onClick={() => setList(k)}>{n}</span>)}</div>
      <div className="panel"><div className="tw"><table className="tbl"><thead><tr><th>#</th><th>Token</th><th>Price</th><th>1h</th><th>24h</th><th>7d</th><th>Market cap</th><th>Volume 24h</th><th>Risk</th><th>7d chart</th></tr></thead>
        <tbody>{rows.map((t, i) => <tr key={t.id} className="rk" onClick={() => setTokId(t.id)}><td className="mu">{i + 1}</td><td><div className="tok">{t.logo ? <img src={t.logo} alt="" width="24" height="24" style={{ borderRadius: '50%' }} loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="ci" style={{ background: '#4f7bff' }}>{t.symbol[0]}</span>}<div><b>{t.symbol}</b> <span className="mu">{(t.name || '').slice(0, 18)}</span> {t.chain && <span className="tag v">{t.chain}</span>}</div></div></td><td>${px(t.price)}</td><td className={t.ch1h >= 0 ? 'up' : 'dn'}>{t.ch1h != null ? fmt(t.ch1h, 1) + '%' : '—'}</td><td className={t.ch24 >= 0 ? 'up' : 'dn'}>{t.ch24 != null ? (t.ch24 >= 0 ? '+' : '') + fmt(t.ch24, 1) + '%' : '—'}</td><td className={t.ch7d >= 0 ? 'up' : 'dn'}>{t.ch7d != null ? fmt(t.ch7d, 1) + '%' : '—'}</td><td>{t.mcap ? '$' + big(t.mcap) : '—'}</td><td>{t.vol24h ? '$' + big(t.vol24h) : '—'}</td><td><span className={'tag ' + (RISK[t.risk] || '')}>{t.risk || '—'}</span></td><td style={{ width: 110 }}>{t.spark?.length > 3 ? <Spark data={t.spark} h={30} w={100} color={t.ch24 >= 0 ? '#2bff9a' : '#ff5470'} /> : ''}</td></tr>)}</tbody></table>{!toks && <div style={{ padding: 14 }}><Loading rows={6} /></div>}{toks && !rows.length && <Empty icon="discover" title="No tokens found" hint="Try another list or a different search." />}</div></div>
      {tokId && <TokenModal id={tokId} onClose={() => setTokId(null)} />}
      {proof && <Modal onClose={() => setProof(null)} title={proof.title}><div className="mu" style={{ marginBottom: 8 }}>Paste a link or handle as proof. A moderator verifies manual quests.</div><input className="in" placeholder="https://x.com/you/status/…" onChange={e => setProof({ ...proof, url: e.target.value })} /><a className="btn full" style={{ marginTop: 10 }} onClick={() => { if (!proof.url) return setMsg('Add a proof link'); setProof(p => ({ ...p })); act({ ...proof, auto: true }); }}>Submit</a></Modal>}
    </Skin>
  );
}
function TokenModal({ id, onClose }) {
  const [t] = useAsync(() => getToken(id), [id]);
  const ch = t?.chart; const data = Array.isArray(ch) ? ch.map(x => Array.isArray(x) ? x[1] : x.p ?? x.price ?? x) : t?.spark;
  return <Modal onClose={onClose} title={t ? `${t.symbol} · ${t.name}` : 'Token'}>{!t ? <Loading /> : <>
    <div className="row sp"><b style={{ fontSize: 26 }}>${px(t.price)}</b><span className={t.ch24 >= 0 ? 'up' : 'dn'}>{t.ch24 >= 0 ? '+' : ''}{fmt(t.ch24 ?? 0, 1)}% 24h</span></div>
    {data?.length > 3 ? <Spark data={data} color={t.ch24 >= 0 ? '#2bff9a' : '#ff5470'} h={90} /> : <div className="mu" style={{ padding: 20, textAlign: 'center' }}>No chart yet</div>}
    <div className="grid g2" style={{ gap: 8, margin: '10px 0' }}>{[['Market cap', t.mcap ? '$' + big(t.mcap) : '—'], ['Volume 24h', t.vol24h ? '$' + big(t.vol24h) : '—'], ['Rank', t.rank ?? '—'], ['Liquidity', t.liquidity ? '$' + big(t.liquidity) : '—']].map(([a, b]) => <div className="ex" key={a} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}><small className="mu">{a}</small><b>{b}</b></div>)}</div>
    <div className="row wrap" style={{ gap: 6 }}><span className={'tag ' + (RISK[t.risk] || '')}>Risk: {t.risk}</span>{(t.tags || []).map(f => <span key={f} className="tag v">{f}</span>)}{t.chain && <span className="tag">{t.chain}</span>}</div>
    {t.address && <div className="mu" style={{ fontSize: 11, marginTop: 8, wordBreak: 'break-all' }}>{t.address}</div>}
    {t.pools?.length > 0 && <><h3 style={{ margin: '12px 0 6px' }}>Pools</h3>{t.pools.map((p, i) => <div className="ptsrow" key={i}><span>{p.dex} · {p.pair || p.name}</span><b>${big(p.liquidityUsd ?? p.liquidity ?? 0)}</b></div>)}</>}</>}</Modal>;
}
