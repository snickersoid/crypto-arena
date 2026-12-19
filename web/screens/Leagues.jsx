'use client';
import { useEffect, useMemo, useState } from 'react';
import { useS } from '@/lib/store';
import { getLeagues, getRound, getMy, joinLeague, errMsg } from '@/lib/api';
import { Skin, Flip, useNow, usePoll, useToast } from '@/components/ui';
import { COIN, fmt, hms, px } from '@/lib/util';
import { Cr, Flash, Ic, Empty, img } from '@/components/fx';

const KINDS = [['precision', 'precision', 'Precision', 'Guess the exact price'], ['target', 'target', 'Target', 'Pick a price target'], ['selection', 'selection', 'Selection', 'Best performer wins'], ['classic', 'classic', 'Classic', 'Up or down']];
const TIMES = ['All', '2m', '1h', '1d'], FEES = ['All', 10, 100, 1000], ASSETS = ['All', 'BTC', 'ETH', 'SOL'];
const BUCKETS = [.01, .005, .002, -.002, -.005, -.01];
const idx = a => a === 'BASKET' ? <><span className="ci" style={{ background: '#4f7bff' }}>◈</span><b>BASKET</b></> : <><span className="ci" style={{ background: COIN[a]?.[0] }}>{COIN[a]?.[1]}</span><b>{COIN[a]?.[2] || a}</b></>;
export default function Leagues() {
  const prices = useS(s => s.prices); const now = useNow();
  const [kind, setKind] = useState('target'), [tm, setTm] = useState('All'), [fee, setFee] = useState('All'), [as, setAs] = useState('All');
  const [sheet, setSheet] = useState(false); const [selId, setSelId] = useState(null), [choice, setChoice] = useState(null), [custom, setCustom] = useState(''), [msg, setMsg, T] = useToast(); const [crypto, setCrypto] = useState(true);
  const [data] = usePoll(() => getLeagues({}), 3000, []); const [my] = usePoll(() => getMy(40), 5000, []);
  const all = data?.items || [];
  const list = useMemo(() => all.filter(l => l.kind === kind && l.status === 'open' && (tm === 'All' || l.timeClass === tm) && (fee === 'All' || l.entryFee === fee) && (as === 'All' || l.asset === as || l.kind === 'selection')).sort((a, b) => +new Date(a.lockAt) - +new Date(b.lockAt)), [all, kind, tm, fee, as]);
  const L = list.find(l => l.id === selId) || list[0];
  const [det] = usePoll(() => L ? getRound(L.id) : null, 5000, [L?.id]);
  const p = L && L.asset !== 'BASKET' ? prices?.[L.asset]?.p : null;
  useEffect(() => { setChoice(null); setCustom(''); }, [L?.id, kind]);
  const lockLeft = L ? Math.max(0, (new Date(L.lockAt) - now) / 1000) : 0;
  const targets = p ? BUCKETS.map(b => ({ b, t: p * (1 + b) })) : [];
  const cnt = t => (det?.entrants || []).filter(e => e.target && Math.abs(e.target / t - 1) < .0015).length;
  const payload = () => {
    if (kind === 'target') return choice != null ? { target: targets[choice].t } : null;
    if (kind === 'precision') { const v = +custom || p; return v ? { target: v } : null; }
    if (kind === 'selection') return choice ? { choice } : null;
    return choice ? { choice } : null;
  };
  const join = async () => { const b = payload(); if (!L) return; if (!b) return setMsg('Select your pick first'); try { await joinLeague({ roundId: L.id, ...b }); setMsg('Joined the league. Good luck!'); } catch (e) { setMsg(errMsg(e)); } };
  const mine = all.filter(l => l.myEntry && l.kind !== 'updown');
  const upc = mine.filter(l => l.status === 'open'), liv = mine.filter(l => l.status === 'locked');
  const done = (my?.items || []).filter(k => k.kind !== 'updown' && k.status !== 'open').slice(0, 5);
  const sel = e => e.target ? px(e.target) : e.choice;
  const mtab = (rows, c) => <table className="tbl" style={{ fontSize: 11 }}><thead><tr><th>Index</th><th>{c === 'u' ? 'Starts In' : 'Ends In'}</th><th>Selected</th></tr></thead><tbody>{rows.slice(0, 5).map(l => <tr key={l.id}><td><span className="ci" style={{ background: COIN[l.asset]?.[0] || '#4f7bff' }}>{COIN[l.asset]?.[1] || '◈'}</span></td><td style={{ color: c === 'l' ? 'var(--ok)' : 'var(--ye)' }}>{hms((new Date(c === 'u' ? l.lockAt : l.closeAt) - now) / 1000)}</td><td style={{ fontSize: 11 }}>{sel(l.myEntry)}<br />{l.entryFee} @TICK@</td></tr>)}{!rows.length && <tr><td colSpan="3" className="mu" style={{ textAlign: 'center' }}>Empty</td></tr>}</tbody></table>;
  return (
    <Skin k="s-navy">{T}
      <div className="ltabs" role="tablist">{KINDS.map(([k, i, n, h]) => <button key={k} role="tab" aria-selected={kind === k} className={'lt' + (kind === k ? ' on' : '')} onClick={() => { setKind(k); setSelId(null); }}><img src={img('i-league-' + i)} alt="" width="36" height="36" /><span>{n}<small>{h}</small></span></button>)}</div>
      <div className="lgrid">
        <div>
          <div className="panel"><div className="ph"><span>Discover Leagues</span></div>
            <div className="crt"><button className={crypto ? 'on' : ''} onClick={() => setCrypto(true)}>CRYPTO</button><button className={!crypto ? 'on' : ''} onClick={() => setCrypto(false)}>OTHERS</button></div>
            {crypto ? <>
              <div className="pills" style={{ padding: '12px 16px' }}>
                <b>Time:</b>{TIMES.map(v => <span key={v} className={'pl' + (tm === v ? ' on' : '')} onClick={() => setTm(v)}>{v.toUpperCase()}</span>)}
                <b style={{ marginLeft: 10 }}>Fees:</b>{FEES.map(v => <span key={v} className={'pl' + (fee === v ? ' on' : '')} onClick={() => setFee(v)}>{v === 'All' ? v : v + ' @TICK@'}</span>)}
                {kind !== 'selection' && <><b style={{ marginLeft: 10 }}>Assets:</b>{ASSETS.map(v => <span key={v} className={'pl' + (as === v ? ' on' : '') + (v !== 'All' ? ' bd' : '')} onClick={() => setAs(v)}>{v === 'All' ? 'All' : COIN[v][1] + ' ' + COIN[v][2]}</span>)}</>}
              </div>
              <div className="tw"><table className="tbl lgt"><thead><tr><th>Index ⇅</th><th>Price</th><th>24h</th><th>Prize Pool</th><th className="num">Players</th><th>Starts In ⇅</th><th>Duration ⇅</th><th>Entry Fee ⇅</th></tr></thead>
                <tbody><tr><td colSpan="8" className="mu" style={{ textAlign: 'center' }}>{data ? list.length + ' Leagues' : 'Loading…'}</td></tr>
                  {list.map(l => { const pr = prices?.[l.asset]; const left = (new Date(l.lockAt) - now) / 1000; return <tr key={l.id} className={'rk' + (l.id === L?.id ? ' sel' : '')} onClick={() => { setSelId(l.id); setSheet(true); }}>
                    <td>{idx(l.asset)}</td><td className="up">{pr ? <Flash v={pr.p}>{'$' + px(pr.p)}</Flash> : '—'}</td><td className={pr?.ch >= 0 ? 'up' : 'dn'}>{pr ? (pr.ch >= 0 ? '+' : '-') + fmt(Math.abs(pr.ch)) + '%' : ''}</td><td>{l.prizePool ? <>{fmt(l.prizePool, 1)} <Cr s={13} /></> : <span className="mu">—</span>}</td><td className="num">{l.entries || <span className="tag">Be the first</span>}</td><td className={left < 60 ? 'hot' : ''} style={{ color: left < 100 ? 'var(--ye)' : 'inherit' }}>{left <= 0 ? 'Started' : hms(left)}</td><td>{l.timeClass}</td><td>{l.entryFee} @TICK@</td></tr>; })}
                  {data && !list.length && <tr><td colSpan="8" className="mu" style={{ textAlign: 'center', padding: 20 }}>No open leagues match filters — new ones open every few minutes.</td></tr>}
                </tbody></table></div></> : <div className="mu" style={{ padding: 30, textAlign: 'center' }}>Other markets (stocks, FX, sports) are coming in a later phase.</div>}
          </div>
          <div className="panel" style={{ marginTop: 14 }}><div className="ph"><span>My Leagues</span></div>
            {!upc.length && !liv.length && !done.length ? <Empty icon="leagues" title="You have not joined any leagues yet" hint="Pick a league above and press Join. Your upcoming, live and completed leagues will show up here." /> : <div className="mygrid">
              <div><h4>UPCOMING</h4>{mtab(upc, 'u')}</div><div><h4>LIVE 📡</h4>{mtab(liv, 'l')}</div>
              <div><h4>COMPLETED</h4><table className="tbl" style={{ fontSize: 11 }}><thead><tr><th>Index</th><th>Selected</th><th>Status</th></tr></thead><tbody>{done.map(k => <tr key={k.id}><td><span className="ci" style={{ background: COIN[k.asset]?.[0] || '#4f7bff' }}>{COIN[k.asset]?.[1] || '◈'}</span></td><td style={{ fontSize: 11 }}>{k.target ? px(k.target) : k.choice}<br />{k.stake} @TICK@</td><td>{k.status === 'won' ? <span className="won">WON +{fmt(k.payout, 0)}</span> : k.status === 'lost' ? <span className="lost">LOST</span> : <span className="sun">REFUND</span>}</td></tr>)}{!done.length && <tr><td colSpan="3" className="mu" style={{ textAlign: 'center' }}>Empty</td></tr>}</tbody></table></div>
            </div>}</div>
        </div>
        {L && !sheet && <div className="jbar"><div><b>{L.asset === 'BASKET' ? 'BASKET' : COIN[L.asset]?.[2]}</b><small className="mu"> · {L.timeClass} · {L.entryFee} @TICK@ · {hms(lockLeft)}</small></div><button className="btn sm" onClick={() => setSheet(true)}>{L.myEntry ? 'View' : 'Join'}</button></div>}
        <div className={'jbd' + (sheet ? ' open' : '')} onClick={() => setSheet(false)} />
        <div className={'panel joinp' + (sheet ? ' open' : '')} style={{ paddingBottom: 0, alignSelf: 'start' }}>
          <div className="ph"><span>Join League</span><span className="row"><span className="mu">#{L?.id ?? ''}</span><button className="x jx" onClick={() => setSheet(false)} aria-label="Close">✕</button></span></div>
          {L ? <>
            <div className="joinc"><div style={{ fontSize: 12, fontWeight: 700, color: '#444' }}>{L.asset === 'BASKET' ? 'BASKET: ' + (L.params.assets || []).join(' ') : COIN[L.asset]?.[2]}</div>
              <div className="pr"><span>{p ? '$' + px(p) : L.asset === 'BASKET' ? 'Best performer wins' : '…'}</span> {p && <span className="ch" style={{ color: prices[L.asset].ch >= 0 ? '#0bb36a' : '#e43d3d' }}>{prices[L.asset].ch >= 0 ? '↑' : '↓'} {fmt(Math.abs(prices[L.asset].ch))}%</span>}</div>
              <div className="ystat"><div><b>{fmt(L.prizePool, 1)} <Cr s={13} /></b><small>Prize pool</small></div><div><b>{L.entries}</b><small>Players</small></div><div><b>{L.timeClass}</b><small>Duration</small></div><div><b>{L.entryFee} <Cr s={13} /></b><small>Entry fee</small></div></div></div>
            <div className="fh">GAME STARTS IN</div>
            <Flip key={L.id} sec={lockLeft} />
            <div style={{ textAlign: 'center', margin: '16px 0 10px', fontSize: 12, fontWeight: 700, letterSpacing: '.05em' }}>{kind === 'target' ? 'SELECT A PRICE TARGET' : kind === 'precision' ? 'ENTER YOUR PRICE GUESS' : kind === 'selection' ? 'PICK THE BEST PERFORMER' : 'WILL THE PRICE GO UP OR DOWN?'}</div>
            {L.myEntry ? <div className="pt on">Joined · {L.myEntry.target ? px(L.myEntry.target) : L.myEntry.choice} · {L.myEntry.stake} @TICK@</div> : <>
              {kind === 'target' && targets.map((t, i) => <div key={i} className={'pt' + (choice === i ? ' on' : '')} onClick={() => setChoice(i)}>{t.b > 0 ? '≥ ' : '≤ '}{px(t.t)} <small>({t.b > 0 ? '+' : ''}{(t.b * 100).toFixed(1)}%)</small><span><i style={{ fontStyle: 'normal' }}>◎ {cnt(t.t)} players</i></span></div>)}
              {kind === 'precision' && <div style={{ margin: '0 14px' }}><input className="in" type="number" step="any" placeholder={p ? px(p) : 'price'} value={custom} onChange={e => setCustom(e.target.value)} style={{ color: '#12162e', background: '#fff' }} /><div className="row" style={{ marginTop: 8 }}>{[-.2, -.1, .1, .2].map(d => <a key={d} className="btn gh sm" onClick={() => p && setCustom(String(+(p * (1 + d / 100)).toPrecision(8)))}>{d > 0 ? '+' : ''}{d}%</a>)}</div><div className="mu" style={{ fontSize: 11, marginTop: 6 }}>Closest guess to the oracle price wins 50% / 30% / 20% of the pool.</div></div>}
              {kind === 'selection' && (L.params.assets || []).map(a => <div key={a} className={'pt' + (choice === a ? ' on' : '')} onClick={() => setChoice(a)}>{a}<span>best % change over {L.timeClass}</span></div>)}
              {kind === 'classic' && ['up', 'down'].map(a => <div key={a} className={'pt' + (choice === a ? ' on' : '')} onClick={() => setChoice(a)}>{a === 'up' ? '▲ UP' : '▼ DOWN'}</div>)}
            </>}
            <a className="proc" onClick={() => !L.myEntry && join()} style={{ opacity: L.myEntry ? .6 : 1 }}>{L.myEntry ? 'JOINED ✓' : `JOIN · ${L.entryFee} @TICK@`}</a>
          </> : <div className="mu" style={{ padding: 20 }}>{data ? 'Select a league from the table' : 'Loading…'}</div>}
        </div>
      </div>
      <div className="tick"><span>● {useS(s => s.mode) === 'live' ? 'Live connection' : 'Demo data'}</span><span>@CUR@ points only: no real money</span><span>Daily bonus in Rewards</span><span>Fees: 10 / 100 / 1000 @TICK@</span></div>
    </Skin>
  );
}
