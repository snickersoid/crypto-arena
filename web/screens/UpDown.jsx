'use client';
import { Flash } from '@/components/fx';
import { useEffect, useMemo, useState } from 'react';
import { useS } from '@/lib/store';
import { getRounds, getRound, getMy, joinPredict, errMsg } from '@/lib/api';
import { getSeries, seedSeries } from '@/lib/mock';
import { Skin, useNow, usePoll, useToast } from '@/components/ui';
import { COIN, fmt, px } from '@/lib/util';

const AS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE']; const META = { BNB: ['#f0b90b', 'B'], XRP: ['#23292f', 'X'], DOGE: ['#c2a633', 'Ð'] };
const ci = a => (COIN[a] ? [COIN[a][0], COIN[a][1]] : META[a]);
const smooth = pts => { let d = `M${pts[0][0]},${pts[0][1]}`; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], cx = (a[0] + b[0]) / 2; d += ` C${cx},${a[1]} ${cx},${b[1]} ${b[0]},${b[1]}`; } return d; };
const STAKES = [10, 50, 100, 250];
function Chart({ asset, lockAt, ref0 }) {
  const W = 720, H = 300, L = 70, R = 14, T = 14, B = 34; const now = Date.now(); const span = 60000;
  const t0 = now - span; const data = getSeries(asset).filter(d => d[0] >= t0);
  if (data.length < 2) return <div className="mu" style={{ padding: 40, textAlign: 'center' }}>Waiting for live prices…</div>;
  const ps = data.map(d => d[1]).concat(ref0 ? [ref0] : []); const a = Math.min(...ps), b = Math.max(...ps); const pad = Math.max((b - a) * .3, a * .00005); const mn = a - pad, mx = b + pad;
  const X = t => L + (t - t0) / span * (W - L - R), Y = v => T + (mx - v) / (mx - mn) * (H - T - B);
  const pts = data.map(d => [X(d[0]), Y(d[1])]); const last = pts.at(-1); const up = ref0 ? data.at(-1)[1] >= ref0 : data.at(-1)[1] >= data[0][1]; const col = up ? '#2bd37b' : '#ff8a24';
  return <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ marginTop: 8 }}>
    {Array.from({ length: 6 }, (_, i) => { const v = mx - i * (mx - mn) / 5, y = Y(v); return <g key={i}><line x1={L} x2={W - R} y1={y} y2={y} stroke="rgba(127,140,170,.18)" strokeDasharray="2 4" /><text x="4" y={y + 4}>{px(v)}</text></g>; })}
    {[0, 15, 30, 45, 60].map(s => <g key={s}><line y1={T} y2={H - B} x1={X(t0 + s * 1000)} x2={X(t0 + s * 1000)} stroke="rgba(127,140,170,.12)" strokeDasharray="2 4" /><text x={X(t0 + s * 1000) - 10} y={H - 12}>-{60 - s}s</text></g>)}
    {ref0 && <line x1={L} x2={W - R} y1={Y(ref0)} y2={Y(ref0)} stroke="rgba(255,255,255,.55)" strokeDasharray="6 5" />}
    {lockAt && lockAt > t0 && lockAt < now + 5000 && <g><line x1={X(lockAt)} x2={X(lockAt)} y1={T} y2={H - B} stroke="#8b5cff" strokeWidth="1.5" /><text x={X(lockAt) + 4} y={T + 10} style={{ fill: '#b99bff' }}>lock</text></g>}
    <defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={col} stopOpacity=".35" /><stop offset="1" stopColor={col} stopOpacity="0" /></linearGradient></defs>
    <path d={`${smooth(pts)} L${last[0]},${H - B} L${pts[0][0]},${H - B}Z`} fill="url(#lg)" /><path d={smooth(pts)} fill="none" stroke={col} strokeWidth="2.4" />
    <circle cx={last[0]} cy={last[1]} r="6" fill="#8b7bff" stroke="#fff" strokeWidth="2" />
  </svg>;
}
export default function UpDown() {
  const prices = useS(s => s.prices); useS(s => s.tick); const now = useNow(500);
  const [asset, setAsset] = useState('BTC'); const [tc, setTc] = useState('30s'); const [stake, setStake] = useState(50); const [msg, setMsg, T] = useToast();
  const [data] = usePoll(() => getRounds({ kind: 'updown' }), 2500, []);
  const [hist] = usePoll(() => getRounds({ kind: 'updown', asset, status: 'settled', limit: 12 }), 6000, [asset]);
  const [my, setMy] = usePoll(() => getMy(40), 4000, []);
  const all = data?.items || [];
  const open = all.find(r => r.asset === asset && r.timeClass === tc && r.status === 'open');
  const locked = all.filter(r => r.asset === asset && r.timeClass === tc && r.status === 'locked').sort((a, b) => +new Date(a.closeAt) - +new Date(b.closeAt))[0];
  const main = open || locked;
  useEffect(() => { if (main) getRound(main.id).then(r => seedSeries(asset, r.series)).catch(() => {}); }, [asset, main?.id]);
  const p = prices?.[asset]?.p; const ch = prices?.[asset]?.ch;
  const lockLeft = open ? Math.max(0, (new Date(open.lockAt) - now) / 1000) : 0; const closeLeft = main ? Math.max(0, (new Date(main.closeAt) - now) / 1000) : 0;
  const mine = open?.myEntry; const refPrice = locked?.openPrice ?? null;
  const up = refPrice && p ? p >= refPrice : null;
  const jp = async dir => { try { await joinPredict({ roundId: open.id, choice: dir, stake }); setMsg(`Joined ${dir.toUpperCase()} · ${stake} @TICK@`); } catch (e) { setMsg(errMsg(e)); } };
  const past = (hist?.items || []).map(r => r.result?.direction).filter(Boolean).reverse();
  const myRes = (my?.items || []).filter(k => k.kind === 'updown').slice(0, 6);
  const cardRound = a => all.find(r => r.asset === a && r.timeClass === tc && r.status === 'open');
  return (
    <Skin k="s-vio">{T}
      <div className="grid g3 udcs" style={{ gap: 14 }}>
        {AS.slice(0, 3).map(a => { const r = cardRound(a); const [c, g] = ci(a); const m = r?.myEntry; return <div key={a} className={'udc' + (a === asset ? ' sel' : '')} onClick={() => setAsset(a)} style={{ cursor: 'pointer' }}>
          <div className="row"><span className="ci" style={{ background: c, width: 28, height: 28 }}>{g}</span><b>{a}</b><span className="mu" style={{ fontSize: 12 }}>${prices?.[a] ? px(prices[a].p) : '…'}</span>{m && <span className="up" style={{ marginLeft: 'auto', fontSize: 12 }}>● Joined {m.choice}</span>}</div>
          <div className="bx"><div className="st"><span>Current</span><span style={{ color: m ? 'var(--ye)' : '#2bff9a' }}>{m ? 'In progress' : r ? 'Open to join' : 'Next round…'}</span></div><div className="ro"><span>👤 {r?.entries ?? 0}</span><span>Prize: <em>{r ? fmt(r.prizePool, 1) : '0.0'}</em></span></div></div>
          <div className="bx"><div className="st"><span>Closes entries in {r ? Math.ceil(Math.max(0, (new Date(r.lockAt) - now) / 1000)) : '–'}s</span></div><div className={'jbtn' + (a === asset ? ' on' : '')}><i className="rdo" />{a === asset ? 'Selected' : 'Choose ' + a}</div></div></div>; })}
      </div>
      <div className="pills" style={{ margin: '14px 0 0' }}><b>Asset:</b>{AS.map(a => <span key={a} className={'pl bd' + (a === asset ? ' on' : '')} onClick={() => setAsset(a)}>{a}</span>)}<b style={{ marginLeft: 12 }}>Window:</b>{['30s', '60s'].map(t => <span key={t} className={'pl bd' + (t === tc ? ' on' : '')} onClick={() => setTc(t)}>{t}</span>)}</div>
      <div className="bigc">
        <div className="row sp wrap"><div className="row wrap"><div className="av" style={{ width: 46, height: 46, background: ci(asset)[0], fontSize: 22, color: '#fff' }}>{ci(asset)[1]}</div>
          <div><b style={{ fontSize: 16 }}>{asset}, round {main ? '#' + main.id : '…'}</b><div style={{ fontSize: 12, color: 'var(--mu)' }}>{main ? `${main.entries} players · prize ${fmt(main.prizePool, 1)} @TICK@` : 'waiting for next round'}</div></div>
          <div style={{ marginLeft: 18 }}><div className="mu" style={{ fontSize: 12 }}>{refPrice ? 'Start price' : 'Price now'}</div><b style={{ fontSize: 17 }}>{refPrice ? px(refPrice) : p ? px(p) : '…'}</b></div>
          <div style={{ marginLeft: 14 }}><div className="mu" style={{ fontSize: 12 }}>Current price</div><b style={{ fontSize: 17, color: up === null ? 'inherit' : up ? '#2bff9a' : '#ff6a4a' }}>{p ? <Flash v={p}>{px(p)}</Flash> : '…'}</b> {ch != null && <span className={ch >= 0 ? 'up' : 'dn'} style={{ fontSize: 12 }}>{ch >= 0 ? '▲' : '▼'} {Math.abs(ch).toFixed(2)}% 24h</span>}</div></div>
          <div className="pillbox"><span>👥 {main?.entries ?? 0}</span><span className="tm">{open ? `JOIN ${Math.ceil(lockLeft)}s` : locked ? `0:${String(Math.ceil(closeLeft)).padStart(2, '0')}` : '—'}</span></div></div>
        <Chart asset={asset} lockAt={open ? new Date(open.lockAt).getTime() : null} ref0={refPrice} />
        <div className="row wrap upbar" style={{ marginTop: 10, justifyContent: 'center', gap: 10 }}>
          <div className="pills"><b>Stake:</b>{STAKES.map(v => <span key={v} className={'pl bd' + (stake === v ? ' on' : '')} onClick={() => setStake(v)}>{v} @TICK@</span>)}</div>
          <a className="btn up" onClick={() => open && !mine && jp('up')} style={{ opacity: open && !mine ? 1 : .45 }}>▲ UP {mine?.choice === 'up' ? '✓' : ''}</a>
          <a className="btn dn" onClick={() => open && !mine && jp('down')} style={{ opacity: open && !mine ? 1 : .45 }}>▼ DOWN {mine?.choice === 'down' ? '✓' : ''}</a>
        </div>
        <div className="mu" style={{ textAlign: 'center', fontSize: 12, marginTop: 6 }}>{mine ? `Your pick: ${mine.choice.toUpperCase()} · ${mine.stake} @TICK@ — result when the window closes.` : open ? `Entry open ${Math.ceil(lockLeft)}s, then the ${tc} window runs. Winners split the pool (10% rake).` : 'Entry closed — next round opens in a moment.'}</div>
        {locked && locked.myEntry && <div className="ex" style={{ marginTop: 10, justifyContent: 'center' }}>In play: <b>{locked.myEntry.choice.toUpperCase()}</b> · {locked.myEntry.stake} @TICK@ · closes in <b>{Math.ceil(Math.max(0, (new Date(locked.closeAt) - now) / 1000))}s</b></div>}
        <div className="rbar">Past {asset} rounds<span style={{ flex: 1 }} /><span className="pills" style={{ gap: 6 }}>{past.length ? past.map((x, i) => <b key={i} className={x === 'up' ? 'u' : x === 'down' ? 'd' : ''}>{x === 'up' ? '▲' : x === 'down' ? '▼' : '='}</b>) : <span className="mu">No settled rounds yet</span>}</span></div>
      </div>
      {myRes.length > 0 && <div className="panel" style={{ marginTop: 14 }}><div className="ph"><span>My rounds</span></div><div className="tw"><table className="tbl"><thead><tr><th>Asset</th><th>Pick</th><th>Stake</th><th>Start</th><th>End</th><th>Result</th></tr></thead><tbody>{myRes.map(k => <tr key={k.id}><td>{k.asset} {k.timeClass}</td><td className={k.choice === 'up' ? 'up' : 'dn'}>{k.choice === 'up' ? '▲ Up' : '▼ Down'}</td><td>{k.stake} @TICK@</td><td>{k.openPrice ? px(k.openPrice) : '—'}</td><td>{k.oraclePrice ? px(k.oraclePrice) : '—'}</td><td>{k.status === 'won' ? <span className="won">WON +{fmt(k.payout, 1)}</span> : k.status === 'lost' ? <span className="lost">LOST</span> : k.status === 'refund' ? <span className="sun">REFUND</span> : <span className="mu">in play</span>}</td></tr>)}</tbody></table></div></div>}
    </Skin>
  );
}
