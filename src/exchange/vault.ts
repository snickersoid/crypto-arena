// Хранилище ключей: AES-256-GCM, мастер-ключ в файле 600 вне БД. seal/uidHash — для API; расшифровка (open) вынесена в vault-open.ts и импортируется ТОЛЬКО воркером.
import crypto from 'node:crypto';
import fs from 'node:fs';
const KEYFILE = process.env.EXCH_KEY_FILE || '/run/secrets/arena-exch.key';
let master: Buffer | null = null;
export function masterKey(): Buffer {
  if (master) return master;
  const b = Buffer.from(fs.readFileSync(KEYFILE, 'utf8').trim(), 'hex');
  if (b.length !== 32) throw new Error('vault_key_bad');
  return (master = b);
}
export const vaultReady = () => { try { masterKey(); return true; } catch { return false; } };
const b64 = (b: Buffer) => b.toString('base64url');
export function seal(obj: any, aad: string): string {
  const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv); c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return ['v1', b64(iv), b64(c.getAuthTag()), b64(ct)].join('.');
}
export function uidHash(venue: string, uid: string): string {
  const pepper = Buffer.from(crypto.hkdfSync('sha256', masterKey(), Buffer.alloc(0), 'arena-exch-uid-hash', 32));
  return crypto.createHmac('sha256', pepper).update(`${venue}:${uid}`).digest('hex');
}
