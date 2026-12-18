// Port of the iCTRL v1 envelope (vendor/iCTRL/Scripts/ictrl_rpc.py in Stardive, Apache-2.0,
// (c) OpenMinis). All request-path crypto is HMAC-SHA256; X25519 only for LAN pairing.
import { createHmac, createHash, randomBytes, timingSafeEqual, generateKeyPairSync, diffieHellman, createPublicKey, createPrivateKey, KeyObject } from "node:crypto";

export const LABEL_MAC = Buffer.from("ictrl-v1|mac");
export const LABEL_ENC_REQ = Buffer.from("ictrl-v1|enc-req");
export const LABEL_ENC_RESP = Buffer.from("ictrl-v1|enc-resp");
export const LABEL_PAIR = Buffer.from("ictrl-pair");
export const LABEL_WRAP = Buffer.from("ictrl-wrap");

export const hmac = (key: Buffer, data: Buffer): Buffer => createHmac("sha256", key).update(data).digest();

/** PRF-CTR keystream: block_i = HMAC(key, nonce || be32(i)), XORed with data. */
export function keystreamXor(key: Buffer, nonce: Buffer, data: Buffer): Buffer {
  const out = Buffer.allocUnsafe(data.length);
  const ctr = Buffer.alloc(4);
  for (let off = 0, i = 0; off < data.length; i++, off += 32) {
    ctr.writeUInt32BE(i);
    const block = createHmac("sha256", key).update(nonce).update(ctr).digest();
    const n = Math.min(32, data.length - off);
    for (let j = 0; j < n; j++) out[off + j] = data[off + j] ^ block[j];
  }
  return out;
}

export interface KeyRecord { tok: string; key: string; client_name?: string; expires?: unknown; device_id?: string }

export function recordFromKey(key: Buffer, clientName?: string): KeyRecord {
  return { tok: createHash("sha256").update(key).digest().subarray(0, 4).toString("hex"), key: key.toString("hex"), client_name: clientName };
}

export interface Envelope { v: 1; tok: string; ts: number; nonce: string; ct: string; tag: string }

export function sealRequest(rec: KeyRecord, body: object, now = Math.floor(Date.now() / 1000), nonce = randomBytes(16)): { env: Envelope; nonce: Buffer } {
  const key = Buffer.from(rec.key, "hex");
  const plain = Buffer.from(JSON.stringify(body));
  const kEnc = hmac(key, Buffer.concat([LABEL_ENC_REQ, nonce]));
  const kMac = hmac(key, Buffer.concat([LABEL_MAC, nonce]));
  const ct = keystreamXor(kEnc, nonce, plain);
  const ts = Buffer.alloc(8); ts.writeBigUInt64BE(BigInt(now));
  const signed = Buffer.concat([Buffer.from("v1"), Buffer.from(rec.tok, "hex"), ts, nonce, ct]);
  const tag = hmac(kMac, signed);
  return { env: { v: 1, tok: rec.tok, ts: now, nonce: nonce.toString("hex"), ct: ct.toString("base64"), tag: tag.toString("hex") }, nonce };
}

export function openResponse(rec: KeyRecord, nonce: Buffer, resp: { ct: string; tag: string }): unknown {
  const key = Buffer.from(rec.key, "hex");
  const kMac = hmac(key, Buffer.concat([LABEL_MAC, nonce]));
  const ct = Buffer.from(resp.ct, "base64");
  const expect = hmac(kMac, Buffer.concat([Buffer.from("resp"), nonce, ct]));
  const got = Buffer.from(resp.tag, "hex");
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) throw new Error("iCTRL response MAC mismatch");
  const kEncResp = hmac(key, Buffer.concat([LABEL_ENC_RESP, nonce]));
  return JSON.parse(keystreamXor(kEncResp, nonce, ct).toString("utf8"));
}

// --- server side (used by the fake runner in tests, and by the relay self-check) ---
export function openRequest(rec: KeyRecord, env: Envelope, now = Math.floor(Date.now() / 1000)): { body: any; nonce: Buffer } {
  if (env.v !== 1 || env.tok !== rec.tok) throw new Error("bad token");
  if (Math.abs(now - env.ts) > 120) throw new Error("clock skew");
  const key = Buffer.from(rec.key, "hex");
  const nonce = Buffer.from(env.nonce, "hex");
  const ct = Buffer.from(env.ct, "base64");
  const kMac = hmac(key, Buffer.concat([LABEL_MAC, nonce]));
  const ts = Buffer.alloc(8); ts.writeBigUInt64BE(BigInt(env.ts));
  const expect = hmac(kMac, Buffer.concat([Buffer.from("v1"), Buffer.from(env.tok, "hex"), ts, nonce, ct]));
  const got = Buffer.from(env.tag, "hex");
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) throw new Error("bad tag");
  const kEnc = hmac(key, Buffer.concat([LABEL_ENC_REQ, nonce]));
  return { body: JSON.parse(keystreamXor(kEnc, nonce, ct).toString("utf8")), nonce };
}

export function sealResponse(rec: KeyRecord, nonce: Buffer, body: object): { ct: string; tag: string } {
  const key = Buffer.from(rec.key, "hex");
  const kEnc = hmac(key, Buffer.concat([LABEL_ENC_RESP, nonce]));
  const ct = keystreamXor(kEnc, nonce, Buffer.from(JSON.stringify(body)));
  const kMac = hmac(key, Buffer.concat([LABEL_MAC, nonce]));
  return { ct: ct.toString("base64"), tag: hmac(kMac, Buffer.concat([Buffer.from("resp"), nonce, ct])).toString("hex") };
}

// --- X25519 pairing ---
const X25519_SPKI_PREFIX = Buffer.from("302a300506032b656e032100", "hex");
const X25519_PKCS8_PREFIX = Buffer.from("302e020100300506032b656e04220420", "hex");
export function x25519Keypair(): { priv: KeyObject; pub: Buffer } {
  const { privateKey, publicKey } = generateKeyPairSync("x25519");
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(X25519_SPKI_PREFIX.length);
  return { priv: privateKey, pub: Buffer.from(raw) };
}
export function x25519Shared(priv: KeyObject, peerRaw: Buffer): Buffer {
  const pub = createPublicKey({ key: Buffer.concat([X25519_SPKI_PREFIX, peerRaw]), format: "der", type: "spki" });
  return diffieHellman({ privateKey: priv, publicKey: pub });
}
export function x25519FromRaw(raw: Buffer): KeyObject {
  return createPrivateKey({ key: Buffer.concat([X25519_PKCS8_PREFIX, raw]), format: "der", type: "pkcs8" });
}
export function unwrapPairKey(shared: Buffer, clientPub: Buffer, devicePub: Buffer, tokenCt: Buffer): Buffer {
  const kWrap = hmac(shared, Buffer.concat([LABEL_PAIR, clientPub, devicePub]));
  const pad = hmac(kWrap, LABEL_WRAP);
  return Buffer.from(tokenCt.map((b, i) => b ^ pad[i]));
}
export const fingerprint = (pub: Buffer) => createHash("sha256").update(pub).digest("hex").slice(0, 8);
