import { useState, type FormEvent } from 'react';
import { Cat } from 'lucide-react';
import { adm, errText } from './adminApi';
import { Err, Field } from './ui';
import './admin.css';

const Brand = () => <div className="adm-brand adm-brand--big"><span className="adm-logo" aria-hidden><Cat size={22} /></span>Lingo Cat</div>;

// Вход по логину и паролю
export function LoginForm({ onDone }: { onDone: () => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await adm.login(login, password); setPassword(''); onDone(); }
    catch (x) { setErr(errText(x)); setPassword(''); }
    finally { setBusy(false); }
  };
  return (
    <div className="adm adm-auth"><form className="adm-card adm-login" onSubmit={submit}>
      <Brand />
      <h1>Вход в админку</h1>
      <Field label="Логин">
        <input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required
          value={login} onChange={(e) => setLogin(e.target.value)} />
      </Field>
      <Field label="Пароль"><input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Err>{err}</Err>
      <button type="submit" className="adm-btn adm-btn--accent adm-btn--block" disabled={busy || !login || !password}>{busy ? 'Входим…' : 'Войти'}</button>
    </form></div>
  );
}

// Первоначальная настройка: код установки лежит на сервере в файле, создаём первый аккаунт
export function SetupForm({ available, onDone }: { available: boolean; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    if (password.length < 12) return setErr('Пароль короче 12 символов');
    if (password !== again) return setErr('Пароли не совпадают');
    setBusy(true);
    try { await adm.setup(code.trim(), login, password); onDone(); }
    catch (x) { setErr(errText(x)); }
    finally { setBusy(false); }
  };
  return (
    <div className="adm adm-auth"><form className="adm-card adm-login" onSubmit={submit}>
      <Brand />
      <h1>Первоначальная настройка</h1>
      {!available
        ? <p className="adm-err">Код установки не создан: проверьте журнал службы и права на папку файла кода, затем перезапустите сервер.</p>
        : <p className="adm-note">Код установки лежит на сервере в файле <code>~/lingocat-ops/setup_code</code>. После создания аккаунта файл удаляется.</p>}
      <Field label="Код установки"><input name="setup-code" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      <Field label="Логин">
        <input name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required minLength={3} maxLength={32}
          value={login} onChange={(e) => setLogin(e.target.value)} />
      </Field>
      <Field label="Пароль (не короче 12 символов)"><input name="new-password" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Field label="Пароль ещё раз"><input name="new-password2" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
      <Err>{err}</Err>
      <button type="submit" className="adm-btn adm-btn--accent adm-btn--block" disabled={busy || !available}>{busy ? 'Создаём…' : 'Создать аккаунт'}</button>
    </form></div>
  );
}
