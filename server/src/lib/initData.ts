import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export const INIT_DATA_TTL_SEC = 24 * 3600;

// Проверка initData по документации Telegram Mini Apps
export function verifyInitData(
  initData: string,
  botToken: string,
  opts: { nowSec?: number; ttlSec?: number } = {},
): { user: TgUser; authDate: number } {
  if (!initData || !botToken) throw new Error('empty');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) throw new Error('no hash');
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calc = createHmac('sha256', secret).update(dataCheckString).digest();
  const given = Buffer.from(hash, 'hex');
  if (given.length !== calc.length || !timingSafeEqual(given, calc)) throw new Error('bad hash');

  const authDate = Number(params.get('auth_date'));
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  if (!authDate || nowSec - authDate > (opts.ttlSec ?? INIT_DATA_TTL_SEC)) throw new Error('expired');

  const raw = params.get('user');
  if (!raw) throw new Error('no user');
  const user = JSON.parse(raw) as TgUser;
  if (!user?.id) throw new Error('no user id');
  return { user, authDate };
}
