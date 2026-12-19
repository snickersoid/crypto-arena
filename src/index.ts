import { CUR, TICK } from './currency.ts';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import swagger from '@fastify/swagger';
import { migrate, q1, q, redis, pool, log } from './db.ts';
import { authRoutes } from './auth.ts';
import { startMarket, snapshot, feedAges, ASSETS } from './market.ts';
import { startDiscover, discoverRoutes, apiUsage, lastRun } from './discover.ts';
import { startPredict, predictRoutes, liveRounds, roundView } from './predict.ts';
import { campaignRoutes, meRoutes } from './campaigns.ts';
import { releaseHeld } from './xp.ts';
import { seed } from './seed.ts';
import { telegramRoutes } from './telegram.ts';
import { googleRoutes } from './google.ts';
import { wallets2Routes } from './wallets2.ts';

const app = Fastify({ logger: { level: 'warn' }, trustProxy: true, bodyLimit: 256 * 1024 });
await app.register(cors, { origin: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['content-type', 'authorization', 'x-device-id'] });
await app.register(rateLimit, { max: 240, timeWindow: '1 minute', allowList: (req: any) => req.url === '/health' });
await app.register(swagger, {
  openapi: {
    info: { title: 'CRYPTO ARENA API', version: '0.1.0', description: 'MVP: auth, XP, discover, price prediction (очки ' + CUR + ', без реальных денег), лиги, кампании (мост к MemberRewards), награды.' },
    servers: [{ url: process.env.PUBLIC_URL || 'https://api.arena.babayoga.pro' }],
    components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  },
});
await app.register(websocket, { options: { maxPayload: 4096 } });
app.addHook('onSend', async (_req: any, reply: any) => { reply.header('X-Robots-Tag', 'noindex, nofollow'); });
app.setErrorHandler((err: any, _req: any, reply: any) => {
  const code = err.statusCode && err.statusCode < 500 ? err.statusCode : 500;
  if (code === 500) log('[err]', err.message);
  reply.code(code).send({ error: code === 500 ? 'internal' : err.message });
});

// ---- WS: каналы prices и round ----
const clients = new Set<{ ws: any; ch: Set<string>; asset?: string; kind?: string }>();
const send = (c: any, m: any) => { try { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); } catch {} };
const emit = (m: any) => { for (const c of clients) if (c.ch.has(m.ch)) send(c, m); };
app.get('/ws', { websocket: true, schema: { tags: ['ws'], summary: 'WebSocket: {"op":"sub","ch":["prices","round"],"asset":"BTC","kind":"updown"}; сервер шлёт prices (1/с) и round (1/с + события locked/settled)' } }, (socket: any, req: any) => {
  if (clients.size > 500) { socket.close(); return; }
  const ws = socket.socket || socket;
  const c: any = { ws, ch: new Set(['prices', 'round']) };
  const sp = new URL(req.url, 'http://x').searchParams; if (sp.get('asset')) c.asset = sp.get('asset')!.toUpperCase(); if (sp.get('kind')) c.kind = sp.get('kind');
  clients.add(c);
  send(c, { ch: 'hello', assets: ASSETS, t: Date.now() }); send(c, { ch: 'prices', t: Date.now(), data: snapshot() });
  ws.on('message', (raw: any) => {
    try {
      const m = JSON.parse(String(raw));
      if (m.op === 'sub') { c.ch = new Set([].concat(m.ch || ['prices', 'round'])); c.asset = m.asset ? String(m.asset).toUpperCase() : undefined; c.kind = m.kind || undefined; }
      if (m.op === 'ping') send(c, { ch: 'pong', t: Date.now() });
    } catch {}
  });
  ws.on('close', () => clients.delete(c)); ws.on('error', () => clients.delete(c));
});
setInterval(() => {
  if (!clients.size) return;
  const snap = snapshot(); const t = Date.now();
  for (const c of clients) if (c.ch.has('prices')) send(c, { ch: 'prices', t, data: snap });
}, 1000);
let cacheRounds: any[] = [];
setInterval(async () => {
  if (!clients.size) return;
  try {
    cacheRounds = (await liveRounds({ limit: 400 })).map((r) => roundView(r));
    for (const c of clients) if (c.ch.has('round')) send(c, { ch: 'round', type: 'state', t: Date.now(), rounds: cacheRounds.filter((r) => (!c.asset || r.asset === c.asset) && (!c.kind || r.kind === c.kind)) });
  } catch {}
}, 1000);

// ---- базовые ----
const T = { schema: { tags: ['system'] } };
app.get('/health', { schema: { tags: ['system'], summary: 'Здоровье: БД, Redis, лаг фидов, расход внешних API' } }, async (_req: any, reply: any) => {
  let db = false, rd = false;
  try { await pool.query('select 1'); db = true; } catch {}
  try { rd = (await redis.ping()) === 'PONG'; } catch {}
  const ages = feedAges(); const feedsOk = Object.values(ages).filter((a) => a < 15000).length >= 1;
  const o = { ok: db && rd && feedsOk, db, redis: rd, feedAgesMs: ages, discoverLastRun: lastRun, api: await apiUsage().catch(() => ({})), clients: clients.size, ts: Date.now() };
  return reply.code(o.ok ? 200 : 503).send(o);
});
app.get('/openapi.json', { schema: { hide: true } }, async () => app.swagger());
app.get('/', { schema: { hide: true } }, async () => ({ name: 'CRYPTO ARENA API', version: '0.1.0', docs: '/openapi.json', health: '/health', ws: '/ws' }));
app.get('/prices', { schema: { tags: ['discover'], summary: 'Снимок живых цен (медиана Binance/Bybit/OKX) для ASSETS' } }, async () => ({ t: Date.now(), data: snapshot() }));
app.get('/stats', { schema: { tags: ['system'], summary: 'Публичные цифры для главной' } }, async () => {
  const r = await q1(`select (select count(*)::int from users) users, (select count(*)::int from predictions) predictions, (select count(*)::int from prediction_rounds where status in ('open','locked')) live_rounds,
    (select coalesce(sum(pool),0) from prediction_rounds where status in ('open','locked')) live_pool`);
  return r;
});
authRoutes(app); telegramRoutes(app); googleRoutes(app); wallets2Routes(app); discoverRoutes(app); predictRoutes(app); campaignRoutes(app); meRoutes(app);

await migrate();
await seed();
const { tournamentRoutes } = await import("./routes/tournaments.ts"); const { stakingRoutes } = await import("./routes/staking.ts"); const { memeRoutes } = await import("./routes/meme.ts");
await tournamentRoutes(app); await stakingRoutes(app); await memeRoutes(app);
{ const { advertiserRoutes, initAdvAdmin } = await import("./routes/advertiser.ts"); const { adminRoutes, seedAdvAdmin, scanFraud } = await import("./routes/admin.ts"); await initAdvAdmin(); advertiserRoutes(app); adminRoutes(app); await seedAdvAdmin().catch((e: any) => log("[seed-adv]", e?.message)); await scanFraud().catch(() => {}); setInterval(() => scanFraud().catch(() => {}), 15 * 60e3); }
{ const { exchangeRoutes } = await import("./routes/exchange.ts"); await exchangeRoutes(app); }
startMarket(); startDiscover(); startPredict(emit);
setInterval(() => releaseHeld().catch(() => {}), 60e3);
await app.listen({ port: Number(process.env.PORT || 3200), host: process.env.HOST || '127.0.0.1' });
log('[arena-api] listening', process.env.PORT || 3200);
process.on('unhandledRejection', (e: any) => log('[unhandled]', e?.message || e));
