'use client';
import { useState } from 'react';
import { Skin, Flip, usePoll, Loading, useToast } from '@/components/ui';
import { PAL, fmt } from '@/lib/util';
import { Cr, Ic, Empty, img } from '@/components/fx';
import { getTournaments, getTournament, joinTournament, isAuthed, err2 } from '@/lib/live2';

const ST = { live: ['Live', 'l'], upcoming: ['Starts soon', 'o'], finished: ['Finished', 'v'] };
export default function Tournament() {
  const [sel, setSel] = useState(null); const [tab, setTab] = useState('Standings'); const [msg, setMsg, T] = useToast(); const [bump, setBump] = useState(0);
  const [list, lerr] = usePoll(() => getTournaments(), 30000, [bump]);
  const cur = sel || list?.items?.find(x => x.status === 'live')?.id || list?.items?.[0]?.id;
  const [t, terr] = usePoll(() => (cur ? getTournament(cur) : Promise.resolve(null)), 15000, [cur, bump]);
  if (lerr || terr) return <Skin k="s-black">{T}<div className="card" style={{ margin: 20 }}><h2>Tournaments</h2><p className="mu" style={{ marginTop: 8 }}>{err2({ message: lerr || terr })}</p></div></Skin>;
  if (!list || !t) return <Skin k="s-black">{T}<Loading rows={6} cards={3} /></Skin>;
  const join = async () => {
    if (!isAuthed()) { setMsg('Log in to join a tournament'); setTimeout(() => { location.href = '/login/'; }, 900); return; }
    try { const r = await joinTournament(t.id); setMsg(r.fee ? `You joined. ${r.fee} @TICK@ entry fee added to the prize pool.` : 'You joined. Play predictions to climb the standings.'); setBump(b => b + 1); } catch (e) { setMsg(err2(e)); }
  };
  const fin = t.status === 'finished'; const st = ST[t.status];
  const btn = t.joined ? 'Joined ✓' : fin ? 'Closed' : t.entryFee ? `Join · ${t.entryFee} @TICK@` : 'Join free';
  const rows = t.standings || []; const lad = t.ladder || [];
  return (
    <Skin k="s-black">{T}
      <div className="row sp wrap" style={{ marginBottom: 12 }}><div className="pills">{list.items.map(x => <span key={x.id} className={'pl bd' + (x.id === t.id ? ' on' : '')} onClick={() => { setSel(x.id); setTab('Standings'); }}>{x.status === 'live' ? '● ' : ''}{x.title}</span>)}</div>
        <span className="ex" style={{ padding: '8px 14px', opacity: .8 }} title="Real exchange trading arrives in phase 2">Exchange Hub <span className="tag o" style={{ marginLeft: 8 }}>coming soon</span></span></div>
      <h2 style={{ fontSize: 20, color: 'var(--mu)' }}>Tournament details</h2>
      <div className="panel" style={{ marginTop: 10 }}>
        <div className="tbanner"><div className="tfan" style={{ clipPath: 'polygon(0 0,80% 0,100% 45%,100% 55%,80% 100%,0 100%)', backgroundImage: `linear-gradient(100deg,rgba(0,0,0,.35),rgba(0,0,0,.05)),url(${img('a-tournament')})`, backgroundSize: 'cover', backgroundPosition: 'center' }}><div style={{ fontSize: 'clamp(34px,6vw,68px)', fontWeight: 900, letterSpacing: '.05em', color: '#fff', fontFamily: 'Arial Black,Impact,sans-serif' }}>{t.venue}</div></div>
          <div style={{ padding: 22, color: '#fff' }}><div style={{ marginBottom: 10 }}>{t.status === 'upcoming' ? 'Tournament starts in' : fin ? 'Tournament finished' : 'Tournament ends in'}</div>{fin ? <b style={{ fontSize: 24 }}>Prizes paid out</b> : <Flip key={t.id + t.status} sec={t.status === 'upcoming' ? t.startsInSec : t.endsInSec} kind="dk" />}<div style={{ fontSize: 11, color: '#9aa0b4', marginTop: 12 }}>You can join any time before the end. Only predictions made after you join count.</div></div></div>
        <div style={{ padding: 18 }}><div className="row sp wrap"><div><div className="row" style={{ gap: 8 }}><h3 style={{ fontSize: 19 }}>{t.title}</h3><span className={'tag ' + st[1]}>{st[0]}</span></div><p className="mu" style={{ maxWidth: 440, marginTop: 6 }}>{t.description} Ranked by prediction results: points = 4 x trades + 8 x return %.</p></div>
          <div className="row wrap"><span className="ex" style={{ padding: '9px 16px' }}><Cr s={20} />Prize pool <b>{fmt(t.prizePool, 0)} @TICK@</b></span><span className="ex" style={{ padding: '9px 16px' }}>Participants <b>{t.participants.toLocaleString()}</b></span></div></div>
          <div className="row sp wrap" style={{ marginTop: 14 }}><div className="seg2">{['Standings', 'Overview', 'Rewards'].map(x => <span key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)} style={{ cursor: 'pointer' }}>{x}</span>)}</div><a className="bluebtn" onClick={t.joined || fin ? undefined : join} style={t.joined || fin ? { opacity: .6 } : null}>{btn}</a></div></div></div>
      {t.me && <div className="card neon" style={{ marginTop: 12 }}><div className="row sp wrap"><b>Your position: #{t.me.rank}</b><span className="mu">{t.me.trades} trades · <span className={t.me.ret >= 0 ? 'up' : 'dn'}>{t.me.ret >= 0 ? '+' : ''}{t.me.ret}%</span> · winrate {t.me.win}% · <b>{t.me.points} points</b>{t.me.prize ? ` · prize ${fmt(t.me.prize, 0)} @TICK@` : ''}</span></div></div>}
      {tab === 'Standings' && <div className="tw"><table className="tbl" style={{ marginTop: 12, background: 'transparent' }}><thead><tr><th style={{ width: 60 }} /><th>Trader</th><th>Status</th><th>Trades</th><th>Return</th><th>Winrate</th><th>Points</th><th>Reward</th></tr></thead>
        <tbody>{rows.slice(0, 50).map((r, i) => <tr key={r.rank} style={r.me ? { outline: '1px solid var(--cy)' } : null}><td>{i < 3 ? <span className={'rb rb' + (i + 1)}>{i + 1}</span> : <span className="mu" style={{ paddingLeft: 10 }}>{String(i + 1).padStart(2, '0')}</span>}</td><td><div className="tok"><div className="av" style={{ width: 38, height: 38, background: PAL[i % 6] }}>{r.handle[0].toUpperCase()}</div><div><b>{r.handle}</b>{r.me && <span className="tag" style={{ marginLeft: 6 }}>you</span>}</div></div></td><td><span className="stp">{fin ? 'Finished' : 'In tournament'}</span></td><td>{r.trades}</td><td className={r.ret >= 0 ? 'up' : 'dn'}>{r.ret >= 0 ? '+' : ''}{r.ret.toFixed(1)}%</td><td>{r.win.toFixed(1)}%</td><td><b>{r.points}</b></td><td>{r.prize ? <><Cr s={16} /> {fmt(r.prize, 0)}</> : <span className="mu">—</span>}</td></tr>)}</tbody></table>{!rows.length && <div className="mu" style={{ padding: 20, textAlign: 'center' }}>No participants yet</div>}</div>}
      {tab === 'Overview' && <div className="card" style={{ marginTop: 12 }}><h2>How it works</h2><div className="ptsrow"><span>Metric</span><b>Prediction return % and number of trades</b></div><div className="ptsrow"><span>Counted</span><b>Settled Up/Down and league rounds after you join</b></div><div className="ptsrow"><span>Currency</span><b>Internal @CUR@, no real funds</b></div><div className="ptsrow"><span>Payout</span><b>Automatic to your @CUR@ balance at the end</b></div><div className="ptsrow"><span>Exchange trading</span><b>Exchange Hub, phase 2</b></div></div>}
      {tab === 'Rewards' && <div className="card" style={{ marginTop: 12 }}><h2>Prize ladder · {fmt(t.prizePool, 0)} @TICK@</h2>{lad.map((p, i) => <div className="ptsrow" key={i}><span>#{i + 1}</span><b>{fmt(t.prizePool * p, 0)} @TICK@ <span className="mu">({Math.round(p * 100)}%)</span></b></div>)}</div>}
    </Skin>
  );
}
