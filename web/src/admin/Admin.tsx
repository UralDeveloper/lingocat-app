import { useCallback, useEffect, useState } from 'react';
import { APP_BASE, setUnauthorizedHandler } from './http';
import { LoginForm, SetupForm } from './Auth';
import { Account } from './Account';
import { adm, errText, type AdminUser } from './adminApi';
import { Content } from './Content';
import { VocabTab } from './Vocab';
import './admin.css';

const TABS = [['stats', 'Статистика'], ['content', 'Контент'], ['vocab', 'Слова'], ['users', 'Пользователи'], ['broadcast', 'Рассылка'], ['account', 'Аккаунт']] as const;
type Tab = (typeof TABS)[number][0];

export default function Admin() {
  const [state, setState] = useState<'load' | 'setup' | 'login' | 'ok' | 'error'>('load');
  const [setupAvailable, setSetupAvailable] = useState(true);
  const [tab, setTab] = useState<Tab>('stats');
  const [selected, setSelected] = useState<Map<number, string>>(new Map());

  const check = useCallback(() => adm.state().then((s) => {
    setSetupAvailable(s.setupAvailable);
    setState(s.setupRequired && !s.authenticated ? 'setup' : s.authenticated ? 'ok' : 'login');
  }).catch(() => setState('error')), []);

  useEffect(() => { check(); }, [check]);
  // сессия закончилась или отозвана: на форму входа
  useEffect(() => { setUnauthorizedHandler(() => setState('login')); }, []);

  const logout = async () => {
    try { await adm.logout(); } catch { /* сессия могла уже истечь */ }
    setTab('stats'); setState('login');
  };

  if (state === 'load') return <div className="adm"><p className="hint">Загрузка…</p></div>;
  if (state === 'error') return <div className="adm"><div className="card">Не удалось связаться с сервером. <button onClick={check}>Повторить</button></div></div>;
  if (state === 'setup') return <SetupForm available={setupAvailable} onDone={() => { setTab('stats'); setState('ok'); }} />;
  if (state === 'login') return <LoginForm onDone={() => { setTab('stats'); setState('ok'); }} />;
  return (
    <div className="adm">
      <header className="a-head">
        <b>Админка</b>
        <span className="a-links"><a href={APP_BASE}>В приложение</a><button className="ghost" onClick={logout}>Выйти</button></span>
      </header>
      <nav className="a-tabs">
        {TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
      <main>
        {tab === 'stats' && <Stats />}
        {tab === 'content' && <Content />}
        {tab === 'vocab' && <VocabTab />}
        {tab === 'users' && <Users selected={selected} setSelected={setSelected} />}
        {tab === 'broadcast' && <Broadcast selected={selected} clear={() => setSelected(new Map())} />}
        {tab === 'account' && <Account onLogout={logout} />}
      </main>
    </div>
  );
}

function Stats() {
  const [s, setS] = useState<Awaited<ReturnType<typeof adm.stats>> | null>(null);
  useEffect(() => { adm.stats().then(setS); }, []);
  if (!s) return <p className="hint">Загрузка…</p>;
  const items: [string, number][] = [['Пользователей', s.users], ['Активных за 7 дней', s.active7d], ['Уроков пройдено', s.lessonsCompleted], ['Premium', s.premium], ['Наград за рекламу', s.adRewards]];
  return <div className="a-grid">{items.map(([l, n]) => <div className="card center" key={l}><b className="big2">{n}</b><div className="hint">{l}</div></div>)}</div>;
}

type Sel = { selected: Map<number, string>; setSelected: (m: Map<number, string>) => void };

function Users({ selected, setSelected }: Sel) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [days, setDays] = useState('30');
  const [err, setErr] = useState('');
  const load = useCallback(async (append = false, from = 0) => {
    try { const r = await adm.users(q, from); setTotal(r.total); setItems((c) => append ? [...c, ...r.items] : r.items); } catch (e) { setErr(errText(e)); }
  }, [q]);
  useEffect(() => { const t = setTimeout(() => load(), 250); return () => clearTimeout(t); }, [load]);
  const act = async (f: () => Promise<unknown>) => { try { await f(); setErr(''); load(); } catch (e) { setErr(errText(e)); } };
  const toggle = (u: AdminUser) => { const m = new Map(selected); m.has(u.id) ? m.delete(u.id) : m.set(u.id, u.username ?? u.firstName ?? String(u.tgId)); setSelected(m); };
  return (
    <div>
      <input placeholder="Поиск: имя, @username или Telegram ID" value={q} onChange={(e) => setQ(e.target.value)} />
      <p className="hint">Найдено: {total}. Выбрано для рассылки: {selected.size}</p>
      {err && <p className="a-err">{err}</p>}
      {items.map((u) => (
        <div className="card" key={u.id}>
          <label className="a-line"><input type="checkbox" checked={selected.has(u.id)} onChange={() => toggle(u)} />
            <b className="a-grow">{u.firstName ?? '—'} {u.username && <span className="hint">@{u.username}</span>}</b></label>
          <div className="hint">ID {u.tgId} · XP {u.xp} · серия {u.streak} · был {u.lastActiveDate ?? '—'}{u.muted ? ' · без напоминаний' : ''}</div>
          <div className="a-line" style={{ marginTop: 8 }}>
            {u.premiumUntil
              ? <><span className="a-grow">Premium до {new Date(u.premiumUntil).toLocaleDateString('ru-RU')}</span><button className="ghost" onClick={() => act(() => adm.revoke(u.id))}>Снять</button></>
              : <span className="a-grow hint">Без premium</span>}
            <input className="a-days" type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Дней" />
            <button onClick={() => act(() => adm.grant(u.id, Number(days)))}>Выдать</button>
          </div>
        </div>
      ))}
      {items.length < total && <button className="ghost block" onClick={() => load(true, items.length)}>Ещё</button>}
    </div>
  );
}

function Broadcast({ selected, clear }: { selected: Map<number, string>; clear: () => void }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'all' | 'sel'>(selected.size ? 'sel' : 'all');
  const [job, setJob] = useState<Awaited<ReturnType<typeof adm.broadcastState>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!job || job.done) return;
    const t = setInterval(() => adm.broadcastState().then(setJob).catch(() => {}), 1000);
    return () => clearInterval(t);
  }, [job]);
  const send = async () => {
    const n = mode === 'sel' ? selected.size : 'всем';
    if (mode === 'sel' && !selected.size) return setErr('Никто не выбран: отметьте пользователей во вкладке «Пользователи»');
    if (!confirm(`Отправить сообщение (${n})?`)) return;
    try { setJob(await adm.broadcast(text, mode === 'sel' ? [...selected.keys()] : undefined)); setErr(''); } catch (e) { setErr(errText(e)); }
  };
  return (
    <div className="a-form">
      <label>Текст сообщения<textarea rows={6} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label className="a-line"><input type="radio" checked={mode === 'all'} onChange={() => setMode('all')} /> Всем пользователям</label>
      <label className="a-line"><input type="radio" checked={mode === 'sel'} onChange={() => setMode('sel')} /> Выбранным ({selected.size})
        {selected.size > 0 && <button className="ghost" onClick={clear}>сбросить</button>}</label>
      {err && <p className="a-err">{err}</p>}
      <button disabled={!text.trim() || (!!job && !job.done)} onClick={send}>Отправить</button>
      {job && <p className="hint">Отправлено {job.sent} из {job.total}, ошибок {job.failed}{job.done ? ' · готово' : '…'}</p>}
    </div>
  );
}
