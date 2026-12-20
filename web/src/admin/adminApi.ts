import { req } from './http';

export interface Ex { id: number; lessonId: number; type: string; prompt: string; payload: any; audioUrl: string | null; order: number }
export interface TreeCourse { id: number; title: string; level: string; description: string | null; units: { id: number; title: string; order: number; lessons: { id: number; title: string; order: number; xpReward: number }[] }[] }
export interface Vocab { id: number; word: string; translation: string; transcription: string | null; example: string | null; audioUrl: string | null }
export interface AdminUser { id: number; tgId: number; username: string | null; firstName: string | null; xp: number; streak: number; lastActiveDate: string | null; muted: boolean; premiumUntil: number | null }

export interface Session { id: number; createdAt: number; expiresAt: number; ip: string | null; userAgent: string | null; current: boolean }

export const adm = {
  state: () => req<{ setupRequired: boolean; setupAvailable: boolean; authenticated: boolean; login: string | null }>('GET', '/admin/state'),
  login: (login: string, password: string) => req<{ ok: boolean }>('POST', '/admin/login', { login, password }),
  setup: (code: string, login: string, password: string) => req<{ ok: boolean }>('POST', '/admin/setup', { code, login, password }),
  logout: () => req<{ ok: boolean }>('POST', '/admin/logout'),
  me: () => req<{ login: string; createdAt: number; lastLoginAt: number | null }>('GET', '/admin/me'),
  changePassword: (current: string, next: string) => req<{ ok: boolean }>('POST', '/admin/password', { current, next }),
  sessions: () => req<Session[]>('GET', '/admin/sessions'),
  endSession: (id: number) => req<{ ok: boolean }>('DELETE', `/admin/sessions/${id}`),
  stats: () => req<{ users: number; active7d: number; lessonsCompleted: number; premium: number; adRewards: number }>('GET', '/admin/stats'),
  tree: () => req<TreeCourse[]>('GET', '/admin/tree'),
  lesson: (id: number) => req<{ id: number; title: string; theory: string | null; xpReward: number; exercises: Ex[] }>('GET', `/admin/lessons/${id}`),
  create: (kind: string, body: unknown) => req<any>('POST', `/admin/${kind}`, body),
  update: (kind: string, id: number, body: unknown) => req<any>('PATCH', `/admin/${kind}/${id}`, body),
  remove: (kind: string, id: number) => req<any>('DELETE', `/admin/${kind}/${id}`),
  vocab: (q: string, offset: number, limit = 30) => req<{ total: number; items: Vocab[] }>('GET', `/admin/vocab?q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`),
  users: (q: string, offset: number, limit = 30) => req<{ total: number; items: AdminUser[] }>('GET', `/admin/users?q=${encodeURIComponent(q)}&offset=${offset}&limit=${limit}`),
  grant: (id: number, days: number) => req<any>('POST', `/admin/users/${id}/premium`, { days }),
  revoke: (id: number) => req<any>('DELETE', `/admin/users/${id}/premium`),
  upload: (file: File) => { const f = new FormData(); f.append('file', file); return req<{ url: string }>('POST', '/admin/audio', f); },
  broadcast: (text: string, userIds?: number[]) => req<any>('POST', '/admin/broadcast', { text, userIds }),
  broadcastState: () => req<{ total: number; sent: number; failed: number; done: boolean }>('GET', '/admin/broadcast'),
};

// Все страницы списка подряд (для фильтров, сортировки и экспорта на клиенте); предел защищает от бесконечного цикла
export async function loadAll<T>(page: (offset: number, limit: number) => Promise<{ total: number; items: T[] }>, limit: number, cap = 5000): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const r = await page(out.length, limit);
    out.push(...r.items);
    if (!r.items.length || out.length >= r.total || out.length >= cap) return out;
  }
}

export const errText = (e: any) => {
  const d = e?.data;
  if (d?.details?.length) return d.details.map((x: any) => x.message).join('; ');
  return ({ file_too_large: 'Файл больше 2 МБ', only_mp3_ogg: 'Нужен mp3 или ogg', busy: 'Рассылка уже идёт', conflict: 'Такая запись уже есть', forbidden: 'Нет доступа', csrf: 'Запрос отклонён, обновите страницу', unauthorized: 'Сессия закончилась, войдите заново', invalid_credentials: 'Неверный логин или пароль', too_many_attempts: 'Слишком много попыток, подождите 15 минут', bad_setup_code: 'Неверный код установки', already_configured: 'Администратор уже создан, обновите страницу', bad_login: 'Логин: 3-32 символа, латиница, цифры, . _ -', password_too_short: 'Пароль короче 12 символов', password_too_long: 'Пароль слишком длинный', same_password: 'Новый пароль совпадает с текущим', wrong_password: 'Текущий пароль неверный' } as Record<string, string>)[d?.error] ?? d?.error ?? 'Ошибка';
};
