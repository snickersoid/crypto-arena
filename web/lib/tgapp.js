'use client';
// Telegram Mini App: init SDK, тема, кнопка «Назад», вьюпорт, вход по initData (подпись проверяет бэкенд).
import { get, set } from './store';
import { detect, authTelegram } from './api';

export const tgWebApp = () => (typeof window !== 'undefined' ? window.Telegram?.WebApp : null);
export const inMiniApp = () => !!tgWebApp()?.initData;

function applyTheme(tg) {
  try {
    const d = document.documentElement;
    if (tg.colorScheme === 'light' || tg.colorScheme === 'dark') d.dataset.theme = tg.colorScheme;
    const tp = tg.themeParams || {};
    if (tp.button_color) d.style.setProperty('--tg-btn', tp.button_color);
    const bg = tg.colorScheme === 'light' ? '#f4f6ff' : '#06070f';
    tg.setHeaderColor?.(bg); tg.setBackgroundColor?.(bg); tg.setBottomBarColor?.(bg);
  } catch (e) {}
}
function applyViewport(tg) {
  const d = document.documentElement;
  const f = () => { d.style.setProperty('--tg-vh', (tg.viewportStableHeight || tg.viewportHeight || window.innerHeight) + 'px'); };
  f(); tg.onEvent?.('viewportChanged', f);
  d.classList.add('in-tg');
}

// вызывается один раз после загрузки telegram-web-app.js; navigate(path), back() даёт роутер
export async function initMiniApp({ back, isRoot }) {
  const tg = tgWebApp(); if (!tg) return null;
  try { tg.ready(); tg.expand(); tg.disableVerticalSwipes?.(); } catch (e) {}
  applyTheme(tg); applyViewport(tg);
  tg.onEvent?.('themeChanged', () => applyTheme(tg));
  const bb = tg.BackButton;
  if (bb) { bb.onClick(() => back()); const sync = () => { try { isRoot() ? bb.hide() : bb.show(); } catch (e) {} }; sync(); return { sync, tg }; }
  return { sync() {}, tg };
}

export async function miniAppLogin(ref) {
  const tg = tgWebApp(); if (!tg?.initData) return null;
  await detect();
  const s = get();
  if (s.token && s.token !== 'demo' && s.mode === 'live') return null;
  const startRef = ref || tg.initDataUnsafe?.start_param || undefined;
  const x = await authTelegram({ initData: tg.initData, ref: startRef });
  set({ token: x.token, me: x.user, forceMock: false });
  return x;
}
