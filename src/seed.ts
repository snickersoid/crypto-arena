import { CUR, TICK } from './currency.ts';
// Демо-данные: игроки (is_demo), XP, кампании с квестами. Идемпотентно.
import crypto from 'node:crypto';
import { q, q1, tx, log } from './db.ts';
import { createUser } from './auth.ts';
import { addXp, currentSeason, levelOf } from './xp.ts';

const NAMES = ['whale_alex', 'sol_queen', 'degen_mike', 'btc_maxi', 'eth_nina', 'moonshot', 'chart_wizard', 'satoshi_jr', 'ton_fan', 'pepe_hunter', 'alpha_leaker', 'hodl_anna', 'bull_rider', 'bear_slayer', 'gm_trader',
  'onchain_ivan', 'fomo_kate', 'cryptokid', 'airdrop_ace', 'yield_farmer', 'orderflow', 'candle_monk', 'vega_trader', 'lambo_soon', 'dex_ninja', 'rekt_survivor', 'token_sniper', 'diamond_hands', 'zk_enjoyer', 'meme_lord'];
const CC = ['US', 'DE', 'TR', 'KR', 'BR', 'IN', 'VN', 'AE', 'NG', 'ID', 'PL', 'ES', 'KZ', 'UA', 'TH'];

export async function seed() {
  const season = await currentSeason();
  if (!(await q1('select 1 x from users where is_demo limit 1'))) {
    await tx(async (c) => {
      for (let i = 0; i < NAMES.length; i++) {
        const u = await createUser(c, { handle: NAMES[i], country: CC[i % CC.length], demo: true });
        const pts = Math.round(3000 / (1 + i * 0.35)) + crypto.randomInt(0, 120);
        // XP размазываем по последним 10 дням (для weekly/season)
        const parts = 8;
        for (let k = 0; k < parts; k++) {
          const ts = new Date(Date.now() - crypto.randomInt(0, 10 * 86400e3));
          await c.query('insert into xp_ledger(user_id,delta,reason,ref,season_id,ts) values($1,$2,$3,$4,$5,$6) on conflict do nothing', [u.id, Math.round(pts / parts), 'seed', String(k), season.id, ts]);
        }
        await c.query('update user_stats set xp=xp+$2 where user_id=$1', [u.id, pts]);
        const xp = (await c.query('select xp from user_stats where user_id=$1', [u.id])).rows[0].xp;
        await c.query('update user_stats set level=$2 where user_id=$1', [u.id, levelOf(Number(xp))]);
        await c.query('update users set balance_crown=$2 where id=$1', [u.id, 3000 + crypto.randomInt(0, 5000)]);
      }
    });
    log('[seed] демо-игроки созданы');
  }
  if (!(await q1(`select 1 x from campaigns where mr_campaign_id is null limit 1`))) {
    const c1 = await q1(`insert into campaigns(type,title,description,reward_pool,reward_token,status,ends_at,hero) values('quest','Arena Genesis Quests','Стартовые квесты CRYPTO ARENA: подключите кошелёк, сделайте первый прогноз, позовите друга. Награда: XP и внутренний ${CUR}.',10000,'CROWN','active',now()+interval '60 days',null) returning id`);
    const qs: any[] = [
      ['connect_wallet', 'Connect wallet (signature)', 50, 100], ['first_prediction', 'Make your first prediction', 30, 100], ['refer_friend', 'Invite a friend', 100, 200],
      ['follow_x', 'Follow the Arena X account', 40, 0], ['join_tg', 'Join the Telegram community', 40, 0],
    ];
    for (const [k, t, xp, cr] of qs) await q('insert into quests(campaign_id,kind,title,xp_reward,reward_crown) values($1,$2,$3,$4,$5)', [c1.id, k, t, xp, cr]);
    const c2 = await q1(`insert into campaigns(type,title,description,reward_pool,reward_token,status,ends_at) values('predict','Weekly Prediction Cup','Недельный кубок прогнозов: очки за точные Up/Down и лиги. Топ-10 лидерборда получает ${CUR}.',5000,'CROWN','active',now()+interval '7 days') returning id`);
    await q('insert into quests(campaign_id,kind,title,xp_reward,reward_crown) values($1,$2,$3,$4,$5)', [c2.id, 'daily_checkin', 'Daily check-in', 10, 10]);
    await q('insert into quests(campaign_id,kind,title,xp_reward,reward_crown) values($1,$2,$3,$4,$5)', [c2.id, 'first_prediction', 'Play a cup round', 30, 50]);
    log('[seed] кампании созданы');
  }
}
