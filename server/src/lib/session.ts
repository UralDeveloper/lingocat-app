import { SignJWT, jwtVerify } from 'jose';

const key = (s: string) => new TextEncoder().encode(s);

export function signSession(userId: number, secret: string, opts: { ttl?: string; jti?: string } = {}) {
  const jwt = new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId)).setIssuedAt().setExpirationTime(opts.ttl ?? '7d');
  if (opts.jti) jwt.setJti(opts.jti);
  return jwt.sign(key(secret));
}

export async function readSessionFull(token: string, secret: string): Promise<{ userId: number; jti?: string }> {
  const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
  return { userId: Number(payload.sub), jti: payload.jti };
}

export async function readSession(token: string, secret: string): Promise<number> {
  return (await readSessionFull(token, secret)).userId;
}
