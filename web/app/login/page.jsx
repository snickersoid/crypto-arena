'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useS, useMounted, set } from '@/lib/store';
import { detect, authEmailStart, authEmailVerify, enterDemo, errMsg } from '@/lib/api';
import { authConfig, tgStart, tgStatus, loadGis, googleLogin } from '@/lib/signin';
import { inMiniApp } from '@/lib/tgapp';
import WalletModal from '@/components/WalletModal';
import { FxLayer, img } from '@/components/fx';

export default function Login() {
  const r = useRouter(); const mounted = useMounted(); const token = useS(s => s.token); const mode = useS(s => s.mode);
  const [email, setEmail] = useState(''); const [code, setCode] = useState(''); const [sent, setSent] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [tg, setTg] = useState(null); const tgTimer = useRef(null);
  const [cfg, setCfg] = useState(null); const [wallets, setWallets] = useState(false); const [mini, setMini] = useState(false);
  const gRef = useRef(null);
  useEffect(() => { detect(); authConfig().then(setCfg); setMini(inMiniApp()); return () => clearInterval(tgTimer.current); }, []);
  useEffect(() => { if (mounted && token) r.replace('/app/leagues/'); }, [mounted, token]); // eslint-disable-line
  const done = x => { clearInterval(tgTimer.current); set({ token: x.token, me: x.user, forceMock: false }); r.replace('/app/leagues/'); };
  const run = async f => { setErr(''); setBusy(true); try { await f(); } catch (e) { setErr(errMsg(e)); } setBusy(false); };

  // Google Identity Services
  useEffect(() => {
    if (!cfg?.googleClientId || !gRef.current) return;
    loadGis().then(() => {
      window.google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: async resp => { try { done(await googleLogin(resp.credential)); } catch (e) { setErr(errMsg(e)); } } });
      window.google.accounts.id.renderButton(gRef.current, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(340, gRef.current.offsetWidth || 340) });
    }).catch(e => setErr(e.message));
  }, [cfg]); // eslint-disable-line

  // Telegram deep-link
  const startTg = () => run(async () => {
    const d = await tgStart(); setTg(d); try { window.open(d.url, '_blank'); } catch (e) {}
    clearInterval(tgTimer.current); const t0 = Date.now();
    tgTimer.current = setInterval(async () => {
      try {
        if (Date.now() - t0 > 600000) { clearInterval(tgTimer.current); setTg(null); setErr('Telegram sign-in expired. Try again.'); return; }
        const x = await tgStatus(d.nonce);
        if (x.status === 'ok') done(x);
        else if (x.status === 'expired') { clearInterval(tgTimer.current); setTg(null); setErr('Telegram sign-in expired. Try again.'); }
      } catch (e) {}
    }, 2000);
  });

  const sendCode = () => run(async () => { if (!/.+@.+\..+/.test(email)) throw new Error('Enter a valid email'); await authEmailStart(email); setSent(true); });
  const verify = () => run(async () => done(await authEmailVerify(email, code)));

  return (
    <div className="loginw" style={mini ? { minHeight: 'var(--tg-vh, 100vh)' } : undefined}>
      <div className="card neon login">
        <img className="login-logo" src={img('logo-ca')} alt="Crypto Arena" width="72" height="72" />
        <h1 style={{ fontSize: 24, textAlign: 'center' }}>Crypto Arena</h1>
        <div className="mu" style={{ textAlign: 'center', margin: '4px 0 18px' }}>Predictions, quests and tournaments · closed beta</div>

        {mini ? (
          <div className="mu" style={{ textAlign: 'center', fontSize: 14, margin: '8px 0 14px' }}>Signing you in with Telegram…</div>
        ) : (
          <div style={{ marginBottom: 10 }}>
            <a className="btn full" style={{ background: 'linear-gradient(135deg,#2aa7ff,#4f7bff)', color: '#fff' }} onClick={startTg}>{tg ? '✈️ Waiting for Telegram…' : '✈️ Continue with Telegram'}</a>
            {tg && <div className="mu" style={{ textAlign: 'center', fontSize: 13, marginTop: 8 }}>Press <b>Start</b> in the bot, then come back here. <a href={tg.url} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Open @{tg.bot}</a></div>}
          </div>
        )}

        {cfg?.googleClientId
          ? <div ref={gRef} style={{ display: 'flex', justifyContent: 'center', minHeight: 44, marginBottom: 10 }} />
          : <a className="btn gh full" style={{ marginBottom: 10 }} onClick={() => setErr('Google sign-in is being set up. Please use Telegram, email or a wallet for now.')}>G&nbsp; Continue with Google</a>}

        <a className="btn gh full" style={{ marginBottom: 12 }} onClick={() => setWallets(true)}>👛 Connect wallet · EVM · Solana · TON · TRON</a>

        <div className="fld"><label>Email</label>
          <div className="row"><input className="in" type="email" placeholder="you@mail.com" value={email} onChange={e => setEmail(e.target.value)} />
            {!sent && <button className="btn gh nowrap" onClick={sendCode}>Get code</button>}</div></div>
        {sent && <div className="fld"><label>6-digit code from the email</label><div className="row"><input className="in" inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value)} /><button className="btn nowrap" onClick={verify}>Verify</button></div></div>}
        {err && <div className="dn" style={{ marginTop: 12, fontSize: 13, textAlign: 'center' }}>{err}</div>}
        <hr style={{ border: 0, borderTop: '1px solid var(--bd)', margin: '16px 0' }} />
        <button className="btn gh full demo-btn" onClick={() => { enterDemo(); r.replace('/app/leagues/'); }}>Enter demo (local data, no sign-in)</button>
        <div className="mu" style={{ fontSize: 11, marginTop: 10, textAlign: 'center' }}>{busy ? 'Working…' : mode === 'live' ? 'Connected to arena-api' : mode === 'mock' ? 'arena-api not reachable yet · demo data mode' : 'Checking arena-api…'} · play-money @CUR@, no real funds</div>
      </div>
      <FxLayer />
      <WalletModal open={wallets} onClose={() => setWallets(false)} onDone={x => { setWallets(false); done(x); }} />
    </div>
  );
}
