import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type Lesson as L, type Me } from '../api';
import { Markdown } from '../components/Markdown';
import { ExerciseView, type ExerciseApi } from '../components/ExerciseView';
import { tg, useBackButton, useMainButton } from '../tg';

type Phase = 'theory' | 'exercise' | 'done';

export function Lesson({ id, onExit, onMe }: { id: number; onExit: () => void; onMe: (m: Me) => void }) {
  const [lesson, setLesson] = useState<L | null>(null);
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<Phase>('theory');
  const [idx, setIdx] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [result, setResult] = useState<boolean | null>(null);
  const [summary, setSummary] = useState<{ xpEarned: number; streak: number } | null>(null);
  const api_ = useRef<ExerciseApi | null>(null);
  const [ready, setReady] = useState(false);

  useBackButton(onExit);
  useEffect(() => {
    api.lesson(id).then(setLesson).catch((e: ApiError) => setError(e.status === 402 ? 'Энергия закончилась. Посмотрите рекламу или оформите Premium в профиле.' : 'Не удалось загрузить урок'));
  }, [id]);

  const total = lesson?.exercises.length ?? 0;

  const next = useCallback(async () => {
    if (!lesson) return;
    if (phase === 'theory') return setPhase(total ? 'exercise' : 'done');
    if (result === null) {
      if (!api_.current?.ready) return;
      const ok = api_.current.check();
      setResult(ok);
      if (ok) setCorrect((c) => c + 1);
      tg?.HapticFeedback?.notificationOccurred(ok ? 'success' : 'error');
      return;
    }
    api_.current = null; setReady(false); setResult(null);
    if (idx + 1 < total) return setIdx(idx + 1);
    setPhase('done');
    const r = await api.complete(id, correct, total).catch(() => null);
    if (r) { setSummary(r); onMe(r.me); }
  }, [lesson, phase, result, idx, total, correct, id, onMe]);

  const label = phase === 'theory' ? 'Начать' : phase === 'exercise' ? (result === null ? 'Проверить' : 'Дальше') : 'Готово';
  const enabled = phase !== 'exercise' || result !== null || ready;
  const hasMain = useMainButton(lesson ? label : null, phase === 'done' ? onExit : next, enabled);

  if (error) return <div className="card">{error}<p><button onClick={onExit}>Назад</button></p></div>;
  if (!lesson) return <p className="hint">Загрузка…</p>;

  const ex = lesson.exercises[idx];
  return (
    <div>
      {phase !== 'done' && <div className="progress"><div style={{ width: `${phase === 'theory' ? 0 : ((idx + (result !== null ? 1 : 0)) / total) * 100}%` }} /></div>}
      {phase === 'theory' && (<><h1>{lesson.title}</h1><Markdown src={lesson.theory ?? ''} /></>)}
      {phase === 'exercise' && ex && (
        <div key={ex.id}>
          <h2>{ex.prompt}</h2>
          <ExerciseView ex={ex} locked={result !== null} onState={(a) => { api_.current = a; setReady(a.ready); }} />
          {result !== null && (
            <div className={`feedback ${result ? 'ok' : 'bad'}`}>
              {result ? 'Верно!' : <>Неверно. Правильный ответ: <b>{api_.current?.correctText}</b></>}
            </div>
          )}
        </div>
      )}
      {phase === 'done' && (
        <div className="center">
          <div className="big">🎉</div>
          <h1>Урок пройден</h1>
          <p>Верных ответов: {correct} из {total}</p>
          {summary && <p>+{summary.xpEarned} XP · стрик {summary.streak} дн.</p>}
        </div>
      )}
      {!hasMain && <p><button className="block" disabled={!enabled} onClick={phase === 'done' ? onExit : next}>{label}</button></p>}
    </div>
  );
}
