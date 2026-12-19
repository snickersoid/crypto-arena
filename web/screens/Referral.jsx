'use client';
import { useState } from 'react';
import { getReferral } from '@/lib/api';
import { usePoll, Loading, useToast, ago } from '@/components/ui';
import { Num, Cr, XpI, Ic, Empty, ErrorState, img } from '@/components/fx';
import { fmt } from '@/lib/util';

const HOLD_MS = 3 * 86400e3;
export default function Referral() {
  const [bump, setBump] = useState(0);
  const [r, err] = usePoll(getReferral, 20000, [bump]); const [msg, setMsg, T] = useToast(); const [copied, setCopied] = useState(false);
  if (err && !r) return <ErrorState msg={err} retry={() => setBump(b => b + 1)} />;
  if (!r) return <Loading rows={6} cards={3} />;
  const avail = Number(r.earnedCrown || 0), held = Number(r.heldCrown || 0), total = avail + held;
  const copy = async () => { try { await navigator.clipboard?.writeText(r.link); } catch (e) {} setCopied(true); setMsg('Link copied to clipboard'); setTimeout(() => setCopied(false), 2200); };
  const txt = encodeURIComponent('Join me on Crypto Arena: predict prices, complete quests and earn @CUR@.');
  const lnk = encodeURIComponent(r.link);
  const steps = [['1', 'Share your link', 'Send your code or link to a friend.'], ['2', 'Friend signs up', `You get ${r.rules.signupXp} XP for every signup.`], ['3', 'Rewards unlock', `${r.rules.signupCrownHeld3d} @TICK@ after a 3-day hold, plus ${r.rules.xpSharePct}% of their XP.`]];
  return (<div>{T}
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)' }} id="rfgrid">
      <div className="banner" style={{ margin: 0 }}><div style={{ flex: 1 }}><h1>Referral Program</h1><p>Invite friends and earn together. Your friends get a @CUR@ welcome balance, you get XP and @CUR@.</p>
        <div className="tri">
          <div><small>Available</small><b><Cr s={18} /> <Num v={avail} /></b></div>
          <div title="Released automatically after the 3-day hold"><small>On hold</small><b className="or"><Num v={held} /></b></div>
          <div className="tot"><small>Total @CUR@</small><b className="cy"><Num v={total} /></b></div>
          <div><small>Earned XP</small><b><XpI s={18} /> <Num v={r.earnedXp} /></b></div>
        </div></div>
        <img className="gl art-gl" src={img('a-referral')} alt="" width="150" height="112" /></div>
      <div className="card"><h2>Your referral code</h2><div className="mu" style={{ fontSize: 12.5, marginBottom: 12 }}>Share your code or link with friends.</div>
        <div className="refcode">{r.code}</div>
        <button className={'btn gh full cpy' + (copied ? ' ok' : '')} onClick={copy}>{copied ? '✓ COPIED' : '⧉ COPY LINK'}</button>
        <div className="row" style={{ marginTop: 8 }}>
          <a className="btn gh sm full" href={`https://t.me/share/url?url=${lnk}&text=${txt}`} target="_blank" rel="noreferrer">Telegram</a>
          <a className="btn gh sm full" href={`https://twitter.com/intent/tweet?text=${txt}&url=${lnk}`} target="_blank" rel="noreferrer">X / Twitter</a></div>
        <div className="row sp" style={{ marginTop: 14 }}><span className="mu">Friends invited</span><b>{r.invited}</b></div>
        <div className="row sp" style={{ marginTop: 6 }}><span className="mu">Available / On hold</span><b>{fmt(avail, 0)} / {fmt(held, 0)}</b></div>
        <div className="row sp" style={{ marginTop: 6 }}><span className="mu">Total @CUR@</span><b className="cy">{fmt(total, 0)}</b></div></div>
    </div>
    <div className="grid g3 steps3" style={{ marginTop: 14 }}>{steps.map(s => <div className="card step3" key={s[0]}><span className="stn">{s[0]}</span><div><b>{s[1]}</b><div className="mu" style={{ fontSize: 12.5, marginTop: 3 }}>{s[2]}</div></div></div>)}</div>
    <div className="card" style={{ marginTop: 14 }}><h2 style={{ fontSize: 18 }}>My referrals</h2>
      {!r.recent?.length ? <Empty icon="referral" title="No invites yet" hint="Share your link: every friend who joins shows up here." cta="Copy link" onCta={copy} /> :
        <div className="tw"><table className="trs"><thead><tr><th>Joined</th><th>Friend</th><th>Their XP</th><th>Status</th></tr></thead><tbody>{r.recent.map((x, i) => { const hold = Date.now() - new Date(x.joinedAt) < HOLD_MS; return <tr className="rw" key={i}><td>{ago(x.joinedAt)}</td><td><b>{x.handle}</b></td><td>{x.xp}</td><td><span className={'tag ' + (hold ? 'o' : 'l')}>● {hold ? 'On hold' : 'Active'}</span></td></tr>; })}</tbody></table></div>}</div>
  </div>);
}
