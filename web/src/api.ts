import { tg } from './tg';

let token = '';
export const setToken = (t: string) => { token = t; };

export class ApiError extends Error {
  constructor(public status: number, public data: any) { super(data?.error ?? `HTTP ${status}`); }
}

// База берётся из base сборки: на корне '/api', под подпутём '/tgLang/api'
export const APP_BASE: string = import.meta.env.BASE_URL;
const BASE: string = import.meta.env.VITE_API_URL ?? `${APP_BASE}api`;

// Относительные адреса аудио (/audio/...) ведут на сервер API
export const assetUrl = (u: string | null | undefined) => (u && u.startsWith('/') ? BASE + u : u ?? '');

export async function req<T>(method: string, path: string, body?: unknown | FormData): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(form || body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export const api = {
  async login(): Promise<Me> {
    const payload = tg?.initData ? { initData: tg.initData } : { dev: true };
    const r = await req<{ token: string; me: Me }>('POST', '/auth', payload);
    token = r.token;
    return r.me;
  },
  me: () => req<Me>('GET', '/me'),
  courses: () => req<Course[]>('GET', '/courses'),
  lesson: (id: number) => req<Lesson>('GET', `/lessons/${id}`),
  complete: (id: number, correct: number, total: number) =>
    req<{ xpEarned: number; streak: number; me: Me }>('POST', `/lessons/${id}/complete`, { correct, total }),
  due: () => req<ReviewCard[]>('GET', '/review/due'),
  answer: (cardId: number, rating: number) => req('POST', '/review/answer', { cardId, rating }),
  invoice: () => req<{ link: string }>('POST', '/premium/invoice'),
  adReward: () => req<Me>('POST', '/ads/reward'),
};

export interface Me {
  id: number; firstName: string | null; xp: number; streak: number;
  premium: { active: boolean; until: number | null };
  energy: { unlimited: boolean; total: number; used: number; left: number | null };
  adsLeft: number; isAdmin?: boolean;
}
export interface Course { id: number; title: string; level: string; units: { id: number; title: string; lessons: { id: number; title: string; xpReward: number; completed: boolean }[] }[] }
export interface Exercise { id: number; type: string; prompt: string; payload: any; audioUrl: string | null }
export interface Lesson { id: number; title: string; theory: string | null; xpReward: number; exercises: Exercise[] }
export interface ReviewCard { cardId: number; state: number; vocab: { word: string; translation: string; transcription: string | null; example: string | null; audioUrl: string | null } }
