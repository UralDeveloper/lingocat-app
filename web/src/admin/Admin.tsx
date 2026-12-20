import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BookOpen, Cat, Command, ExternalLink, Library, LogOut, Megaphone, Menu, RefreshCw, Search, ShieldCheck, Users as UsersIcon, type LucideIcon } from 'lucide-react';
import { APP_BASE, req, setUnauthorizedHandler } from './http';
import { LoginForm, SetupForm } from './Auth';
import { Account } from './Account';
import { adm } from './adminApi';
import { Content } from './Content';
import { Dashboard } from './Dashboard';
import { Broadcast } from './Broadcast';
import { Users } from './Users';
import { VocabTab } from './Vocab';
import { Avatar } from './ui';
import './admin.css';

type Tab = 'stats' | 'content' | 'vocab' | 'users' | 'broadcast' | 'account';
const GROUPS: { title: string; items: [Tab, string, LucideIcon][] }[] = [
  { title: 'Меню', items: [['stats', 'Статистика', Activity], ['content', 'Контент', BookOpen], ['vocab', 'Слова', Library], ['users', 'Пользователи', UsersIcon]] },
  { title: 'Ещё', items: [['broadcast', 'Рассылка', Megaphone]] },
  { title: 'Общее', items: [['account', 'Аккаунт', ShieldCheck]] },
];
const TITLES: Record<Tab, string> = { stats: 'Статистика', content: 'Контент', vocab: 'Слова', users: 'Пользователи', broadcast: 'Рассылка', account: 'Аккаунт' };

export default function Admin() {
  const [state, setState] = useState<'load' | 'setup' | 'login' | 'ok' | 'error'>('load');
  const [setupAvailable, setSetupAvailable] = useState(true);
  const [login, setLogin] = useState('');
  const [tab, setTab] = useState<Tab>('stats');
  const [selected, setSelected] = useState<Map<number, string>>(new Map());

  const check = useCallback(() => adm.state().then((s) => {
    setSetupAvailable(s.setupAvailable); setLogin(s.login ?? '');
    setState(s.setupRequired && !s.authenticated ? 'setup' : s.authenticated ? 'ok' : 'login');
  }).catch(() => setState('error')), []);

  useEffect(() => { check(); }, [check]);
  // сессия закончилась или отозвана: на форму входа
  useEffect(() => { setUnauthorizedHandler(() => setState('login')); }, []);

  const logout = async () => {
    try { await adm.logout(); } catch { /* сессия могла уже истечь */ }
    setTab('stats'); setState('login');
  };
  const entered = () => { setTab('stats'); check(); };

  if (state === 'load') return <div className="adm adm-auth"><p className="adm-note">Загрузка…</p></div>;
  if (state === 'error') return <div className="adm adm-auth"><div className="adm-card adm-login">Не удалось связаться с сервером. <button type="button" className="adm-btn adm-btn--accent" onClick={check}>Повторить</button></div></div>;
  if (state === 'setup') return <SetupForm available={setupAvailable} onDone={entered} />;
  if (state === 'login') return <LoginForm onDone={entered} />;
  return <Shell tab={tab} setTab={setTab} login={login} logout={logout} selected={selected} setSelected={setSelected} />;
}

type Health = 'ok' | 'down' | 'load';

function Shell({ tab, setTab, login, logout, selected, setSelected }: { tab: Tab; setTab: (t: Tab) => void; login: string; logout: () => void; selected: Map<number, string>; setSelected: (m: Map<number, string>) => void }) {
  const [menu, setMenu] = useState(false);
  const [nq, setNq] = useState('');
  const [users, setUsers] = useState<number | null>(null);
  const [health, setHealth] = useState<Health>('load');
  const [rev, setRev] = useState(0);
  const search = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => { adm.stats().then((s) => setUsers(s.users)).catch(() => {}); }, [rev]);
  useEffect(() => {
    const ping = () => req('GET', '/health').then(() => setHealth('ok')).catch(() => setHealth('down'));
    ping(); const t = setInterval(ping, 30000); return () => clearInterval(t);
  }, []);
  useEffect(() => { document.title = `${TITLES[tab]} · Lingo Cat`; }, [tab]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setMenu(true); setTimeout(() => search.current?.focus(), 0); }
      if (e.key === 'Escape') setMenu(false);
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, []);

  const open = (t: Tab) => { setTab(t); setMenu(false); setNq(''); mainRef.current?.scrollTo?.(0, 0); };
  const badge = (t: Tab) => (t === 'users' && users !== null ? users : t === 'broadcast' && selected.size ? selected.size : null);
  const needle = nq.trim().toLowerCase();
  const found = GROUPS.flatMap((g) => g.items).filter(([, l]) => l.toLowerCase().includes(needle));
  const item = ([k, l, I]: [Tab, string, LucideIcon]) => (
    <li key={k}>
      <button type="button" className={`adm-nav${tab === k ? ' is-on' : ''}`} aria-current={tab === k ? 'page' : undefined} onClick={() => open(k)}>
        <I size={18} aria-hidden /><span>{l}</span>
        {badge(k) !== null && <span className="adm-badge" aria-label={`${badge(k)}`}>{badge(k)! > 999 ? '999+' : badge(k)}</span>}
      </button>
    </li>
  );

  return (
    <div className="adm">
      <a className="adm-skip" href="#adm-main">К содержимому</a>
      <div className="adm-shell">
        {menu && <div className="adm-sheet-bg adm-sheet-bg--menu" onClick={() => setMenu(false)} aria-hidden />}
        <aside className={`adm-side${menu ? ' is-open' : ''}`} aria-label="Меню админки">
          <div className="adm-brand"><span className="adm-logo" aria-hidden><Cat size={20} /></span>Lingo Cat</div>
          <label className="adm-search">
            <Search size={16} aria-hidden />
            <input ref={search} type="search" value={nq} onChange={(e) => setNq(e.target.value)} placeholder="Поиск" aria-label="Поиск по разделам"
              onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) open(found[0][0]); }} />
            <kbd aria-hidden><Command size={10} />K</kbd>
          </label>
          <nav className="adm-navwrap" aria-label="Разделы">
            {needle
              ? <ul>{found.map(item)}{!found.length && <li className="adm-note adm-pad-s">Ничего не найдено</li>}</ul>
              : GROUPS.map((g) => (
                <div key={g.title} className="adm-group">
                  <h3>{g.title}</h3>
                  <ul>
                    {g.items.map(item)}
                    {g.title === 'Общее' && <li><button type="button" className="adm-nav adm-nav--out" onClick={logout}><LogOut size={18} aria-hidden /><span>Выйти</span></button></li>}
                  </ul>
                </div>
              ))}
          </nav>
          <div className="adm-srv">
            <b><i className={`adm-led adm-led--${health}`} aria-hidden />Сервер: {health === 'ok' ? 'работает' : health === 'down' ? 'не отвечает' : 'проверка…'}</b>
            <p>Пользовательское приложение открывается отдельно.</p>
            <a className="adm-btn adm-btn--accent adm-btn--block" href={APP_BASE}><ExternalLink size={16} aria-hidden />Открыть приложение</a>
          </div>
        </aside>
        <div className="adm-body">
          <header className="adm-top">
            <button type="button" className="adm-icon-btn adm-burger" onClick={() => setMenu(true)} aria-label="Открыть меню"><Menu size={18} /></button>
            <h1>Добро пожаловать, {login || 'админ'} <span aria-hidden>👋</span></h1>
            <div className="adm-top-r">
              <button type="button" className="adm-icon-btn" onClick={() => setRev(rev + 1)} aria-label="Обновить данные"><RefreshCw size={16} /></button>
              <a className="adm-icon-btn" href={APP_BASE} aria-label="Открыть приложение" title="Открыть приложение"><ExternalLink size={16} /></a>
              <button type="button" className="adm-user" onClick={() => open('account')} aria-label="Аккаунт">
                <Avatar text={login || 'A'} size={36} />
                <span><b>{login || 'admin'}</b><small>Администратор</small></span>
              </button>
            </div>
          </header>
          <main className="adm-main" id="adm-main" ref={mainRef} tabIndex={-1}>
            <div key={tab + rev} className="adm-view">
              {tab === 'stats' && <Dashboard go={open} />}
              {tab === 'content' && <Content />}
              {tab === 'vocab' && <VocabTab />}
              {tab === 'users' && <Users selected={selected} setSelected={setSelected} />}
              {tab === 'broadcast' && <Broadcast selected={selected} clear={() => setSelected(new Map())} />}
              {tab === 'account' && <Account onLogout={logout} />}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
