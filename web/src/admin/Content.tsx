import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { adm, errText, type Ex, type TreeCourse } from './adminApi';
import { ExerciseForm, TYPES } from './ExerciseForm';
import { DataTable, Drawer, Err, Field, FilterPanel, PageCard, Pill, type Col, type FilterDef, type FilterValue } from './ui';

type FieldDef = { key: string; label: string; kind?: 'text' | 'number' | 'area' | 'select'; options?: [string, string][] };

function EntityForm({ fields, initial, onSave, onCancel }: { fields: FieldDef[]; initial: Record<string, any>; onSave: (v: Record<string, any>) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState<Record<string, any>>(() => ({ ...Object.fromEntries(fields.filter((f) => f.kind === 'select').map((f) => [f.key, f.options?.[0]?.[0] ?? ''])), ...initial }));
  const [err, setErr] = useState('');
  const submit = async () => {
    const out: Record<string, any> = {};
    for (const f of fields) {
      const x = v[f.key];
      if (x === undefined || x === null || x === '') continue;
      out[f.key] = f.kind === 'number' || f.kind === 'select' ? Number(x) : x;
    }
    try { await onSave(out); } catch (e) { setErr(errText(e)); }
  };
  return (
    <div className="adm-form">
      {fields.map((f) => (
        <Field key={f.key} label={f.label}>
          {f.kind === 'area'
            ? <textarea rows={6} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            : f.kind === 'select'
              ? <select value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })}>{f.options!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : <input type={f.kind === 'number' ? 'number' : 'text'} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}
        </Field>
      ))}
      <Err>{err}</Err>
      <div className="adm-actions"><button type="button" className="adm-btn adm-btn--accent" onClick={submit}>Сохранить</button><button type="button" className="adm-btn adm-btn--gray" onClick={onCancel}>Отмена</button></div>
    </div>
  );
}

const F = {
  course: [{ key: 'title', label: 'Название' }, { key: 'level', label: 'Уровень (A1…)' }, { key: 'description', label: 'Описание' }] as FieldDef[],
  unit: [{ key: 'title', label: 'Название' }, { key: 'order', label: 'Порядок', kind: 'number' }] as FieldDef[],
  lesson: [{ key: 'title', label: 'Название' }, { key: 'xpReward', label: 'XP за урок', kind: 'number' }, { key: 'order', label: 'Порядок', kind: 'number' }, { key: 'theory', label: 'Теория (markdown)', kind: 'area' }] as FieldDef[],
};

type Kind = 'courses' | 'units' | 'lessons' | 'exercises';
type Edit = { kind: Kind; id?: number } | null;
interface LessonRow { id: number; title: string; order: number; xpReward: number; unitId: number; unit: string; courseId: number; course: string }
interface ExRow extends Ex { lesson: string; unit: string; courseId: number; course: string }

export function Content() {
  const [tree, setTree] = useState<TreeCourse[]>([]);
  const [exs, setExs] = useState<ExRow[] | null>(null);
  const [tab, setTab] = useState<Kind>('courses');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [fOpen, setFOpen] = useState(() => window.innerWidth >= 900);
  const [fv, setFv] = useState<FilterValue>({ course: [], type: [] });
  const [lessonF, setLessonF] = useState<LessonRow | null>(null);
  const [edit, setEdit] = useState<Edit>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);

  const lessons = useMemo<LessonRow[]>(() => tree.flatMap((c) => c.units.flatMap((u) => u.lessons.map((l) => ({ ...l, xpReward: l.xpReward, unitId: u.id, unit: u.title, courseId: c.id, course: c.title })))), [tree]);
  const units = useMemo(() => tree.flatMap((c) => c.units.map((u) => ({ ...u, courseId: c.id, course: c.title }))), [tree]);

  const load = useCallback(async () => {
    try {
      const t = await adm.tree();
      setTree(t); setErr('');
      const ls = t.flatMap((c) => c.units.flatMap((u) => u.lessons.map((l) => ({ l, u, c }))));
      const out: ExRow[] = [];
      let i = 0;
      // упражнения лежат внутри уроков: тянем по несколько уроков параллельно
      await Promise.all(Array.from({ length: Math.min(6, ls.length) }, async () => {
        while (i < ls.length) {
          const { l, u, c } = ls[i++];
          const d = await adm.lesson(l.id);
          out.push(...d.exercises.map((e) => ({ ...e, lesson: l.title, unit: u.title, courseId: c.id, course: c.title })));
        }
      }));
      setExs(out);
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const needle = q.trim().toLowerCase();
  const has = (s: string) => !needle || s.toLowerCase().includes(needle);
  const courseSel = fv.course as string[];
  const typeSel = fv.type as string[];
  const okCourse = (id: number) => !courseSel.length || courseSel.includes(String(id));

  const courseRows = tree.filter((c) => okCourse(c.id) && has(c.title + c.level));
  const unitRows = units.filter((u) => okCourse(u.courseId) && has(u.title + u.course));
  const lessonRows = lessons.filter((l) => okCourse(l.courseId) && has(l.title + l.unit));
  const exRows = (exs ?? []).filter((e) => okCourse(e.courseId) && (!typeSel.length || typeSel.includes(e.type)) && (!lessonF || e.lessonId === lessonF.id) && has(e.prompt + e.lesson))
    .sort((a, b) => a.lessonId - b.lessonId || a.order - b.order);

  const tabs = [
    { id: 'courses', label: 'Курсы', count: tree.length }, { id: 'units', label: 'Юниты', count: units.length },
    { id: 'lessons', label: 'Уроки', count: lessons.length }, { id: 'exercises', label: 'Упражнения', count: exs?.length },
  ];
  const defs: FilterDef[] = [
    { id: 'course', title: 'Курс', kind: 'check', options: tree.map((c) => ({ value: String(c.id), label: c.title, count: tab === 'courses' ? 1 : tab === 'units' ? c.units.length : tab === 'lessons' ? lessons.filter((l) => l.courseId === c.id).length : (exs ?? []).filter((e) => e.courseId === c.id).length })) },
    ...(tab === 'exercises' ? [{ id: 'type', title: 'Тип упражнения', kind: 'check', options: Object.entries(TYPES).map(([k, l]) => ({ value: k, label: l, count: (exs ?? []).filter((e) => e.type === k).length })) } as FilterDef] : []),
  ];

  const del = async (kind: Kind, id: number, name: string) => {
    if (!confirm(kind === 'exercises' ? 'Удалить упражнение?' : `Удалить «${name}» вместе со вложенным?`)) return;
    try { await adm.remove(kind, id); load(); } catch (e) { setErr(errText(e)); }
  };
  const act = (kind: Kind, id: number, name: string) => (
    <div className="adm-rowact">
      <button type="button" className="adm-icon-btn adm-icon-btn--sq" onClick={() => setEdit({ kind, id })} aria-label={`Изменить: ${name}`}><Pencil size={15} /></button>
      <button type="button" className="adm-icon-btn adm-icon-btn--sq adm-danger" onClick={() => del(kind, id, name)} aria-label={`Удалить: ${name}`}><Trash2 size={15} /></button>
    </div>
  );
  const title = (t: string, s?: string) => <div className="adm-cellname"><div><b>{t}</b>{s && <small>{s}</small>}</div></div>;

  let table: React.ReactNode;
  if (tab === 'courses') {
    const cols: Col<TreeCourse>[] = [
      { key: 't', label: 'Курс', sort: (c) => c.title.toLowerCase(), render: (c) => title(c.title, c.description ?? undefined) },
      { key: 'l', label: 'Уровень', sort: (c) => c.level, render: (c) => <Pill tone="orange">{c.level}</Pill> },
      { key: 'u', label: 'Юнитов', sort: (c) => c.units.length, render: (c) => c.units.length },
      { key: 'ls', label: 'Уроков', sort: (c) => c.units.reduce((a, u) => a + u.lessons.length, 0), render: (c) => c.units.reduce((a, u) => a + u.lessons.length, 0) },
      { key: 'a', label: '', w: '96px', render: (c) => act('courses', c.id, c.title) },
    ];
    table = <DataTable rows={courseRows} cols={cols} rowKey={(c) => c.id} view={view} card={(c) => <>{title(c.title, c.level)}<div className="adm-mini-row"><span>{c.units.length} юн.</span>{act('courses', c.id, c.title)}</div></>} label="Таблица курсов" loading={busy} unit="Курсов" />;
  } else if (tab === 'units') {
    const cols: Col<(typeof units)[number]>[] = [
      { key: 't', label: 'Юнит', sort: (u) => u.title.toLowerCase(), render: (u) => title(u.title) },
      { key: 'c', label: 'Курс', sort: (u) => u.course, render: (u) => u.course },
      { key: 'o', label: 'Порядок', sort: (u) => u.order, render: (u) => u.order },
      { key: 'ls', label: 'Уроков', sort: (u) => u.lessons.length, render: (u) => u.lessons.length },
      { key: 'a', label: '', w: '96px', render: (u) => act('units', u.id, u.title) },
    ];
    table = <DataTable rows={unitRows} cols={cols} rowKey={(u) => u.id} view={view} card={(u) => <>{title(u.title, u.course)}<div className="adm-mini-row"><span>{u.lessons.length} ур.</span>{act('units', u.id, u.title)}</div></>} label="Таблица юнитов" loading={busy} unit="Юнитов" />;
  } else if (tab === 'lessons') {
    const open = (l: LessonRow) => { setLessonF(l); setTab('exercises'); };
    const cols: Col<LessonRow>[] = [
      { key: 't', label: 'Урок', sort: (l) => l.title.toLowerCase(), render: (l) => <button type="button" className="adm-linkcell" onClick={() => open(l)}>{title(l.title, `${l.course} › ${l.unit}`)}</button> },
      { key: 'x', label: 'XP', sort: (l) => l.xpReward, render: (l) => l.xpReward },
      { key: 'o', label: 'Порядок', sort: (l) => l.order, render: (l) => l.order },
      { key: 'e', label: 'Упражнений', sort: (l) => (exs ?? []).filter((e) => e.lessonId === l.id).length, render: (l) => exs ? exs.filter((e) => e.lessonId === l.id).length : '…' },
      { key: 'a', label: '', w: '96px', render: (l) => act('lessons', l.id, l.title) },
    ];
    table = <DataTable rows={lessonRows} cols={cols} rowKey={(l) => l.id} view={view} card={(l) => <>{title(l.title, `${l.course} › ${l.unit}`)}<div className="adm-mini-row"><span>{l.xpReward} XP</span>{act('lessons', l.id, l.title)}</div></>} label="Таблица уроков" loading={busy} unit="Уроков" />;
  } else {
    const cols: Col<ExRow>[] = [
      { key: 't', label: 'Задание', className: 'adm-wrap', sort: (e) => e.prompt.toLowerCase(), render: (e) => title(e.prompt, `${e.course} › ${e.lesson}`) },
      { key: 'ty', label: 'Тип', sort: (e) => TYPES[e.type] ?? e.type, render: (e) => <Pill>{TYPES[e.type] ?? e.type}</Pill> },
      { key: 'o', label: '№', sort: (e) => e.order, render: (e) => e.order },
      { key: 'a', label: '', w: '96px', render: (e) => act('exercises', e.id, e.prompt) },
    ];
    table = <DataTable rows={exRows} cols={cols} rowKey={(e) => e.id} view={view} card={(e) => <>{title(e.prompt, e.lesson)}<div className="adm-mini-row"><Pill>{TYPES[e.type] ?? e.type}</Pill>{act('exercises', e.id, e.prompt)}</div></>} label="Таблица упражнений" loading={busy || !exs} unit="Упражнений" />;
  }

  const addLabel = ({ courses: 'Добавить курс', units: 'Добавить юнит', lessons: 'Добавить урок', exercises: 'Добавить упражнение' } as const)[tab];
  const done = () => { setEdit(null); load(); };
  const drawer = () => {
    if (!edit) return null;
    const { kind, id } = edit;
    const noun = { courses: 'курс', units: 'юнит', lessons: 'урок', exercises: 'упражнение' }[kind];
    const head = `${id === undefined ? 'Новый' : 'Изменить'}: ${noun}`;
    let body: React.ReactNode;
    if (kind === 'exercises') body = <ExerciseDrawer lessons={lessons} ex={exs?.find((e) => e.id === id)} presetLesson={lessonF?.id} onDone={done} onCancel={() => setEdit(null)} />;
    else {
      const cur = id === undefined ? {} : kind === 'courses' ? tree.find((c) => c.id === id)! : kind === 'units' ? units.find((u) => u.id === id)! : lessons.find((l) => l.id === id)!;
      const parent: FieldDef[] = id !== undefined ? [] : kind === 'units' ? [{ key: 'courseId', label: 'Курс', kind: 'select', options: tree.map((c) => [String(c.id), c.title]) }]
        : kind === 'lessons' ? [{ key: 'unitId', label: 'Юнит', kind: 'select', options: units.map((u) => [String(u.id), `${u.course} › ${u.title}`]) }] : [];
      const fields = [...parent, ...(kind === 'courses' ? F.course : kind === 'units' ? F.unit : F.lesson)];
      // теорию урока в дереве нет: подтягиваем при открытии
      body = <LessonAware kind={kind} id={id} fields={fields} initial={cur} onSave={async (v) => { if (id === undefined) await adm.create(kind, v); else await adm.update(kind, id, v); done(); }} onCancel={() => setEdit(null)} />;
    }
    return <Drawer title={head} onClose={() => setEdit(null)}>{body}</Drawer>;
  };

  return (
    <>
      <Err>{err}</Err>
      <PageCard title="Контент" q={q} onQ={setQ} searchLabel="Поиск по названию" addLabel={addLabel} onAdd={() => setEdit({ kind: tab })}
        tabs={tabs} tab={tab} onTab={(t) => { setTab(t as Kind); if (t !== 'exercises') setLessonF(null); }} view={view} onView={setView}
        filtersOpen={fOpen} onFilters={() => setFOpen(!fOpen)} filtersActive={courseSel.length + typeSel.length}
        side={fOpen && <FilterPanel key={tab + tree.length} defs={defs} value={fv} onApply={(v) => setFv({ ...fv, ...v })} onClose={() => setFOpen(false)} />}>
        {lessonF && tab === 'exercises' && (
          <p className="adm-note">Урок: <b>{lessonF.title}</b><button type="button" className="adm-link" onClick={() => setLessonF(null)}>показать все</button></p>
        )}
        {table}
      </PageCard>
      {drawer()}
    </>
  );
}

// Для урока теория берётся отдельным запросом
function LessonAware(p: { kind: Kind; id?: number; fields: FieldDef[]; initial: Record<string, any>; onSave: (v: Record<string, any>) => Promise<void>; onCancel: () => void }) {
  const [init, setInit] = useState<Record<string, any> | null>(p.kind === 'lessons' && p.id !== undefined ? null : p.initial);
  useEffect(() => { if (p.kind === 'lessons' && p.id !== undefined) adm.lesson(p.id).then((l) => setInit({ ...p.initial, theory: l.theory ?? '', xpReward: l.xpReward })).catch(() => setInit(p.initial)); }, [p.kind, p.id]);
  if (!init) return <p className="adm-note">Загрузка…</p>;
  return <EntityForm fields={p.fields} initial={init} onSave={p.onSave} onCancel={p.onCancel} />;
}

function ExerciseDrawer({ lessons, ex, presetLesson, onDone, onCancel }: { lessons: LessonRow[]; ex?: Ex; presetLesson?: number; onDone: () => void; onCancel: () => void }) {
  const [lid, setLid] = useState<number>(ex?.lessonId ?? presetLesson ?? lessons[0]?.id ?? 0);
  if (!lid) return <p className="adm-note">Сначала добавьте урок.</p>;
  return (
    <>
      {!ex && <Field label="Урок"><select value={lid} onChange={(e) => setLid(Number(e.target.value))}>{lessons.map((l) => <option key={l.id} value={l.id}>{l.course} › {l.unit} › {l.title}</option>)}</select></Field>}
      <ExerciseForm key={lid} lessonId={lid} ex={ex} onDone={onDone} onCancel={onCancel} />
    </>
  );
}
