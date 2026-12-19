// ТОЛЬКО для воркера exchange-sync. API-процесс этот файл не импортирует.
import crypto from 'node:crypto';
import { masterKey } from './vault.ts';
export function open(blob: string, aad: string): any {
  const [v, iv, tag, ct] = blob.split('.');
  if (v !== 'v1') throw new Error('vault_format');
  const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64url')); d.setAAD(Buffer.from(aad)); d.setAuthTag(Buffer.from(tag, 'base64url'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8'));
}
