import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyInitData } from '../src/lib/initData.js';

const TOKEN = '123456:TEST_TOKEN';

function sign(fields: Record<string, string>, token = TOKEN) {
  const check = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(check).digest('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
}

const now = Math.floor(Date.now() / 1000);
const user = JSON.stringify({ id: 42, first_name: 'Ann' });

describe('verifyInitData', () => {
  it('принимает корректную подпись', () => {
    const r = verifyInitData(sign({ auth_date: String(now), user, query_id: 'q' }), TOKEN);
    expect(r.user.id).toBe(42);
  });
  it('отклоняет чужой токен', () => {
    expect(() => verifyInitData(sign({ auth_date: String(now), user }, 'other:token'), TOKEN)).toThrow();
  });
  it('отклоняет изменённые данные', () => {
    const d = sign({ auth_date: String(now), user }).replace('Ann', 'Eve');
    expect(() => verifyInitData(d, TOKEN)).toThrow();
  });
  it('отклоняет просроченный auth_date (>24ч)', () => {
    expect(() => verifyInitData(sign({ auth_date: String(now - 25 * 3600), user }), TOKEN)).toThrow('expired');
  });
  it('отклоняет пустую строку и отсутствие hash', () => {
    expect(() => verifyInitData('', TOKEN)).toThrow();
    expect(() => verifyInitData('auth_date=1', TOKEN)).toThrow();
  });
});
