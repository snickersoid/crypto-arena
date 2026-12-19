import { q } from '../db.ts';
const DDL = `
create table if not exists exchange_accounts(
  id bigserial primary key, user_id bigint not null references users(id) on delete cascade,
  venue text not null, kind text not null default 'cex', label text, key_hint text,
  creds_enc text, address text, venue_uid_hash text not null, uid_source text default 'api',
  perms jsonb not null default '{}', enabled boolean not null default true, status text not null default 'pending',
  last_error text, last_sync_at timestamptz, next_sync_at timestamptz default now(), created_at timestamptz not null default now(),
  is_demo boolean not null default false);
create index if not exists exchange_accounts_user on exchange_accounts(user_id);
create unique index if not exists exchange_accounts_uid on exchange_accounts(venue, venue_uid_hash);
create table if not exists exchange_uid_lock(venue text not null, venue_uid_hash text not null, user_id bigint not null, created_at timestamptz default now(), primary key(venue, venue_uid_hash));
create table if not exists account_trades(
  id bigserial primary key, account_id bigint not null references exchange_accounts(id) on delete cascade,
  trade_id text not null, symbol text not null, side text not null, price numeric, amount numeric, cost_usd numeric, fee_usd numeric default 0,
  pnl_usd numeric, ts timestamptz not null, unique(account_id, trade_id));
create index if not exists account_trades_ts on account_trades(account_id, ts);
create table if not exists balance_snapshots(
  id bigserial primary key, account_id bigint not null references exchange_accounts(id) on delete cascade,
  ts timestamptz not null default now(), total_usd numeric not null, kind text not null default 'periodic', detail jsonb);
create index if not exists balance_snapshots_acc on balance_snapshots(account_id, ts);
`;
let done = false;
export async function ensureExchangeSchema() { if (done) return; await q(DDL); done = true; }
