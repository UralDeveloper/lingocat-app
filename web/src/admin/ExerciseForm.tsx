import { useState } from 'react';
import { assetUrl } from './http';
import { adm, errText, type Ex } from './adminApi';
import { Err } from './ui';

export const TYPES: Record<string, string> = {
  choice: 'Выбор ответа', listening: 'Аудирование', fill_blank: 'Пропуск в предложении',
  match_pairs: 'Соедини пары', sentence_builder: 'Собери предложение', type_word: 'Ввод слова',
};

type S = Record<string, string>;
const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
const words = (t: string) => t.split(/\s+/).filter(Boolean);

// Состояние формы (строки) из payload и обратно
function toState(type: string, p: any): S {
  if (!p) return {};
  switch (type) {
    case 'choice': return { options: p.options.join('\n'), answer: String(p.answer) };
    case 'listening': return { text: p.text, options: p.options.join('\n'), answer: String(p.answer) };
    case 'fill_blank': return { sentence: p.sentence, options: p.options.join('\n'), answer: p.answer };
    case 'match_pairs': return { pairs: p.pairs.map((x: string[]) => x.join(' = ')).join('\n') };
    case 'sentence_builder': {
      const extra = [...p.words]; p.answer.forEach((w: string) => { const i = extra.indexOf(w); if (i >= 0) extra.splice(i, 1); });
      return { answer: p.answer.join(' '), extra: extra.join(' ') };
    }
    default: return { answer: p.answer, accept: (p.accept ?? []).join(', ') };
  }
}

function toPayload(type: string, s: S) {
  switch (type) {
    case 'choice': return { options: lines(s.options ?? ''), answer: Number(s.answer ?? 0) };
    case 'listening': return { text: s.text ?? '', options: lines(s.options ?? ''), answer: Number(s.answer ?? 0) };
    case 'fill_blank': return { sentence: s.sentence ?? '', options: lines(s.options ?? ''), answer: s.answer ?? '' };
    case 'match_pairs': return { pairs: lines(s.pairs ?? '').map((l) => l.split('=').map((x) => x.trim())) };
    case 'sentence_builder': { const a = words(s.answer ?? ''); return { answer: a, words: [...a, ...words(s.extra ?? '')] }; }
    default: return { answer: s.answer ?? '', accept: (s.accept ?? '').split(',').map((x) => x.trim()).filter(Boolean) };
  }
}

export function ExerciseForm({ lessonId, ex, onDone, onCancel }: { lessonId: number; ex?: Ex; onDone: () => void; onCancel: () => void }) {
  const [type, setType] = useState(ex?.type ?? 'choice');
  const [prompt, setPrompt] = useState(ex?.prompt ?? '');
  const [order, setOrder] = useState(ex ? String(ex.order) : '');
  const [audio, setAudio] = useState(ex?.audioUrl ?? '');
  const [s, setS] = useState<S>(() => toState(ex?.type ?? 'choice', ex?.payload));
  const [err, setErr] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setS({ ...s, [k]: e.target.value });
  const opts = lines(s.options ?? '');

  const upload = async (f?: File) => {
    if (!f) return;
    try { setAudio((await adm.upload(f)).url); setErr(''); } catch (e) { setErr(errText(e)); }
  };
  const save = async () => {
    const body: any = { type, prompt, payload: toPayload(type, s), audioUrl: type === 'listening' ? audio : null };
    if (order !== '') body.order = Number(order);
    try {
      if (ex) await adm.update('exercises', ex.id, body); else await adm.create('exercises', { ...body, lessonId });
      onDone();
    } catch (e) { setErr(errText(e)); }
  };
  const answerSelect = (label: string, byIndex: boolean) => (
    <label className="adm-field">{label}
      <select value={s.answer ?? (byIndex ? '0' : '')} onChange={set('answer')}>
        {!byIndex && <option value="">—</option>}
        {opts.map((o, i) => <option key={i} value={byIndex ? String(i) : o}>{o}</option>)}
      </select>
    </label>
  );

  return (
    <div className="adm-form">
      <label className="adm-field">Тип
        <select value={type} onChange={(e) => { setType(e.target.value); setS({}); }}>
          {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label className="adm-field">Задание<input value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
      {type === 'listening' && <label className="adm-field">Что произносится (для озвучки браузером)<input value={s.text ?? ''} onChange={set('text')} /></label>}
      {type === 'listening' && (
        <label className="adm-field">Аудио (mp3/ogg до 2 МБ)
          <input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" onChange={(e) => upload(e.target.files?.[0])} />
          {audio && <span className="adm-note">{audio} <audio src={assetUrl(audio)} controls preload="none" /></span>}
        </label>
      )}
      {type === 'fill_blank' && <label className="adm-field">Предложение с пропуском ___<input value={s.sentence ?? ''} onChange={set('sentence')} /></label>}
      {['choice', 'listening', 'fill_blank'].includes(type) && (
        <>
          <label className="adm-field">Варианты (по одному в строке)<textarea rows={4} value={s.options ?? ''} onChange={set('options')} /></label>
          {answerSelect('Правильный ответ', type !== 'fill_blank')}
        </>
      )}
      {type === 'match_pairs' && <label className="adm-field">Пары «слово = перевод», по одной в строке<textarea rows={5} value={s.pairs ?? ''} onChange={set('pairs')} /></label>}
      {type === 'sentence_builder' && (
        <>
          <label className="adm-field">Правильное предложение (слова через пробел)<input value={s.answer ?? ''} onChange={set('answer')} /></label>
          <label className="adm-field">Лишние слова (необязательно)<input value={s.extra ?? ''} onChange={set('extra')} /></label>
        </>
      )}
      {type === 'type_word' && (
        <>
          <label className="adm-field">Правильный ответ<input value={s.answer ?? ''} onChange={set('answer')} /></label>
          <label className="adm-field">Допустимые варианты через запятую<input value={s.accept ?? ''} onChange={set('accept')} /></label>
        </>
      )}
      <label className="adm-field">Порядок (пусто — в конец)<input type="number" min={0} value={order} onChange={(e) => setOrder(e.target.value)} /></label>
      <Err>{err}</Err>
      <div className="adm-actions"><button type="button" className="adm-btn adm-btn--accent" onClick={save}>Сохранить</button><button type="button" className="adm-btn adm-btn--gray" onClick={onCancel}>Отмена</button></div>
    </div>
  );
}
