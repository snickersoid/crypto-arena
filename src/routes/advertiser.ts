// Кабинет рекламодателя: кампании (мастер), аналитика (воронка/когорты). Отдельный модуль, подключается одной строкой в index.ts.
import { q, q1, tx } from '../db.ts';
import { authHook, verifyJwt } from '../auth.ts';

export const FEE_PCT = 8;
const TYPES = new Set(['quest', 'trade', 'predict', 'tournament']);
export const QUEST_KINDS: Record<string, { title: string; auto: boolean }> = {
  follow_x: { title: 'Follow on X', auto: false }, join_tg: { title: 'Join Telegram', auto: false }, visit_link: { title: 'Open a link / complete a step', auto: false },
  custom_proof: { title: 'Custom task (with proof)', auto: false }, connect_wallet: { title: 'Connect wallet', auto: true },
  first_prediction: { title: 'Make a prediction', auto: true }, refer_friend: { title: 'Invite a friend', auto: true }, daily_checkin: { title: 'Daily check-in', auto: true },
};
export const advHook = async (req: any, reply: any) => {
  await authHook(req, reply);
  if (!reply.sent && !['advertiser', 'admin', 'superadmin'].includes(req.role)) return reply.code(403).send({ error: 'forbidden' });
};
const isAdmin = (req: any) => req.role === 'admin' || req.role === 'superadmin';

export async function initAdvAdmin() {
  await q(`alter table campaigns add column if not exists mod_status text not null default 'approved'`);
  await q(`alter table campaigns add column if not exists mod_note text`);
  await q(`alter table campaigns add column if not exists mod_at timestamptz`);
  await q(`alter table campaigns add column if not exists region text`);
  await q(`alter table campaigns add column if not exists min_xp int not null default 0`);
  await q(`create table if not exists campaign_views(id bigserial primary key, campaign_id bigint not null references campaigns(id) on delete cascade, viewer text not null, ts timestamptz not null default now())`);
  await q(`create index if not exists campaign_views_c on campaign_views(campaign_id, ts)`);
  await q(`alter table quest_submissions add column if not exists decided_by text`);
  await q(`alter table quest_submissions add column if not exists decided_at timestamptz`);
  await q(`alter table quest_submissions add column if not exists decision_note text`);
  await q(`alter table fraud_flags add column if not exists resolved boolean not null default false`);
  await q(`alter table fraud_flags add column if not exists resolved_by text`);
  await q(`alter table fraud_flags add column if not exists resolved_at timestamptz`);
  await q(`alter table fraud_flags add column if not exists cluster text`);
  await q(`create table if not exists user_strikes(user_id bigint primary key references users(id), strikes int not null default 0, payouts_held boolean not null default false, note text, updated_at timestamptz not null default now())`);
}

const rangeDays = (v: any) => Math.min(90, Math.max(1, Number(v) || 14));

async function scopeIds(req: any, campaign?: string): Promise<number[]> {
  const own = isAdmin(req) && req.query?.all === '1' ? await q('select id from campaigns where mr_campaign_id is null') : await q('select id from campaigns where advertiser_id=$1', [req.uid]);
  const ids = own.map((r: any) => Number(r.id));
  if (campaign && campaign !== 'all') { const n = Number(String(campaign).replace(/^a-/, '')); return ids.includes(n) ? [n] : []; }
  return ids;
}

async function campaignStats(ids: number[]) {
  if (!ids.length) return new Map<number, any>();
  const rows = await q(`select c.id,
    (select count(distinct viewer)::int from campaign_views v where v.campaign_id=c.id) views,
    (select count(distinct s.user_id)::int from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=c.id) joined,
    (select count(*)::int from (select s.user_id from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=c.id and s.status='approved' group by s.user_id
        having count(*)=(select count(*) from quests z2 where z2.campaign_id=c.id)) t) completed,
    (select coalesce(sum(amount),0) from reward_ledger l where l.campaign_id=c.id and l.status<>'void' and l.kind in ('quest','campaign')) spent
    from campaigns c where c.id=any($1)`, [ids]);
  return new Map(rows.map((r: any) => [Number(r.id), r]));
}
const view = (c: any, st: any) => ({
  id: `a-${c.id}`, numId: Number(c.id), type: c.type, title: c.title, description: c.description, status: c.status, modStatus: c.mod_status, modNote: c.mod_note,
  rewardPool: Number(c.reward_pool), feePct: FEE_PCT, token: c.reward_token, startsAt: c.starts_at, endsAt: c.ends_at, region: c.region, minXp: c.min_xp, escrow: c.escrow_ref || null,
  views: st?.views || 0, participants: st?.joined || 0, completed: st?.completed || 0, spent: Number(st?.spent || 0), questsCount: Number(c.quests_count ?? 0), createdAt: c.created_at,
  advertiser: c.advertiser_handle || null,
});

export function advertiserRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['advertiser'], summary }, preHandler: advHook });

  // учёт просмотров страницы кампании (без правки campaigns.ts)
  app.addHook('onResponse', async (req: any, reply: any) => {
    try {
      if (req.method !== 'GET' || reply.statusCode !== 200 || req.routeOptions?.url !== '/campaign/:id') return;
      const id = String(req.params.id); if (!id.startsWith('a-')) return;
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); const d = m && verifyJwt(m[1]);
      const viewer = d ? `u${d.sub}` : `ip${req.ip}`;
      await q(`insert into campaign_views(campaign_id,viewer) select $1,$2 where exists (select 1 from campaigns where id=$1) and not exists (select 1 from campaign_views where campaign_id=$1 and viewer=$2 and ts>now()-interval '1 hour')`, [Number(id.slice(2)), viewer]);
    } catch {}
  });

  app.get('/advertiser/meta', S('Типы кампаний, виды заданий, комиссия, баланс'), async (req: any) => {
    const u = await q1('select balance_crown from users where id=$1', [req.uid]);
    return { feePct: FEE_PCT, types: [...TYPES], questKinds: Object.entries(QUEST_KINDS).map(([k, v]) => ({ kind: k, title: v.title, auto: v.auto })), balanceCrown: Number(u.balance_crown), minPool: 100, maxPool: 1000000 };
  });

  app.post('/advertiser/campaigns', S('Создать кампанию: {type,title,description,rewardPool,startsAt,endsAt,region,minXp,maxParticipants,quests:[{kind,title,xp,rewardCrown,url}],draft}'), async (req: any, reply: any) => {
    const b = req.body || {}; const draft = !!b.draft;
    const type = String(b.type || 'quest'); const title = String(b.title || '').trim(); const description = String(b.description || '').trim().slice(0, 1000);
    if (!TYPES.has(type)) return reply.code(400).send({ error: 'bad_type' });
    if (title.length < 3 || title.length > 120) return reply.code(400).send({ error: 'bad_title' });
    const pool = Math.round(Number(b.rewardPool) * 100) / 100;
    if (!(pool >= 100 && pool <= 1000000)) return reply.code(400).send({ error: 'bad_pool_100_1000000' });
    const startsAt = b.startsAt ? new Date(b.startsAt) : new Date(); const endsAt = b.endsAt ? new Date(b.endsAt) : null;
    if (isNaN(+startsAt) || (endsAt && (isNaN(+endsAt) || +endsAt <= +startsAt))) return reply.code(400).send({ error: 'bad_dates' });
    if (endsAt && +endsAt < Date.now() && !draft) return reply.code(400).send({ error: 'ends_in_past' });
    const qs = Array.isArray(b.quests) ? b.quests.slice(0, 8) : [];
    if (!qs.length) return reply.code(400).send({ error: 'quests_required' });
    for (const z of qs) if (!QUEST_KINDS[String(z.kind)]) return reply.code(400).send({ error: 'bad_quest_kind' });
    const fee = Math.round(pool * FEE_PCT) / 100;
    const maxP = Math.max(1, Math.min(1000000, Number(b.maxParticipants) || 100));
    return tx(async (c) => {
      if (!draft) {
        const u = (await c.query('select balance_crown from users where id=$1 for update', [req.uid])).rows[0];
        if (Number(u.balance_crown) < pool + fee) return reply.code(402).send({ error: 'insufficient_balance', need: pool + fee, have: Number(u.balance_crown) });
        await c.query('update users set balance_crown=balance_crown-$2 where id=$1', [req.uid, pool + fee]);
      }
      const perQuest = Math.floor(pool / maxP / qs.length * 100) / 100;
      const c1 = (await c.query(`insert into campaigns(advertiser_id,type,title,description,rules_json,reward_pool,reward_token,starts_at,ends_at,status,mod_status,region,min_xp) values($1,$2,$3,$4,$5,$6,'CROWN',$7,$8,$9,$10,$11,$12) returning *`,
        [req.uid, type, title, description, JSON.stringify({ fee, maxParticipants: maxP }), pool, startsAt, endsAt, draft ? 'draft' : 'pending', draft ? 'draft' : 'pending', String(b.region || 'Global').slice(0, 40), Math.max(0, Number(b.minXp) || 0)])).rows[0];
      for (const z of qs) {
        const k = String(z.kind);
        await c.query('insert into quests(campaign_id,kind,title,params_json,xp_reward,reward_crown) values($1,$2,$3,$4,$5,$6)',
          [c1.id, k, String(z.title || QUEST_KINDS[k].title).slice(0, 120), JSON.stringify(z.url ? { url: String(z.url).slice(0, 300) } : {}), Math.max(0, Math.min(1000, Number(z.xp) || 20)), z.rewardCrown !== undefined && z.rewardCrown !== '' ? Math.max(0, Number(z.rewardCrown) || 0) : perQuest]);
      }
      if (!draft) { await c.query('update campaigns set escrow_ref=$2 where id=$1', [c1.id, `esc-${c1.id}`]); await c.query(`insert into audit_log(actor,action,data) values($1,'escrow_lock',$2)`, [`u${req.uid}`, JSON.stringify({ campaignId: c1.id, pool, fee })]); }
      return { ok: true, id: `a-${c1.id}`, status: c1.status, escrowLocked: draft ? 0 : pool + fee, note: draft ? 'draft saved' : 'sent for moderation, pool locked in escrow' };
    });
  });

  app.get('/advertiser/campaigns', S('Мои кампании (?status=active|pending|draft|paused|ended|rejected; ?all=1 для админа)'), async (req: any) => {
    const all = isAdmin(req) && req.query.all === '1'; const st = req.query.status;
    const params: any[] = []; let w = 'c.mr_campaign_id is null';
    if (all) w += ' and c.advertiser_id is not null'; else { params.push(req.uid); w += ` and c.advertiser_id=$${params.length}`; }
    if (st) { params.push(String(st)); w += ` and c.status=$${params.length}`; }
    const rows = await q(`select c.*, u.handle advertiser_handle, (select count(*) from quests z where z.campaign_id=c.id) quests_count from campaigns c left join users u on u.id=c.advertiser_id where ${w} order by c.id desc`, params);
    const stats = await campaignStats(rows.map((r: any) => Number(r.id)));
    const items = rows.map((r: any) => view(r, stats.get(Number(r.id))));
    const part = items.reduce((s: number, i: any) => s + i.participants, 0);
    const totals = { active: items.filter((i: any) => i.status === 'active').length, participants: part,
      poolLeft: items.filter((i: any) => ['active', 'pending', 'paused'].includes(i.status)).reduce((s: number, i: any) => s + Math.max(0, i.rewardPool - i.spent), 0),
      avgCompletion: part ? Math.round(items.reduce((s: number, i: any) => s + i.completed, 0) / part * 1000) / 10 : 0 };
    return { items, totals };
  });

  app.get('/advertiser/campaign/:id', S('Кампания: поля, задания, воронка'), async (req: any, reply: any) => {
    const n = Number(String(req.params.id).replace(/^a-/, ''));
    const c = await q1(`select c.*, u.handle advertiser_handle from campaigns c left join users u on u.id=c.advertiser_id where c.id=$1 and c.mr_campaign_id is null`, [n]);
    if (!c || (c.advertiser_id !== req.uid && !isAdmin(req))) return reply.code(404).send({ error: 'not_found' });
    const qs = await q(`select z.id,z.kind,z.title,z.xp_reward "xpReward",z.reward_crown "rewardCrown",z.params_json params,
      (select count(*)::int from quest_submissions s where s.quest_id=z.id and s.status='approved') approved, (select count(*)::int from quest_submissions s where s.quest_id=z.id and s.status='pending') pending,
      (select count(*)::int from quest_submissions s where s.quest_id=z.id and s.status='rejected') rejected from quests z where z.campaign_id=$1 order by z.id`, [n]);
    const st = (await campaignStats([n])).get(n);
    return { ...view({ ...c, quests_count: qs.length }, st), quests: qs, rules: c.rules_json };
  });

  app.patch('/advertiser/campaign/:id', S('Действие {action: submit|pause|resume|end|delete_draft}'), async (req: any, reply: any) => {
    const n = Number(String(req.params.id).replace(/^a-/, '')); const act = String(req.body?.action || '');
    return tx(async (c) => {
      const cm = (await c.query('select * from campaigns where id=$1 and mr_campaign_id is null for update', [n])).rows[0];
      if (!cm || (cm.advertiser_id !== req.uid && !isAdmin(req))) return reply.code(404).send({ error: 'not_found' });
      const fee = Math.round(Number(cm.reward_pool) * FEE_PCT) / 100;
      if (act === 'submit' && cm.status === 'draft') {
        const u = (await c.query('select balance_crown from users where id=$1 for update', [cm.advertiser_id])).rows[0];
        if (Number(u.balance_crown) < Number(cm.reward_pool) + fee) return reply.code(402).send({ error: 'insufficient_balance' });
        await c.query('update users set balance_crown=balance_crown-$2 where id=$1', [cm.advertiser_id, Number(cm.reward_pool) + fee]);
        await c.query(`update campaigns set status='pending', mod_status='pending', escrow_ref=$2 where id=$1`, [n, `esc-${n}`]);
        return { ok: true, status: 'pending' };
      }
      if (act === 'edit' && ['draft', 'pending', 'active', 'paused'].includes(cm.status)) {
        const f = req.body?.fields || {}; const t = f.title !== undefined ? String(f.title).trim() : cm.title; const d = f.description !== undefined ? String(f.description).trim().slice(0, 1000) : cm.description;
        const e = f.endsAt ? new Date(f.endsAt) : cm.ends_at;
        if (t.length < 3 || t.length > 120) return reply.code(400).send({ error: 'bad_title' });
        if (e && (isNaN(+e) || +e <= Date.now())) return reply.code(400).send({ error: 'bad_dates' });
        await c.query('update campaigns set title=$2, description=$3, ends_at=$4 where id=$1', [n, t, d, e]);
        return { ok: true, status: cm.status };
      }
      if (act === 'pause' && cm.status === 'active') { await c.query(`update campaigns set status='paused' where id=$1`, [n]); return { ok: true, status: 'paused' }; }
      if (act === 'resume' && cm.status === 'paused') { await c.query(`update campaigns set status='active' where id=$1`, [n]); return { ok: true, status: 'active' }; }
      if (act === 'end' && ['active', 'paused'].includes(cm.status)) {
        const spent = Number((await c.query(`select coalesce(sum(amount),0) s from reward_ledger where campaign_id=$1 and status<>'void' and kind in ('quest','campaign')`, [n])).rows[0].s);
        const refund = Math.max(0, Number(cm.reward_pool) - spent);
        if (cm.escrow_ref && refund > 0) { await c.query('update users set balance_crown=balance_crown+$2 where id=$1', [cm.advertiser_id, refund]); await c.query(`insert into audit_log(actor,action,data) values($1,'escrow_refund',$2)`, [`u${req.uid}`, JSON.stringify({ campaignId: n, refund })]); }
        await c.query(`update campaigns set status='ended', ends_at=least(coalesce(ends_at,now()),now()) where id=$1`, [n]);
        return { ok: true, status: 'ended', refund };
      }
      if (act === 'delete_draft' && cm.status === 'draft') { await c.query('delete from quests where campaign_id=$1', [n]); await c.query('delete from campaigns where id=$1', [n]); return { ok: true, deleted: true }; }
      return reply.code(409).send({ error: 'bad_transition', status: cm.status });
    });
  });

  app.get('/advertiser/analytics', S('Аналитика: ?campaign=a-<id>|all&days=14 — воронка, по дням, когорты, регионы, задания'), async (req: any) => {
    const days = rangeDays(req.query.days); const ids = await scopeIds(req, req.query.campaign);
    const empty = { days, campaigns: [], kpi: { views: 0, impressions: 0, participants: 0, completed: 0, completionRate: 0, spent: 0, pool: 0 }, funnel: [], daily: [], cohorts: [], regions: [], quests: [] };
    if (!ids.length) return empty;
    const list = await q(`select id,title,status,reward_pool from campaigns where id=any($1) order by id desc`, [ids]);
    const since = new Date(Date.now() - days * 86400e3);
    const f = await q1(`with sub as (select s.user_id, s.status, z.campaign_id from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=any($1) and s.created_at>=$2),
      qc as (select campaign_id, count(*) n from quests where campaign_id=any($1) group by 1),
      done as (select sub.user_id, sub.campaign_id from sub join qc using(campaign_id) where sub.status='approved' group by sub.user_id, sub.campaign_id, qc.n having count(*)=qc.n)
      select (select count(distinct viewer)::int from campaign_views where campaign_id=any($1) and ts>=$2) views,
             (select count(*)::int from campaign_views where campaign_id=any($1) and ts>=$2) impressions,
             (select count(distinct user_id)::int from sub) joined,
             (select count(distinct user_id)::int from sub where status='approved') started,
             (select count(distinct user_id)::int from done) completed`, [ids, since]);
    const spent = Number((await q1(`select coalesce(sum(amount),0) s from reward_ledger where campaign_id=any($1) and status<>'void' and kind in ('quest','campaign') and created_at>=$2`, [ids, since])).s);
    const pool = list.reduce((s: number, c: any) => s + Number(c.reward_pool), 0);
    const views = Math.max(f.views, f.joined);
    const funnel = ([['Viewed', views], ['Joined', f.joined], ['Completed 1+ step', f.started], ['Completed all', f.completed]] as any[]).map(([label, n], i, a) => ({ label, n, pctTop: views ? Math.round(n / views * 1000) / 10 : 0, pctPrev: i && a[i - 1][1] ? Math.round(n / a[i - 1][1] * 1000) / 10 : 100 }));
    const daily = await q(`select to_char(d,'YYYY-MM-DD') as day,
      (select count(distinct viewer)::int from campaign_views v where v.campaign_id=any($1) and v.ts>=d and v.ts<d+interval '1 day') views,
      (select count(*)::int from (select s.user_id, min(s.created_at) fst from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=any($1) group by s.user_id) t where fst>=d and fst<d+interval '1 day') joined
      from generate_series(date_trunc('day',now())-($2::int-1)*interval '1 day', date_trunc('day',now()), interval '1 day') d order by d`, [ids, days]);
    const cohorts = await q(`with first as (select s.user_id, min(s.created_at) fst from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=any($1) group by s.user_id),
      co as (select user_id, date_trunc('week',fst) wk from first where fst>=now()-interval '8 weeks'),
      act as (select distinct x.user_id, date_trunc('week',x.ts) wk from xp_ledger x join co on co.user_id=x.user_id),
      comp as (select distinct s.user_id from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=any($1) and s.status='approved')
      select to_char(co.wk,'YYYY-MM-DD') as week, count(*)::int as size, count(*) filter (where co.user_id in (select user_id from comp))::int completed,
        count(*) filter (where exists (select 1 from act a where a.user_id=co.user_id and a.wk=co.wk+interval '1 week'))::int w1,
        count(*) filter (where exists (select 1 from act a where a.user_id=co.user_id and a.wk=co.wk+interval '2 week'))::int w2
      from co group by co.wk order by co.wk desc limit 8`, [ids]);
    const regions = await q(`select coalesce(u.country,'??') c, count(*)::int n from (select distinct s.user_id from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=any($1) and s.created_at>=$2) t join users u on u.id=t.user_id group by 1 order by 2 desc limit 8`, [ids, since]);
    const rt = regions.reduce((s: number, r: any) => s + r.n, 0) || 1;
    const quests = await q(`select z.id, z.title, z.kind, c.title campaign, count(s.id)::int submitted, count(s.id) filter (where s.status='approved')::int approved from quests z join campaigns c on c.id=z.campaign_id left join quest_submissions s on s.quest_id=z.id and s.created_at>=$2 where z.campaign_id=any($1) group by z.id,c.title order by z.campaign_id desc, z.id`, [ids, since]);
    return { days, campaigns: list.map((c: any) => ({ id: `a-${c.id}`, title: c.title, status: c.status })), kpi: { views: f.views, impressions: f.impressions, participants: f.joined, completed: f.completed, completionRate: f.joined ? Math.round(f.completed / f.joined * 1000) / 10 : 0, spent, pool },
      funnel, daily, cohorts: cohorts.map((r: any) => ({ ...r, completedPct: Math.round(r.completed / r.size * 100), w1Pct: Math.round(r.w1 / r.size * 100), w2Pct: Math.round(r.w2 / r.size * 100) })),
      regions: regions.map((r: any) => ({ country: r.c, n: r.n, pct: Math.round(r.n / rt * 100) })), quests };
  });
}
