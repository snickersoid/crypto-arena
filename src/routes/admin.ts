import { CUR, TICK } from '../currency.ts';
// Админка: модерация (кампании + сабмишны квестов), антифрод (мульти-аккаунт/накрутки, strikes), демо-сид. Отдельный модуль.
import crypto from 'node:crypto';
import { q, q1, tx, log } from '../db.ts';
import { adminHook } from '../auth.ts';
import { addXp, creditCrown } from '../xp.ts';
import { createUser } from '../auth.ts';
import { FEE_PCT } from './advertiser.ts';

const lvl = (s: number) => (s >= 60 ? 'High' : s >= 35 ? 'Mid' : 'Low');
const MAX_STRIKES = 3;

/** страйк: накрутка = 0 и rejected (по шаблону MR); 3 страйка = выплаты на удержании */
async function applyStrike(c: any, uid: number, by: string, note: string) {
  const r = (await c.query(`insert into user_strikes(user_id,strikes,note) values($1,1,$2) on conflict(user_id) do update set strikes=user_strikes.strikes+1, note=$2, updated_at=now() returning strikes`, [uid, note])).rows[0];
  await c.query(`update quest_submissions set status='rejected', decided_by=$2, decided_at=now(), decision_note='strike' where user_id=$1 and status='pending'`, [uid, by]);
  await c.query(`update reward_ledger set status='void', reason=coalesce(reason,'')||' [void: antifraud]' where user_id=$1 and status in ('pending','held')`, [uid]);
  let held = false;
  if (r.strikes >= MAX_STRIKES) {
    await c.query(`update user_strikes set payouts_held=true where user_id=$1`, [uid]);
    await c.query(`update reward_ledger set status='held' where user_id=$1 and status in ('payable')`, [uid]);
    held = true;
  }
  await c.query(`update fraud_flags set resolved=true, resolved_by=$2, resolved_at=now() where user_id=$1 and not resolved`, [uid, by]);
  await c.query(`insert into audit_log(actor,action,data) values($1,'fraud_strike',$2)`, [by, JSON.stringify({ uid, strikes: r.strikes, note })]);
  return { strikes: r.strikes as number, payoutsHeld: held };
}

export async function scanFraud(): Promise<number> {
  const found: { uid: number; kind: string; score: number; cluster: string; ev: any }[] = [];
  for (const r of await q(`select fp, ip, array_agg(distinct user_id) uids from device_fingerprints where ip is not null and ip not in ('<SERVER_IP>','<SERVER_IP>','127.0.0.1','::1') group by fp, ip having count(distinct user_id)>=3`))
    for (const u of r.uids) found.push({ uid: Number(u), kind: 'device_cluster', score: Math.min(95, 40 + 15 * r.uids.length), cluster: `${r.fp}@${r.ip}`, ev: { fp: r.fp, ip: r.ip, accounts: r.uids.length } });
  for (const r of await q(`select ip, array_agg(distinct user_id) uids from device_fingerprints where ip is not null and ip not in ('<SERVER_IP>','<SERVER_IP>','127.0.0.1','::1') group by ip having count(distinct user_id)>=4`))
    for (const u of r.uids) found.push({ uid: Number(u), kind: 'ip_cluster', score: Math.min(80, 20 + 10 * r.uids.length), cluster: `ip:${r.ip}`, ev: { ip: r.ip, accounts: r.uids.length } });
  for (const r of await q(`select user_id, count(*)::int n from wallets group by user_id having count(*)>=3`))
    found.push({ uid: Number(r.user_id), kind: 'wallet_farm', score: Math.min(85, 35 + 12 * r.n), cluster: `wallets:u${r.user_id}`, ev: { wallets: r.n } });
  for (const r of await q(`select user_id, count(*)::int n from quest_submissions where created_at>now()-interval '24 hours' group by user_id having count(*)>=5 and max(created_at)-min(created_at)<interval '5 minutes'`))
    found.push({ uid: Number(r.user_id), kind: 'burst', score: 55, cluster: `burst:u${r.user_id}`, ev: { submissions: r.n, window: '<5 min' } });
  let n = 0;
  for (const f of found) {
    const ins = await q(`insert into fraud_flags(user_id,kind,score,evidence_json,cluster) select $1,$2,$3,$4,$5 where not exists (select 1 from fraud_flags where user_id=$1 and kind=$2 and cluster=$5)
      returning id`, [f.uid, f.kind, f.score, JSON.stringify(f.ev), f.cluster]);
    n += ins.length;
  }
  return n;
}

export function adminRoutes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['admin'], summary }, preHandler: adminHook });

  app.get('/admin/moderation', S('Очередь модерации: ?status=open|done&type=campaign|submission'), async (req: any) => {
    const done = req.query.status === 'done'; const type = req.query.type;
    const items: any[] = [];
    if (!type || type === 'campaign') {
      const rows = await q(`select c.*, u.handle adv, (select count(*) from campaigns c2 where c2.advertiser_id=c.advertiser_id)::int adv_n,
        (select count(*) from fraud_flags f where f.user_id=c.advertiser_id and not f.resolved)::int adv_flags, (select count(*) from quests z where z.campaign_id=c.id)::int qn
        from campaigns c left join users u on u.id=c.advertiser_id where c.mr_campaign_id is null and c.advertiser_id is not null and ${done ? `c.mod_status in ('approved','rejected') and c.mod_at is not null` : `c.status='pending'`} order by ${done ? 'c.mod_at' : 'c.id'} desc limit 500`);
      for (const c of rows) {
        const pool = Number(c.reward_pool); const rs: string[] = [];
        let score = 10; if (pool > 50000) { score += 25; rs.push('large pool'); } else if (pool > 10000) { score += 10; rs.push('pool > 10k'); }
        if (!c.ends_at) { score += 10; rs.push('no end date'); } if (c.adv_n <= 1) { score += 10; rs.push('first campaign'); } if (c.adv_flags) { score += 30; rs.push('advertiser has anti-fraud flags'); }
        if (c.escrow_ref) rs.push('escrow locked'); else rs.push('escrow not locked');
        items.push({ id: `c-${c.id}`, type: 'campaign', item: c.title, by: c.adv, risk: lvl(score), score: Math.min(100, score), reason: rs.join(' · ') + ` · ${c.qn} steps`, detail: { pool, fee: Math.round(pool * FEE_PCT) / 100, endsAt: c.ends_at, campaignType: c.type, region: c.region }, createdAt: c.created_at,
          status: done ? 'done' : 'open', decision: done ? c.mod_status : null, note: c.mod_note, actions: ['approve', 'reject'] });
      }
    }
    if (!type || type === 'submission') {
      const rows = await q(`select s.*, z.title qtitle, z.kind, z.xp_reward, z.reward_crown, c.title ctitle, c.id cid, u.handle, u.created_at ucreated,
        coalesce(st.strikes,0)::int strikes, (select count(*) from fraud_flags f where f.user_id=s.user_id and not f.resolved)::int flags
        from quest_submissions s join quests z on z.id=s.quest_id join campaigns c on c.id=z.campaign_id join users u on u.id=s.user_id left join user_strikes st on st.user_id=s.user_id
        where ${done ? `s.status in ('approved','rejected') and s.decided_at is not null` : `s.status='pending'`} order by ${done ? 's.decided_at' : 's.id'} desc limit 500`);
      for (const s of rows) {
        let score = 20; const rs: string[] = [];
        if (s.antifraud_json?.dupProof) { score += 50; rs.push('same proof used by another account'); }
        if (s.flags) { score += 25; rs.push(`anti-fraud flags: ${s.flags}`); } if (s.strikes) { score += 15; rs.push(`strikes: ${s.strikes}`); }
        if (Date.now() - +new Date(s.ucreated) < 86400e3) { score += 10; rs.push('account is less than 1 day old'); }
        if (!rs.length) rs.push('clean proof');
        items.push({ id: `s-${s.id}`, type: 'submission', item: `${s.handle} · ${s.qtitle || s.kind}`, by: s.handle, campaign: s.ctitle, risk: lvl(score), score: Math.min(100, score), reason: rs.join(' · '), proof: s.proof_json, detail: { xp: s.xp_reward, crown: Number(s.reward_crown), kind: s.kind, userId: Number(s.user_id) }, createdAt: s.created_at,
          status: done ? 'done' : 'open', decision: done ? s.status : null, note: s.decision_note, actions: ['approve', 'reject', 'ban'] });
      }
    }
    items.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    const risk = String(req.query.risk || ''), text = String(req.query.q || '').toLowerCase().trim();
    const flt = items.filter((i) => (!risk || i.risk === risk) && (!text || `${i.item} ${i.by || ''} ${i.campaign || ''} ${i.reason}`.toLowerCase().includes(text)));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20)), offset = Math.max(0, Number(req.query.offset) || 0);
    const k = await q1(`select (select count(*) from campaigns where status='pending' and advertiser_id is not null)::int "pendingCampaigns", (select count(*) from quest_submissions where status='pending')::int "pendingSubmissions",
      (select count(distinct user_id) from fraud_flags where not resolved)::int "flaggedAccounts", (select coalesce(sum(amount),0) from reward_ledger where status='held') "heldPayouts",
      (select count(*) from user_strikes where payouts_held)::int "heldUsers"`);
    return { items: flt.slice(offset, offset + limit), total: flt.length, limit, offset, kpi: k };
  });

  app.patch('/admin/moderation/:id', S('Решение {decision: approve|reject|ban, note}: c-<campaign> | s-<submission>'), async (req: any, reply: any) => {
    const id = String(req.params.id); const dec = String(req.body?.decision || ''); const note = String(req.body?.note || '').slice(0, 300) || null; const by = `u${req.uid}`;
    if (!['approve', 'reject', 'ban'].includes(dec)) return reply.code(400).send({ error: 'bad_decision' });
    if (dec !== 'approve' && (note || '').length < 3) return reply.code(400).send({ error: 'reason_required' });
    const n = Number(id.slice(2)); if (!(n > 0)) return reply.code(400).send({ error: 'bad_id' });
    if (id.startsWith('c-')) {
      if (dec === 'ban') return reply.code(400).send({ error: 'bad_decision' });
      return tx(async (c) => {
        const cm = (await c.query(`select * from campaigns where id=$1 and advertiser_id is not null for update`, [n])).rows[0];
        if (!cm) return reply.code(404).send({ error: 'not_found' });
        if (cm.status !== 'pending') return reply.code(409).send({ error: 'already_decided', status: cm.status });
        if (dec === 'approve') await c.query(`update campaigns set status='active', mod_status='approved', mod_note=$2, mod_at=now(), starts_at=least(starts_at, now()) where id=$1`, [n, note]);
        else {
          const refund = Number(cm.reward_pool) + Math.round(Number(cm.reward_pool) * FEE_PCT) / 100;
          if (cm.escrow_ref) { await c.query('update users set balance_crown=balance_crown+$2 where id=$1', [cm.advertiser_id, refund]); await c.query(`insert into audit_log(actor,action,data) values($1,'escrow_refund',$2)`, [by, JSON.stringify({ campaignId: n, refund })]); }
          await c.query(`update campaigns set status='rejected', mod_status='rejected', mod_note=$2, mod_at=now(), escrow_ref=null where id=$1`, [n, note]);
        }
        await c.query(`insert into audit_log(actor,action,data) values($1,'moderate_campaign',$2)`, [by, JSON.stringify({ id: n, decision: dec, note })]);
        return { ok: true, id, decision: dec };
      });
    }
    if (id.startsWith('s-')) {
      return tx(async (c) => {
        const s = (await c.query(`select s.*, z.xp_reward, z.reward_crown, z.title qtitle, z.campaign_id from quest_submissions s join quests z on z.id=s.quest_id where s.id=$1 for update of s`, [n])).rows[0];
        if (!s) return reply.code(404).send({ error: 'not_found' });
        if (s.status !== 'pending') return reply.code(409).send({ error: 'already_decided', status: s.status });
        if (dec === 'approve') {
          const held = (await c.query('select payouts_held from user_strikes where user_id=$1', [s.user_id])).rows[0]?.payouts_held;
          await c.query(`update quest_submissions set status='approved', decided_by=$2, decided_at=now(), decision_note=$3 where id=$1`, [n, by, note]);
          await addXp(c, s.user_id, s.xp_reward, 'quest', String(s.quest_id));
          if (Number(s.reward_crown) > 0) await creditCrown(c, s.user_id, Number(s.reward_crown), 'quest', `q${s.quest_id}`, { campaignId: s.campaign_id, reason: s.qtitle, status: held ? 'held' : 'paid' });
        } else if (dec === 'reject') {
          await c.query(`update quest_submissions set status='rejected', decided_by=$2, decided_at=now(), decision_note=$3 where id=$1`, [n, by, note]);
        } else {
          await c.query(`update quest_submissions set status='rejected', decided_by=$2, decided_at=now(), decision_note=$3 where id=$1`, [n, by, note || 'ban']);
          await applyStrike(c, s.user_id, by, note || 'moderation: farming');
        }
        await c.query(`insert into audit_log(actor,action,data) values($1,'moderate_submission',$2)`, [by, JSON.stringify({ id: n, decision: dec, note })]);
        return { ok: true, id, decision: dec };
      });
    }
    return reply.code(400).send({ error: 'bad_id' });
  });

  app.get('/admin/fraud', S('Антифрод: кластеры (устройство/IP/кошельки/всплески), страйки'), async (req: any) => {
    const flags = await q(`select f.id,f.user_id,f.kind,f.score,f.cluster,f.evidence_json ev,f.ts, u.handle,u.country,u.banned,coalesce(st.strikes,0)::int strikes, coalesce(st.payouts_held,false) held
      from fraud_flags f join users u on u.id=f.user_id left join user_strikes st on st.user_id=f.user_id where not f.resolved order by f.score desc, f.id desc limit 400`);
    const map = new Map<string, any>();
    for (const f of flags) {
      const key = f.cluster || `${f.kind}:${f.user_id}`;
      if (!map.has(key)) map.set(key, { key, kind: f.kind, score: f.score, evidence: f.ev, users: [] });
      map.get(key).users.push({ id: Number(f.user_id), handle: f.handle, country: f.country, banned: f.banned, strikes: f.strikes, payoutsHeld: f.held });
    }
    const clusters = [...map.values()].sort((a, b) => b.score - a.score);
    const strikes = await q(`select s.user_id id, u.handle, u.banned, s.strikes, s.payouts_held "payoutsHeld", s.note, s.updated_at "updatedAt" from user_strikes s join users u on u.id=s.user_id order by s.strikes desc, s.updated_at desc limit 100`);
    const k = await q1(`select (select count(distinct user_id) from fraud_flags where not resolved)::int flagged, (select count(*) from user_strikes)::int struck, (select count(*) from user_strikes where payouts_held)::int held, (select count(*) from users where banned)::int banned,
      (select count(*) from fraud_flags where not resolved and kind='dup_proof')::int "dupProof"`);
    return { kpi: { ...k, clusters: clusters.length, maxStrikes: MAX_STRIKES }, clusters, strikes, rules: 'Farming = 0 and rejected; 3 strikes = payouts on hold; ban = account blocked' };
  });

  app.post('/admin/fraud/scan', S('Запустить детект сейчас'), async () => ({ ok: true, newFlags: await scanFraud() }));

  app.patch('/admin/fraud/user/:id', S('Действие над аккаунтом {action: strike|dismiss|ban|unban|clear, note}'), async (req: any, reply: any) => {
    const uid = Number(req.params.id); const act = String(req.body?.action || ''); const note = String(req.body?.note || '').slice(0, 300) || 'anti-fraud'; const by = `u${req.uid}`;
    if (!(uid > 0) || !['strike', 'dismiss', 'ban', 'unban', 'clear'].includes(act)) return reply.code(400).send({ error: 'bad_request' });
    return tx(async (c) => {
      const u = (await c.query('select id,role from users where id=$1 for update', [uid])).rows[0];
      if (!u) return reply.code(404).send({ error: 'not_found' });
      if (u.role !== 'user' && act !== 'dismiss') return reply.code(409).send({ error: 'staff_account' });
      let out: any = { ok: true };
      if (act === 'strike') out = { ok: true, ...(await applyStrike(c, uid, by, note)) };
      else if (act === 'ban') { out = { ok: true, ...(await applyStrike(c, uid, by, note)) }; await c.query('update users set banned=true where id=$1', [uid]); }
      else if (act === 'unban') await c.query('update users set banned=false where id=$1', [uid]);
      else if (act === 'dismiss') await c.query(`update fraud_flags set resolved=true, resolved_by=$2, resolved_at=now() where user_id=$1 and not resolved`, [uid, by]);
      else if (act === 'clear') { await c.query('delete from user_strikes where user_id=$1', [uid]); await c.query(`update reward_ledger set status='payable' where user_id=$1 and status='held' and hold_until is null and kind not in ('referral')`, [uid]); }
      await c.query(`insert into audit_log(actor,action,data) values($1,$2,$3)`, [by, 'fraud_' + act, JSON.stringify({ uid, note })]);
      return out;
    });
  });
}

// ---------------- демо-данные (идемпотентно) ----------------
function rng(seed: number) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function mkStaff(handle: string, role: string, bal: number): Promise<number> {
  const ex = await q1('select id from users where handle=$1', [handle]);
  if (ex) return Number(ex.id);
  return tx(async (c) => { const u = await createUser(c, { handle, country: 'AE', demo: true }); await c.query('update users set role=$2, balance_crown=$3 where id=$1', [u.id, role, bal]); return Number(u.id); });
}

export async function seedAdvAdmin() {
  const adm = await mkStaff('arena_admin', 'admin', 500000);
  const zork = await mkStaff('zork_labs', 'advertiser', 250000);
  const jupx = await mkStaff('jupx_team', 'advertiser', 150000);
  if (await q1(`select 1 x from campaigns where title='ZORK Launch Quest'`)) return;
  const R = rng(20261113);
  const demo = (await q(`select id from users where is_demo and role='user' order by id`)).map((r: any) => Number(r.id));
  if (demo.length < 10) return;
  const day = 86400e3;
  const mk = async (adv: number, type: string, title: string, desc: string, pool: number, status: string, startD: number, endD: number | null, qs: any[], region = 'Global') => {
    const c = await q1(`insert into campaigns(advertiser_id,type,title,description,rules_json,reward_pool,reward_token,starts_at,ends_at,status,mod_status,mod_at,escrow_ref,region,created_at) values($1,$2,$3,$4,$5,$6,'CROWN',$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
      [adv, type, title, desc, JSON.stringify({ fee: pool * FEE_PCT / 100, maxParticipants: 200 }), pool, new Date(Date.now() + startD * day), endD === null ? null : new Date(Date.now() + endD * day), status,
        status === 'draft' ? 'draft' : status === 'pending' ? 'pending' : 'approved', ['active', 'ended'].includes(status) ? new Date(Date.now() + (startD + 0.2) * day) : null, status === 'draft' ? null : `esc-seed`, region, new Date(Date.now() + (startD - 0.3) * day)]);
    const ids: number[] = [];
    for (const z of qs) ids.push((await q1('insert into quests(campaign_id,kind,title,params_json,xp_reward,reward_crown) values($1,$2,$3,$4,$5,$6) returning id', [c.id, z[0], z[1], JSON.stringify(z[4] || {}), z[2], z[3]])).id);
    return { id: Number(c.id), qids: ids.map(Number) };
  };
  const A = await mk(zork, 'quest', 'ZORK Launch Quest', 'Follow, join the chat, swap ZORK and make your first prediction. Rewards in ' + CUR + ' from the advertiser pool.', 20000, 'active', -16, 14,
    [['follow_x', 'Follow @ZORK_official', 20, 15, { url: 'https://x.com/zork' }], ['join_tg', 'Join the ZORK Telegram', 20, 15], ['visit_link', 'Swap ZORK on a DEX', 40, 40, { url: 'https://zork.example/swap' }], ['first_prediction', 'Make your first prediction', 30, 25]], 'Global');
  const B = await mk(jupx, 'trade', 'JupX Trade-to-Earn', 'Trade through JupX for 7 days: volume and trade quality convert into ' + CUR + '.', 50000, 'active', -10, 20,
    [['connect_wallet', 'Connect wallet', 20, 20], ['custom_proof', 'Screenshot of a JupX trade', 40, 60, { hint: 'link to the screenshot' }], ['first_prediction', 'Make a prediction', 30, 30]], 'Southeast Asia');
  const C = await mk(jupx, 'predict', 'MoonR Prediction Cup', 'Prediction cup from MoonR: the top 10 get ' + CUR + '.', 8000, 'pending', -0.1, 7, [['first_prediction', 'Play a cup round', 30, 50], ['join_tg', 'Join the MoonR Telegram', 20, 20]], 'Europe');
  await mk(zork, 'tournament', 'ZORK Season 2 (draft)', 'Second-season tournament, waiting to launch.', 30000, 'draft', 0, 30, [['follow_x', 'Follow on X', 20, 10], ['first_prediction', 'Play a round', 30, 40]]);
  const E = await mk(zork, 'quest', 'Genesis Airdrop Warmup', 'Audience warm-up before the airdrop (finished).', 6000, 'ended', -40, -9, [['follow_x', 'Follow on X', 20, 10], ['join_tg', 'Join Telegram', 20, 10]], 'Europe');

  // участники, сабмишны, награды, просмотры
  const pick = (n: number) => { const a = [...demo]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  const fill = async (camp: { id: number; qids: number[] }, nUsers: number, ageDays: number, pPass: number, views: number) => {
    let pendingLeft = camp.id === A.id ? 5 : camp.id === B.id ? 3 : 0;
    for (const uid of pick(Math.min(nUsers, demo.length))) {
      const t0 = Date.now() - Math.pow(R(), 1.4) * ageDays * day; let reached = true;
      for (let i = 0; i < camp.qids.length && reached; i++) {
        const qr = await q1('select kind,reward_crown,xp_reward from quests where id=$1', [camp.qids[i]]);
        const auto = ['connect_wallet', 'first_prediction', 'refer_friend', 'daily_checkin'].includes(qr.kind);
        let st = R() < pPass ? 'approved' : 'rejected';
        if (!auto && pendingLeft > 0 && R() < 0.2 && Date.now() - t0 < 4 * day) { st = 'pending'; pendingLeft--; }
        const proof = auto ? {} : { url: `https://x.com/${uid}u/status/${Math.floor(R() * 1e9)}` };
        const ts = new Date(t0 + i * 3600e3 * (1 + R() * 20));
        await q(`insert into quest_submissions(user_id,quest_id,proof_json,proof_hash,status,antifraud_json,created_at,decided_by,decided_at) values($1,$2,$3,$4,$5,'{}',$6,$7,$8) on conflict do nothing`,
          [uid, camp.qids[i], JSON.stringify(proof), crypto.createHash('sha256').update(JSON.stringify(proof) + uid + i).digest('hex'), st, ts, st === 'pending' ? null : (auto ? 'auto' : `u${adm}`), st === 'pending' ? null : ts]);
        if (st === 'approved' && Number(qr.reward_crown) > 0) await q(`insert into reward_ledger(user_id,campaign_id,amount,token,kind,status,reason,ref,created_at) values($1,$2,$3,'CROWN','quest','paid','seed',$4,$5) on conflict do nothing`, [uid, camp.id, qr.reward_crown, `seedq${camp.qids[i]}`, ts]);
        if (st !== 'approved') reached = false;
      }
      // активность спустя 1-2 недели (для когорт)
      for (const w of [7, 14]) if (R() < (w === 7 ? 0.55 : 0.32) && t0 + w * day < Date.now()) await q(`insert into xp_ledger(user_id,delta,reason,ref,ts) values($1,10,'seed_act',$2,$3) on conflict do nothing`, [uid, `c${camp.id}w${w}`, new Date(t0 + w * day + R() * day)]);
    }
    await q(`insert into campaign_views(campaign_id,viewer,ts) select $1,'seedv'||g, now()-(random()*$3::int)*interval '1 day' from generate_series(1,$2) g`, [camp.id, views, ageDays]);
  };
  await fill(A, 36, 16, 0.78, 420); await fill(B, 30, 10, 0.7, 310); await fill(E, 22, 30, 0.8, 260);
  // дубль доказательства у двух аккаунтов (+флаг dup_proof) для модерации
  const p = await q(`select s.id,s.user_id,s.proof_json from quest_submissions s where s.status='pending' order by s.id limit 2`);
  if (p.length === 2) { const h = crypto.createHash('sha256').update('dup-seed').digest('hex'); for (const r of p) await q(`update quest_submissions set proof_json=$2, proof_hash=$3, antifraud_json='{"dupProof":true}' where id=$1`, [r.id, JSON.stringify({ url: 'https://x.com/someone/status/1234567890' }), h]); await q(`insert into fraud_flags(user_id,kind,score,evidence_json,cluster) values($1,'dup_proof',50,$2,'dup:seed')`, [p[1].user_id, JSON.stringify({ other: p[0].user_id })]); }
  // фрод-сценарии
  const last = demo.slice(-12);
  for (const u of last.slice(0, 5)) await q(`insert into device_fingerprints(user_id,fp,ip) values($1,'dev-7f3a91c2','203.0.113.7') on conflict do nothing`, [u]);
  for (const [i, u] of last.slice(5, 9).entries()) await q(`insert into device_fingerprints(user_id,fp,ip) values($1,$2,'198.51.100.23') on conflict do nothing`, [u, 'dev-ip-' + i]);
  for (let i = 0; i < 4; i++) await q(`insert into wallets(user_id,chain,address,label) values($1,'evm',$2,'seed') on conflict do nothing`, [last[9], '0x' + crypto.createHash('sha1').update('farm' + i).digest('hex')]);
  await q(`insert into user_strikes(user_id,strikes,note) values($1,1,'seed: suspicious series of tasks') on conflict do nothing`, [last[11]]);
  await scanFraud();
  log('[seed] кабинет рекламодателя и админка: демо созданы');
}
