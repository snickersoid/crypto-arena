// Вход через Google (Google Identity Services: ID-токен). Нужен GOOGLE_CLIENT_ID в .env.
import { tx } from './db.ts';
import { createUser, signJwt, userView, verifyJwt } from './auth.ts';

export function googleRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['auth'], summary } });
  app.get('/auth/config', S('Публичные ключи клиентов входа (Google Client ID, WalletConnect projectId)'), async () => ({
    googleClientId: process.env.GOOGLE_CLIENT_ID || null,
    wcProjectId: process.env.WC_PROJECT_ID || null,
    telegramBot: process.env.TG_BOT_NAME || 'CryptoArenaTradeBot',
  }));
  app.post('/auth/google', S('Вход через Google: credential (ID-токен GIS)'), async (req: any, reply: any) => {
    const cid = process.env.GOOGLE_CLIENT_ID;
    if (!cid) return reply.code(503).send({ error: 'google_not_configured' });
    const cred = String(req.body?.credential || '');
    if (cred.length < 100 || cred.length > 4000) return reply.code(400).send({ error: 'bad_credential' });
    let p: any;
    try {
      const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred), { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return reply.code(401).send({ error: 'bad_token' });
      p = await r.json();
    } catch { return reply.code(502).send({ error: 'google_unreachable' }); }
    if (p.aud !== cid || !['accounts.google.com', 'https://accounts.google.com'].includes(p.iss) || Number(p.exp) < Date.now() / 1000 || !p.sub) return reply.code(401).send({ error: 'bad_token' });
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); const dj = m && verifyJwt(m[1]); const link = dj ? dj.sub : 0;
    const r = await tx(async (c) => {
      const ex = (await c.query('select user_id from auth_methods where type=$1 and ref=$2', ['google', String(p.sub)])).rows[0];
      if (ex) return { uid: ex.user_id as number, isNew: false };
      if (link) { await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [link, 'google', String(p.sub)]); return { uid: link, isNew: false }; }
      const u = await createUser(c, { handle: String(p.email || p.name || '').split('@')[0], locale: p.locale, ref: req.body?.ref, country: req.headers['cf-ipcountry'] as string });
      await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [u.id, 'google', String(p.sub)]);
      return { uid: u.id as number, isNew: true };
    });
    const u = await userView(r.uid);
    return { token: signJwt(r.uid, u!.role), user: u, isNew: r.isNew };
  });
}
