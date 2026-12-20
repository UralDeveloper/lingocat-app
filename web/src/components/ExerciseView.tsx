import { useMemo, useState } from 'react';
import type { Exercise } from '../api';
import { AudioButton } from './AudioButton';

export interface ExerciseApi {
  // true, когда ответ полностью собран и его можно проверять
  ready: boolean;
  check: () => boolean;
  correctText: string;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
const shuffle = <T,>(a: T[]) => [...a].sort(() => Math.random() - 0.5);

// Каждое упражнение сообщает наверх готовность и функцию проверки через onState
export function ExerciseView({ ex, locked, onState }: { ex: Exercise; locked: boolean; onState: (a: ExerciseApi) => void }) {
  const p = ex.payload;
  switch (ex.type) {
    case 'choice':
    case 'listening':
      return <Choice ex={ex} locked={locked} onState={onState} />;
    case 'fill_blank':
      return <FillBlank ex={ex} locked={locked} onState={onState} />;
    case 'match_pairs':
      return <Match ex={ex} locked={locked} onState={onState} />;
    case 'sentence_builder':
      return <Builder ex={ex} locked={locked} onState={onState} />;
    case 'type_word':
      return <TypeWord ex={ex} locked={locked} onState={onState} />;
    default:
      return <p>Неизвестный тип: {String(p)}</p>;
  }
}

type P = { ex: Exercise; locked: boolean; onState: (a: ExerciseApi) => void };

function Choice({ ex, locked, onState }: P) {
  const { options, answer, text } = ex.payload as { options: string[]; answer: number; text?: string };
  const [sel, setSel] = useState<number | null>(null);
  const pick = (i: number) => {
    if (locked) return;
    setSel(i);
    onState({ ready: true, check: () => i === answer, correctText: options[answer] });
  };
  return (
    <div>
      {ex.type === 'listening' && <p className="center"><AudioButton url={ex.audioUrl} text={text ?? ''} label="🔊 Слушать" /></p>}
      {options.map((o, i) => {
        const cls = locked ? (i === answer ? 'ok' : i === sel ? 'bad' : '') : i === sel ? 'sel' : '';
        return <button key={i} className={`opt ${cls}`} onClick={() => pick(i)}>{o}</button>;
      })}
    </div>
  );
}

function FillBlank({ ex, locked, onState }: P) {
  const { sentence, options, answer } = ex.payload as { sentence: string; options: string[]; answer: string };
  const [sel, setSel] = useState<string | null>(null);
  const [a, b] = sentence.split('___');
  const pick = (o: string) => {
    if (locked) return;
    setSel(o);
    onState({ ready: true, check: () => o === answer, correctText: answer });
  };
  return (
    <div>
      <h2>{a}<u>{sel ?? '    '}</u>{b}</h2>
      <div className="row">{options.map((o) => <button key={o} className={`chip ${sel === o ? 'sel' : ''}`} onClick={() => pick(o)}>{o}</button>)}</div>
    </div>
  );
}

function Match({ ex, locked, onState }: P) {
  const pairs = (ex.payload as { pairs: [string, string][] }).pairs;
  const right = useMemo(() => shuffle(pairs.map((x) => x[1])), [pairs]);
  const [left, setLeft] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState(0);
  const tap = (side: 'l' | 'r', v: string) => {
    if (locked) return;
    if (side === 'l') return setLeft(v);
    if (!left) return;
    if (pairs.find((x) => x[0] === left)![1] === v) {
      const nd = { ...done, [left]: v };
      setDone(nd);
      if (Object.keys(nd).length === pairs.length) onState({ ready: true, check: () => errors === 0, correctText: 'Без ошибок' });
    } else setErrors(errors + 1);
    setLeft(null);
  };
  const used = new Set(Object.values(done));
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>{pairs.map(([l]) => <button key={l} className={`opt ${left === l ? 'sel' : ''} ${done[l] ? 'ok' : ''}`} disabled={!!done[l]} onClick={() => tap('l', l)}>{l}</button>)}</div>
      <div style={{ flex: 1 }}>{right.map((r) => <button key={r} className={`opt ${used.has(r) ? 'ok' : ''}`} disabled={used.has(r)} onClick={() => tap('r', r)}>{r}</button>)}</div>
    </div>
  );
}

function Builder({ ex, locked, onState }: P) {
  const { words, answer } = ex.payload as { words: string[]; answer: string[] };
  const pool = useMemo(() => shuffle(words.map((w, i) => ({ w, i }))), [words]);
  const [chosen, setChosen] = useState<number[]>([]);
  const update = (c: number[]) => {
    setChosen(c);
    const sentence = c.map((i) => pool.find((x) => x.i === i)!.w);
    onState({ ready: c.length > 0, check: () => sentence.join(' ') === answer.join(' '), correctText: answer.join(' ') });
  };
  return (
    <div>
      <div className="slot">{chosen.map((i) => <button key={i} className="chip" onClick={() => !locked && update(chosen.filter((x) => x !== i))}>{pool.find((x) => x.i === i)!.w}</button>)}</div>
      <div className="row">{pool.map(({ w, i }) => <button key={i} className={`chip ${chosen.includes(i) ? 'done' : ''}`} disabled={chosen.includes(i) || locked} onClick={() => update([...chosen, i])}>{w}</button>)}</div>
    </div>
  );
}

function TypeWord({ ex, locked, onState }: P) {
  const { answer, accept = [] } = ex.payload as { answer: string; accept?: string[] };
  const [v, setV] = useState('');
  const change = (t: string) => {
    setV(t);
    onState({ ready: t.trim().length > 0, check: () => [answer, ...accept].some((a) => norm(a) === norm(t)), correctText: answer });
  };
  return <input className="text" value={v} disabled={locked} autoCapitalize="off" autoCorrect="off" placeholder="Введите ответ" onChange={(e) => change(e.target.value)} />;
}
