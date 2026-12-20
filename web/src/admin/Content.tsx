import { useCallback, useEffect, useState } from 'react';
import { adm, errText, type Ex, type TreeCourse } from './adminApi';
import { ExerciseForm, TYPES } from './ExerciseForm';

type Field = { key: string; label: string; kind?: 'text' | 'number' | 'area' };

function EntityForm({ fields, initial, onSave, onCancel }: { fields: Field[]; initial: Record<string, any>; onSave: (v: Record<string, any>) => Promise<void>; onCancel: () => void }) {
  const [v, setV] = useState<Record<string, any>>(initial);
  const [err, setErr] = useState('');
  const submit = async () => {
    const out: Record<string, any> = {};
    for (const f of fields) {
      const x = v[f.key];
      if (x === undefined || x === null || (f.kind === 'number' && x === '')) continue;
      out[f.key] = f.kind === 'number' ? Number(x) : x;
    }
    try { await onSave(out); } catch (e) { setErr(errText(e)); }
  };
  return (
    <div className="a-form">
      {fields.map((f) => (
        <label key={f.key}>{f.label}
          {f.kind === 'area'
            ? <textarea rows={6} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
            : <input type={f.kind === 'number' ? 'number' : 'text'} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />}
        </label>
      ))}
      {err && <p className="a-err">{err}</p>}
      <div className="row"><button onClick={submit}>Сохранить</button><button className="ghost" onClick={onCancel}>Отмена</button></div>
    </div>
  );
}

const F = {
  course: [{ key: 'title', label: 'Название' }, { key: 'level', label: 'Уровень (A1…)' }, { key: 'description', label: 'Описание' }] as Field[],
  unit: [{ key: 'title', label: 'Название' }, { key: 'order', label: 'Порядок', kind: 'number' }] as Field[],
  lesson: [{ key: 'title', label: 'Название' }, { key: 'xpReward', label: 'XP за урок', kind: 'number' }, { key: 'order', label: 'Порядок', kind: 'number' }, { key: 'theory', label: 'Теория (markdown)', kind: 'area' }] as Field[],
};

export function Content() {
  const [tree, setTree] = useState<TreeCourse[]>([]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<{ key: string; node: React.ReactNode } | null>(null);
  const [lessonId, setLessonId] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => adm.tree().then(setTree).catch((e) => setErr(errText(e))), []);
  useEffect(() => { load(); }, [load]);
  const toggle = (k: string) => setOpen({ ...open, [k]: !open[k] });
  const done = () => { setForm(null); load(); };
  const del = async (kind: string, id: number, name: string) => {
    if (!confirm(`Удалить «${name}» вместе со вложенным?`)) return;
    try { await adm.remove(kind, id); load(); } catch (e) { setErr(errText(e)); }
  };
  const show = (key: string, fields: Field[], initial: Record<string, any>, save: (v: any) => Promise<any>) =>
    setForm({ key, node: <EntityForm fields={fields} initial={initial} onSave={async (v) => { await save(v); done(); }} onCancel={() => setForm(null)} /> });

  if (lessonId !== null) return <LessonEditor id={lessonId} onBack={() => { setLessonId(null); load(); }} />;
  const slot = (key: string) => form?.key === key ? form.node : null;

  return (
    <div>
      {err && <p className="a-err">{err}</p>}
      {tree.map((c) => (
        <div className="card" key={c.id}>
          <div className="a-line">
            <button className="ghost a-grow" onClick={() => toggle('c' + c.id)}>{open['c' + c.id] ? '▾' : '▸'} {c.title} <span className="hint">{c.level}</span></button>
            <button className="ghost" onClick={() => show('ec' + c.id, F.course, c, (v) => adm.update('courses', c.id, v))}>✎</button>
            <button className="ghost" onClick={() => del('courses', c.id, c.title)}>🗑</button>
          </div>
          {slot('ec' + c.id)}
          {open['c' + c.id] && (
            <div className="a-nest">
              {c.units.map((u) => (
                <div key={u.id}>
                  <div className="a-line">
                    <button className="ghost a-grow" onClick={() => toggle('u' + u.id)}>{open['u' + u.id] ? '▾' : '▸'} {u.title}</button>
                    <button className="ghost" onClick={() => show('eu' + u.id, F.unit, u, (v) => adm.update('units', u.id, v))}>✎</button>
                    <button className="ghost" onClick={() => del('units', u.id, u.title)}>🗑</button>
                  </div>
                  {slot('eu' + u.id)}
                  {open['u' + u.id] && (
                    <div className="a-nest">
                      {u.lessons.map((l) => (
                        <div className="a-line" key={l.id}>
                          <button className="ghost a-grow" onClick={() => setLessonId(l.id)}>{l.title} <span className="hint">· {l.xpReward} XP</span></button>
                          <button className="ghost" onClick={() => del('lessons', l.id, l.title)}>🗑</button>
                        </div>
                      ))}
                      {slot('nl' + u.id) ?? <button className="ghost" onClick={() => show('nl' + u.id, F.lesson, {}, (v) => adm.create('lessons', { ...v, unitId: u.id }))}>+ урок</button>}
                    </div>
                  )}
                </div>
              ))}
              {slot('nu' + c.id) ?? <button className="ghost" onClick={() => show('nu' + c.id, F.unit, {}, (v) => adm.create('units', { ...v, courseId: c.id }))}>+ юнит</button>}
            </div>
          )}
        </div>
      ))}
      {slot('nc') ?? <button onClick={() => show('nc', F.course, {}, (v) => adm.create('courses', v))}>+ курс</button>}
    </div>
  );
}

function LessonEditor({ id, onBack }: { id: number; onBack: () => void }) {
  const [lesson, setLesson] = useState<Awaited<ReturnType<typeof adm.lesson>> | null>(null);
  const [edit, setEdit] = useState<Ex | 'new' | null>(null);
  const [meta, setMeta] = useState(false);
  const [err, setErr] = useState('');
  const load = useCallback(() => adm.lesson(id).then(setLesson).catch((e) => setErr(errText(e))), [id]);
  useEffect(() => { load(); }, [load]);
  if (!lesson) return <p className="hint">{err || 'Загрузка…'}</p>;
  const del = async (e: Ex) => { if (confirm('Удалить упражнение?')) { await adm.remove('exercises', e.id).catch((x) => setErr(errText(x))); load(); } };
  return (
    <div>
      <button className="ghost" onClick={onBack}>← К дереву</button>
      <h2>{lesson.title}</h2>
      {meta
        ? <EntityForm fields={F.lesson} initial={lesson} onSave={async (v) => { await adm.update('lessons', id, v); setMeta(false); load(); }} onCancel={() => setMeta(false)} />
        : <button className="ghost" onClick={() => setMeta(true)}>✎ Название, XP, теория</button>}
      <h2>Упражнения</h2>
      {err && <p className="a-err">{err}</p>}
      {lesson.exercises.map((e) => (
        edit && edit !== 'new' && edit.id === e.id
          ? <div className="card" key={e.id}><ExerciseForm lessonId={id} ex={e} onDone={() => { setEdit(null); load(); }} onCancel={() => setEdit(null)} /></div>
          : (
            <div className="card a-line" key={e.id}>
              <div className="a-grow"><b>{e.order}. {e.prompt}</b><div className="hint">{TYPES[e.type] ?? e.type}</div></div>
              <button className="ghost" onClick={() => setEdit(e)}>✎</button>
              <button className="ghost" onClick={() => del(e)}>🗑</button>
            </div>
          )
      ))}
      {edit === 'new'
        ? <div className="card"><ExerciseForm lessonId={id} onDone={() => { setEdit(null); load(); }} onCancel={() => setEdit(null)} /></div>
        : <button onClick={() => setEdit('new')}>+ упражнение</button>}
    </div>
  );
}
