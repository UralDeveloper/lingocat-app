import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adm, errText, type Session } from './adminApi';

const fmt = (t: number) => new Date(t).toLocaleString('ru-RU');

export function Account({ onLogout }: { onLogout: () => void }) {
  const [me, setMe] = useState<Awaited<ReturnType<typeof adm.me>> | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = useCallback(() => { adm.me().then(setMe).catch(() => {}); adm.sessions().then(setSessions).catch(() => {}); }, []);
  useEffect(load, [load]);

  const change = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setMsg('');
    if (next.length < 12) return setErr('Пароль короче 12 символов');
    if (next !== again) return setErr('Пароли не совпадают');
    try {
      await adm.changePassword(cur, next);
      setCur(''); setNext(''); setAgain(''); setMsg('Пароль изменён, остальные сессии завершены'); load();
    } catch (x) { setErr(errText(x)); }
  };
  const end = async (id: number) => { try { await adm.endSession(id); load(); } catch (x) { setErr(errText(x)); } };

  return (
    <div>
      <div className="card">
        <h3>Аккаунт</h3>
        <p>Логин: <b>{me?.login ?? '…'}</b></p>
        {me?.lastLoginAt && <p className="hint">Последний вход: {fmt(me.lastLoginAt)}</p>}
        <button className="ghost" onClick={onLogout}>Выйти</button>
      </div>
      <form className="card a-form" onSubmit={change}>
        <h3>Смена пароля</h3>
        <input type="text" name="username" autoComplete="username" value={me?.login ?? ''} readOnly hidden />
        <label>Текущий пароль<input type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></label>
        <label>Новый пароль (не короче 12 символов)<input type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} /></label>
        <label>Новый пароль ещё раз<input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></label>
        {err && <p className="a-err" role="alert">{err}</p>}
        {msg && <p className="hint">{msg}</p>}
        <button type="submit">Сменить пароль</button>
      </form>
      <div className="card">
        <h3>Активные сессии</h3>
        {sessions.map((s) => (
          <div className="a-line a-sess" key={s.id}>
            <div className="a-grow">
              <div>{s.current ? 'Эта сессия' : 'Сессия'} · {fmt(s.createdAt)}</div>
              <div className="hint">{s.ip ?? ''} {s.userAgent ?? ''}</div>
            </div>
            {!s.current && <button className="ghost" onClick={() => end(s.id)}>Завершить</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
