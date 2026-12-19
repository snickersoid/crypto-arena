'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useS, useMounted, set } from '@/lib/store';
import { detect, refreshMe, refreshWallet, logout } from '@/lib/api';
import { fmt } from '@/lib/util';
import { Ic, Num, Cr, FxLayer, img } from '@/components/fx';

export const NAV = {
  app: [['leagues', 'leagues', 'Leagues', 0], ['updown', 'updown', 'Up/Down', 0], ['tournament', 'tournament', 'Tournament', 0], ['discover', 'discover', 'Discover', 0], ['quests', 'quests', 'Quests', 1], ['leaderboard', 'leaderboard', 'Leaders', 1], ['rewards', 'rewards', 'Rewards', 1], ['staking', 'staking', 'Staking', 1], ['referral', 'referral', 'Referral', 1], ['exchange', 'exchange', 'Exchange', 2], ['tokenomics', 'tokenomics', 'Tokenomics', 2]],
  advertiser: [['campaigns', 'advertiser', 'Campaigns', 0], ['create', 'quests', 'Create', 0], ['analytics', 'leaderboard', 'Analytics', 0]],
  admin: [['moderation', 'admin', 'Moderation', 0], ['fraud', 'settings', 'Anti-fraud', 0]],
};
const TITLES = { leagues: 'Prediction Leagues', updown: 'Up/Down', discover: 'Discover & Earn', tournament: 'Trading Tournament', leaderboard: 'Leaderboard', quests: 'Campaigns / Quests', staking: 'Staking', rewards: 'Rewards', referral: 'Referral Program', exchange: 'Exchange Hub', tokenomics: 'Tokenomics', campaigns: 'My Campaigns', create: 'Create Campaign', analytics: 'Analytics', moderation: 'Moderation', fraud: 'Anti-fraud' };
const GROUPS = ['Play', 'Earn', 'More'];
const PRIM = ['leagues', 'updown', 'discover', 'rewards'];
const SECT = [['app', 'User'], ['advertiser', 'Advertiser'], ['admin', 'Admin']];
const B = process.env.NEXT_PUBLIC_BASE || '';

export function applyTheme(t) { document.documentElement.dataset.theme = t; }

export default function Shell({ section, children }) {
  const path = usePathname() || ''; const router = useRouter(); const mounted = useMounted();
  const token = useS(s => s.token), theme = useS(s => s.theme), mode = useS(s => s.mode), me = useS(s => s.me);
  const wal = useS(s => s.wallet); const [more, setMore] = useState(false); const [menu, setMenu] = useState(false);
  const cur = path.split('/').filter(Boolean).pop();
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    detect();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(B + '/sw.js').catch(() => {});
  }, []);
  useEffect(() => { if (mounted && !token) router.replace('/login/'); else if (mounted && token) { detect().then(() => { refreshMe(); refreshWallet(); }); const i = setInterval(() => { refreshMe(); refreshWallet(); }, 30000); return () => clearInterval(i); } }, [mounted, token]); // eslint-disable-line
  useEffect(() => { setMore(false); setMenu(false); window.scrollTo(0, 0); }, [path]);
  const role = me?.role || 'user'; const demo = token === 'demo';
  const sects = SECT.filter(([k]) => k === 'app' || demo || (k === 'advertiser' && (role === 'advertiser' || role === 'admin')) || (k === 'admin' && role === 'admin'));
  const items = NAV[section]; const prim = section === 'app' ? items.filter(x => PRIM.includes(x[0])) : items; const rest = section === 'app' ? items.filter(x => !PRIM.includes(x[0])) : [];
  useEffect(() => { if (!more) return; const k = e => e.key === 'Escape' && setMore(false); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [more]);
  useEffect(() => { if (!menu) return; const k = e => e.key === 'Escape' && setMenu(false); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [menu]);
  if (!mounted || !token) return <div className="boot"><img className="boot-logo" src={img('logo-ca')} alt="Crypto Arena" width="72" height="72" /></div>;
  const initials = (me?.handle || 'AL').slice(0, 2).toUpperCase();
  const badge = mode === 'live' ? ['LIVE API', 'l'] : mode === 'mock' ? ['DEMO DATA', 'o'] : ['…', ''];
  const curItem = items.find(x => x[0] === cur) || items[0]; const inRest = rest.some(x => x[0] === cur);
  const lk = ([k, i, t]) => <Link key={k} href={`/${section}/${k}/`} className={k === cur ? 'on' : ''} aria-current={k === cur ? 'page' : undefined}><Ic n={i} s={30} /><span>{t}</span></Link>;
  return (
    <div className="app nochat" id="app">
      <nav className="rail" aria-label="Main">
        <Link href="/app/leagues/" className="logo" aria-label="Crypto Arena"><img src={img('logo-ca')} alt="" width="46" height="46" /></Link>
        {section === 'app' ? GROUPS.map((g, gi) => <div className="rg" key={g}><div className="rgl">{g}</div>{items.filter(x => x[3] === gi).map(lk)}</div>) : items.map(lk)}
      </nav>
      <div className="col">
        <div className="top">
          <span className="ttl">{TITLES[cur] || 'Crypto Arena'}</span>
          {sects.length > 1 && <div className="roles">{sects.map(([k, n]) => <Link key={k} href={`/${k}/${NAV[k][0][0]}/`} className={k === section ? 'on' : ''}>{n}</Link>)}</div>}
          {demo && section !== 'app' && <span className="tag o" title="Demo mode lets you preview Advertiser and Admin screens. Real accounts only see what their role allows.">DEMO VIEW</span>}
          <div className="chips-top">
            <div className="bstrip">
              <div className="main-b"><small>@TICK@ BALANCE</small><b><Cr /> <Num v={me?.balanceCrown ?? 0} /></b></div>
              <div title="Prediction winnings paid so far"><small>WINNINGS</small><b><Num v={wal.winnings} /></b></div>
              <div className="rf-b" title={`Referral @CUR@: ${fmt(wal.refAvail || 0, 0)} available + ${fmt(wal.refHeld || 0, 0)} on hold`}><small>REFERRAL</small><b><Num v={wal.referral} /></b></div>
            </div>
            <span className={'tag ' + badge[1]} title={mode === 'live' ? 'Connected to arena-api' : 'arena-api unavailable: local demo data'}>{mode === 'live' && <i className="live-dot" />}{badge[0]}</span>
            <button className="tbtn" onClick={() => set({ theme: theme === 'light' ? 'dark' : 'light' })} aria-label="Toggle theme" title="Toggle theme">{theme === 'light' ? '🌙' : '☀️'}</button>
            <div style={{ position: 'relative' }}>
              <button className="ava" onClick={() => setMenu(!menu)} aria-label="Account" aria-expanded={menu}>{initials}</button>
              {menu && <div className="menu"><div className="mu" style={{ padding: '6px 10px', fontSize: 12 }}>{me?.handle || 'demo'} · {role} · lvl {me?.level || 1} · {me?.xp || 0} XP</div><button className="mi" onClick={() => { logout(); router.replace('/login/'); }}>Log out</button></div>}
            </div>
          </div>
        </div>
        <main id="main" key={path} className="pgin">{children}</main>
        <div className="mu foot">Closed beta · @CUR@ is play-money: no real-money stakes or payouts.</div>
      </div>
      <nav className="bnav" aria-label="Bottom">
        {prim.map(lk)}
        {rest.length > 0 && <button className={inRest ? 'on' : ''} onClick={() => setMore(true)} aria-haspopup="dialog">{inRest ? <Ic n={curItem[1]} s={30} /> : <span className="ico dots-i"><i /><i /><i /><i /></span>}<span>{inRest ? curItem[2] : 'More'}</span></button>}
      </nav>
      {more && <div className="modal-bg" onClick={() => setMore(false)}><div className="sheet" role="dialog" aria-label="All sections" onClick={e => e.stopPropagation()}>
        <div className="sheet-h"><b>All sections</b><button className="x" onClick={() => setMore(false)} aria-label="Close">✕</button></div>
        {SECT.filter(([k]) => sects.some(s => s[0] === k)).map(([k, n]) => <div key={k}>{(k !== 'app' || true) && <div className="sgl">{k === 'app' ? 'Play & earn' : n}</div>}
          <div className="sgrid">{NAV[k].map(([kk, i, t]) => <Link key={k + kk} href={`/${k}/${kk}/`} className={kk === cur && k === section ? 'on' : ''}><Ic n={i} s={38} /><span>{t}</span></Link>)}</div></div>)}
      </div></div>}
      <FxLayer />
    </div>
  );
}
