// Вход кошельками TON (TON Connect proof) и TRON (TronLink signMessageV2).
import crypto from 'node:crypto';
import { ethers } from 'ethers';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { Cell } from '@ton/core';
import { tx, redis } from './db.ts';
import { createUser, signJwt, userView, verifyJwt } from './auth.ts';

const rate = async (k: string, max: number, sec: number) => { try { const n = await redis.incr(k); if (n === 1) await redis.expire(k, sec); return n <= max; } catch { return true; } };
const DOMAIN = () => process.env.APP_DOMAIN || 'app.arena.babayoga.pro';
const sha256 = (b: Buffer | Uint8Array) => crypto.createHash('sha256').update(b).digest();

function tronAddr(evmAddr: string) {
  const raw = Buffer.concat([Buffer.from([0x41]), Buffer.from(evmAddr.slice(2), 'hex')]);
  return bs58.encode(Buffer.concat([raw, sha256(sha256(raw)).subarray(0, 4)]));
}

async function walletLogin(req: any, chain: string, addr: string, sig: string) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); const dj = m && verifyJwt(m[1]); const link = dj ? dj.sub : 0;
  const r = await tx(async (c) => {
    const w = (await c.query('select user_id from wallets where chain=$1 and address=$2', [chain, addr])).rows[0];
    if (w) return { uid: w.user_id as number, isNew: false };
    let uid = link, isNew = false;
    if (!uid) { const u = await createUser(c, { handle: chain[0] + addr.slice(0, 7), ref: req.body?.ref, country: req.headers['cf-ipcountry'] as string }); uid = u.id; isNew = true; }
    await c.query('insert into wallets(user_id,chain,address,verified_sig) values($1,$2,$3,$4)', [uid, chain, addr, sig.slice(0, 300)]);
    await c.query('insert into auth_methods(user_id,type,ref) values($1,$2,$3) on conflict do nothing', [uid, 'wallet', `${chain}:${addr}`]);
    return { uid: uid!, isNew };
  });
  const u = await userView(r.uid);
  return { token: signJwt(r.uid, u!.role), user: u, isNew: r.isNew };
}

export function wallets2Routes(app: any) {
  const S = (summary: string) => ({ schema: { tags: ['auth'], summary } });

  app.post('/auth/ton/payload', S('TON Connect: одноразовый payload для ton_proof'), async (req: any, reply: any) => {
    if (!(await rate(`ea:tonp:${req.ip}`, 30, 600))) return reply.code(429).send({ error: 'too_many_requests' });
    const payload = crypto.randomBytes(16).toString('hex');
    await redis.set(`ea:tonp:${payload}`, '1', 'EX', 300);
    return { payload };
  });
  app.post('/auth/ton/verify', S('TON Connect: проверка ton_proof, вернуть JWT'), async (req: any, reply: any) => {
    const { account, proof } = req.body || {};
    try {
      if (!account?.address || !account?.publicKey || !account?.walletStateInit || !proof?.signature || !proof?.payload) return reply.code(400).send({ error: 'bad_request' });
      if (!(await redis.del(`ea:tonp:${proof.payload}`))) return reply.code(400).send({ error: 'payload_expired' });
      const dom = String(proof.domain?.value || '');
      if (dom !== DOMAIN() && dom !== 'localhost') return reply.code(401).send({ error: 'bad_domain' });
      if (Math.abs(Date.now() / 1000 - Number(proof.timestamp)) > 600) return reply.code(401).send({ error: 'proof_expired' });
      const [wcs, hashHex] = String(account.address).split(':'); const wc = Number(wcs);
      const pub = Buffer.from(String(account.publicKey), 'hex');
      const cell = Cell.fromBase64(String(account.walletStateInit));
      if (cell.hash().toString('hex') !== hashHex) return reply.code(401).send({ error: 'address_mismatch' });
      if (!Buffer.from(String(account.walletStateInit), 'base64').includes(pub)) return reply.code(401).send({ error: 'pubkey_mismatch' });
      const wcb = Buffer.alloc(4); wcb.writeInt32BE(wc);
      const ts = Buffer.alloc(8); ts.writeBigUInt64LE(BigInt(proof.timestamp));
      const dl = Buffer.alloc(4); dl.writeUInt32LE(Buffer.byteLength(dom));
      const msg = Buffer.concat([Buffer.from('ton-proof-item-v2/'), wcb, Buffer.from(hashHex, 'hex'), dl, Buffer.from(dom), ts, Buffer.from(proof.payload)]);
      const full = sha256(Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), sha256(msg)]));
      if (!nacl.sign.detached.verify(full, new Uint8Array(Buffer.from(proof.signature, 'base64')), new Uint8Array(pub))) return reply.code(401).send({ error: 'bad_signature' });
      return await walletLogin(req, 'ton', `${wc}:${hashHex}`, proof.signature);
    } catch (e: any) { return reply.code(400).send({ error: 'bad_proof' }); }
  });

  app.post('/auth/tron/nonce', S('TRON: сообщение для подписи'), async (req: any, reply: any) => {
    const address = String(req.body?.address || '');
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)) return reply.code(400).send({ error: 'bad_address' });
    if (!(await rate(`ea:trn:${req.ip}`, 30, 600))) return reply.code(429).send({ error: 'too_many_requests' });
    const nonce = crypto.randomBytes(12).toString('hex');
    const message = `CRYPTO ARENA wants you to sign in with your TRON account.\n\nAddress: ${address}\nNonce: ${nonce}\nIssued At: ${new Date().toISOString()}\n\nThis signature does not trigger any transaction or cost.`;
    await redis.set(`ea:trnn:${nonce}`, JSON.stringify({ address, message }), 'EX', 300);
    return { nonce, message };
  });
  app.post('/auth/tron/verify', S('TRON: проверка подписи signMessageV2'), async (req: any, reply: any) => {
    const { nonce, signature } = req.body || {};
    const raw = nonce && (await redis.get(`ea:trnn:${nonce}`));
    if (!raw || !signature) return reply.code(400).send({ error: 'nonce_expired' });
    await redis.del(`ea:trnn:${nonce}`);
    const n = JSON.parse(raw);
    try {
      const sig = String(signature).startsWith('0x') ? String(signature) : '0x' + signature;
      const rec = ethers.verifyMessage(n.message, sig);
      if (tronAddr(rec) !== n.address) return reply.code(401).send({ error: 'bad_signature' });
    } catch { return reply.code(401).send({ error: 'bad_signature' }); }
    return walletLogin(req, 'tron', n.address, String(signature));
  });
}
