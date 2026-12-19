'use client';
import { useState } from 'react';
import { tk } from '@/lib/currency';
import Link from 'next/link';
import { getLedger, getMy, getReferral, claimDaily, errMsg } from '@/lib/api';
import { usePoll, Loading, useToast, ago } from '@/components/ui';
import { Num, Cr, XpI, Ic, Lvl, Empty, ErrorState, img, LEVELS, LVL_NAMES, lvlIdx } from '@/components/fx';
import { useS } from '@/lib/store';
import { fmt } from '@/lib/util';

const ACH = [['first-win', 'First win', 'Win your first round'], ['streak', 'On a streak', 'Claim the daily bonus 3 days in a row'], ['sniper', 'Sniper', 'Win 5 rounds'], ['whale', 'Whale', 'Hold 5,000 @TICK@'], ['referrer', 'Referrer', 'Invite a friend']];
export default function Rewards() {
  const [led, lerr] = usePoll(getLedger, 8000, []); const [my] = usePoll(() => getMy(100), 8000, []); const [rf] = usePoll(getReferral, 20000, []);
  const me = useS(s => s.me); const wal = useS(s => s.wallet); const [msg, setMsg, T] = useToast(); const [claimed, setClaimed] = useState(false); const [busy, setBusy] = useState(false);
  const items = my?.items || []; const today = new Date().toISOString().slice(0, 10);
  const todayN = items.filter(k => (k.ts || '').slice(0, 10) === today).length; const wins = items.filter(k => k.status === 'won').length;
  const invited = rf?.invited || 0;
  const TASKS = [['Claim daily bonus', claimed ? 1 : 0, 1, 'daily'], ['Make 3 predictions today', Math.min(3, todayN), 3, '/app/updown/', 'Play now'], ['Win a round', Math.min(1, wins), 1, '/app/leagues/', 'Play now'], ['Invite 3 friends', Math.min(3, invited), 3, '/app/referral/', 'Invite']];
  const daily = async () => { if (busy || claimed) return; setBusy(true); try { const r = await claimDaily(); setClaimed(true); setMsg(`+${r.amount} @TICK@ · streak ${r.streak} · +${r.xp} XP`); } catch (e) { if (e.message === 'already_claimed') setClaimed(true); setMsg(errMsg(e)); } setBusy(false); };
  const lvl = me?.level || 1; const span = (me?.nextLevelXp || 1) - (me?.levelXp || 0); const pc = Math.max(0, Math.min(100, Math.round(((me?.xp || 0) - (me?.levelXp || 0)) / span * 100)));
  const sum = led?.summary || {}; const li = lvlIdx(lvl);
  const got = { 'first-win': wins >= 1, streak: (me?.streak || 0) >= 3, sniper: wins >= 5, whale: (me?.balanceCrown || 0) >= 5000, referrer: invited >= 1 };
  const refA = Number(rf?.earnedCrown ?? wal.refAvail ?? 0), refH = Number(rf?.heldCrown ?? wal.refHeld ?? 0);
  return (<div>{T}
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(0,1fr)' }} id="rgrid">
      <div className="banner" style={{ margin: 0 }}><div style={{ flex: 1 }}><span className="tag o">SEASON 1</span><h1 style={{ marginTop: 6 }}>CryptoHero</h1><p>Earn XP through predictions, quests and referrals. The more active you are, the higher your level and your place on the leaderboard.</p>
        <h3 style={{ margin: '14px 0 6px' }}>Season progress</h3>
        <div className="stages">{LEVELS.map((n, i) => { const at = i * 3 + 1, on = lvl >= at; return <div key={n} className={on ? 'on' : ''} title={`${LVL_NAMES[i]}: reach level ${at}`}><img src={img(`b-level-${i + 1}-${n}`)} alt="" width="46" height="46" /><small>{LVL_NAMES[i]}</small><i>{on ? 'Lv ' + at + ' ✓' : 'Lv ' + at}</i></div>; })}</div></div>
        <img className="gl season-gl" src={img('b-season')} alt="" width="120" height="120" /></div>
      <div className="card neon"><div className="row"><img className="lvbig" src={img(`b-level-${li + 1}-${LEVELS[li]}`)} alt="" width="64" height="64" /><div><b style={{ fontSize: 17 }}>{me?.handle || '—'}</b><div className="mu">{LVL_NAMES[li]} · Level {lvl} · <XpI s={13} /> <Num v={me?.xp || 0} /> XP</div></div><b className="cy" style={{ marginLeft: 'auto', fontSize: 18 }}>{pc}%</b></div>
        <div className="bar xpbar" style={{ margin: '12px 0 6px' }}><i style={{ width: pc + '%', background: 'linear-gradient(90deg,var(--or),var(--li))' }} /></div><div className="mu" style={{ fontSize: 12 }}>{fmt(me?.xpToNext ?? 0, 0)} XP to level {lvl + 1}</div>
        <h3 style={{ margin: '12px 0 6px' }}>Streak</h3><div className="grid g2" style={{ gap: '4px 20px', fontSize: 12 }}><div className="row sp"><span className="mu">Daily streak</span><b>{me?.streak || 0} days</b></div><div className="row sp"><span className="mu">Reputation</span><b>{me?.reputation ?? 0}</b></div></div></div>
    </div>
    <div className="grid g3" style={{ margin: '14px 0' }}>
      <div className="card row" title="Referral @CUR@: available now plus the part still in the 3-day hold"><Ic n="referral" s={44} /><div><div className="mu" style={{ fontSize: 12 }}>Referral rewards</div><b><Num v={refA + refH} /> @CUR@</b><div className="mu" style={{ fontSize: 11 }}>{fmt(refA, 0)} available · {fmt(refH, 0)} on hold</div></div></div>
      <div className="card row"><Ic n="leaderboard" s={44} /><div><div className="mu" style={{ fontSize: 12 }}>Prediction winnings</div><b><Num v={wal.winnings} /> @CUR@</b><div className="mu" style={{ fontSize: 11 }}>paid to your balance</div></div></div>
      <div className="card row" title="Rewards waiting for a hold period to end, then released automatically"><Ic n="wallet" s={44} /><div><div className="mu" style={{ fontSize: 12 }}>On hold (pending release)</div><b><Num v={sum.held?.amount || 0} /> @CUR@</b><div className="mu" style={{ fontSize: 11 }}>released automatically</div></div></div></div>
    <div className="card"><div className="row sp wrap"><h2 style={{ margin: 0 }}>Your daily tasks</h2><div className="row"><span className="mu">Balance</span><b className="li" style={{ fontSize: 18 }}><Cr s={18} /> <Num v={me?.balanceCrown || 0} /> @CUR@</b></div></div>
      <div className="grid g4" style={{ marginTop: 12 }}>{TASKS.map(t => { const pc2 = Math.round(t[1] / t[2] * 100); const done = pc2 === 100; return <div className={'ex task' + (done ? ' done' : '')} key={t[0]} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}><div className="row sp"><b style={{ fontSize: 13 }}>{t[0]}</b><span className={'tag ' + (done ? 'l' : '')}>{t[1]}/{t[2]}</span></div><div className="bar"><i style={{ width: pc2 + '%' }} /></div>
        {t[3] === 'daily' ? <button className={'btn sm' + (claimed ? ' gh' : '')} onClick={daily} disabled={claimed || busy}>{claimed ? 'Claimed today ✓' : 'Claim'}</button> : done ? <span className="mu" style={{ fontSize: 12 }}>Done ✓</span> : <Link className="btn gh sm" href={t[3]}>{t[4]}</Link>}</div>; })}</div></div>
    <div className="card" style={{ marginTop: 14 }}><h2>Achievements</h2><div className="ach">{ACH.map(([k, n, d]) => <div key={k} className={got[k] ? 'on' : ''} title={d}><img src={img('b-ach-' + k)} alt="" width="64" height="64" /><b>{n}</b><small className="mu">{got[k] ? 'Unlocked' : d}</small></div>)}</div></div>
    <div className="card" style={{ marginTop: 14 }}><h2>Reward ledger</h2><div className="tw">{lerr && !led ? <ErrorState msg={lerr} /> : !led ? <Loading rows={4} /> : !led.items.length ? <Empty icon="rewards" title="No rewards yet" hint="Claim your daily bonus or make a prediction to see entries here." /> : <table className="trs"><thead><tr><th>Date</th><th>Source</th><th>Amount</th><th>Status</th></tr></thead><tbody>{led.items.map(r => <tr className="rw" key={r.id}><td>{ago(r.createdAt)}</td><td>{r.reason || r.kind}</td><td className={r.amount >= 0 ? 'up' : 'dn'}>{r.amount >= 0 ? '+' : ''}{fmt(r.amount, 1)} {tk(r.token)}</td><td><span className={'tag ' + (r.status === 'paid' ? 'l' : r.status === 'held' ? 'o' : 'v')}>● {r.status}</span></td></tr>)}</tbody></table>}</div></div>
  </div>);
}
