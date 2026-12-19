import { q, q1, redis, cached, log, sleep } from './db.ts';
import { authHook } from './auth.ts';
import { ASSETS, price as livePrice, change24 } from './market.ts';

const STABLE = new Set(['USDT', 'USDC', 'DAI', 'FDUSD', 'TUSD', 'USDE', 'USDS', 'PYUSD', 'USD1', 'BUSD', 'USDD', 'FRAX', 'LUSD', 'GUSD', 'USDP', 'XAUT', 'PAXG', 'USDG', 'RLUSD', 'BFUSD', 'USDT0']);
const jget = async (u: string, headers: any = {}) => { const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': 'arena-api/0.1', ...headers } }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const month = () => new Date().toISOString().slice(0, 7);
const bump = (name: string) => redis.incr(`calls:${name}:${month()}`).catch(() => {});
export const lastRun: Record<string, number> = {};

async function upsert(rows: any[]) {
  for (let i = 0; i < rows.length; i += 300) {
    await q(`insert into tokens(symbol,name,chain,address,ext_id,logo,tags,rank,price,mcap,vol24h,ch1h,ch24,ch7d,liq_usd,listed_at,source,updated_at)
      select x.symbol,x.name,coalesce(x.chain,''),coalesce(x.address,''),x.ext_id,x.logo,coalesce(x.tags,'{}'),x.rank,x.price,x.mcap,x.vol24h,x.ch1h,x.ch24,x.ch7d,x.liq_usd,x.listed_at,x.source,now()
      from jsonb_to_recordset($1::jsonb) as x(symbol text,name text,chain text,address text,ext_id text,logo text,tags text[],rank int,price numeric,mcap numeric,vol24h numeric,ch1h numeric,ch24 numeric,ch7d numeric,liq_usd numeric,listed_at timestamptz,source text)
      on conflict (ext_id) do update set symbol=excluded.symbol,name=excluded.name,logo=coalesce(excluded.logo,tokens.logo),tags=excluded.tags,rank=excluded.rank,price=excluded.price,mcap=excluded.mcap,
        vol24h=excluded.vol24h,ch1h=excluded.ch1h,ch24=excluded.ch24,ch7d=excluded.ch7d,liq_usd=excluded.liq_usd,listed_at=coalesce(excluded.listed_at,tokens.listed_at),updated_at=now()`, [JSON.stringify(rows)]);
  }
}

// 1. каталог: CoinPaprika (бесплатно, без ключа) + свежие цены Binance. CoinGecko demo-ключ исчерпан по месячному лимиту (10 000), используем только как опциональный источник трендов.
async function collectCatalog() {
  const list: any[] = await jget('https://api.coinpaprika.com/v1/tickers?quotes=USD'); await bump('coinpaprika');
  let bn: Map<string, any> = new Map();
  try { await bump('binance'); for (const x of await jget('https://api.binance.com/api/v3/ticker/24hr')) if (x.symbol.endsWith('USDT')) bn.set(x.symbol.slice(0, -4), x); } catch {}
  const seen = new Set<string>(); const rows: any[] = [];
  const now = Date.now();
  for (const t of list) {
    if (!t.rank || t.rank > 600) continue;
    const u = t.quotes?.USD; if (!u?.price) continue;
    const sym = String(t.symbol).toUpperCase();
    let p = u.price, ch24 = u.percent_change_24h, vol = u.volume_24h;
    if (!seen.has(sym) && bn.has(sym) && t.rank <= 400) { const b = bn.get(sym); p = +b.lastPrice; ch24 = +b.priceChangePercent; vol = +b.quoteVolume; }
    seen.add(sym);
    const first = t.first_data_at ? Date.parse(t.first_data_at) : null;
    const tags: string[] = []; if (STABLE.has(sym)) tags.push('stable'); if (first && now - first < 120 * 86400e3) tags.push('new'); if (t.type === 'token') tags.push('token');
    rows.push({ symbol: sym, name: t.name, ext_id: t.id, logo: `https://static.coinpaprika.com/coin/${t.id}/logo.png`, tags, rank: t.rank, price: p, mcap: u.market_cap || null, vol24h: vol,
      ch1h: u.percent_change_1h, ch24, ch7d: u.percent_change_7d, listed_at: first ? new Date(first).toISOString() : null, source: 'paprika' });
  }
  await upsert(rows);
  // тренд = всплеск объёма среди крупных (ранг ≤300, оборот > 5M$, без стейблов)
  const trend = list.filter((t) => t.rank && t.rank <= 300 && !STABLE.has(String(t.symbol).toUpperCase()) && t.quotes?.USD?.volume_24h > 5e6 && t.quotes.USD.volume_24h_change_24h != null)
    .sort((a, b) => b.quotes.USD.volume_24h_change_24h - a.quotes.USD.volume_24h_change_24h).slice(0, 30).map((t) => t.id);
  await q('update tokens set trending_rank=null where trending_rank is not null');
  if (trend.length) await q(`update tokens t set trending_rank=x.n from (select id,ord::int n from unnest($1::text[]) with ordinality as a(id,ord)) x where t.ext_id=x.id`, [trend]);
  // история цен топ-50 (для графиков), хранится 7 дней
  await q(`insert into token_prices(token_id,ts,price,mcap,vol24h) select id,date_trunc('minute',now()),price,mcap,vol24h from tokens where source='paprika' and rank<=50 on conflict do nothing`);
  await q(`delete from token_prices where ts<now()-interval '7 days'`);
  lastRun.catalog = Date.now();
  log(`[discover] каталог обновлён: ${rows.length} токенов`);
}

// 2. спарклайны (7д, 4h-свечи Binance) для топ-80 с парой
async function collectSpark() {
  const rows = await q(`select id,symbol from tokens where source='paprika' and rank<=120 and not ('stable'=any(tags)) order by rank limit 80`);
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < rows.length) {
      const t = rows[i++];
      try { const k: any[] = await jget(`https://api.binance.com/api/v3/klines?symbol=${t.symbol}USDT&interval=4h&limit=42`); await bump('binance');
        await q('update tokens set spark=$2 where id=$1', [t.id, JSON.stringify(k.map((x) => +(+x[4]).toPrecision(8)))]); } catch {}
      await sleep(150);
    }
  }));
  lastRun.spark = Date.now();
}

// 3. новые пулы: DexScreener (без ключа)
async function collectDexNew() {
  const prof: any[] = await jget('https://api.dexscreener.com/token-profiles/latest/v1'); await bump('dexscreener');
  const by: Record<string, string[]> = {};
  for (const p of prof) { if (!p.chainId || !p.tokenAddress) continue; (by[p.chainId] ||= []).push(p.tokenAddress); }
  const rows: any[] = [];
  for (const [chain, addrs] of Object.entries(by)) {
    const uniq = [...new Set(addrs)].slice(0, 30);
    try {
      const pairs: any[] = await jget(`https://api.dexscreener.com/tokens/v1/${chain}/${uniq.join(',')}`); await bump('dexscreener');
      const best = new Map<string, any>();
      for (const p of pairs) { const a = p.baseToken?.address; if (!a || !p.priceUsd) continue; const cur = best.get(a); if (!cur || (p.liquidity?.usd || 0) > (cur.liquidity?.usd || 0)) best.set(a, p); }
      for (const [a, p] of best) {
        const created = p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString() : null;
        rows.push({ symbol: String(p.baseToken.symbol || '?').slice(0, 20).toUpperCase(), name: String(p.baseToken.name || '').slice(0, 60), chain, address: a, ext_id: `${chain}:${a}`, logo: p.info?.imageUrl || null,
          tags: ['new', 'dex'], rank: null, price: +p.priceUsd, mcap: p.marketCap || p.fdv || null, vol24h: p.volume?.h24 || 0, ch1h: p.priceChange?.h1 ?? null, ch24: p.priceChange?.h24 ?? null, ch7d: null,
          liq_usd: p.liquidity?.usd || 0, listed_at: created, source: 'dex' });
      }
    } catch (e: any) { log('[discover] dex', chain, e.message); }
    await sleep(400);
  }
  if (rows.length) await upsert(rows);
  await q(`delete from tokens where source='dex' and updated_at<now()-interval '3 days'`);
  lastRun.dex = Date.now();
  log(`[discover] DexScreener: ${rows.length} новых токенов`);
}

// 4. опционально CoinGecko trending (если ключ жив); при исчерпании лимита молча пропускаем
async function collectCgTrending() {
  const key = process.env.COINGECKO_DEMO_KEY; if (!key) return;
  if (await redis.get('cg:exhausted')) return;
  try {
    await bump('coingecko');
    const r = await fetch('https://api.coingecko.com/api/v3/search/trending', { headers: { 'x-cg-demo-api-key': key }, signal: AbortSignal.timeout(15000) });
    const j: any = await r.json();
    if (j?.status?.error_code === 10006 || r.status === 429) { await redis.set('cg:exhausted', '1', 'EX', 6 * 3600); log('[discover] CoinGecko: лимит ключа исчерпан'); return; }
    const syms = (j.coins || []).map((c: any) => String(c.item.symbol).toUpperCase());
    if (syms.length) { await q('update tokens set trending_rank=null where trending_rank is not null'); await q(`update tokens t set trending_rank=x.n from (select s,ord::int n from unnest($1::text[]) with ordinality as a(s,ord)) x where t.symbol=x.s and t.source='paprika'`, [syms]); }
  } catch (e: any) { log('[discover] cg', e.message); }
}

export function startDiscover() {
  const safe = (f: () => Promise<any>, name: string) => f().catch((e) => log(`[discover] ${name}:`, e.message));
  setTimeout(async () => { await safe(collectCatalog, 'catalog'); await safe(collectSpark, 'spark'); await safe(collectDexNew, 'dex'); }, 3000);
  setInterval(() => safe(collectCatalog, 'catalog'), 10 * 60e3);
  setInterval(() => safe(collectSpark, 'spark'), 30 * 60e3);
  setInterval(() => safe(collectDexNew, 'dex'), 5 * 60e3);
  setInterval(() => safe(collectCgTrending, 'cg'), 60 * 60e3);
}
export async function apiUsage() {
  const out: any = {};
  for (const n of ['coingecko', 'coinpaprika', 'binance', 'dexscreener']) out[n] = Number(await redis.get(`calls:${n}:${month()}`).catch(() => 0)) || 0;
  out.coingeckoExhausted = !!(await redis.get('cg:exhausted').catch(() => null));
  return out;
}

const risk = (liq: number | null, tags: string[]) => (tags?.includes('dex') ? ((liq || 0) < 10000 ? 'high' : (liq || 0) < 100000 ? 'medium' : 'low') : 'low');
export function tokenView(t: any, full = false) {
  const live = t.source === 'paprika' && ASSETS.includes(t.symbol) ? livePrice(t.symbol) : null;
  const o: any = { id: t.id, symbol: t.symbol, name: t.name, logo: t.logo, price: live ?? t.price, ch1h: t.ch1h, ch24: live ? (change24(t.symbol) ?? t.ch24) : t.ch24, ch7d: t.ch7d, mcap: t.mcap, vol24h: t.vol24h,
    rank: t.rank, spark: t.spark ? (t.spark as number[]).slice(-42) : [], chain: t.chain || null, address: t.address || null, liquidity: t.liq_usd, risk: risk(t.liq_usd, t.tags), tags: t.tags, listedAt: t.listed_at, trendingRank: t.trending_rank, source: t.source, updatedAt: t.updated_at };
  if (full) o.live = !!live;
  return o;
}

export function discoverRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['discover'], summary } });
  app.get('/discover/tokens', S('Списки токенов: list=trending|new|gainers|losers|top'), async (req: any) => {
    const list = String(req.query.list || 'trending'); const limit = Math.min(100, Math.max(1, +req.query.limit || 30)); const offset = Math.max(0, +req.query.offset || 0);
    const search = String(req.query.q || '').trim().slice(0, 40);
    return cached(`disc:${list}:${limit}:${offset}:${search}`, 15, async () => {
      let where = 'true', order = 'rank nulls last';
      if (list === 'trending') { where = 'trending_rank is not null'; order = 'trending_rank'; }
      else if (list === 'new') { where = `'new'=any(tags) and listed_at is not null`; order = 'listed_at desc'; }
      else if (list === 'gainers') { where = `not 'stable'=any(tags) and coalesce(vol24h,0)>1000000 and ch24 is not null and source='paprika'`; order = 'ch24 desc'; }
      else if (list === 'losers') { where = `not 'stable'=any(tags) and coalesce(vol24h,0)>1000000 and ch24 is not null and source='paprika'`; order = 'ch24 asc'; }
      const sw = search ? ` and (lower(symbol) like $1 or lower(name) like $1)` : '';
      const sp = search ? ['%' + search.toLowerCase() + '%'] : [];
      const rows = await q(`select * from tokens where ${where}${sw} order by ${order} limit ${limit} offset ${offset}`, sp);
      const total = await q1(`select count(*)::int n from tokens where ${where}${sw}`, sp);
      return { list, items: rows.map((r) => tokenView(r)), total: total?.n ?? rows.length, limit, offset, updatedAt: lastRun.catalog || null };
    }).then((r: any) => ({ ...r, items: r.items.map((i: any) => (i.source === 'paprika' && ASSETS.includes(i.symbol) ? { ...i, price: livePrice(i.symbol) ?? i.price } : i)) }));
  });
  app.get('/discover/token/:id', S('Карточка токена: цена, спарклайн, mcap, vol24h, график 7д'), async (req: any, reply: any) => {
    const id = String(req.params.id);
    const t = /^\d+$/.test(id) ? await q1('select * from tokens where id=$1', [id]) : await q1('select * from tokens where ext_id=$1 or upper(symbol)=upper($1) order by rank nulls last limit 1', [id]);
    if (!t) return reply.code(404).send({ error: 'not_found' });
    const v: any = tokenView(t, true);
    let chart: any = null;
    if (t.source === 'paprika' && t.rank && t.rank <= 400) {
      chart = await cached(`chart:${t.symbol}`, 300, async () => {
        try { const k: any[] = await jget(`https://api.binance.com/api/v3/klines?symbol=${t.symbol}USDT&interval=1h&limit=168`); await bump('binance'); return k.map((x) => [x[0], +x[4]]); } catch { return null; }
      });
    }
    v.chart = chart; v.pools = await q('select dex,pair_address "pairAddress",liq_usd "liqUsd",age_h "ageH",risk_score "riskScore" from pools where token_id=$1', [t.id]);
    const me = req.uid ? await q1('select 1 x from watchlists where user_id=$1 and token_id=$2', [req.uid, t.id]) : null; v.watching = !!me;
    return v;
  });
  app.get('/watchlist', { preHandler: authHook, ...S('Мой watchlist') }, async (req: any) => ({ items: (await q('select t.* from watchlists w join tokens t on t.id=w.token_id where w.user_id=$1 order by w.created_at desc', [req.uid])).map((r) => tokenView(r)) }));
  app.post('/watchlist/:id', { preHandler: authHook, ...S('Добавить токен в watchlist') }, async (req: any, reply: any) => {
    const t = await q1('select id from tokens where id=$1', [req.params.id]); if (!t) return reply.code(404).send({ error: 'not_found' });
    await q('insert into watchlists(user_id,token_id) values($1,$2) on conflict do nothing', [req.uid, t.id]); return { ok: true };
  });
  app.delete('/watchlist/:id', { preHandler: authHook, ...S('Убрать из watchlist') }, async (req: any) => { await q('delete from watchlists where user_id=$1 and token_id=$2', [req.uid, req.params.id]); return { ok: true }; });
}
