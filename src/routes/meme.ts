// Meme Hunter: лента новых DEX-пулов (GeckoTerminal) + скоринг и оценка риска (логика Pulsar dex.mjs) + алерты.
import { q, q1, cached, log, sleep } from '../db.ts';

const NETS: Record<string, string> = { solana: 'Solana', eth: 'Ethereum', base: 'Base', bsc: 'BNB Chain', ton: 'TON' };
const CHAIN_ID: Record<string, number> = { eth: 1, bsc: 56, base: 8453 };
const DDL = `
create table if not exists meme_pools(
  id text primary key, net text not null, name text, sym text, addr text, pool text, price numeric, liq numeric, fdv numeric, mcap numeric,
  vol1h numeric, vol24 numeric, ch5 numeric, ch1h numeric, ch24 numeric, buys1h int, sells1h int, buyers1h int, sellers1h int,
  created timestamptz, risk int, level text, flags jsonb, score int, is_demo boolean not null default false,
  first_seen timestamptz not null default now(), updated timestamptz not null default now());
create index if not exists meme_pools_created on meme_pools(created desc);
create table if not exists meme_alerts(
  id bigserial primary key, key text unique not null, kind text not null, sev int not null default 1, pool_id text, net text, sym text, title text, body text, ts timestamptz not null default now());
create index if not exists meme_alerts_ts on meme_alerts(ts desc);
`;
const jget = async (u: string, ms = 20000) => { const r = await fetch(u, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'arena-api/0.1', accept: 'application/json' } }); if (!r.ok) throw new Error(`${r.status} ${u.slice(0, 60)}`); return r.json(); };

function riskOf(p: any) {
  let s = 0; const f: [string, string][] = [];
  const L = p.liq || 0, age = p.ageMin;
  if (L < 5000) { s += 32; f.push(['bad', 'liquidity below $5k: any trade moves the price']); }
  else if (L < 20000) { s += 20; f.push(['warn', 'liquidity below $20k']); }
  else if (L < 60000) { s += 8; f.push(['warn', 'modest liquidity (below $60k)']); }
  else f.push(['ok', 'liquidity $' + Math.round(L / 1000) + 'k']);
  if (age < 30) { s += 14; f.push(['warn', 'pool younger than 30 minutes']); } else if (age < 360) { s += 7; f.push(['warn', 'pool younger than 6 hours']); }
  if (p.fdv && L) { const r = p.fdv / L; if (r > 300) { s += 16; f.push(['bad', `FDV is ${Math.round(r)}x the liquidity: exit is nearly impossible`]); } else if (r > 60) { s += 8; f.push(['warn', `FDV is ${Math.round(r)}x the liquidity`]); } }
  const b = p.buys1h || 0, s1 = p.sells1h || 0;
  if (b >= 12 && s1 === 0) { s += 28; f.push(['bad', 'buys but zero sells: honeypot pattern']); }
  else if (b + s1 >= 20 && s1 < b * 0.15) { s += 14; f.push(['warn', 'sells are far fewer than buys']); }
  if ((p.buyers1h || 0) && p.buyers1h < 12 && b > 40) { s += 10; f.push(['warn', 'few unique buyers for this many trades: looks like wash trading']); }
  if (L && p.vol24 / L > 60) { s += 8; f.push(['warn', 'turnover is dozens of times the liquidity']); }
  if (p.ch1h > 400) { s += 8; f.push(['warn', 'price up more than 400% in one hour']); }
  if (p.ch1h > 5000) { s += 22; f.push(["bad", "abnormal price change (thousands of %): likely a data artifact or manipulation"]); }
  if (p.ch1h < -60) { s += 6; f.push(['warn', 'price down more than 60% in one hour']); }
  if (/(elon|trump|musk|inu|moon|safe|pump|1000x|baby)/i.test(p.name || '')) { s += 4; f.push(['warn', 'typical meme-label in the name']); }
  s = Math.max(0, Math.min(100, Math.round(s)));
  return { score: s, level: s >= 55 ? 'high' : s >= 28 ? 'mid' : 'low', flags: f };
}
// Meme score 0-100: ликвидность + моментум + активность покупателей + свежесть + перекос в покупки, минус риск.
function memeScore(p: any, risk: number) {
  const L = Math.max(p.liq || 0, 1);
  const liq = Math.max(0, Math.min(25, Math.log10(L / 4000) * 18));
  const mom = Math.max(0, Math.min(22, (p.ch1h || 0) / 6));
  const act = Math.min(20, (p.buyers1h || 0) / 4);
  const fresh = p.ageMin < 60 ? 15 : p.ageMin < 360 ? 11 : p.ageMin < 1440 ? 6 : 2;
  const tot = (p.buys1h || 0) + (p.sells1h || 0); const bp = tot ? (p.buys1h || 0) / tot : 0.5;
  const pressure = Math.max(0, (bp - 0.4) * 25);
  return Math.max(0, Math.min(100, Math.round(liq + mom + act + fresh + pressure - risk * 0.45)));
}
function mapPool(net: string, d: any, inc: any[]) {
  const a = d.attributes, tr = a.transactions?.h1 || {};
  const baseId = d.relationships?.base_token?.data?.id; const tok = inc.find((x) => x.id === baseId)?.attributes;
  const created = Date.parse(a.pool_created_at);
  const p: any = { id: d.id, net, name: a.name, addr: baseId ? String(baseId).replace(/^[^_]+_/, '') : '', pool: a.address, sym: String(tok?.symbol || a.name.split(' / ')[0]).slice(0, 20),
    price: +a.base_token_price_usd || 0, liq: +a.reserve_in_usd || 0, fdv: +a.fdv_usd || 0, mcap: +a.market_cap_usd || 0,
    vol1h: +(a.volume_usd?.h1 || 0), vol24: +(a.volume_usd?.h24 || 0), ch5: +(a.price_change_percentage?.m5 || 0), ch1h: +(a.price_change_percentage?.h1 || 0), ch24: +(a.price_change_percentage?.h24 || 0),
    buys1h: tr.buys || 0, sells1h: tr.sells || 0, buyers1h: tr.buyers || 0, sellers1h: tr.sellers || 0, created, ageMin: Math.max(0, (Date.now() - created) / 60000) };
  p.risk = riskOf(p); p.score = memeScore(p, p.risk.score); return p;
}
async function save(p: any, demo = false) {
  await q(`insert into meme_pools(id,net,name,sym,addr,pool,price,liq,fdv,mcap,vol1h,vol24,ch5,ch1h,ch24,buys1h,sells1h,buyers1h,sellers1h,created,risk,level,flags,score,is_demo,updated)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,now())
    on conflict (id) do update set price=excluded.price,liq=excluded.liq,fdv=excluded.fdv,mcap=excluded.mcap,vol1h=excluded.vol1h,vol24=excluded.vol24,ch5=excluded.ch5,ch1h=excluded.ch1h,ch24=excluded.ch24,
      buys1h=excluded.buys1h,sells1h=excluded.sells1h,buyers1h=excluded.buyers1h,sellers1h=excluded.sellers1h,risk=excluded.risk,level=excluded.level,flags=excluded.flags,score=excluded.score,created=excluded.created,updated=now()`,
    [p.id, p.net, p.name, p.sym, p.addr, p.pool, p.price, p.liq, p.fdv, p.mcap, p.vol1h, p.vol24, p.ch5, p.ch1h, p.ch24, p.buys1h, p.sells1h, p.buyers1h, p.sellers1h, new Date(p.created), p.risk.score, p.risk.level, JSON.stringify(p.risk.flags), p.score, demo]);
}
async function alert(key: string, kind: string, sev: number, p: any, title: string, body: string) {
  await q('insert into meme_alerts(key,kind,sev,pool_id,net,sym,title,body) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing', [key, kind, sev, p.id, p.net, p.sym, title, body]);
}
let lastRun = 0, lastErr = '';
async function collect() {
  const all: any[] = [];
  for (const n of Object.keys(NETS)) {
    try { const r: any = await jget(`https://api.geckoterminal.com/api/v2/networks/${n}/new_pools?page=1&include=base_token`); all.push(...r.data.map((d: any) => mapPool(n, d, r.included || []))); lastErr = ''; }
    catch (e: any) { lastErr = e.message; log('[meme]', n, e.message); }
    await sleep(2500);
  }
  if (!all.length) return;
  for (const p of all) await save(p).catch(() => {});
  lastRun = Date.now();
  for (const p of all.filter((x) => x.liq >= 25000 && x.ageMin < 120 && x.risk.score < 28).slice(0, 4))
    await alert('ok:' + p.id, 'fresh_clean', 1, p, `New pool ${p.name} (${NETS[p.net]}): risk ${p.risk.score}/100`, `Liquidity $${Math.round(p.liq / 1000)}k, age ${Math.round(p.ageMin)} min, score ${p.score}. No obvious red flags (not a guarantee).`);
  for (const p of all.filter((x) => x.risk.score >= 70 && x.vol1h > 15000 && x.ageMin < 120).slice(0, 3))
    await alert('bad:' + p.id, 'danger', 3, p, `Dangerous pool ${p.name} (${NETS[p.net]}): risk ${p.risk.score}/100`, p.risk.flags.filter((f: any) => f[0] === 'bad').map((f: any) => f[1]).join('; ') || 'several red flags');
  for (const p of all.filter((x) => x.ch1h > 100 && x.liq > 20000 && x.risk.score < 55).slice(0, 3))
    await alert(`surge:${p.id}:${new Date().toISOString().slice(0, 13)}`, 'surge', 2, p, `${p.sym} +${Math.round(p.ch1h)}% in 1h (${NETS[p.net]})`, `Liquidity $${Math.round(p.liq / 1000)}k, buyers ${p.buyers1h}, score ${p.score}.`);
  await q(`delete from meme_pools where updated<now()-interval '48 hours'`);
  await q(`delete from meme_alerts where ts<now()-interval '7 days'`);
  const real = await q1('select count(*)::int n from meme_pools where not is_demo');
  if (real.n >= 10) await q('delete from meme_pools where is_demo');
  log(`[meme] пулов: ${all.length}`);
}
const DEMO: [string, string, string, number, number, number, number, number, number][] = [
  // sym, name, net, liq, ageMin, ch1h, buys1h, sells1h, buyers1h
  ['PEPE2', 'Pepe 2.0 / SOL', 'solana', 82000, 42, 188, 210, 120, 96], ['GOOBER', 'Goober / SOL', 'solana', 134000, 95, 64, 330, 210, 151], ['WIFHAT', 'WifHat / SOL', 'solana', 26000, 18, 410, 90, 0, 22],
  ['BASEDOG', 'BaseDog / WETH', 'base', 61000, 150, 36, 140, 118, 74], ['TONCAT', 'TonCat / TON', 'ton', 47000, 75, 92, 160, 95, 80], ['MOONINU', 'MoonInu / BNB', 'bsc', 7800, 28, 55, 50, 4, 18],
  ['SIGMA', 'Sigma / SOL', 'solana', 215000, 300, 22, 410, 380, 205], ['KING', 'King / WETH', 'eth', 98000, 210, 12, 120, 130, 66], ['FROGGO', 'Froggo / SOL', 'solana', 38000, 55, 140, 190, 110, 84],
  ['DEGEN3', 'Degen3 / WETH', 'base', 112000, 22, 77, 260, 140, 120], ['CROWNX', 'CrownX / TON', 'ton', 33000, 110, 31, 85, 70, 41], ['RUGME', 'RugMe Safe Moon / BNB', 'bsc', 3100, 12, 920, 80, 0, 9],
];
async function seedDemo() {
  const real = await q1('select count(*)::int n from meme_pools where not is_demo');
  if (real.n >= 10) return;
  for (const d of DEMO) {
    const p: any = { id: `demo_${d[0]}`, net: d[2], name: d[1], sym: d[0], addr: '', pool: '', price: 0.0001 + Math.random() * 0.002, liq: d[3], fdv: d[3] * (d[0] === 'RUGME' ? 400 : 18), mcap: 0, vol1h: d[3] * 1.4, vol24: d[3] * 6,
      ch5: 2, ch1h: d[5], ch24: d[5] * 1.8, buys1h: d[6], sells1h: d[7], buyers1h: d[8], sellers1h: Math.round(d[8] * .6), created: Date.now() - d[4] * 60e3, ageMin: d[4] };
    p.risk = riskOf(p); p.score = memeScore(p, p.risk.score); await save(p, true);
  }
}
async function deepCheck(net: string, addr: string) {
  return cached(`meme:dc:${net}:${addr}`, 300, async () => {
    const out: any = { net, addr, checks: [], source: [] };
    if (CHAIN_ID[net] && /^0x[0-9a-fA-F]{40}$/.test(addr)) {
      try {
        const h: any = await jget(`https://api.honeypot.is/v2/IsHoneypot?address=${addr}&chainID=${CHAIN_ID[net]}`, 25000); out.source.push('honeypot.is');
        const hp = h.honeypotResult, sim = h.simulationResult || {};
        if (hp) out.checks.push([hp.isHoneypot ? 'bad' : 'ok', hp.isHoneypot ? 'contract flagged as honeypot: ' + (hp.honeypotReason || 'cannot sell') : 'sell simulation passes']);
        if (sim.buyTax != null) out.checks.push([sim.sellTax > 10 || sim.buyTax > 10 ? 'bad' : sim.sellTax > 3 ? 'warn' : 'ok', `buy tax ${(+sim.buyTax).toFixed(1)}%, sell tax ${(+sim.sellTax).toFixed(1)}%`]);
        if (h.contractCode) out.checks.push([h.contractCode.openSource ? 'ok' : 'warn', h.contractCode.openSource ? 'contract source is open' : 'contract source is closed']);
        if (h.token?.totalHolders != null) out.checks.push(['info', 'holders: ' + h.token.totalHolders]);
      } catch { out.checks.push(['info', 'honeypot.is did not respond']); }
    } else if (net === 'solana' && addr) {
      try {
        const r: any = await jget(`https://api.rugcheck.xyz/v1/tokens/${addr}/report/summary`, 25000); out.source.push('rugcheck.xyz');
        const sc = r.score_normalised ?? r.score; if (sc != null) out.checks.push([sc > 60 ? 'bad' : sc > 30 ? 'warn' : 'ok', `rugcheck score ${sc} (higher is riskier)`]);
        for (const x of (r.risks || []).slice(0, 8)) out.checks.push([x.level === 'danger' ? 'bad' : x.level === 'warn' ? 'warn' : 'info', `${x.name}${x.description ? ': ' + String(x.description).slice(0, 100) : ''}`]);
        if (!(r.risks || []).length) out.checks.push(['ok', 'rugcheck found no obvious risks']);
      } catch { out.checks.push(['info', 'rugcheck did not respond']); }
    } else out.checks.push(['info', 'no automatic contract check for this network, use the pool numbers only']);
    return out;
  });
}
const view = (r: any) => ({ id: r.id, net: r.net, netName: NETS[r.net] || r.net, name: r.name, symbol: r.sym, address: r.addr, pool: r.pool, price: Number(r.price), liquidity: Number(r.liq), fdv: Number(r.fdv), mcap: Number(r.mcap),
  vol1h: Number(r.vol1h), vol24h: Number(r.vol24), ch5m: Number(r.ch5), ch1h: Number(r.ch1h), ch24: Number(r.ch24), buys1h: r.buys1h, sells1h: r.sells1h, buyers1h: r.buyers1h,
  ageMin: Math.round((Date.now() - +new Date(r.created)) / 60000), createdAt: r.created, risk: r.risk, riskLevel: r.level, flags: r.flags, score: r.score, demo: r.is_demo, explorer: r.pool ? `https://www.geckoterminal.com/${r.net === 'eth' ? 'eth' : r.net}/pools/${r.pool}` : null });

export async function memeRoutes(app: any) {
  await q(DDL);
  const run = () => collect().then(() => seedDemo()).catch((e) => log('[meme]', e.message));
  setTimeout(run, 4000); setInterval(run, 4 * 60e3);
  seedDemo().catch(() => {});
  const S = (summary: string) => ({ schema: { tags: ['meme'], summary } });
  app.get('/discover/meme', S('Meme Hunter: новые пулы со скорингом. ?net=solana|eth|base|bsc|ton&sort=score|new|volume|safe&risk=low|mid|high&minLiq=&limit='), async (req: any) => {
    const { net, sort, risk } = req.query; const limit = Math.min(100, Math.max(1, +req.query.limit || 40)); const minLiq = Math.max(0, +req.query.minLiq || 0);
    const w = ['liq>=$1', 'liq<5e7', 'ch1h<20000', `created>now()-interval '72 hours'`]; const p: any[] = [minLiq];
    if (net && NETS[String(net)]) { p.push(String(net)); w.push(`net=$${p.length}`); }
    if (risk && ['low', 'mid', 'high'].includes(String(risk))) { p.push(String(risk)); w.push(`level=$${p.length}`); }
    const order = sort === 'new' ? 'created desc' : sort === 'volume' ? 'vol1h desc' : sort === 'safe' ? 'risk asc, liq desc' : 'score desc, liq desc';
    const rows = await q(`select * from meme_pools where ${w.join(' and ')} order by ${order} limit ${limit}`, p);
    const st = await q1(`select count(*)::int n, count(*) filter (where level='high')::int high, coalesce(max(score),0) top from meme_pools where created>now()-interval '72 hours'`);
    return { items: rows.map(view), nets: NETS, total: st.n, highRisk: st.high, topScore: st.top, updatedAt: lastRun || null, source: lastRun ? 'GeckoTerminal' : 'demo', note: 'Heuristic scoring, not financial advice. Internal tool, no real funds.' };
  });
  app.get('/discover/meme/alerts', S('Алерты Meme Hunter: чистые новые пулы, опасные пулы, всплески'), async (req: any) => {
    const items = await q(`select id,kind,sev,pool_id "poolId",net,sym,title,body,ts from meme_alerts order by ts desc limit $1`, [Math.min(50, +req.query.limit || 15)]);
    return { items };
  });
  app.get('/discover/meme/:id', S('Карточка пула: метрики, флаги риска, глубокая проверка контракта'), async (req: any, reply: any) => {
    const r = await q1('select * from meme_pools where id=$1', [String(req.params.id)]);
    if (!r) return reply.code(404).send({ error: 'not_found' });
    const check = r.is_demo ? { checks: [['info', 'demo pool: no contract to check']], source: [] } : await deepCheck(r.net, r.addr).catch(() => ({ checks: [['info', 'check unavailable']], source: [] }));
    return { ...view(r), check };
  });
}
