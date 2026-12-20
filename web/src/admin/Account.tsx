import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { adm, errText, type Session } from './adminApi';
import { Err, Field } from './ui';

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
    <div className="adm-split adm-split--even">
      <div className="adm-stack-col">
        <section className="adm-card adm-pad" aria-label="Аккаунт">
          <h2 className="adm-h">Аккаунт</h2>
          <p>Логин: <b>{me?.login ?? '…'}</b></p>
          {me?.lastLoginAt && <p className="adm-note">Последний вход: {fmt(me.lastLoginAt)}</p>}
          <button type="button" className="adm-btn adm-btn--gray" onClick={onLogout}>Выйти</button>
        </section>
        <section className="adm-card adm-pad" aria-label="Активные сессии">
          <h2 className="adm-h">Активные сессии</h2>
          {sessions.map((s) => (
            <div className="adm-sess" key={s.id}>
              <div>
                <div>{s.current ? 'Эта сессия' : 'Сессия'} · {fmt(s.createdAt)}</div>
                <div className="adm-note">{s.ip ?? ''} {s.userAgent ?? ''}</div>
              </div>
              {!s.current && <button type="button" className="adm-btn adm-btn--gray adm-btn--sm" onClick={() => end(s.id)}>Завершить</button>}
            </div>
          ))}
        </section>
      </div>
      <form className="adm-card adm-pad adm-form" onSubmit={change} aria-label="Смена пароля">
        <h2 className="adm-h">Смена пароля</h2>
        <input type="text" name="username" autoComplete="username" value={me?.login ?? ''} readOnly hidden />
        <Field label="Текущий пароль"><input type="password" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label="Новый пароль (не короче 12 символов)"><input type="password" autoComplete="new-password" required minLength={12} value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Field label="Новый пароль ещё раз"><input type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
        <Err>{err}</Err>
        {msg && <p className="adm-ok" role="status">{msg}</p>}
        <div className="adm-actions"><button type="submit" className="adm-btn adm-btn--accent">Сменить пароль</button></div>
      </form>
    </div>
  );
}
