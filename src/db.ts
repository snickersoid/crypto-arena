import pg from 'pg';
import { Redis } from 'ioredis';
import fs from 'node:fs';
pg.types.setTypeParser(1700, (v: string) => parseFloat(v));
pg.types.setTypeParser(20, (v: string) => parseInt(v, 10));
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 12 });
export const redis = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6390', { maxRetriesPerRequest: 2, lazyConnect: false });
redis.on('error', () => {});
export const q = (text: string, params?: any[]): Promise<any[]> => pool.query(text, params).then((r) => r.rows);
export const q1 = async (text: string, params?: any[]) => (await q(text, params))[0];
export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try { await c.query('BEGIN'); const r = await fn(c); await c.query('COMMIT'); return r; }
  catch (e) { try { await c.query('ROLLBACK'); } catch {} throw e; }
  finally { c.release(); }
}
export async function migrate() {
  for (let i = 0; i < 30; i++) {
    try { await pool.query('select 1'); break; } catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  await pool.query(fs.readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8'));
}
export async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  try { const v = await redis.get(key); if (v) return JSON.parse(v); } catch {}
  const r = await fn();
  try { await redis.set(key, JSON.stringify(r), 'EX', ttl); } catch {}
  return r;
}
export const log = (...a: any[]) => console.log(new Date().toISOString(), ...a);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
