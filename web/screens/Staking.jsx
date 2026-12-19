'use client';
import { useState } from 'react';
import { Skin, Modal, usePoll, Loading, useToast } from '@/components/ui';
import { useS } from '@/lib/store';
import { fmt, big } from '@/lib/util';
import { Cr, Num, Ic, Empty, ErrorState, XpI, img } from '@/components/fx';
import { getStakePools, getStakeMy, stakeIn, stakeOut, stakeClaim, isAuthed, err2 } from '@/lib/live2';

const TCOL = { Bronze: '#cd7f32', Silver: '#c0c6d4', Gold: '#ffd75a', Platinum: '#7ee8ff' };
export default function Staking() {
  const me = useS(s => s.me); const [bump, setBump] = useState(0); const [msg, setMsg, T] = useToast();
  const [pools, perr] = usePoll(() => getStakePools(), 20000, [bump]);
  const [my] = usePoll(() => (isAuthed() ? getStakeMy().catch(() => null) : Promise.resolve(null)), 10000, [bump]);
  const [dlg, setDlg] = useState(null); const [amt, setAmt] = useState('');
  if (perr) return <Skin k="s-space">{T}<div className="dpanel" style={{ margin: 20 }}><h2>Staking</h2><p className="mu" style={{ marginTop: 8 }}>{err2({ message: perr })}</p><button className="btn gh sm" style={{ marginTop: 10 }} onClick={() => setBump(b => b + 1)}>Try again</button></div></Skin>;
  if (!pools) return <Skin k="s-space">{T}<Loading rows={6} cards={3} /></Skin>;
  const bal = my?.balanceCrown ?? me?.balanceCrown ?? 0; const staked = my?.staked || 0; const tier = my?.tier || 'Bronze';
  const lvl = ['Bronze', 'Silver', 'Gold', 'Platinum'].indexOf(tier) + 1;
  const tvl = pools.items.reduce((s, p) => s + p.tvl, 0); const maxApr = Math.max(...pools.items.map(p => p.apr));
  const need = () => { if (!isAuthed()) { setMsg('Log in to stake'); setTimeout(() => { location.href = '/login/'; }, 900); return false; } return true; };
  const open = (p, mode) => { if (!need()) return; setAmt(mode === 'stake' ? String(Math.min(Math.floor(bal), Math.max(p.minAmount, 100))) : String(p.my?.amount || '')); setDlg({ p, mode }); };
  const act = async () => {
    const a = +amt; if (!(a > 0)) return;
    try {
      if (dlg.mode === 'stake') { const r = await stakeIn(dlg.p.id, a); setMsg(`Staked ${fmt(r.staked, 0)} @TICK@${r.xp ? ` · +${r.xp} XP` : ''}`); }
      else { const r = await stakeOut(dlg.p.id, a); setMsg(`Unstaked ${fmt(r.unstaked, 0)} @TICK@${r.reward ? ` + ${fmt(r.reward, 2)} rewards` : ''}`); }
      setDlg(null); setBump(b => b + 1);
    } catch (e) { setMsg(err2(e)); }
  };
  const claim = async () => { if (!need()) return; try { const r = await stakeClaim(); setMsg(`Claimed ${fmt(r.claimed, 2)} @TICK@ to your balance`); setBump(b => b + 1); } catch (e) { setMsg(err2(e)); } };
  return (
    <Skin k="s-space">{T}<style>{`@media(max-width:900px){.dash{grid-template-columns:minmax(0,1fr)!important}}`}</style>
      <div className="row sp wrap" style={{ marginBottom: 14 }}><h1 style={{ fontSize: 30, fontWeight: 500 }}>Staking</h1>
        <div className="row wrap"><div className="row"><XpI s={26} /><div><b>{me?.xp ?? 0}</b><div className="mu" style={{ fontSize: 10 }}>XP · level {me?.level ?? 1}</div></div></div>
          <div className="ex" style={{ padding: '8px 14px' }}><Cr s={22} /><div><b>{fmt(bal, 0)}</b><div className="mu" style={{ fontSize: 10 }}>@CUR@ balance</div></div></div></div></div>
      <div className="dash">
        <div className="dpanel"><div className="row sp wrap" style={{ marginBottom: 8 }}><b style={{ fontSize: 17 }}>@CUR@ pools</b><span className="mu" style={{ fontSize: 12 }}>TVL {big(tvl)} @TICK@ · up to <b style={{ color: 'var(--li)' }}>{maxApr}% APR</b> · internal points, no real funds</span></div>
          <div className="tw"><table className="tbl"><thead><tr><th>Pool</th><th>APR</th><th>Lock</th><th>TVL</th><th>My stake</th><th>Pending</th><th /></tr></thead><tbody>
            {pools.items.map(p => <tr key={p.id}><td><div><b>{p.name}</b> {p.tag && <span className="tag o">{p.tag}</span>}</div><div className="mu" style={{ fontSize: 11 }}>min {p.minAmount} · {p.stakers} stakers</div></td><td className="up"><b>{p.apr}%</b></td><td>{p.lockDays ? p.lockDays + ' d' : 'Flexible'}</td><td>{big(p.tvl)}</td>
              <td>{p.my ? <><b>{fmt(p.my.amount, 0)}</b>{p.my.locked && <div className="mu" style={{ fontSize: 10 }}>until {new Date(p.my.lockedUntil).toLocaleDateString('en-GB')}</div>}</> : <span className="mu">—</span>}</td><td>{p.my ? <span className="li">+{fmt(p.my.pending, 3)}</span> : <span className="mu">—</span>}</td>
              <td style={{ whiteSpace: 'nowrap' }}><a className="blueb" style={{ display: 'inline-block', width: 'auto', padding: '7px 16px' }} onClick={() => open(p, 'stake')}>STAKE</a>{p.my && <a className="blueb ol" style={{ display: 'inline-block', width: 'auto', padding: '6px 14px', marginLeft: 6 }} onClick={() => open(p, 'unstake')}>UNSTAKE</a>}</td></tr>)}</tbody></table></div></div>
        <div className="dpanel"><div className="row sp"><b style={{ color: TCOL[tier] }}>{tier} tier</b><span className="tag o">LVL {lvl}</span></div><div className="mu" style={{ marginTop: 8 }}>Total staked</div><div style={{ fontSize: 26, fontWeight: 800, margin: '4px 0 4px' }}><Num v={staked} /> <span className="mu" style={{ fontSize: 12 }}>@CUR@</span></div>
          <div className="mu" style={{ fontSize: 12, marginBottom: 12 }}>{my?.nextTier ? `${fmt(my.nextTier.at - staked, 0)} more to reach ${my.nextTier.name}` : staked ? 'Top tier reached' : 'Stake any pool to start earning'}</div>
          <div className="ptsrow"><span>Pending rewards</span><b className="li">+{fmt(my?.pending || 0, 3)}</b></div><div className="ptsrow"><span>Per day (est.)</span><b>{fmt(my?.dailyReward || 0, 2)}</b></div><div className="ptsrow"><span>Claimed total</span><b>{fmt(my?.claimed || 0, 2)}</b></div>
          <a className="blueb" style={{ marginTop: 12 }} onClick={claim}>CLAIM REWARDS</a></div>
        <div className="dpanel"><div className="ex" style={{ justifyContent: 'space-between', background: 'var(--sk3)' }}><div><div className="mu" style={{ fontSize: 12 }}>Your level</div><div style={{ fontSize: 24, fontWeight: 700 }}>{me?.level ?? 1}</div></div><div style={{ textAlign: 'right' }}><div className="mu" style={{ fontSize: 12 }}>Arena XP</div><span className="yb" style={{ fontSize: 18, display: 'inline-block', marginTop: 4 }}>{me?.xp ?? 0} XP</span></div></div>
          <h3 style={{ margin: '14px 0 8px' }}>How staking helps you</h3>
          {[['#2bff9a', 'Passive @CUR@ rewards', 'per second'], ['#ffe433', 'First stake in a pool', '+30 XP'], ['#8b5cff', 'Higher tiers', 'Silver 1K · Gold 10K · Platinum 50K'], ['#4f7bff', 'Longer lock', 'higher APR']].map(r => <div className="ptsrow" key={r[1]}><span><span style={{ color: r[0] }}>●</span> {r[1]}</span><b>{r[2]}</b></div>)}
          <div className="neonbar">{['#2bff9a', '#ffe433', '#8b5cff', '#4f7bff'].map(c => <i key={c} style={{ background: c }} />)}</div></div>
        <div className="dpanel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: 'radial-gradient(250px 200px at 50% 20%,rgba(255,200,50,.35),transparent 70%),var(--sk2)', minHeight: 240 }}><img className="art-fill" src={img('a-staking')} alt="" /><div style={{ textAlign: 'center' }}><b style={{ fontSize: 17 }}>Invite a friend and stake together</b><p className="mu" style={{ fontSize: 12, margin: '6px 0 10px' }}>Friends earn you XP and @CUR@. Rewards here are internal Arena points.</p><a className="blueb ol" onClick={() => { navigator.clipboard?.writeText('https://app.arena.babayoga.pro/'); setMsg('Link copied'); }}>COPY ARENA LINK ⧉</a></div></div>
      </div>
      {dlg && <Modal onClose={() => setDlg(null)} title={(dlg.mode === 'stake' ? 'Stake in ' : 'Unstake from ') + dlg.p.name}><div className="mu" style={{ marginBottom: 8 }}>{dlg.mode === 'stake' ? `Available: ${fmt(bal, 0)} @TICK@ · APR ${dlg.p.apr}%${dlg.p.lockDays ? ` · locked ${dlg.p.lockDays} days` : ''}` : `Staked: ${fmt(dlg.p.my?.amount || 0, 2)} @TICK@${dlg.p.my?.locked ? ' (locked)' : ''}`}</div><input className="in" type="number" value={amt} onChange={e => setAmt(e.target.value)} /><div className="row" style={{ margin: '10px 0' }}>{[25, 50, 100].map(pc => <a key={pc} className="btn gh sm" onClick={() => setAmt(String(Math.floor((dlg.mode === 'stake' ? bal : dlg.p.my?.amount || 0) * pc / 100)))}>{pc}%</a>)}</div><a className="btn full" onClick={act}>Confirm</a><div className="mu" style={{ fontSize: 11, marginTop: 8 }}>Internal @CUR@ points: no real funds are moved. Accrued rewards are paid out when you unstake.</div></Modal>}
    </Skin>
  );
}
