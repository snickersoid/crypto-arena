import './globals.css';
import './fx.css';
import TgInit from '@/components/TgInit';
const B = process.env.NEXT_PUBLIC_BASE || '';
export const metadata = {
  title: 'Crypto Arena',
  description: 'Crypto Arena — predictions, quests and tournaments (closed beta)',
  robots: { index: false, follow: false, nocache: true },
  manifest: B + '/manifest.webmanifest',
  icons: { icon: B + '/icon-192.png', apple: B + '/icon-192.png' },
  appleWebApp: { capable: true, title: 'Arena', statusBarStyle: 'black-translucent' },
};
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#06070f' };
const themeScript = `try{var s=JSON.parse(localStorage.getItem('ca-state-v1')||'{}');var t=new URLSearchParams(location.search).get('theme')||s.theme||'dark';document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme='dark'}`;
export default function Root({ children }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body><TgInit />{children}</body>
    </html>
  );
}
