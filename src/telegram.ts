// Вход через Telegram по deep-link (без /setdomain): start -> бот /start <nonce> -> bind -> status.
import crypto from 'node:crypto';
import { tx, redis } from './db.ts';
import { createUser, signJwt, userView } from './auth.ts';

const BOT = () => process.env.TG_BOT_NAME || 'CryptoArenaTradeBot';
const key = (n: string) => `ea:tgl:${n}`;
const okNonce = (n: any) => typeof n === 'string' && /^[a-f0-9]{32}$/.test(n);
const rate = async (k: string, max: number, sec: number) => {
  try { const n = await redis.incr(k); if (n === 1) await redis.expire(k, sec); return n <= max; } catch { return true; }
};
const tryUid = (req: any) => {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  return m ? m[1] : '';
};

export function telegramRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['auth'], summary } });

  app.post('/auth/telegram/start', S('Начать вход через Telegram: nonce и ссылка на бота'), async (req: any, reply: any) => {
    if (!process.env.TELEGRAM_BOT_TOKEN) return reply.code(503).send({ error: 'telegram_not_configured' });
    if (!(await rate(`ea:tgl:ip:${req.ip}`, 20, 600))) return reply.code(429).send({ error: 'too_many_requests' });
    const nonce = crypto.randomBytes(16).toString('hex');
    let link = 0;
    const t = tryUid(req);
    if (t) { const { verifyJwt } = await import('./auth.ts'); const d = verifyJwt(t); if (d) link = d.sub; }
    await redis.set(key(nonce), JSON.stringify({ s: 'pending', link, ref: String(req.body?.ref || '').slice(0, 16) }), 'EX', 600);
    const url = `https://t.me/${BOT()}?start=${nonce}`;
    return { nonce, url, deepLink: `tg://resolve?domain=${BOT()}&start=${nonce}`, bot: BOT(), expiresIn: 600 };
  });

  app.get('/auth/telegram/status', S('Опрос входа через Telegram по nonce'), async (req: any, reply: any) => {
    const nonce = req.query?.nonce;
    if (!okNonce(nonce)) return reply.code(400).send({ error: 'bad_nonce' });
    if (!(await rate(`ea:tgl:st:${nonce}`, 400, 600))) return reply.code(429).send({ error: 'too_many_requests' });
    const raw = await redis.get(key(nonce));
    if (!raw) return { status: 'expired' };
    const d = JSON.parse(raw);
    if (d.s !== 'ok') return { status: 'pending' };
    await redis.del(key(nonce)); // токен выдаётся один раз
    const u = await userView(d.uid);
    if (!u) return reply.code(404).send({ error: 'no_user' });
    return { status: 'ok', token: signJwt(d.uid, u.role), user: u, isNew: !!d.isNew };
  });

  // Внутренний: вызывается ботом (секрет в заголовке)
  app.post('/internal/telegram/bind', { schema: { hide: true } }, async (req: any, reply: any) => {
    const sec = process.env.TG_BOT_SECRET || '';
    const got = String(req.headers['x-bot-secret'] || '');
    if (!sec || got.length !== sec.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(sec))) return reply.code(403).send({ error: 'forbidden' });
    const { nonce, tg } = req.body || {};
    if (!okNonce(nonce) || !tg || !tg.id) return reply.code(400).send({ error: 'bad_request' });
    const raw = await redis.get(key(nonce));
    if (!raw) return reply.code(410).send({ error: 'expired' });
    const d = JSON.parse(raw);
    if (d.s !== 'pending') return reply.code(409).send({ error: 'used' });
    const r = await tx(async (c) => {
      const m = (await c.query('select user_id from auth_methods where type=$1 and ref=$2', ['tg', String(tg.id)])).rows[0];
      if (m) return { uid: m.user_id as number, isNew: false };
      if (d.link) { await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [d.link, 'tg', String(tg.id)]); return { uid: d.link as number, isNew: false }; }
      const u = await createUser(c, { handle: tg.username || tg.first_name, locale: tg.language_code, ref: d.ref || undefined });
      await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [u.id, 'tg', String(tg.id)]);
      return { uid: u.id as number, isNew: true };
    });
    const ban = (await tx(async (c) => (await c.query('select banned from users where id=$1', [r.uid])).rows[0]));
    if (ban?.banned) return reply.code(403).send({ error: 'banned' });
    await redis.set(key(nonce), JSON.stringify({ s: 'ok', uid: r.uid, isNew: r.isNew }), 'EX', 300);
    return { ok: true, isNew: r.isNew };
  });
}
