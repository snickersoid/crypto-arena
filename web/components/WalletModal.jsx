'use client';
// Единый модал выбора сети и кошелька.
import { useState } from 'react';
import { evmInjected, evmWalletConnect, solana, ton, tron } from '@/lib/signin';

const GROUPS = [
  { t: 'EVM', sub: 'Ethereum · BNB · Polygon · Base · Arbitrum · Optimism · Avalanche …', items: [
    { n: 'Browser wallet', d: 'MetaMask, Rabby, Coinbase…', ic: '🦊', f: evmInjected },
    { n: 'WalletConnect', d: 'QR / mobile wallets, 300+', ic: '🔗', f: evmWalletConnect }] },
  { t: 'Solana', sub: 'SIWS signature', items: [
    { n: 'Phantom', d: 'Solana', ic: '👻', f: () => solana('phantom') },
    { n: 'Solflare', d: 'Solana', ic: '🔆', f: () => solana('solflare') }] },
  { t: 'TON', sub: 'TON Connect proof', items: [{ n: 'TON Connect', d: 'Tonkeeper, MyTonWallet, Telegram Wallet…', ic: '💎', f: ton }] },
  { t: 'TRON', sub: 'TronLink signature', items: [{ n: 'TronLink', d: 'TRON', ic: '🔴', f: tron }] },
];

export default function WalletModal({ open, onClose, onDone }) {
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  if (!open) return null;
  const pick = async it => {
    setErr(''); setBusy(it.n);
    try { const x = await it.f(); onDone(x); } catch (e) { setErr(e?.message || 'Failed'); }
    setBusy('');
  };
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(3,4,10,.72)', backdropFilter: 'blur(6px)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="card neonv" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, maxHeight: '88vh', overflowY: 'auto' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <b style={{ fontSize: 17 }}>Connect a wallet</b>
          <a onClick={onClose} style={{ fontSize: 20, lineHeight: 1, opacity: .7 }}>✕</a>
        </div>
        <div className="mu" style={{ fontSize: 12, marginBottom: 12 }}>Choose a network, then sign a free message. No transaction, no fees.</div>
        {GROUPS.map(g => (
          <div key={g.t} style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{g.t} <span className="mu" style={{ fontWeight: 400, fontSize: 11 }}>{g.sub}</span></div>
            <div className="grid" style={{ gap: 6, marginTop: 6 }}>
              {g.items.map(it => (
                <a key={it.n} className="btn gh full" style={{ justifyContent: 'flex-start', gap: 10, opacity: busy && busy !== it.n ? .5 : 1 }} onClick={() => !busy && pick(it)}>
                  <span style={{ fontSize: 20 }}>{it.ic}</span>
                  <span style={{ textAlign: 'left' }}><b>{it.n}</b>{busy === it.n && ' …'}<br /><small className="mu">{it.d}</small></span>
                </a>
              ))}
            </div>
          </div>
        ))}
        {err && <div className="dn" style={{ fontSize: 13, marginTop: 4 }}>{err}</div>}
      </div>
    </div>
  );
}
