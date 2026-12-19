import type { PoolClient } from 'pg';
import { q, q1, tx } from './db.ts';

export const levelOf = (xp: number) => 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 50));
export const xpForLevel = (lvl: number) => 50 * (lvl - 1) * (lvl - 1);   // порог входа на уровень lvl

export async function currentSeason(c?: PoolClient): Promise<any> {
  const run = (t: string, p?: any[]) => (c ? c.query(t, p).then((r) => r.rows) : q(t, p));
  let s = (await run('select * from seasons where starts_at<=now() and ends_at>now() order by id desc limit 1'))[0];
  if (s) return s;
  const d = new Date(); const st = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); const en = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const n = Number((await run('select count(*)::int n from seasons'))[0].n) + 1;
  s = (await run('insert into seasons(name,starts_at,ends_at) values($1,$2,$3) returning *', [`Season ${n}`, st, en]))[0];
  return s;
}

/** XP-леджер: идемпотентно по (user,reason,ref). 10% XP друга уходит пригласившему. */
export async function addXp(c: PoolClient, userId: number, delta: number, reason: string, ref = '', noRef = false): Promise<boolean> {
  const season = await currentSeason(c);
  const ins = await c.query('insert into xp_ledger(user_id,delta,reason,ref,season_id) values($1,$2,$3,$4,$5) on conflict do nothing returning id', [userId, delta, reason, ref, season.id]);
  if (!ins.rows[0]) return false;
  await c.query(`insert into user_stats(user_id,xp,level) values($1,$2,$3) on conflict(user_id) do update set xp=user_stats.xp+$2`, [userId, delta, levelOf(delta)]);
  const st = (await c.query('select xp from user_stats where user_id=$1', [userId])).rows[0];
  await c.query('update user_stats set level=$2 where user_id=$1', [userId, levelOf(Number(st.xp))]);
  if (!noRef && delta > 0 && reason !== 'ref_bonus') {
    const u = (await c.query('select referred_by from users where id=$1', [userId])).rows[0];
    const bonus = Math.floor(delta * 0.1);
    if (u?.referred_by && bonus > 0) await addXp(c, u.referred_by, bonus, 'ref_bonus', `${userId}:${ins.rows[0].id}`, true);
  }
  return true;
}

export async function creditCrown(c: PoolClient, userId: number, amount: number, kind: string, ref: string | null, opts: { status?: string; reason?: string; campaignId?: number | null; holdUntil?: Date | null } = {}): Promise<boolean> {
  const status = opts.status || 'paid';
  const ins = await c.query(
    `insert into reward_ledger(user_id,campaign_id,amount,token,kind,status,hold_until,reason,ref) values($1,$2,$3,'CROWN',$4,$5,$6,$7,$8) on conflict do nothing returning id`,
    [userId, opts.campaignId ?? null, amount, kind, status, opts.holdUntil ?? null, opts.reason ?? null, ref]);
  if (!ins.rows[0]) return false;
  if (status === 'paid') await c.query('update users set balance_crown=balance_crown+$2 where id=$1', [userId, amount]);
  return true;
}

// держатель: held -> paid по истечении hold_until (внутренний CROWN)
export async function releaseHeld() {
  await tx(async (c) => {
    const rows = (await c.query(`select id,user_id,amount from reward_ledger where status='held' and hold_until<=now() for update skip locked limit 200`)).rows;
    for (const r of rows) {
      await c.query(`update reward_ledger set status='paid' where id=$1`, [r.id]);
      await c.query('update users set balance_crown=balance_crown+$2 where id=$1', [r.user_id, r.amount]);
    }
  });
}

export async function leaderboard(scope: string, board: string, limit: number) {
  if (board === 'predict') {
    const since = scope === 'weekly' ? "now()-interval '7 days'" : scope === 'season' ? "(select starts_at from seasons where starts_at<=now() and ends_at>now() limit 1)" : "'epoch'";
    return q(`select u.id "userId",u.handle,u.country,u.is_demo "isDemo",coalesce(s.xp,0)::int xp,coalesce(s.level,1) level,
      sum(p.points)::int score, count(*)::int rounds, count(*) filter (where p.status='won')::int wins
      from predictions p join users u on u.id=p.user_id left join user_stats s on s.user_id=u.id
      where p.status in ('won','lost') and p.ts>=${since} and not u.banned group by u.id,s.xp,s.level order by score desc, u.id limit $1`, [limit]);
  }
  if (scope === 'alltime') {
    return q(`select u.id "userId",u.handle,u.country,u.is_demo "isDemo",s.xp::int score,s.xp::int xp,s.level from user_stats s join users u on u.id=s.user_id where not u.banned order by s.xp desc,u.id limit $1`, [limit]);
  }
  const where = scope === 'weekly' ? `x.ts>=date_trunc('week',now())` : `x.season_id=(select id from seasons where starts_at<=now() and ends_at>now() order by id desc limit 1)`;
  return q(`select u.id "userId",u.handle,u.country,u.is_demo "isDemo",sum(x.delta)::int score,s.xp::int xp,s.level
    from xp_ledger x join users u on u.id=x.user_id join user_stats s on s.user_id=u.id where ${where} and not u.banned group by u.id,s.xp,s.level order by score desc,u.id limit $1`, [limit]);
}
export const userRank = async (userId: number, scope: string, board: string) => {
  const rows = await leaderboard(scope, board, 1000);
  const i = rows.findIndex((r: any) => r.userId === userId);
  return i < 0 ? null : { rank: i + 1, ...rows[i] };
};
export { q1 };
