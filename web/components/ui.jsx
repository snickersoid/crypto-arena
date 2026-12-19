'use client';
import { useEffect, useState } from 'react';
import { COIN } from '@/lib/util';
import { Skel } from '@/components/fx';

export function useNow(ms = 1000) { const [n, s] = useState(() => Date.now()); useEffect(() => { const i = setInterval(() => s(Date.now()), ms); return () => clearInterval(i); }, [ms]); return n; }
export function useAsync(fn, deps = []) {
  const [d, setD] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { let on = true; setD(null); Promise.resolve(fn()).then(r => on && setD(r)).catch(e => on && setErr(e.message)); return () => { on = false; }; }, deps); // eslint-disable-line
  return [d, setD, err];
}
export const Ci = ({ a, size }) => { const c = COIN[a] || ['#555', a[0]]; return <span className="ci" style={{ background: c[0], width: size, height: size }}>{c[1]}</span>; };
export function Flip({ sec, kind = 'dhms' }) {
  const [t0] = useState(() => Date.now()); useNow();
  const s = Math.max(0, Math.floor(sec - (Date.now() - t0) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  const parts = [[d, 'DAYS'], [h, 'HOURS'], [m, 'MINUTES'], [ss, 'SECONDS']].filter((x, i) => !(i === 0 && d === 0) && !(i === 1 && d === 0 && h === 0));
  if (kind === 'dk') return <div className="flip dk">{[[d, 'days'], [h, 'hrs'], [m, 'min'], [ss, 'sec']].map((x, i) => <i key={i}>{x[0]}<small>{x[1]}</small></i>)}</div>;
  return <div className="flip">{parts.map((x, i) => [i ? <span key={'s' + i} className="sep">:</span> : null, <div key={i}><i>{x[0]}</i><small>{x[1]}</small></div>])}</div>;
}
export function Countdown({ ts, sec, fmt = 'dhms' }) {
  const [t0] = useState(() => Date.now()); const now = useNow();
  const s = Math.max(0, Math.floor(ts ? (ts - now) / 1000 : sec - (now - t0) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60), ss = s % 60;
  if (fmt === 'dhm') return <>{d}d {h}h {m}m {ss}s</>;
  if (fmt === 'ms') return <>{String(Math.floor(s / 60)).padStart(2, '0')}:{String(ss).padStart(2, '0')}</>;
  if (fmt === 'hms') return <>{[Math.floor(s / 3600), m, ss].map(x => String(x).padStart(2, '0')).join(':')}</>;
  return <>{d}d : {h}h : {m}m : {ss}s</>;
}
export function Skin({ k, children, style }) { return <div className={'skin ' + k} style={style}>{children}</div>; }
export function Toast({ msg, onDone }) { useEffect(() => { if (!msg) return; const t = setTimeout(onDone, 2600); return () => clearTimeout(t); }, [msg]); return msg ? <div className="toast" role="status">{msg}</div> : null; }
export function useToast() { const [m, s] = useState(''); return [m, s, <Toast key="t" msg={m} onDone={() => s('')} />]; }
export function Modal({ onClose, children, title }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return <div className="modal-bg" onClick={onClose}><div className="modal" onClick={e => e.stopPropagation()}><div className="row sp" style={{ marginBottom: 12 }}><b style={{ fontSize: 17 }}>{title}</b><button className="x" onClick={onClose} aria-label="Close">✕</button></div>{children}</div></div>;
}
export const Loading = ({ rows = 5, cards = 0 }) => <Skel rows={rows} cards={cards} />;
export { Skel, ErrorState, Empty } from '@/components/fx';
export function Spark({ data, color = '#2de6d0', w = 300, h = 80 }) {
  const mn = Math.min(...data), mx = Math.max(...data); const pts = data.map((v, i) => `${(i * w / (data.length - 1)).toFixed(1)},${(h - 6 - (v - mn) / (mx - mn || 1) * (h - 12)).toFixed(1)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} preserveAspectRatio="none"><polyline fill="none" stroke={color} strokeWidth="2.2" points={pts} /></svg>;
}

export function usePoll(fn, ms, deps = []) {
  const [d, setD] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { let on = true; setD(null); const run = () => Promise.resolve(fn()).then(r => { if (on) { setD(r); setErr(null); } }).catch(e => on && setErr(e.message)); run(); const i = setInterval(run, ms); return () => { on = false; clearInterval(i); }; }, deps); // eslint-disable-line
  return [d, err];
}
export const ago = ts => { const s = (Date.now() - new Date(ts)) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + 'm ago' : s < 129600 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
