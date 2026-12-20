export class ApiError extends Error {
  constructor(public status: number, public data: any) { super(data?.error ?? `HTTP ${status}`); }
}

// База из base сборки: на корне '/api', под подпутём '/tgLang/api'
export const APP_BASE: string = import.meta.env.BASE_URL;
const BASE: string = `${APP_BASE}api`;

// Относительные адреса аудио (/audio/...) ведут на сервер API
export const assetUrl = (u: string | null | undefined) => (u && u.startsWith('/') ? BASE + u : u ?? '');

// Сессия живёт в httpOnly cookie; заголовок X-Requested-With обязателен для изменяющих запросов (защита от CSRF)
let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (f: () => void) => { onUnauthorized = f; };

export async function req<T>(method: string, path: string, body?: unknown | FormData): Promise<T> {
  const form = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'x-requested-with': 'lingocat-admin', ...(form || body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/admin/login') && !path.startsWith('/admin/state')) onUnauthorized();
    throw new ApiError(res.status, data);
  }
  return data as T;
}
