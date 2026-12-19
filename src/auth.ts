import { CUR, TICK } from './currency.ts';
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import type { PoolClient } from 'pg';
import { q, q1, tx, redis, log } from './db.ts';
import { addXp, creditCrown, xpForLevel } from './xp.ts';

const SECRET = process.env.JWT_SECRET || 'dev-secret-change';
const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export function signJwt(sub: number, role: string, days = 30) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const p = b64u(JSON.stringify({ sub, role, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + days * 86400 }));
  const s = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
export function verifyJwt(t: string): { sub: number; role: string } | null {
  const [h, p, s] = (t || '').split('.');
  if (!h || !p || !s) return null;
  const e = crypto.createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  if (e.length !== s.length || !crypto.timingSafeEqual(Buffer.from(e), Buffer.from(s))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); if (d.exp < Date.now() / 1000) return null; return d; } catch { return null; }
}
export async function authHook(req: any, reply: any) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const d = m && verifyJwt(m[1]);
  if (!d) return reply.code(401).send({ error: 'unauthorized' });
  const u = await q1('select id,role,banned from users where id=$1', [d.sub]);
  if (!u || u.banned) return reply.code(403).send({ error: 'forbidden' });
  req.uid = u.id; req.role = u.role;
}
export async function optAuthHook(req: any) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const d = m && verifyJwt(m[1]);
  if (d) req.uid = d.sub;
}
export const adminHook = async (req: any, reply: any) => {
  await authHook(req, reply);
  if (!reply.sent && req.role !== 'superadmin' && req.role !== 'admin') return reply.code(403).send({ error: 'forbidden' });
};

const alnum = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genCode = (n = 8) => Array.from(crypto.randomBytes(n), (b) => alnum[b % alnum.length]).join('');

export async function createUser(c: PoolClient, o: { handle?: string; locale?: string; country?: string; ref?: string; demo?: boolean }) {
  let referrer: any = null;
  if (o.ref) referrer = (await c.query('select id from users where referral_code=$1', [String(o.ref).toUpperCase()])).rows[0];
  let handle = (o.handle || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 24);
  if (handle.length < 3) handle = 'player' + crypto.randomInt(10000, 99999);
  for (let i = 0; i < 6; i++) {
    const ex = (await c.query('select 1 from users where lower(handle)=lower($1)', [handle])).rows[0];
    if (!ex) break;
    handle = handle.slice(0, 18) + crypto.randomInt(100, 9999);
  }
  const u = (await c.query(`insert into users(handle,locale,country,referral_code,referred_by,is_demo) values($1,$2,$3,$4,$5,$6) returning *`,
    [handle, o.locale || 'en', o.country || null, genCode(), referrer?.id ?? null, !!o.demo])).rows[0];
  await c.query('insert into user_stats(user_id) values($1)', [u.id]);
  await creditCrown(c, u.id, 1000, 'bonus', 'signup', { reason: 'Welcome balance (internal ' + CUR + ')' });
  await addXp(c, u.id, 50, 'signup', '');
  if (referrer) {
    await addXp(c, referrer.id, 100, 'referral_signup', String(u.id), true);
    await creditCrown(c, referrer.id, 50, 'referral', `signup:${u.id}`, { status: 'held', holdUntil: new Date(Date.now() + 3 * 86400e3), reason: 'Invited friend' });
  }
  return u;
}

export async function userView(id: number) {
  const u = await q1(`select u.*, coalesce(s.xp,0)::int xp, coalesce(s.level,1) level, coalesce(s.reputation,0) reputation from users u left join user_stats s on s.user_id=u.id where u.id=$1`, [id]);
  if (!u) return null;
  const w = await q('select chain,address,label from wallets where user_id=$1 order by id', [id]);
  return {
    id: u.id, handle: u.handle, role: u.role, xp: u.xp, level: u.level, levelXp: xpForLevel(u.level), nextLevelXp: xpForLevel(u.level + 1),
    xpToNext: xpForLevel(u.level + 1) - u.xp, balanceCrown: u.balance_crown, referralCode: u.referral_code, country: u.country,
    locale: u.locale, reputation: u.reputation, streak: u.daily_streak, wallets: w, createdAt: u.created_at,
  };
}
async function loginResult(uid: number, isNew: boolean) {
  const u = await userView(uid);
  return { token: signJwt(uid, u!.role), user: u, isNew };
}
async function fpLog(c: PoolClient, uid: number, req: any) {
  const fp = req.headers['x-device-id'] || crypto.createHash('sha1').update(String(req.headers['user-agent'] || '')).digest('hex').slice(0, 16);
  await c.query('insert into device_fingerprints(user_id,fp,ip) values($1,$2,$3) on conflict do nothing', [uid, String(fp).slice(0, 64), req.ip]);
}
async function tryUid(req: any) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  const d = m && verifyJwt(m[1]);
  return d ? d.sub : undefined;
}
async function findOrCreate(type: string, ref: string, req: any, o: any) {
  const link = o.linkUid as number | undefined;
  return tx(async (c) => {
    const m = (await c.query('select user_id from auth_methods where type=$1 and ref=$2', [type, ref])).rows[0];
    if (m) { await fpLog(c, m.user_id, req); return { uid: m.user_id as number, isNew: false }; }
    if (link) { await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [link, type, ref]); return { uid: link, isNew: false }; }
    const u = await createUser(c, { handle: o.handle, locale: o.locale, country: o.country || req.headers['cf-ipcountry'], ref: o.ref });
    await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3)', [u.id, type, ref]);
    await fpLog(c, u.id, req);
    return { uid: u.id as number, isNew: true };
  });
}

async function sendMail(to: string, subject: string, html: string) {
  const url = process.env.MAIL_RELAY_URL, sec = process.env.MAIL_RELAY_SECRET;
  if (!url || !sec) return false;
  try {
    const r = await fetch(url + '/send', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-relay-secret': sec },
      body: JSON.stringify({ to, subject, html, from: process.env.MAIL_FROM || 'CRYPTO ARENA <noreply@alparta.ru>' }), signal: AbortSignal.timeout(15000),
    });
    const d: any = await r.json().catch(() => ({}));
    return r.ok && d.ok;
  } catch { return false; }
}

const rate = async (key: string, max: number, sec: number) => {
  try { const n = await redis.incr(key); if (n === 1) await redis.expire(key, sec); return n <= max; } catch { return true; }
};

export function authRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['auth'], summary } });

  app.post('/auth/telegram', S('Вход через Telegram (Mini App initData или Login Widget)'), async (req: any, reply: any) => {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return reply.code(503).send({ error: 'telegram_not_configured' });
    const b = req.body || {};
    let tgUser: any = null;
    if (typeof b.initData === 'string') {
      const p = new URLSearchParams(b.initData); const hash = p.get('hash'); p.delete('hash');
      const dcs = [...p.entries()].sort(([a], [c]) => a.localeCompare(c)).map(([k, v]) => `${k}=${v}`).join('\n');
      const sk = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
      const calc = crypto.createHmac('sha256', sk).update(dcs).digest('hex');
      if (!hash || calc !== hash || Date.now() / 1000 - Number(p.get('auth_date') || 0) > 86400) return reply.code(401).send({ error: 'bad_signature' });
      try { tgUser = JSON.parse(p.get('user') || ''); } catch { return reply.code(400).send({ error: 'bad_user' }); }
    } else if (b.hash && b.id) {
      const { hash, ref: _ref, ...rest } = b;
      const dcs = Object.keys(rest).sort().map((k) => `${k}=${rest[k]}`).join('\n');
      const sk = crypto.createHash('sha256').update(token).digest();
      if (crypto.createHmac('sha256', sk).update(dcs).digest('hex') !== hash || Date.now() / 1000 - Number(rest.auth_date || 0) > 86400) return reply.code(401).send({ error: 'bad_signature' });
      tgUser = rest;
    } else return reply.code(400).send({ error: 'initData_required' });
    const link = await tryUid(req);
    const r = await findOrCreate('tg', String(tgUser.id), req, { handle: tgUser.username || tgUser.first_name, locale: tgUser.language_code, ref: b.ref, linkUid: link });
    return loginResult(r.uid, r.isNew);
  });

  app.post('/auth/email/start', S('Отправить код входа на почту'), async (req: any, reply: any) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email) || email.length > 120) return reply.code(400).send({ error: 'bad_email' });
    if (!(await rate(`ea:e:${email}`, 1, 60)) || !(await rate(`ea:ip:${req.ip}`, 10, 3600))) return reply.code(429).send({ error: 'too_many_requests' });
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await redis.set(`ea:code:${email}`, JSON.stringify({ h: crypto.createHash('sha256').update(code + email + SECRET).digest('hex'), n: 0 }), 'EX', 600);
    const ok = await sendMail(email, `CRYPTO ARENA: код входа ${code}`,
      `<div style="font-family:Arial,sans-serif"><h2>CRYPTO ARENA</h2><p>Ваш код входа:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>Код действует 10 минут. Если это были не вы, просто проигнорируйте письмо.</p></div>`);
    if (!ok) log(`[mail] релей недоступен/не настроен, код для ${email}: ${code}`);
    return { ok: true, sent: ok };
  });

  app.post('/auth/email/verify', S('Подтвердить код с почты, вернуть JWT'), async (req: any, reply: any) => {
    const email = String(req.body?.email || '').trim().toLowerCase(), code = String(req.body?.code || '').trim();
    const raw = await redis.get(`ea:code:${email}`);
    if (!raw) return reply.code(400).send({ error: 'code_expired' });
    const d = JSON.parse(raw);
    if (d.n >= 5) { await redis.del(`ea:code:${email}`); return reply.code(429).send({ error: 'too_many_attempts' }); }
    if (crypto.createHash('sha256').update(code + email + SECRET).digest('hex') !== d.h) {
      d.n++; await redis.set(`ea:code:${email}`, JSON.stringify(d), 'KEEPTTL');
      return reply.code(400).send({ error: 'bad_code' });
    }
    await redis.del(`ea:code:${email}`);
    const link = await tryUid(req);
    const r = await findOrCreate('email', email, req, { handle: email.split('@')[0], ref: req.body?.ref, linkUid: link });
    return loginResult(r.uid, r.isNew);
  });

  app.post('/auth/wallet/nonce', S('Nonce и сообщение для подписи (EVM/Solana)'), async (req: any, reply: any) => {
    const chain = req.body?.chain === 'solana' ? 'solana' : 'evm';
    const address = String(req.body?.address || '').trim();
    if (chain === 'evm' ? !ethers.isAddress(address) : !(address.length >= 32 && address.length <= 44)) return reply.code(400).send({ error: 'bad_address' });
    if (!(await rate(`ea:wn:${req.ip}`, 30, 600))) return reply.code(429).send({ error: 'too_many_requests' });
    const nonce = crypto.randomBytes(12).toString('hex');
    const message = `CRYPTO ARENA wants you to sign in with your ${chain === 'evm' ? 'Ethereum' : 'Solana'} account.\n\nAddress: ${address}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}\n\nThis signature does not trigger any transaction or cost.`;
    await redis.set(`ea:nonce:${nonce}`, JSON.stringify({ chain, address, message }), 'EX', 300);
    return { nonce, message, chain };
  });

  app.post('/auth/wallet/verify', S('Проверка подписи SIWE/SIWS, вернуть JWT'), async (req: any, reply: any) => {
    const { nonce, signature } = req.body || {};
    const raw = nonce && (await redis.get(`ea:nonce:${nonce}`));
    if (!raw || !signature) return reply.code(400).send({ error: 'nonce_expired' });
    await redis.del(`ea:nonce:${nonce}`);
    const n = JSON.parse(raw);
    let ok = false;
    try {
      if (n.chain === 'evm') ok = ethers.verifyMessage(n.message, String(signature)).toLowerCase() === n.address.toLowerCase();
      else {
        const s = String(signature);
        const sig = /^[0-9a-fA-F]{128}$/.test(s) ? Buffer.from(s, 'hex') : (/[+/=]/.test(s) || s.length > 90 ? Buffer.from(s, 'base64') : Buffer.from(bs58.decode(s)));
        ok = nacl.sign.detached.verify(new TextEncoder().encode(n.message), new Uint8Array(sig), bs58.decode(n.address));
      }
    } catch { ok = false; }
    if (!ok) return reply.code(401).send({ error: 'bad_signature' });
    const addr = n.chain === 'evm' ? n.address.toLowerCase() : n.address;
    const link = await tryUid(req);
    const r = await tx(async (c) => {
      const w = (await c.query('select user_id from wallets where chain=$1 and address=$2', [n.chain, addr])).rows[0];
      if (w) { await fpLog(c, w.user_id, req); return { uid: w.user_id as number, isNew: false }; }
      let uid = link, isNew = false;
      if (!uid) { const u = await createUser(c, { handle: 'w' + addr.slice(2, 8), ref: req.body?.ref, country: req.headers['cf-ipcountry'] as string }); uid = u.id; isNew = true; }
      await c.query('insert into wallets(user_id,chain,address,verified_sig) values($1,$2,$3,$4)', [uid, n.chain, addr, String(signature).slice(0, 300)]);
      await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3) on conflict do nothing', [uid, 'wallet', `${n.chain}:${addr}`]);
      await fpLog(c, uid!, req);
      return { uid: uid!, isNew };
    });
    return loginResult(r.uid, r.isNew);
  });
}
