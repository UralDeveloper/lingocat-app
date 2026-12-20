import { req } from '../api';

export interface Ex { id: number; lessonId: number; type: string; prompt: string; payload: any; audioUrl: string | null; order: number }
export interface TreeCourse { id: number; title: string; level: string; description: string | null; units: { id: number; title: string; order: number; lessons: { id: number; title: string; order: number; xpReward: number }[] }[] }
export interface Vocab { id: number; word: string; translation: string; transcription: string | null; example: string | null; audioUrl: string | null }
export interface AdminUser { id: number; tgId: number; username: string | null; firstName: string | null; xp: number; streak: number; lastActiveDate: string | null; muted: boolean; isAdmin: boolean; premiumUntil: number | null }

export const adm = {
  me: () => req<{ admin: boolean }>('GET', '/admin/me'),
  logout: () => req<{ ok: boolean }>('POST', '/admin/logout'),
  loginStart: () => req<{ code: string; link: string; expiresIn: number }>('POST', '/admin/login/start'),
  loginPoll: (code: string) => req<{ status: 'pending' | 'ok'; token?: string }>('POST', '/admin/login/poll', { code }),
  stats: () => req<{ users: number; active7d: number; lessonsCompleted: number; premium: number; adRewards: number }>('GET', '/admin/stats'),
  tree: () => req<TreeCourse[]>('GET', '/admin/tree'),
  lesson: (id: number) => req<{ id: number; title: string; theory: string | null; xpReward: number; exercises: Ex[] }>('GET', `/admin/lessons/${id}`),
  create: (kind: string, body: unknown) => req<any>('POST', `/admin/${kind}`, body),
  update: (kind: string, id: number, body: unknown) => req<any>('PATCH', `/admin/${kind}/${id}`, body),
  remove: (kind: string, id: number) => req<any>('DELETE', `/admin/${kind}/${id}`),
  vocab: (q: string, offset: number) => req<{ total: number; items: Vocab[] }>('GET', `/admin/vocab?q=${encodeURIComponent(q)}&offset=${offset}&limit=30`),
  users: (q: string, offset: number) => req<{ total: number; items: AdminUser[] }>('GET', `/admin/users?q=${encodeURIComponent(q)}&offset=${offset}&limit=30`),
  grant: (id: number, days: number) => req<any>('POST', `/admin/users/${id}/premium`, { days }),
  revoke: (id: number) => req<any>('DELETE', `/admin/users/${id}/premium`),
  upload: (file: File) => { const f = new FormData(); f.append('file', file); return req<{ url: string }>('POST', '/admin/audio', f); },
  broadcast: (text: string, userIds?: number[]) => req<any>('POST', '/admin/broadcast', { text, userIds }),
  broadcastState: () => req<{ total: number; sent: number; failed: number; done: boolean }>('GET', '/admin/broadcast'),
};

export const errText = (e: any) => {
  const d = e?.data;
  if (d?.details?.length) return d.details.map((x: any) => x.message).join('; ');
  return ({ file_too_large: 'Файл больше 2 МБ', only_mp3_ogg: 'Нужен mp3 или ogg', busy: 'Рассылка уже идёт', conflict: 'Такая запись уже есть', forbidden: 'Нет доступа', rate_limited: 'Слишком много запросов, подождите минуту' } as Record<string, string>)[d?.error] ?? d?.error ?? 'Ошибка';
};
