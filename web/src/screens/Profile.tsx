import { useState } from 'react';
import { APP_BASE, api, type Me } from '../api';
import { tg } from '../tg';
import { Stats } from './Home';

export function Profile({ me, onMe }: { me: Me; onMe: (m: Me) => void }) {
  const [msg, setMsg] = useState('');
  const [adBusy, setAdBusy] = useState(false);

  const buy = async () => {
    try {
      const { link } = await api.invoice();
      if (!tg) return setMsg('Оплата доступна только внутри Telegram');
      tg.openInvoice(link, async (st) => {
        if (st === 'paid') { setMsg('Оплата прошла'); setTimeout(async () => onMe(await api.me()), 1500); }
        else if (st !== 'pending') setMsg(st === 'cancelled' ? 'Оплата отменена' : 'Ошибка оплаты');
      });
    } catch { setMsg('Не удалось создать счёт'); }
  };

  // Заглушка рекламы: имитация просмотра 3 секунды.
  // TODO: заменить на SDK рекламной сети (Adsgram) и серверное подтверждение.
  const watchAd = async () => {
    setAdBusy(true); setMsg('Реклама… (заглушка)');
    await new Promise((r) => setTimeout(r, 3000));
    try { onMe(await api.adReward()); setMsg('+1 энергия'); }
    catch { setMsg('Лимит наград на сегодня исчерпан'); }
    setAdBusy(false);
  };

  return (
    <div>
      <h1>{me.firstName ?? 'Профиль'}</h1>
      <Stats me={me} />
      <div className="card">
        <h2>Premium</h2>
        {me.premium.active
          ? <p>Активен до {new Date(me.premium.until!).toLocaleDateString('ru-RU')}. Уроки без лимита.</p>
          : <><p className="hint">Безлимитные уроки без ожидания.</p><button className="block" onClick={buy}>Оформить за Stars ⭐</button></>}
      </div>
      {!me.premium.active && (
        <div className="card">
          <h2>Бесплатная энергия</h2>
          <p className="hint">Осталось наград сегодня: {me.adsLeft}</p>
          <button className="block ghost" disabled={adBusy || me.adsLeft <= 0} onClick={watchAd}>Посмотреть рекламу (+1 энергия)</button>
        </div>
      )}
      {me.isAdmin && <a className="card block" style={{ display: 'block', textAlign: 'center' }} href={`${APP_BASE}admin`}>Админка</a>}
      {msg && <p className="center hint">{msg}</p>}
    </div>
  );
}
