import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { setToken } from '../api';
import { adm, errText } from './adminApi';

export const SESSION_KEY = 'lingocat_admin_token';

// Вход вне Telegram: код -> ссылка на бота -> подтверждение в боте -> токен сессии
export function LoginGate({ onToken }: { onToken: (t: string) => void }) {
  const [link, setLink] = useState('');
  const [qr, setQr] = useState('');

  const [err, setErr] = useState('');
  const [round, setRound] = useState(0);
  const done = useRef(onToken);
  done.current = onToken;

  useEffect(() => {
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLink(''); setQr(''); setErr('');
    adm.loginStart().then(async (r) => {
      if (dead) return;
      setLink(r.link);
      QRCode.toDataURL(r.link, { margin: 1, width: 220 }).then((u) => { if (!dead) setQr(u); }).catch(() => {});
      const tick = async () => {
        try {
          const p = await adm.loginPoll(r.code);
          if (dead) return;
          if (p.status === 'ok' && p.token) { setToken(p.token); sessionStorage.setItem(SESSION_KEY, p.token); done.current(p.token); return; }
          timer = setTimeout(tick, 2000);
        } catch (e: any) {
          if (dead) return;
          if (e?.status === 410) setErr('Код устарел. Запросите новый.');
          else if (e?.status === 403) setErr('Этот аккаунт не администратор.');
          else if (e?.status === 429) timer = setTimeout(tick, 10000);
          else timer = setTimeout(tick, 4000);
        }
      };
      timer = setTimeout(tick, 2000);
    }).catch((e) => !dead && setErr(errText(e)));
    return () => { dead = true; clearTimeout(timer); };
  }, [round]);

  return (
    <div className="adm"><div className="card a-login">
      <h2>Вход в админку</h2>
      {link && <>
        <p className="hint">Откройте бота и нажмите «Запустить». Страница войдёт сама, когда вы подтвердите вход (код действует 5 минут).</p>
        <a className="a-btn" href={link} target="_blank" rel="noreferrer">Открыть в Telegram</a>
        {qr && <img className="a-qr" src={qr} alt="QR-код для входа" width={220} height={220} />}
        {!err && <p className="hint">Ждём подтверждения…</p>}
      </>}
      {!link && !err && <p className="hint">Загрузка…</p>}
      {err && <><p className="a-err">{err}</p><button onClick={() => setRound((n) => n + 1)}>Новый код</button></>}
    </div></div>
  );
}
