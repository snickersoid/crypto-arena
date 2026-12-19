'use client';
import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { initMiniApp, miniAppLogin, tgWebApp } from '@/lib/tgapp';

// Подключает Telegram WebApp SDK. Вне Telegram ничего не делает.
export default function TgInit() {
  const r = useRouter(); const path = usePathname();
  useEffect(() => {
    const hasTg = /tgWebApp/.test(location.hash) || /Telegram/i.test(navigator.userAgent);
    if (!hasTg) return;
    let alive = true, h = null;
    const boot = async () => {
      if (!alive || !tgWebApp()) return;
      h = await initMiniApp({ back: () => r.back(), isRoot: () => /^\/(app\/leagues\/?|login\/?|)$/.test(location.pathname) });
      try { const x = await miniAppLogin(); if (x && /^\/(login\/?|)$/.test(location.pathname)) r.replace('/app/leagues/'); } catch (e) {}
      window.__tgSync = h?.sync;
    };
    if (tgWebApp()) boot();
    else { const s = document.createElement('script'); s.src = 'https://telegram.org/js/telegram-web-app.js'; s.async = true; s.onload = boot; document.head.appendChild(s); }
    return () => { alive = false; };
  }, []); // eslint-disable-line
  useEffect(() => { try { window.__tgSync?.(); } catch (e) {} }, [path]);
  return null;
}
