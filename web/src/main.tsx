import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { initTelegram, tg } from './tg';
import { APP_BASE } from './api';
import { App } from './App';
import './styles.css';

// Админка грузится отдельным чанком и только по запросу: /admin, ?page=admin, #/admin или start_param=admin
const Admin = lazy(() => import('./admin/Admin'));
const appPath = () => {
  const p = location.pathname, b = APP_BASE.replace(/\/$/, '');
  return b && p.startsWith(b) ? p.slice(b.length) || '/' : p;
};
const isAdminRoute = () =>
  /^\/admin(\/|$)/.test(appPath()) ||
  new URLSearchParams(location.search).get('page') === 'admin' ||
  /^#\/admin/.test(location.hash) || location.hash.includes('tgWebAppStartParam=admin') ||
  (tg as any)?.initDataUnsafe?.start_param === 'admin';

initTelegram();
createRoot(document.getElementById('root')!).render(
  isAdminRoute() ? <Suspense fallback={<p className="hint">Загрузка…</p>}><Admin /></Suspense> : <App />,
);
