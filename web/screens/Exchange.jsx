'use client';
import { img } from '@/components/fx';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Modal, useToast, Spark, ago, Loading } from '@/components/ui';
import { fmt } from '@/lib/util';
import { exVenues, exAccounts, exSummary, exTrades, exConnect, exRemove, exToggle, exSync, exWallet, EXERR } from '@/lib/exchange';

const usd = n => '$' + fmt(Number(n || 0), Math.abs(n) >= 1000 ? 0 : 2);
const sgn = n => (n > 0 ? '+' : n < 0 ? '−' : '') + '$' + fmt(Math.abs(Number(n || 0)), Math.abs(n) >= 1000 ? 0 : 2);
const STATUS = { ok: ['l', 'Synced'], pending: ['', 'Syncing…'], error: ['r', 'Sync error'], key_revoked: ['r', 'Key revoked'], indexer_pending: ['v', 'Indexer pending'] };
const errText = e => EXERR[e.code] || e.message || 'Error';

function Trades({ id }) {
  const [t, setT] = useState(null);
  useEffect(() => { exTrades(id).then(r => setT(r.items)).catch(() => setT([])); }, [id]);
  if (!t) return <div className="mu" style={{ fontSize: 12, marginTop: 10 }}>Loading trades…</div>;
  if (!t.length) return <div className="mu" style={{ fontSize: 12, marginTop: 10 }}>No trades synced yet.</div>;
  return <div className="tw" style={{ marginTop: 10 }}><table className="tbl" style={{ fontSize: 12 }}><thead><tr><th>Pair</th><th>Side</th><th>Size</th><th>PnL</th><th>When</th></tr></thead><tbody>
    {t.map(x => <tr key={x.id}><td>{x.symbol}</td><td className={x.side === 'buy' ? 'up' : 'dn'}>{x.side}</td><td>{usd(x.costUsd)}</td><td className={x.pnlUsd > 0 ? 'up' : x.pnlUsd < 0 ? 'dn' : 'mu'}>{x.pnlUsd === null || x.pnlUsd === undefined ? '–' : sgn(x.pnlUsd)}</td><td className="mu">{ago(x.ts)}</td></tr>)}</tbody></table></div>;
}

export default function Exchange() {
  const [vs, setVs] = useState(null); const [acc, setAcc] = useState(null); const [sum, setSum] = useState(null); const [dlg, setDlg] = useState(null); const [openT, setOpenT] = useState(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [f, setF] = useState({ key: '', secret: '', password: '', confirm: false }); const [msg, setMsg, T] = useToast(); const [del, setDel] = useState(null);
  const load = useCallback(async () => { try { const [a, s] = await Promise.all([exAccounts(), exSummary()]); setAcc(a); setSum(s); } catch (e) { setAcc({ items: [] }); setSum({ trades: 0, volumeUsd: 0, pnlUsd: 0, winRate: 0, returnPct: 0, baselineUsd: 0, accounts: 0, series: [] }); setMsg(errText(e)); } }, []); // eslint-disable-line
  useEffect(() => { exVenues().then(setVs); load(); const i = setInterval(load, 20000); return () => clearInterval(i); }, [load]);
  if (!vs || !acc || !sum) return <Loading />;
  const venues = vs.items; const vmap = Object.fromEntries(venues.map(v => [v.id, v])); const items = acc.items;
  const color = a => a.kind === 'wallet' ? (a.venue === 'solana' ? '#9945ff' : '#4f9bff') : a.demo ? '#2de6d0' : (vmap[a.venue]?.color || '#888');
  const nm = a => a.venue === 'evm' ? 'EVM wallet' : a.venue === 'solana' ? 'Solana wallet' : a.name;
  const open = d => { setErr(''); setF({ key: '', secret: '', password: '', confirm: false }); setDlg(d); };
  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      if (dlg.t === 'wallet') await exWallet(dlg.id);
      else if (dlg.t === 'demo') await exConnect({ venue: 'demo' });
      else await exConnect({ venue: dlg.id, key: f.key, secret: f.secret, password: f.password || undefined, confirmNoWithdraw: f.confirm });
      setDlg(null); setMsg(dlg.name + ' connected'); load();
    } catch (e) { setErr(errText(e)); if (e.code === 'confirm_required') setF(x => ({ ...x })); }
    setBusy(false);
  };
  const toggle = async a => { try { await exToggle(a.id, !a.enabled); load(); } catch (e) { setMsg(errText(e)); } };
  const sync = async a => { try { await exSync(a.id); setMsg('Sync requested'); setTimeout(load, 4000); } catch (e) { setMsg(errText(e)); } };
  const remove = async () => { try { await exRemove(del.id); setMsg('Key revoked and deleted'); setDel(null); load(); } catch (e) { setMsg(errText(e)); } };
  const hasDemo = items.some(a => a.demo);
  const avail = [...venues.map(v => ({ t: 'cex', id: v.id, name: v.name, sub: 'API read-only', color: v.color, v })), ...(vs.wallets || []).map(w => ({ t: 'wallet', id: w.id, name: w.name, sub: 'Wallet signature', color: w.id === 'solana' ? '#9945ff' : '#4f9bff' })), ...(hasDemo ? [] : [{ t: 'demo', id: 'demo', name: 'Arena Demo Exchange', sub: 'Mock exchange with history', color: '#2de6d0' }])];
  const ser = (sum?.series || []).map(x => x.v);

  return (<div>{T}
    <div className="banner"><img className="gl art-gl sq" src={img('i-exchange')} alt="" width="104" height="104" /><div><h1>Exchange Hub</h1><p>Connect a read-only API key or sign with a wallet. We never get trade or withdraw rights. Your trading volume and PnL on connected venues count in Trading Arena automatically.</p></div></div>

    <div className="grid g4" style={{ marginBottom: 14 }}>
      {[['Volume 30d', usd(sum.volumeUsd), ''], ['Trades 30d', fmt(sum.trades, 0), ''], ['Realized PnL', sgn(sum.pnlUsd), sum.pnlUsd > 0 ? 'up' : sum.pnlUsd < 0 ? 'dn' : ''], ['Return / Win rate', (sum.returnPct > 0 ? '+' : '') + fmt(sum.returnPct, 2) + '% · ' + fmt(sum.winRate, 0) + '%', sum.returnPct > 0 ? 'up' : sum.returnPct < 0 ? 'dn' : '']].map(k => <div className="card kpi" key={k[0]}><div className="l">{k[0]}</div><div className={'v ' + k[2]}>{k[1]}</div></div>)}
    </div>

    <div className="grid g2" style={{ marginBottom: 14 }}>
      <div className="card"><div className="row sp"><h2>Connected balance</h2><span className="mu" style={{ fontSize: 12 }}>last 30 days</span></div>
        {ser.length > 1 ? <div style={{ marginTop: 8 }}><Spark data={ser} h={90} /></div> : <div className="mu" style={{ padding: '26px 0', textAlign: 'center' }}>Connect a venue to see your balance curve.</div>}</div>
      <div className="card"><h2>Trading Arena entry</h2>
        <p className="mu" style={{ fontSize: 13, margin: '8px 0 12px' }}>Volume, realized PnL and win rate of every enabled connection are fed to Trading Tournaments. The baseline balance is taken at the start of your connection and of each tournament window.</p>
        <div className="row wrap"><span className="tag l">{sum.accounts} connection{sum.accounts === 1 ? '' : 's'} counted</span><span className="tag">baseline {usd(sum.baselineUsd)}</span><Link className="btn sm" href="/app/tournament/" style={{ marginLeft: 'auto' }}>Open tournaments</Link></div></div>
    </div>

    {items.length > 0 && <><h2 style={{ margin: '4px 0 10px' }}>Your connections</h2>
      <div className="grid g3" style={{ marginBottom: 18 }}>{items.map(a => {
        const st = STATUS[a.status] || ['', a.status]; const p = a.perms || {};
        return <div className="card" key={a.id} style={{ opacity: a.enabled ? 1 : .62 }}>
          <div className="ex" style={{ border: 0, padding: 0, background: 'none' }}><div className="av sq" style={{ width: 42, height: 42, background: color(a), color: '#05060c' }}>{nm(a)[0]}</div>
            <div style={{ minWidth: 0 }}><b>{nm(a)}</b><div className="mu" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.demo ? 'Mock history · no real funds' : a.kind === 'wallet' ? a.keyHint : 'API key ' + (a.keyHint || '')}</div></div>
            <div className={'sw' + (a.enabled ? '' : ' off')} role="switch" aria-checked={a.enabled} aria-label="Enable" style={{ cursor: 'pointer' }} onClick={() => toggle(a)} /></div>
          <div className="row wrap" style={{ marginTop: 12, gap: 6 }}>
            <span className="tag l">Read-only ✓</span>
            {p.withdraw === null || p.withdrawVerified === false ? <span className="tag o" title="This venue does not expose key permissions; you confirmed no withdraw rights">Withdraw: confirmed by you</span> : <span className="tag l">No withdraw ✓</span>}
            <span className={'tag ' + st[0]}>{st[1]}</span></div>
          <div className="row sp" style={{ marginTop: 10, fontSize: 12 }}><span className="mu">{a.lastSyncAt ? 'synced ' + ago(a.lastSyncAt) : a.kind === 'wallet' ? 'history via indexer (soon)' : 'waiting for first sync'}</span><a className="mu" style={{ cursor: 'pointer', textDecoration: 'underline' }} onClick={() => sync(a)}>Sync now</a></div>
          {a.kind !== 'wallet' && <div className="grid g3" style={{ marginTop: 10, gap: 8, gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>{[['Volume', usd(a.stats.volume30d), ''], ['Trades', fmt(a.stats.trades30d, 0), ''], ['PnL', sgn(a.stats.pnl30d), a.stats.pnl30d > 0 ? 'up' : a.stats.pnl30d < 0 ? 'dn' : '']].map(k => <div key={k[0]}><div className="mu" style={{ fontSize: 11 }}>{k[0]} 30d</div><b className={k[2]} style={{ fontSize: 14 }}>{k[1]}</b></div>)}</div>}
          {a.lastError && <div className="dn" style={{ fontSize: 12, marginTop: 8 }}>{a.status === 'key_revoked' ? 'The exchange no longer accepts this key. Delete it and connect a new one.' : 'Last error: ' + a.lastError}</div>}
          <div className="row sp" style={{ marginTop: 12 }}>{a.kind !== 'wallet' ? <a className="btn gh sm" onClick={() => setOpenT(openT === a.id ? null : a.id)}>{openT === a.id ? 'Hide trades' : 'Trades'}</a> : <span />}<a className="btn gh sm" style={{ color: 'var(--rd)' }} onClick={() => setDel(a)}>Revoke &amp; delete</a></div>
          {openT === a.id && <Trades id={a.id} />}
        </div>; })}</div></>}

    <h2 style={{ margin: '4px 0 10px' }}>{items.length ? 'Add a connection' : 'Connect your first venue'}</h2>
    <div className="grid g3">{avail.map(e => <div className="card" key={e.t + e.id}><div className="ex" style={{ border: 0, padding: 0, background: 'none' }}><div className="av sq" style={{ width: 42, height: 42, background: e.color, color: '#05060c' }}>{e.name[0]}</div><div><b>{e.name}</b><div className="mu" style={{ fontSize: 12 }}>{e.sub}</div></div></div>
      <div className="row sp" style={{ marginTop: 14 }}><span className="tag">Not connected</span><a className="btn sm" onClick={() => open(e)}>Connect</a></div></div>)}</div>

    <div className="card" style={{ marginTop: 14 }}><h2>Security</h2>
      <div className="row wrap" style={{ margin: '8px 0 10px', gap: 6 }}><span className="tag l">Read-only keys only</span><span className="tag">AES-256-GCM encrypted</span><span className="tag v">Revoke &amp; delete anytime</span><span className="tag p">No trade / withdraw rights</span></div>
      <ul className="mu" style={{ fontSize: 13, paddingLeft: 18, lineHeight: 1.7 }}>
        <li>On connect we ask the exchange what the key can do. A key with trade or withdraw permission is rejected, never stored.</li>
        <li>Keys are encrypted with AES-256-GCM; the master key lives outside the database and is used only by the sync worker. Keys are never logged or shown again.</li>
        <li>We only read balances and trade history. We never place orders or move funds.</li>
        <li>One exchange account (UID) can be linked to one Arena user, against multi-accounting.</li>
        <li>&quot;Revoke &amp; delete&quot; erases the key and synced history at once. Also delete the key on the exchange for full safety.</li>
      </ul></div>

    {dlg && <Modal onClose={() => setDlg(null)} title={'Connect ' + dlg.name}>
      {dlg.t === 'cex' && <>
        <div className="card" style={{ padding: 12, marginBottom: 12 }}><b style={{ fontSize: 13 }}>Create a read-only key</b>
          <ol className="mu" style={{ fontSize: 12, paddingLeft: 18, margin: '6px 0 0', lineHeight: 1.6 }}>{(dlg.v.steps?.length ? dlg.v.steps : ['Open API management on the exchange', 'Create a key with READ-ONLY permission only', 'Copy the key and secret']).map((s, i) => <li key={i}>{s}</li>)}</ol></div>
        <div className="fld"><label>API key</label><input className="in" autoComplete="off" spellCheck={false} value={f.key} onChange={e => setF({ ...f, key: e.target.value })} placeholder="Paste read-only API key" /></div>
        <div className="fld"><label>API secret</label><input className="in" type="password" autoComplete="new-password" value={f.secret} onChange={e => setF({ ...f, secret: e.target.value })} placeholder="Paste API secret" /></div>
        {dlg.v.passphrase && <div className="fld"><label>Passphrase</label><input className="in" type="password" autoComplete="new-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} placeholder="API passphrase" /></div>}
        {dlg.v.withdrawCheck === 'probe' && <label className="row" style={{ fontSize: 12, gap: 8, marginBottom: 10, alignItems: 'flex-start' }}><input type="checkbox" checked={f.confirm} onChange={e => setF({ ...f, confirm: e.target.checked })} /><span className="mu">This exchange does not expose key permissions. I confirm the key has no trade and no withdraw rights.</span></label>}
        <div className="mu" style={{ fontSize: 12, marginBottom: 12 }}>Keys with trade or withdraw permission are rejected. The key is stored encrypted and used only to read balances and trades.</div></>}
      {dlg.t === 'wallet' && <div className="mu" style={{ marginBottom: 12 }}>Sign a message with your wallet to prove ownership. No transaction is sent and no funds are moved. Trade history is read through an on-chain indexer (coming soon).</div>}
      {dlg.t === 'demo' && <div className="mu" style={{ marginBottom: 12 }}>Adds a mock exchange with 30 days of generated trades, so you can see how Exchange Hub and tournaments work. No real funds or keys.</div>}
      {err && <div className="dn" style={{ fontSize: 13, marginBottom: 10 }} role="alert">{err}</div>}
      <a className="btn full" style={{ opacity: busy ? .6 : 1, pointerEvents: busy ? 'none' : 'auto' }} onClick={submit}>{busy ? 'Checking permissions…' : dlg.t === 'wallet' ? 'Sign & connect' : dlg.t === 'demo' ? 'Add demo exchange' : 'Verify & connect'}</a></Modal>}
    {del && <Modal onClose={() => setDel(null)} title="Revoke and delete?"><p className="mu" style={{ fontSize: 13, marginBottom: 14 }}>The encrypted key and all synced history of <b style={{ color: 'var(--tx)' }}>{nm(del)}</b> will be erased now. Tournament results from this connection will no longer count. Also remove the key on the exchange itself.</p>
      <div className="row"><a className="btn gh full" onClick={() => setDel(null)}>Cancel</a><a className="btn dn full" onClick={remove}>Delete</a></div></Modal>}
  </div>);
}
