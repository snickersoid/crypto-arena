-- CRYPTO ARENA: схема (PLAN §3). Идемпотентна, применяется при старте api.
CREATE TABLE IF NOT EXISTS users(
  id bigserial PRIMARY KEY, handle text UNIQUE, role text NOT NULL DEFAULT 'user', locale text DEFAULT 'en', country text,
  banned boolean NOT NULL DEFAULT false, is_demo boolean NOT NULL DEFAULT false,
  referral_code text UNIQUE NOT NULL, referred_by bigint REFERENCES users(id),
  balance_crown numeric(20,4) NOT NULL DEFAULT 0 CHECK (balance_crown >= 0),
  last_daily date, daily_streak int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS auth_methods(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), type text NOT NULL, ref text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(type, ref));
CREATE TABLE IF NOT EXISTS wallets(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), chain text NOT NULL, address text NOT NULL,
  verified_sig text, label text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(chain, address));
CREATE TABLE IF NOT EXISTS device_fingerprints(
  user_id bigint NOT NULL REFERENCES users(id), fp text NOT NULL, ip text, first_seen timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, fp));

CREATE TABLE IF NOT EXISTS seasons(id serial PRIMARY KEY, name text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS xp_ledger(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), delta int NOT NULL, reason text NOT NULL,
  ref text NOT NULL DEFAULT '', season_id int REFERENCES seasons(id), ts timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, reason, ref));
CREATE INDEX IF NOT EXISTS xp_ledger_season ON xp_ledger(season_id, user_id);
CREATE INDEX IF NOT EXISTS xp_ledger_ts ON xp_ledger(ts);
CREATE TABLE IF NOT EXISTS user_stats(
  user_id bigint PRIMARY KEY REFERENCES users(id), xp bigint NOT NULL DEFAULT 0, level int NOT NULL DEFAULT 1,
  reputation int NOT NULL DEFAULT 0, volume_30d numeric NOT NULL DEFAULT 0, pred_total int NOT NULL DEFAULT 0, pred_wins int NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS leaderboard_snapshots(id bigserial PRIMARY KEY, season_id int, board text, ts timestamptz DEFAULT now(), rows jsonb);

CREATE TABLE IF NOT EXISTS tokens(
  id bigserial PRIMARY KEY, symbol text NOT NULL, name text, chain text NOT NULL DEFAULT '', address text NOT NULL DEFAULT '',
  ext_id text UNIQUE, cg_id text, cmc_id text, logo text, tags text[] NOT NULL DEFAULT '{}', rank int,
  price numeric, mcap numeric, vol24h numeric, ch1h numeric, ch24 numeric, ch7d numeric, spark jsonb, liq_usd numeric,
  listed_at timestamptz, trending_rank int, source text, updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS tokens_chain_addr ON tokens(chain, address) WHERE address <> '';
CREATE INDEX IF NOT EXISTS tokens_symbol ON tokens(symbol);
CREATE TABLE IF NOT EXISTS token_prices(token_id bigint NOT NULL REFERENCES tokens(id) ON DELETE CASCADE, ts timestamptz NOT NULL, price numeric, mcap numeric, vol24h numeric, PRIMARY KEY(token_id, ts));
CREATE TABLE IF NOT EXISTS pools(id bigserial PRIMARY KEY, token_id bigint REFERENCES tokens(id) ON DELETE CASCADE, dex text, pair_address text, liq_usd numeric, age_h numeric, risk_score int, UNIQUE(token_id, pair_address));
CREATE TABLE IF NOT EXISTS watchlists(user_id bigint NOT NULL REFERENCES users(id), token_id bigint NOT NULL REFERENCES tokens(id) ON DELETE CASCADE, created_at timestamptz DEFAULT now(), PRIMARY KEY(user_id, token_id));
CREATE TABLE IF NOT EXISTS token_scores(token_id bigint NOT NULL REFERENCES tokens(id) ON DELETE CASCADE, meme_score int, rug_risk int, ts timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS campaigns(
  id bigserial PRIMARY KEY, advertiser_id bigint, type text NOT NULL DEFAULT 'quest', title text NOT NULL, description text,
  rules_json jsonb NOT NULL DEFAULT '{}', reward_pool numeric NOT NULL DEFAULT 0, reward_token text DEFAULT 'CROWN', chain text,
  escrow_ref text, starts_at timestamptz DEFAULT now(), ends_at timestamptz, status text NOT NULL DEFAULT 'active',
  mr_campaign_id bigint UNIQUE, hero text, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS quests(
  id bigserial PRIMARY KEY, campaign_id bigint NOT NULL REFERENCES campaigns(id), kind text NOT NULL, title text,
  params_json jsonb NOT NULL DEFAULT '{}', xp_reward int NOT NULL DEFAULT 0, reward_crown numeric NOT NULL DEFAULT 0, cap int);
CREATE TABLE IF NOT EXISTS quest_submissions(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), quest_id bigint NOT NULL REFERENCES quests(id),
  proof_json jsonb NOT NULL DEFAULT '{}', proof_hash text, status text NOT NULL DEFAULT 'pending', antifraud_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id, quest_id));

CREATE TABLE IF NOT EXISTS reward_ledger(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), campaign_id bigint REFERENCES campaigns(id),
  amount numeric(20,4) NOT NULL, token text NOT NULL DEFAULT 'CROWN', kind text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','held','payable','paid','void')),
  hold_until timestamptz, tx text, reason text, ref text, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS reward_ledger_ref ON reward_ledger(user_id, kind, ref) WHERE ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS reward_ledger_user ON reward_ledger(user_id, id DESC);
-- append-only: удалять нельзя, менять можно только статус/tx/hold_until
CREATE OR REPLACE FUNCTION reward_ledger_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'reward_ledger is append-only'; END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.amount <> OLD.amount OR NEW.kind <> OLD.kind OR NEW.token <> OLD.token THEN RAISE EXCEPTION 'reward_ledger is append-only'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS reward_ledger_guard_t ON reward_ledger;
CREATE TRIGGER reward_ledger_guard_t BEFORE UPDATE OR DELETE ON reward_ledger FOR EACH ROW EXECUTE FUNCTION reward_ledger_guard();
CREATE TABLE IF NOT EXISTS payouts(id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), chain text, address text, amount numeric, tx text, status text NOT NULL DEFAULT 'pending', created_at timestamptz DEFAULT now());

CREATE TABLE IF NOT EXISTS prediction_rounds(
  id bigserial PRIMARY KEY, slot text NOT NULL, asset text NOT NULL, kind text NOT NULL, time_class text NOT NULL, window_sec int NOT NULL,
  entry_fee numeric NOT NULL DEFAULT 0, open_at timestamptz NOT NULL, lock_at timestamptz NOT NULL, close_at timestamptz NOT NULL,
  open_price numeric, oracle_price numeric, hi numeric, lo numeric, status text NOT NULL DEFAULT 'open',
  pool numeric NOT NULL DEFAULT 0, entries int NOT NULL DEFAULT 0, params jsonb NOT NULL DEFAULT '{}', result jsonb, settled_at timestamptz);
CREATE INDEX IF NOT EXISTS pr_status ON prediction_rounds(status, close_at);
CREATE INDEX IF NOT EXISTS pr_slot ON prediction_rounds(slot, status);
CREATE TABLE IF NOT EXISTS predictions(
  id bigserial PRIMARY KEY, user_id bigint NOT NULL REFERENCES users(id), round_id bigint NOT NULL REFERENCES prediction_rounds(id) ON DELETE CASCADE,
  choice text, target numeric, stake numeric NOT NULL, ts timestamptz NOT NULL DEFAULT now(), points int NOT NULL DEFAULT 0, payout numeric,
  status text NOT NULL DEFAULT 'open', UNIQUE(user_id, round_id));
CREATE INDEX IF NOT EXISTS predictions_user ON predictions(user_id, id DESC);
CREATE TABLE IF NOT EXISTS tournaments(id bigserial PRIMARY KEY, campaign_id bigint REFERENCES campaigns(id), venue_scope text, metric text, window_sec int, rules_json jsonb);
CREATE TABLE IF NOT EXISTS tournament_entries(id bigserial PRIMARY KEY, tournament_id bigint REFERENCES tournaments(id), user_id bigint REFERENCES users(id), baseline numeric, score numeric, rank int, flagged boolean DEFAULT false);

CREATE TABLE IF NOT EXISTS fraud_flags(id bigserial PRIMARY KEY, user_id bigint REFERENCES users(id), kind text, score int, evidence_json jsonb, ts timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_log(id bigserial PRIMARY KEY, actor text, action text, data jsonb, ts timestamptz DEFAULT now());
