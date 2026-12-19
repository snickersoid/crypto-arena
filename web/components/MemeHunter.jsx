'use client';
import { useState } from 'react';
import { usePoll, useAsync, Loading, Modal, ago } from '@/components/ui';
import { big as big0, fmt } from '@/lib/util';
import { getMeme, getMemeAlerts, getMemePool, err2 } from '@/lib/live2';

const big = n => (n >= 1000 ? big0(n) : fmt(n, 2));
const RK = { low: ['Low', 'l'], mid: ['Medium', 'o'], high: ['High', 'r'] };
const SORTS = [['score', 'Top score'], ['new', 'Newest'], ['volume', 'Volume 1h'], ['safe', 'Safest']];
const NETC = { solana: '#9945ff', eth: '#627eea', base: '#2b6bff', bsc: '#f0b90b', ton: '#27a7e7' };
const AK = { fresh_clean: ['✅', 'l'], danger: ['⚠', 'r'], surge: ['🚀', 'o'] };
const age = m => (m < 90 ? m + 'm' : m < 2880 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd');
const pxs = n => (n >= 1 ? fmt(n, 3) : n >= 0.01 ? fmt(n, 4) : n === 0 ? '0' : n.toExponential(2));
const chs = n => (Math.abs(n) >= 10000 ? (n > 0 ? '+' : '') + big(Math.round(n)) : (n >= 0 ? '+' : '') + fmt(n, 0)) + '%';
const Score = ({ v }) => <span style={{ display: 'inline-grid', placeItems: 'center', width: 38, height: 26, borderRadius: 8, fontWeight: 800, fontSize: 13, color: '#04130b', background: v >= 60 ? '#2bff9a' : v >= 35 ? '#ffd75a' : '#ff8a9c' }}>{v}</span>;

export default function MemeHunter() {
  const [net, setNet] = useState(''); const [sort, setSort] = useState('score'); const [risk, setRisk] = useState(''); const [pid, setPid] = useState(null);
  const [d, err] = usePoll(() => getMeme({ net, sort, risk, limit: 30, minLiq: 3000 }), 30000, [net, sort, risk]);
  const [al] = usePoll(() => getMemeAlerts().catch(() => ({ items: [] })), 45000, []);
  return (
    <div style={{ marginBottom: 8 }}>
      <div className="row sp wrap" style={{ margin: '26px 0 6px' }}><h2 style={{ fontSize: 20 }}>🎯 Meme Hunter <span className="tag o" style={{ marginLeft: 6 }}>live</span></h2>
        <span className="mu" style={{ fontSize: 12 }}>{d ? `${d.total} fresh pools in 72h · ${d.highRisk} high risk · updated ${d.updatedAt ? ago(d.updatedAt) : 'demo data'}` : ''}</span></div>
      <p className="mu" style={{ fontSize: 12, marginBottom: 10 }}>New DEX pools scored 0-100 from liquidity, momentum, unique buyers, freshness and buy pressure, minus a risk penalty. A heuristic, not advice.</p>
      {al?.items?.length > 0 && <div className="hscroll" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8, marginBottom: 8 }}>{al.items.slice(0, 8).map(a => { const k = AK[a.kind] || ['•', '']; return <div key={a.id} className="ex" style={{ flex: '0 0 auto', maxWidth: 300, alignItems: 'flex-start', cursor: 'pointer', gap: 8 }} onClick={() => setPid(a.poolId)}><span className={'tag ' + k[1]}>{k[0]}</span><div><b style={{ fontSize: 12.5 }}>{a.title}</b><div className="mu" style={{ fontSize: 11 }}>{ago(a.ts)} · {a.body}</div></div></div>; })}</div>}
      <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
        <div className="pills">{[['', 'All nets'], ['solana', 'Solana'], ['eth', 'Ethereum'], ['base', 'Base'], ['bsc', 'BNB'], ['ton', 'TON']].map(([k, n]) => <span key={k} className={'pl bd' + (net === k ? ' on' : '')} onClick={() => setNet(k)}>{n}</span>)}</div>
        <div className="pills" style={{ marginLeft: 'auto' }}>{SORTS.map(([k, n]) => <span key={k} className={'pl bd' + (sort === k ? ' on' : '')} onClick={() => setSort(k)}>{n}</span>)}</div>
        <div className="pills">{[['', 'Any risk'], ['low', 'Low'], ['mid', 'Medium'], ['high', 'High']].map(([k, n]) => <span key={k} className={'pl bd' + (risk === k ? ' on' : '')} onClick={() => setRisk(k)}>{n}</span>)}</div></div>
      <div className="panel"><div className="tw"><table className="tbl"><thead><tr><th>Score</th><th>Pool</th><th>Age</th><th>Liquidity</th><th>Vol 1h</th><th>1h</th><th>Buyers</th><th>Buys/Sells</th><th>Risk</th></tr></thead>
        <tbody>{(d?.items || []).map(p => <tr key={p.id} className="rk" onClick={() => setPid(p.id)}><td><Score v={p.score} /></td><td><div className="tok"><span className="ci" style={{ background: NETC[p.net] || '#555' }}>{p.symbol[0]}</span><div><b>{p.symbol}</b> <span className="mu" style={{ fontSize: 11 }}>{p.netName}</span>{p.demo && <span className="tag v" style={{ marginLeft: 4 }}>demo</span>}</div></div></td><td>{age(p.ageMin)}</td><td>${big(p.liquidity)}</td><td>${big(p.vol1h)}</td><td className={p.ch1h >= 0 ? 'up' : 'dn'}>{chs(p.ch1h)}</td><td>{p.buyers1h}</td><td>{p.buys1h}/{p.sells1h}</td><td><span className={'tag ' + RK[p.riskLevel][1]}>{RK[p.riskLevel][0]} {p.risk}</span></td></tr>)}</tbody></table>
        {!d && !err && <Loading />}{err && <div className="mu" style={{ padding: 20, textAlign: 'center' }}>{err2({ message: err })}</div>}{d && !d.items.length && <div className="mu" style={{ padding: 20, textAlign: 'center' }}>No pools match these filters</div>}</div></div>
      {pid && <PoolModal id={pid} onClose={() => setPid(null)} />}
    </div>
  );
}
function PoolModal({ id, onClose }) {
  const [p, , e] = useAsync(() => getMemePool(id), [id]);
  return <Modal onClose={onClose} title={p ? `${p.symbol} · ${p.netName}` : 'Pool'}>{e ? <div className="mu">Pool not found</div> : !p ? <Loading /> : <>
    <div className="row sp"><div className="row"><Score v={p.score} /><b style={{ fontSize: 18 }}>{p.name}</b></div><span className={'tag ' + RK[p.riskLevel][1]}>Risk {p.risk}/100</span></div>
    <div className="grid g2" style={{ gap: 8, margin: '12px 0' }}>{[['Price', '$' + pxs(p.price)], ['Liquidity', '$' + big(p.liquidity)], ['FDV', p.fdv ? '$' + big(p.fdv) : '—'], ['Volume 24h', '$' + big(p.vol24h)], ['Change 1h', chs(p.ch1h)], ['Age', age(p.ageMin)], ['Unique buyers 1h', p.buyers1h], ['Buys / sells 1h', p.buys1h + ' / ' + p.sells1h]].map(([a, b]) => <div className="ex" key={a} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}><small className="mu">{a}</small><b>{b}</b></div>)}</div>
    <h3 style={{ margin: '4px 0 6px' }}>Risk flags</h3>{(p.flags || []).map((f, i) => <div className="ptsrow" key={i}><span><span className={f[0] === 'bad' ? 'dn' : f[0] === 'warn' ? '' : 'up'}>●</span> {f[1]}</span></div>)}
    {p.check?.checks?.length > 0 && <><h3 style={{ margin: '12px 0 6px' }}>Contract check {p.check.source?.length ? <span className="mu" style={{ fontSize: 11 }}>· {p.check.source.join(', ')}</span> : null}</h3>{p.check.checks.map((f, i) => <div className="ptsrow" key={i}><span><span className={f[0] === 'bad' ? 'dn' : f[0] === 'warn' ? '' : f[0] === 'ok' ? 'up' : 'mu'}>●</span> {f[1]}</span></div>)}</>}
    {p.address && <div className="mu" style={{ fontSize: 11, marginTop: 10, wordBreak: 'break-all' }}>{p.address}</div>}
    {p.explorer && <a className="btn gh sm" style={{ marginTop: 10, display: 'inline-block' }} href={p.explorer} target="_blank" rel="noreferrer">Open on GeckoTerminal ↗</a>}</>}</Modal>;
}
