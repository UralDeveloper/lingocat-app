import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, Volume2, VolumeX } from 'lucide-react';
import { assetUrl } from './http';
import { adm, errText, loadAll, type Vocab } from './adminApi';
import { Avatar, DataTable, Drawer, Err, Field, FilterPanel, PageCard, downloadCsv, emptyFilter, useDebounced, type Col, type FilterDef, type FilterValue } from './ui';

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
    <div className="adm-form">
      <Field label="Слово"><input value={v.word} onChange={set('word')} /></Field>
      <Field label="Перевод"><input value={v.translation} onChange={set('translation')} /></Field>
      <Field label="Транскрипция"><input value={v.transcription} onChange={set('transcription')} /></Field>
      <Field label="Пример"><input value={v.example} onChange={set('example')} /></Field>
      <Field label="Аудио (mp3/ogg до 2 МБ)">
        <input type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" onChange={(e) => upload(e.target.files?.[0])} />
        {v.audioUrl && <span className="adm-note">{v.audioUrl}<audio src={assetUrl(v.audioUrl)} controls preload="none" /></span>}
      </Field>
      <Err>{err}</Err>
      <div className="adm-actions"><button type="button" className="adm-btn adm-btn--accent" onClick={save}>Сохранить</button><button type="button" className="adm-btn adm-btn--gray" onClick={onCancel}>Отмена</button></div>
    </div>
  );
}

let player: HTMLAudioElement | null = null;
const play = (u: string) => { player?.pause(); player = new Audio(assetUrl(u)); player.play().catch(() => {}); };

export function VocabTab() {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [items, setItems] = useState<Vocab[]>([]);
  const [busy, setBusy] = useState(true);
  const [edit, setEdit] = useState<Vocab | 'new' | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('all');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [fOpen, setFOpen] = useState(() => window.innerWidth >= 900);
  const load = useCallback(async () => {
    try { setItems(await loadAll((o, l) => adm.vocab(dq, o, l), 200)); setErr(''); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  }, [dq]);
  useEffect(() => { load(); }, [load]);

  const withAudio = items.filter((v) => v.audioUrl).length;
  const withEx = items.filter((v) => v.example).length;
  const defs: FilterDef[] = useMemo(() => [
    { id: 'has', title: 'Наполнение', kind: 'check', options: [
      { value: 'audio', label: 'Есть аудио', count: withAudio },
      { value: 'noaudio', label: 'Нет аудио', count: items.length - withAudio },
      { value: 'example', label: 'Есть пример', count: withEx }] },
  ], [items.length, withAudio, withEx]);
  const [fv, setFv] = useState<FilterValue>(() => emptyFilter(defs));
  const has = fv.has as string[];
  const tabs = [{ id: 'all', label: 'Все', count: items.length }, { id: 'audio', label: 'С аудио', count: withAudio }, { id: 'noaudio', label: 'Без аудио', count: items.length - withAudio }];
  const rows = items.filter((v) => (tab === 'all' || (tab === 'audio') === !!v.audioUrl) &&
    has.every((h) => (h === 'audio' ? !!v.audioUrl : h === 'noaudio' ? !v.audioUrl : !!v.example)));

  const del = async (v: Vocab) => { if (confirm(`Удалить «${v.word}»? Карточки пользователей тоже удалятся.`)) { await adm.remove('vocab', v.id).catch((e) => setErr(errText(e))); load(); } };
  const done = () => { setEdit(null); load(); };
  const exportCsv = () => downloadCsv('vocab.csv', ['ID', 'Слово', 'Перевод', 'Транскрипция', 'Пример', 'Аудио'], rows.map((v) => [v.id, v.word, v.translation, v.transcription, v.example, v.audioUrl]));

  const actions = (v: Vocab) => (
    <div className="adm-rowact">
      <button type="button" className="adm-icon-btn adm-icon-btn--sq" onClick={() => setEdit(v)} aria-label={`Изменить: ${v.word}`}><Pencil size={15} /></button>
      <button type="button" className="adm-icon-btn adm-icon-btn--sq adm-danger" onClick={() => del(v)} aria-label={`Удалить: ${v.word}`}><Trash2 size={15} /></button>
    </div>
  );
  const audio = (v: Vocab) => v.audioUrl
    ? <button type="button" className="adm-audio is-on" onClick={() => play(v.audioUrl!)} aria-label={`Воспроизвести: ${v.word}`}><Volume2 size={15} />есть</button>
    : <span className="adm-audio" role="img" aria-label="Нет аудио"><VolumeX size={15} />нет</span>;
  const cols: Col<Vocab>[] = [
    { key: 'word', label: 'Слово', sort: (v) => v.word.toLowerCase(), render: (v) => <div className="adm-cellname"><Avatar text={v.word} /><div><b>{v.word}</b><small>{v.transcription ?? ''}</small></div></div> },
    { key: 'tr', label: 'Перевод', sort: (v) => v.translation.toLowerCase(), render: (v) => v.translation },
    { key: 'ex', label: 'Пример', className: 'adm-wrap', sort: (v) => v.example ?? '', render: (v) => v.example ?? '—' },
    { key: 'audio', label: 'Аудио', sort: (v) => (v.audioUrl ? 1 : 0), render: audio },
    { key: 'act', label: '', w: '96px', render: actions },
  ];
  const card = (v: Vocab) => (
    <>
      <div className="adm-cellname"><Avatar text={v.word} size={40} /><div><b>{v.word}</b><small>{v.translation}</small></div></div>
      <div className="adm-mini-row">{audio(v)}{actions(v)}</div>
    </>
  );

  return (
    <>
      <Err>{err}</Err>
      <PageCard title="Слова" q={q} onQ={setQ} searchLabel="Поиск слова или перевода" onExport={exportCsv} addLabel="Добавить" onAdd={() => setEdit('new')}
        tabs={tabs} tab={tab} onTab={setTab} view={view} onView={setView} filtersOpen={fOpen} onFilters={() => setFOpen(!fOpen)} filtersActive={has.length}
        side={fOpen && <FilterPanel key={items.length} defs={defs} value={fv} onApply={setFv} onClose={() => setFOpen(false)} />}>
        <DataTable rows={rows} cols={cols} rowKey={(v) => v.id} view={view} card={card} label="Таблица слов" loading={busy} unit="Слов" />
      </PageCard>
      {edit && <Drawer title={edit === 'new' ? 'Новое слово' : edit.word} onClose={() => setEdit(null)}><VocabForm item={edit === 'new' ? undefined : edit} onDone={done} onCancel={() => setEdit(null)} /></Drawer>}
    </>
  );
}
