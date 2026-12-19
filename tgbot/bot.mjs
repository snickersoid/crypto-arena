// Crypto Arena Telegram bot: long-poll. Вход по deep-link /start <nonce>.
const T = process.env.TELEGRAM_BOT_TOKEN, SEC = process.env.TG_BOT_SECRET, API = process.env.API || 'http://127.0.0.1:3200';
const APP = 'https://app.arena.babayoga.pro/';
if (!T || !SEC) { console.error('no token/secret'); process.exit(1); }
const log = (...a) => console.log(new Date().toISOString(), ...a);
const tg = async (m, b = {}, ms = 15000) => {
  const r = await fetch(`https://api.telegram.org/bot${T}/${m}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b), signal: AbortSignal.timeout(ms) });
  return r.json();
};
const ru = (u) => (u?.language_code || '').startsWith('ru');
const T_ = {
  hello: (u) => ru(u)
    ? 'Привет! Это Crypto Arena: прогнозы цен, турниры и квесты. Играем внутренним CROWN, реальных денег нет. Сейчас closed beta.\n\nЖми кнопку ниже, чтобы открыть приложение.'
    : 'Hi! This is Crypto Arena: price predictions, tournaments and quests. You play with internal CROWN, no real money involved. Currently in closed beta.\n\nTap the button below to open the app.',
  help: (u) => ru(u)
    ? 'Команды:\n/start - начать\n/app - открыть Crypto Arena\n/help - помощь\n\nЧтобы войти на сайте, нажмите «Continue with Telegram» на странице входа, затем Start здесь.'
    : 'Commands:\n/start - begin\n/app - open Crypto Arena\n/help - help\n\nTo sign in on the website, click "Continue with Telegram" on the login page, then press Start here.',
  ok: (u) => ru(u) ? 'Готово! Вы вошли в Crypto Arena. Вернитесь в браузер, вход завершится автоматически.' : 'Done! You are signed in to Crypto Arena. Go back to your browser, sign-in will finish automatically.',
  expired: (u) => ru(u) ? 'Ссылка входа устарела или уже использована. Вернитесь на сайт и нажмите «Continue with Telegram» ещё раз.' : 'This sign-in link has expired or was already used. Go back to the site and click "Continue with Telegram" again.',
  btn: (u) => ru(u) ? 'Открыть Crypto Arena' : 'Open Crypto Arena',
};
const kb = (u) => ({ inline_keyboard: [[{ text: T_.btn(u), web_app: { url: APP } }]] });
const send = (chat, text, u) => tg('sendMessage', { chat_id: chat, text, reply_markup: kb(u), disable_web_page_preview: true });

async function bind(nonce, u) {
  const r = await fetch(API + '/internal/telegram/bind', { method: 'POST', headers: { 'content-type': 'application/json', 'x-bot-secret': SEC },
    body: JSON.stringify({ nonce, tg: { id: u.id, username: u.username, first_name: u.first_name, language_code: u.language_code } }), signal: AbortSignal.timeout(10000) });
  return r.ok;
}
async function handle(m) {
  if (!m?.text || m.chat?.type !== 'private') return;
  const u = m.from, text = m.text.trim();
  const [cmd, arg] = text.split(/\s+/); const c = cmd.split('@')[0].toLowerCase();
  if (c === '/start') {
    if (arg && /^[a-f0-9]{32}$/.test(arg)) {
      let ok = false; try { ok = await bind(arg, u); } catch (e) { log('bind err', e.message); }
      return send(m.chat.id, ok ? T_.ok(u) : T_.expired(u), u);
    }
    return send(m.chat.id, T_.hello(u), u);
  }
  if (c === '/app') return send(m.chat.id, T_.btn(u) + ':', u);
  if (c === '/help') return send(m.chat.id, T_.help(u), u);
  return send(m.chat.id, T_.help(u), u);
}
let off = 0, errs = 0;
log('bot started');
for (;;) {
  try {
    const r = await tg('getUpdates', { offset: off, timeout: 25, allowed_updates: ['message'] }, 40000);
    if (!r.ok) throw new Error(r.description || 'getUpdates');
    errs = 0;
    for (const up of r.result) { off = up.update_id + 1; handle(up.message).catch((e) => log('handle err', e.message)); }
  } catch (e) { errs++; log('poll err', e.message); await new Promise((r) => setTimeout(r, Math.min(30000, 1000 * errs))); }
}
