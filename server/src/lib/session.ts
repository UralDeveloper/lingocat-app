import { SignJWT, jwtVerify } from 'jose';

const key = (s: string) => new TextEncoder().encode(s);

export function signSession(userId: number, secret: string, opts: { ttl?: string } = {}) {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId)).setIssuedAt().setExpirationTime(opts.ttl ?? '7d').sign(key(secret));
}

export async function readSession(token: string, secret: string): Promise<number> {
  const { payload } = await jwtVerify(token, key(secret), { algorithms: ['HS256'] });
  return Number(payload.sub);
}
