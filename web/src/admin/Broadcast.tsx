import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { adm, errText } from './adminApi';
import type { Selected } from './Users';
import { Err, Field } from './ui';

export function Broadcast({ selected, clear }: { selected: Selected; clear: () => void }) {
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
  const pct = job && job.total ? Math.round(((job.sent + job.failed) / job.total) * 100) : 0;
  return (
    <div className="adm-split adm-split--even">
      <section className="adm-card adm-page adm-pad" aria-label="Рассылка">
        <div className="adm-page-head"><h2>Рассылка</h2></div>
        <div className="adm-form">
          <Field label="Текст сообщения" hint={`${text.length} / 4000`}><textarea rows={8} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <fieldset className="adm-radios">
            <legend>Кому</legend>
            <label className="adm-inline"><input type="radio" name="mode" checked={mode === 'all'} onChange={() => setMode('all')} /> Всем пользователям</label>
            <label className="adm-inline"><input type="radio" name="mode" checked={mode === 'sel'} onChange={() => setMode('sel')} /> Выбранным ({selected.size})
              {selected.size > 0 && <button type="button" className="adm-link" onClick={clear}>сбросить</button>}</label>
          </fieldset>
          <Err>{err}</Err>
          <div className="adm-actions">
            <button type="button" className="adm-btn adm-btn--accent" disabled={!text.trim() || (!!job && !job.done)} onClick={send}><span>Отправить</span><Send size={16} aria-hidden /></button>
          </div>
          {job && (
            <div aria-live="polite">
              <div className="adm-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
              <p className="adm-note">Отправлено {job.sent} из {job.total}, ошибок {job.failed}{job.done ? ' · готово' : '…'}</p>
            </div>
          )}
        </div>
      </section>
      <section className="adm-card adm-page adm-pad" aria-label="Превью сообщения">
        <div className="adm-page-head"><h2>Превью</h2></div>
        <div className="adm-chat">
          <div className="adm-bubble"><b>Lingo Cat</b><p>{text || 'Здесь появится текст сообщения'}</p><small>сейчас</small></div>
        </div>
        <p className="adm-note">{mode === 'all' ? 'Получат все пользователи.' : `Получат выбранные: ${selected.size}.`} Между отправками есть пауза, заблокировавшим бота сообщение не доставится.</p>
      </section>
    </div>
  );
}
