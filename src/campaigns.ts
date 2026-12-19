// Кампании/квесты: тонкий мост к MemberRewards (не форк) + собственные нативные кампании.
import crypto from 'node:crypto';
import { q, q1, tx, cached, redis } from './db.ts';
import { authHook, optAuthHook, userView } from './auth.ts';
import { addXp, creditCrown, leaderboard, userRank, currentSeason } from './xp.ts';

const MR = process.env.MR_URL || 'http://127.0.0.1:3000';
const MR_SITE = 'https://memberrewards.pro';

async function mrGet(path: string) {
  const r = await fetch(MR + path, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('mr_' + r.status);
  return r.json();
}
const mrList = () => cached('mr:campaigns', 60, async () => { try { return await mrGet('/api/public/campaigns'); } catch { return null; } });

function normMr(c: any) {
  return { id: `mr-${c.id}`, source: 'mr', type: 'quest', title: c.title, status: c.status, rewardPool: Number(c.prize_pool ?? c.prizePool ?? 0), rewardToken: c.token, chain: c.chain,
    endsAt: c.end_at ? c.end_at.replace(' ', 'T') + 'Z' : null, participants: c.participants ?? c.influencers ?? 0, reach: c.reach, platforms: c.platforms || [], hero: c.hero || null,
    distributed: Number(c.distributed_amount ?? c.distributed ?? 0), url: `${MR_SITE}/c/${c.id}` };
}
const normNative = (c: any) => ({ id: `a-${c.id}`, source: 'arena', type: c.type, title: c.title, description: c.description, status: c.status, rewardPool: c.reward_pool, rewardToken: c.reward_token,
  chain: c.chain, endsAt: c.ends_at, participants: Number(c.participants || 0), platforms: [], hero: c.hero, questsCount: Number(c.quests_count || 0), xpTotal: Number(c.xp_total || 0) });

const AUTO_KINDS = new Set(['connect_wallet', 'first_prediction', 'refer_friend', 'daily_checkin']);

async function autoVerify(kind: string, uid: number): Promise<boolean> {
  if (kind === 'connect_wallet') return !!(await q1('select 1 x from wallets where user_id=$1', [uid]));
  if (kind === 'first_prediction') return !!(await q1('select 1 x from predictions where user_id=$1', [uid]));
  if (kind === 'refer_friend') return !!(await q1('select 1 x from users where referred_by=$1', [uid]));
  if (kind === 'daily_checkin') return true;
  return false;
}

export function campaignRoutes(app: any) {
  const S = (summary: string, tags = ['campaigns']) => ({ schema: { tags, summary } });

  app.get('/campaigns', S('Кампании: нативные + MemberRewards (?status=active|completed&source=mr|arena)'), async (req: any) => {
    const { status, source, type } = req.query;
    const native = await q(`select c.*, (select count(distinct s.user_id) from quest_submissions s join quests z on z.id=s.quest_id where z.campaign_id=c.id) participants,
      (select count(*) from quests z where z.campaign_id=c.id) quests_count, (select coalesce(sum(xp_reward),0) from quests z where z.campaign_id=c.id) xp_total from campaigns c where c.mr_campaign_id is null and c.status not in ('pending','draft','rejected') order by c.id desc`);
    const mr = (await mrList()) as any[] | null;
    let items: any[] = [...native.map(normNative), ...((mr || []).map(normMr))];
    if (status) items = items.filter((i) => i.status === status);
    if (source) items = items.filter((i) => i.source === source);
    if (type) items = items.filter((i) => i.type === type);
    items.sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1));
    return { items, mrBridge: mr ? 'ok' : 'unavailable' };
  });

  app.get('/campaign/:id', { preHandler: optAuthHook, ...S('Кампания и её квесты (a-<id> или mr-<id>)') }, async (req: any, reply: any) => {
    const id = String(req.params.id);
    if (id.startsWith('mr-')) {
      const n = Number(id.slice(3));
      let d: any; try { d = await cached(`mr:campaign:${n}`, 60, () => mrGet(`/api/public/campaign/${n}`)); } catch { return reply.code(502).send({ error: 'mr_unavailable' }); }
      if (!d || d.error) return reply.code(404).send({ error: 'not_found' });
      // теневая запись для квеста-моста
      const camp = await q1(`insert into campaigns(type,title,reward_pool,reward_token,chain,status,mr_campaign_id,ends_at) values('quest',$1,$2,$3,$4,$5,$6,$7)
        on conflict(mr_campaign_id) do update set title=excluded.title,status=excluded.status returning *`, [d.title, Number(d.prizePool) || 0, d.token, d.chain, d.status, n, d.endMs ? new Date(Number(d.endMs)) : null]);
      let qs = await q('select * from quests where campaign_id=$1', [camp.id]);
      if (!qs.length) qs = await q(`insert into quests(campaign_id,kind,title,params_json,xp_reward) values($1,'mr_join',$2,$3,100) returning *`, [camp.id, 'Join the campaign on MemberRewards', JSON.stringify({ url: `${MR_SITE}/c/${n}` })]);
      const mine = req.uid ? await q('select quest_id,status from quest_submissions where user_id=$1 and quest_id=any($2)', [req.uid, qs.map((x) => x.id)]) : [];
      return { ...normMr({ id: n, title: d.title, status: d.status, prize_pool: d.prizePool, token: d.token, chain: d.chain, end_at: d.endAt, participants: d.influencers, reach: d.reach, platforms: d.platforms, hero: d.hero, distributed_amount: d.distributed }),
        brief: d.brief, requirements: d.requirements, links: d.links, leaderboard: d.leaderboard, quests: qs.map((x) => questView(x, mine.find((m) => m.quest_id === x.id))) };
    }
    const n = Number(id.replace(/^a-/, ''));
    const c = await q1('select * from campaigns where id=$1 and mr_campaign_id is null', [n]);
    if (!c) return reply.code(404).send({ error: 'not_found' });
    const qs = await q('select * from quests where campaign_id=$1 order by id', [n]);
    const mine = req.uid ? await q('select quest_id,status from quest_submissions where user_id=$1 and quest_id=any($2)', [req.uid, qs.map((x) => x.id)]) : [];
    return { ...normNative(c), rules: c.rules_json, quests: qs.map((x) => questView(x, mine.find((m) => m.quest_id === x.id))) };
  });

  app.post('/quest/:id/submit', { preHandler: authHook, ...S('Отправить выполнение квеста {proof}') }, async (req: any, reply: any) => {
    const qid = Number(req.params.id);
    const quest = await q1('select z.*, c.status cstatus, c.ends_at, c.mr_campaign_id from quests z join campaigns c on c.id=z.campaign_id where z.id=$1', [qid]);
    if (!quest) return reply.code(404).send({ error: 'not_found' });
    if (quest.cstatus !== 'active') return reply.code(409).send({ error: 'campaign_not_active' });
    if (!(await rateLimit(`qs:${req.uid}`, 10, 60))) return reply.code(429).send({ error: 'too_many_requests' });
    const proof = req.body?.proof ?? {};
    const phash = crypto.createHash('sha256').update(JSON.stringify(proof)).digest('hex');
    const auto = AUTO_KINDS.has(quest.kind);
    const ok = auto ? await autoVerify(quest.kind, req.uid) : false;
    if (auto && !ok) return reply.code(409).send({ error: 'condition_not_met', kind: quest.kind });
    return tx(async (c) => {
      const ex = (await c.query('select status from quest_submissions where user_id=$1 and quest_id=$2', [req.uid, qid])).rows[0];
      if (ex) return reply.code(409).send({ error: 'already_submitted', status: ex.status });
      // простейший антифрод: одинаковое доказательство у другого аккаунта -> флаг и ручная проверка
      const dup = !auto && JSON.stringify(proof) !== '{}' ? (await c.query('select user_id from quest_submissions where proof_hash=$1 and user_id<>$2 limit 1', [phash, req.uid])).rows[0] : null;
      const status = auto ? 'approved' : 'pending';
      await c.query('insert into quest_submissions(user_id,quest_id,proof_json,proof_hash,status,antifraud_json) values($1,$2,$3,$4,$5,$6)', [req.uid, qid, JSON.stringify(proof), phash, status, JSON.stringify({ dupProof: !!dup })]);
      if (dup) await c.query(`insert into fraud_flags(user_id,kind,score,evidence_json) values($1,'dup_proof',50,$2)`, [req.uid, JSON.stringify({ questId: qid, other: dup.user_id })]);
      if (status === 'approved') {
        await addXp(c, req.uid, quest.xp_reward, 'quest', String(qid));
        if (Number(quest.reward_crown) > 0) await creditCrown(c, req.uid, Number(quest.reward_crown), 'quest', `q${qid}`, { campaignId: quest.campaign_id, reason: quest.title });
      }
      return { ok: true, status, xp: status === 'approved' ? quest.xp_reward : 0, note: status === 'pending' ? (quest.mr_campaign_id ? 'передано в очередь проверки (мост MemberRewards)' : 'на проверке модератора') : undefined };
    });
  });
}
const questView = (z: any, m?: any) => ({ id: z.id, kind: z.kind, title: z.title, params: z.params_json, xpReward: z.xp_reward, rewardCrown: z.reward_crown, auto: AUTO_KINDS.has(z.kind), myStatus: m?.status || null });
async function rateLimit(key: string, max: number, sec: number) { try { const n = await redis.incr(key); if (n === 1) await redis.expire(key, sec); return n <= max; } catch { return true; } }

export function meRoutes(app: any) {
  const S = (summary: string, tags = ['me']) => ({ schema: { tags, summary } });
  app.get('/me', { preHandler: authHook, ...S('Профиль: {id,handle,role,xp,level,balanceCrown,referralCode,country}') }, async (req: any) => userView(req.uid));
  app.patch('/me', { preHandler: authHook, ...S('Обновить handle/country/locale') }, async (req: any, reply: any) => {
    const b = req.body || {}; const sets: string[] = []; const p: any[] = [req.uid];
    if (b.handle !== undefined) { const h = String(b.handle).trim(); if (!/^[A-Za-z0-9_.-]{3,24}$/.test(h)) return reply.code(400).send({ error: 'bad_handle' }); p.push(h); sets.push(`handle=$${p.length}`); }
    if (b.country !== undefined) { p.push(String(b.country).slice(0, 2).toUpperCase() || null); sets.push(`country=$${p.length}`); }
    if (b.locale !== undefined) { p.push(String(b.locale).slice(0, 8)); sets.push(`locale=$${p.length}`); }
    if (sets.length) { try { await q(`update users set ${sets.join(',')} where id=$1`, p); } catch { return reply.code(409).send({ error: 'handle_taken' }); } }
    return userView(req.uid);
  });
  app.get('/leaderboard', { preHandler: optAuthHook, ...S('Лидерборд: ?scope=season|weekly|alltime&board=xp|predict', ['xp']) }, async (req: any) => {
    const scope = ['season', 'weekly', 'alltime'].includes(req.query.scope) ? req.query.scope : 'season'; const board = req.query.board === 'predict' ? 'predict' : 'xp';
    const limit = Math.min(100, +req.query.limit || 50);
    const rows = await cached(`lb:${scope}:${board}:${limit}`, 10, () => leaderboard(scope, board, limit));
    const season = await currentSeason();
    return { scope, board, season: { id: season.id, name: season.name, endsAt: season.ends_at }, items: rows.map((r: any, i: number) => ({ rank: i + 1, ...r })), me: req.uid ? await userRank(req.uid, scope, board) : null };
  });
  app.get('/referral', { preHandler: authHook, ...S('Реферальная ссылка и статистика', ['referral']) }, async (req: any) => {
    const u = await q1('select referral_code from users where id=$1', [req.uid]);
    const inv = await q(`select u.handle,u.created_at "joinedAt",coalesce(s.xp,0)::int xp from users u left join user_stats s on s.user_id=u.id where u.referred_by=$1 order by u.id desc limit 50`, [req.uid]);
    const xp = await q1(`select coalesce(sum(delta),0)::int n from xp_ledger where user_id=$1 and reason in ('ref_bonus','referral_signup')`, [req.uid]);
    const cr = await q1(`select coalesce(sum(amount) filter (where status='paid'),0) paid, coalesce(sum(amount) filter (where status='held'),0) held from reward_ledger where user_id=$1 and kind='referral'`, [req.uid]);
    return { code: u.referral_code, link: `https://arena.babayoga.pro/?ref=${u.referral_code}`, invited: inv.length, earnedXp: xp.n, earnedCrown: cr.paid, heldCrown: cr.held, rules: { signupXp: 100, signupCrownHeld3d: 50, xpSharePct: 10 }, recent: inv };
  });
  app.get('/rewards/ledger', { preHandler: authHook, ...S('Журнал наград (append-only): pending|held|payable|paid|void', ['rewards']) }, async (req: any) => {
    const limit = Math.min(100, +req.query.limit || 30), before = +req.query.before || 9e15;
    const items = await q(`select id,campaign_id "campaignId",amount,token,kind,status,hold_until "holdUntil",reason,ref,created_at "createdAt" from reward_ledger where user_id=$1 and id<$2 ${req.query.status ? 'and status=$4' : ''} order by id desc limit $3`,
      req.query.status ? [req.uid, before, limit, req.query.status] : [req.uid, before, limit]);
    const sum = await q('select status, coalesce(sum(amount),0) amount, count(*)::int n from reward_ledger where user_id=$1 group by status', [req.uid]);
    return { items, summary: Object.fromEntries(sum.map((s) => [s.status, { amount: s.amount, count: s.n }])), nextBefore: items.length === limit ? items[items.length - 1].id : null };
  });
  app.post('/rewards/daily', { preHandler: authHook, ...S('Ежедневный бонус (стрик)', ['rewards']) }, async (req: any, reply: any) => {
    return tx(async (c) => {
      const u = (await c.query('select last_daily,daily_streak from users where id=$1 for update', [req.uid])).rows[0];
      const today = new Date().toISOString().slice(0, 10), y = new Date(Date.now() - 86400e3).toISOString().slice(0, 10);
      const last = u.last_daily ? new Date(u.last_daily.getTime() - u.last_daily.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : null;
      if (last === today) return reply.code(409).send({ error: 'already_claimed' });
      const streak = last === y ? Math.min(u.daily_streak + 1, 7) : 1;
      const amount = 50 * streak;
      await c.query('update users set last_daily=$2,daily_streak=$3 where id=$1', [req.uid, today, streak]);
      await creditCrown(c, req.uid, amount, 'daily', today, { reason: `Daily bonus, day ${streak}` });
      await addXp(c, req.uid, 10 * streak, 'daily', today);
      return { ok: true, amount, xp: 10 * streak, streak };
    });
  });
}
