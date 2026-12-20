import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

const N = 16384, R = 8, P = 1, KEYLEN = 64;
export const MIN_PASSWORD = 12;
export const MAX_PASSWORD = 200;

const scrypt = (pw: string, salt: Buffer, n: number, r: number, p: number, len: number) =>
  new Promise<Buffer>((ok, fail) => scryptCb(pw.normalize('NFKC'), salt, len, { N: n, r, p, maxmem: 128 * n * r * 2 }, (e, k) => (e ? fail(e) : ok(k))));

// Формат: scrypt$N$r$p$соль$хэш (base64)
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, N, R, P, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !hash) return false;
  const want = Buffer.from(hash, 'base64');
  const got = await scrypt(pw, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Для неизвестного логина считаем хэш впустую, чтобы время ответа не выдавало существование логина
let dummy: Promise<string> | null = null;
export async function dummyVerify(pw: string) {
  dummy ??= hashPassword(randomBytes(16).toString('hex'));
  await verifyPassword(pw, await dummy);
}

export function passwordProblem(pw: string): string | null {
  if (pw.length < MIN_PASSWORD) return 'password_too_short';
  if (pw.length > MAX_PASSWORD) return 'password_too_long';
  return null;
}
