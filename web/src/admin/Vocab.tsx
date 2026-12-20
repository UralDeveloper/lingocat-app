import { useCallback, useEffect, useState } from 'react';
import { assetUrl } from './http';
import { adm, errText, type Vocab } from './adminApi';

const empty = { word: '', translation: '', transcription: '', example: '', audioUrl: '' };

function VocabForm({ item, onDone, onCancel }: { item?: Vocab; onDone: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ ...empty, ...Object.fromEntries(Object.entries(item ?? {}).map(([k, x]) => [k, x ?? ''])) });
  const [err, setErr] = useState('');
  const set = (k: string) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const upload = async (f?: File) => { if (f) try { setV({ ...v, audioUrl: (await adm.upload(f)).url }); setErr(''); } catch (e) { setErr(errText(e)); } };
  const save = async () => {
    const body = { word: v.word, translation: v.translation, transcription: v.transcription || null, example: v.example || null, audioUrl: v.audioUrl };
    try { if (item) await adm.update('vocab', item.id, body); else await adm.create('vocab', body); onDone(); } catch (e) { setErr(errText(e)); }
  };
  return (
    <div className="a-form">
      <label>Слово<input value={v.word} onChange={set('word')} /></label>
      <label>Перевод<input value={v.translation} onChange={set('translation')} /></label>
      <label>Транскрипция<input value={v.transcription} onChange={set('transcription')} /></label>
      <label>Пример<input value={v.example} onChange={set('example')} /></label>
      <label>Аудио (mp3/ogg до 2 МБ)<input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" onChange={(e) => upload(e.target.files?.[0])} />
        {v.audioUrl && <span className="hint">{v.audioUrl} <audio src={assetUrl(v.audioUrl)} controls preload="none" /></span>}
      </label>
      {err && <p className="a-err">{err}</p>}
      <div className="row"><button onClick={save}>Сохранить</button><button className="ghost" onClick={onCancel}>Отмена</button></div>
    </div>
  );
}

export function VocabTab() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Vocab[]>([]);
  const [total, setTotal] = useState(0);
  const [edit, setEdit] = useState<Vocab | 'new' | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async (append = false, from = 0) => {
    try {
      const r = await adm.vocab(q, from);
      setTotal(r.total);
      setItems((cur) => append ? [...cur, ...r.items] : r.items);
    } catch (e) { setErr(errText(e)); }
  }, [q]);
  useEffect(() => { const t = setTimeout(() => load(), 250); return () => clearTimeout(t); }, [load]);
  const del = async (v: Vocab) => { if (confirm(`Удалить «${v.word}»? Карточки пользователей тоже удалятся.`)) { await adm.remove('vocab', v.id).catch((e) => setErr(errText(e))); load(); } };
  const done = () => { setEdit(null); load(); };
  return (
    <div>
      <div className="row"><input className="a-grow" placeholder="Поиск слова или перевода" value={q} onChange={(e) => setQ(e.target.value)} />
        <button onClick={() => setEdit('new')}>+ слово</button></div>
      {err && <p className="a-err">{err}</p>}
      {edit === 'new' && <div className="card"><VocabForm onDone={done} onCancel={() => setEdit(null)} /></div>}
      <p className="hint">Всего: {total}</p>
      {items.map((v) => edit && edit !== 'new' && edit.id === v.id
        ? <div className="card" key={v.id}><VocabForm item={v} onDone={done} onCancel={() => setEdit(null)} /></div>
        : (
          <div className="card a-line" key={v.id}>
            <div className="a-grow"><b>{v.word}</b> — {v.translation} {v.audioUrl && '🔊'}<div className="hint">{v.transcription} {v.example}</div></div>
            <button className="ghost" onClick={() => setEdit(v)}>✎</button>
            <button className="ghost" onClick={() => del(v)}>🗑</button>
          </div>
        ))}
      {items.length < total && <button className="ghost block" onClick={() => load(true, items.length)}>Ещё</button>}
    </div>
  );
}
