'use client';
// Слой эффектов и общие мелкие компоненты: иконки, монета CROWN, анимированные числа, скелетоны, состояния.
import { useEffect, useRef, useState } from 'react';
import { fmt } from '@/lib/util';

const B = process.env.NEXT_PUBLIC_BASE || '';
export const img = n => `${B}/img/${n}.webp`;
const reduced = () => { try { return matchMedia('(prefers-reduced-motion:reduce)').matches; } catch (e) { return false; } };

// Gemini-иконка раздела (i-*.webp) в неоновой плитке
export const Ic = ({ n, s = 28, cls = '' }) => <span className={'ico ' + cls} style={{ width: s, height: s }}><img src={img('i-' + n)} alt="" width={s} height={s} draggable="false" /></span>;
// монета CROWN
export const Cr = ({ s = 15 }) => <img className="crn" src={img('b-crown-coin')} alt="@CUR@" width={s} height={s} draggable="false" />;
export const XpI = ({ s = 15 }) => <img className="crn" src={img('b-xp')} alt="XP" width={s} height={s} draggable="false" />;
// бейдж уровня 1..5
export const LEVELS = ['rookie', 'trader', 'pro', 'elite', 'legend'];
export const LVL_NAMES = ['Rookie', 'Trader', 'Pro', 'Elite', 'Legend'];
export const lvlIdx = lv => Math.max(0, Math.min(4, Math.ceil((Number(lv) || 1) / 3) - 1));
export const Lvl = ({ lv, s = 26, name }) => { const i = lvlIdx(lv); return <span className="lvb" title={`Level ${lv} · ${LVL_NAMES[i]}`}><img src={img(`b-level-${i + 1}-${LEVELS[i]}`)} alt="" width={s} height={s} draggable="false" /><span>{name ? LVL_NAMES[i] + ' ' : ''}Lv {lv}</span></span>; };

// анимированный счётчик (easeOut), уважает prefers-reduced-motion
export function Num({ v, d = 0, pre = '', suf = '', dur = 900 }) {
  const t = Number(v) || 0; const [x, setX] = useState(t); const from = useRef(t); const raf = useRef(0);
  useEffect(() => {
    if (reduced() || from.current === t) { from.current = t; setX(t); return; }
    const a = from.current, b = t, t0 = performance.now();
    const f = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3); setX(a + (b - a) * e); if (p < 1) raf.current = requestAnimationFrame(f); else from.current = b; };
    raf.current = requestAnimationFrame(f); return () => { cancelAnimationFrame(raf.current); from.current = b; };
  }, [t, dur]);
  return <span className="num-a">{pre}{fmt(x, d)}{suf}</span>;
}

// вспышка при смене значения (цены, суммы)
export function Flash({ v, children }) {
  const prev = useRef(v); const [k, setK] = useState(0); const [dir, setDir] = useState('');
  useEffect(() => { if (prev.current !== v && prev.current != null && v != null) { setDir(Number(v) >= Number(prev.current) ? 'fu' : 'fd'); setK(x => x + 1); } prev.current = v; }, [v]);
  return <span key={k} className={'flash ' + dir}>{children}</span>;
}

// скелетоны / ошибка / пусто
export const Skel = ({ rows = 4, h = 18, cards = 0 }) => <div className="skel-w" aria-busy="true" aria-label="Loading">
  {cards > 0 && <div className="grid g3" style={{ marginBottom: 12 }}>{Array.from({ length: cards }).map((_, i) => <div key={i} className="sk sk-card" />)}</div>}
  {Array.from({ length: rows }).map((_, i) => <div key={i} className="sk" style={{ height: h, width: (92 - (i * 13) % 38) + '%' }} />)}</div>;
export const ErrorState = ({ msg, retry }) => <div className="state" role="alert"><div className="state-i">!</div><b>Could not load data</b><div className="mu" style={{ fontSize: 12.5, margin: '4px 0 10px' }}>{msg && msg !== 'network' ? msg : 'Network problem. Check your connection and try again.'}</div>{retry && <button className="btn gh sm" onClick={retry}>Try again</button>}</div>;
export const Empty = ({ icon = 'quests', title = 'Nothing here yet', hint, cta, onCta }) => <div className="state"><Ic n={icon} s={44} /><b style={{ marginTop: 8 }}>{title}</b>{hint && <div className="mu" style={{ fontSize: 12.5, margin: '4px 0 10px' }}>{hint}</div>}{cta && <button className="btn sm" onClick={onCta}>{cta}</button>}</div>;

// глобальный слой: подсветка под курсором, ступенчатое появление, доступность кликабельных элементов
const FXS = '.card,.panel,.dpanel,.qc,.act,.udc,.bigc,.lbh,.l3b,.tbanner';
const CLICK = '.pl,.lt,.crt span,.nfn span,.qtabs span,.fil span,.seg2 span,.seg2 span,.pt,.rk,.chip,.tabs span,.proc,.jbtn,.qc,.udc,.tag[style*="pointer"]';
const ov = el => { const w = el.scrollWidth - el.clientWidth; if (w <= 3) { el.removeAttribute('data-ov'); return; } const l = el.scrollLeft > 4, r = el.scrollLeft < w - 4; el.setAttribute('data-ov', l && r ? '2' : r ? '1' : l ? '3' : ''); };
const STG = '.grid,.qcards,.acts,.l3t,.mygrid,.pills,.ltabs';
export function FxLayer() {
  useEffect(() => {
    const RM = reduced(); const FINE = matchMedia('(hover:hover) and (pointer:fine)').matches;
    const mv = ev => { const t = ev.target.closest && ev.target.closest('[data-fx]'); if (t) { const r = t.getBoundingClientRect(); t.style.setProperty('--mx', ev.clientX - r.left + 'px'); t.style.setProperty('--my', ev.clientY - r.top + 'px'); } };
    if (FINE && !RM) document.addEventListener('pointermove', mv, { passive: true });
    const kd = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-kb]') && !e.target.matches('input,textarea,select')) { e.preventDefault(); e.target.click(); } };
    document.addEventListener('keydown', kd);
    let q = 0;
    const run = () => {
      q = 0; const root = document.getElementById('app') || document.body;
      root.querySelectorAll(FXS).forEach(e => { if (!e.dataset.fx) { e.dataset.fx = 1; } });
      root.querySelectorAll(STG).forEach(g => { [].forEach.call(g.children, (c, i) => { if (!c.dataset.st) { c.dataset.st = 1; c.style.setProperty('--i', Math.min(i, 12)); } }); });
      root.querySelectorAll('a:not([href])').forEach(a => { if (!a.dataset.kb) { a.dataset.kb = 1; a.setAttribute('role', 'button'); a.tabIndex = 0; } });
      root.querySelectorAll(CLICK).forEach(a => { if (!a.dataset.kb && !a.matches('a,button')) { a.dataset.kb = 1; a.setAttribute('role', a.matches('.pl,.lt,.crt span,.nfn span,.qtabs span,.seg2 span') ? 'tab' : 'button'); a.tabIndex = 0; } });
      root.querySelectorAll('.tw,.ltabs,.nfn,.qtabs,.bstrip').forEach(el => { if (!el.dataset.ovb) { el.dataset.ovb = 1; el.addEventListener('scroll', () => ov(el), { passive: true }); } ov(el); });
      root.querySelectorAll('tbody tr').forEach(r => { if (!r.dataset.st) { r.dataset.st = 1; } });
    };
    const sched = () => { if (!q) q = requestAnimationFrame(run); };
    const mo = new MutationObserver(sched); mo.observe(document.body, { childList: true, subtree: true }); run();
    return () => { document.removeEventListener('pointermove', mv); document.removeEventListener('keydown', kd); mo.disconnect(); cancelAnimationFrame(q); };
  }, []);
  return null;
}
