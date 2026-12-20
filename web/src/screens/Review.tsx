import { useEffect, useState } from 'react';
import { api, type ReviewCard } from '../api';
import { AudioButton } from '../components/AudioButton';

const RATINGS = [[1, 'Again'], [2, 'Hard'], [3, 'Good'], [4, 'Easy']] as const;

export function Review() {
  const [cards, setCards] = useState<ReviewCard[] | null>(null);
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);

  useEffect(() => { api.due().then(setCards); }, []);
  if (!cards) return <p className="hint">Загрузка…</p>;
  const c = cards[i];
  if (!c) return <div className="center card"><div className="big">✅</div><h1>На сегодня всё</h1><p className="hint">Карточек к повторению больше нет</p></div>;

  const rate = async (r: number) => {
    await api.answer(c.cardId, r);
    setShown(false);
    setI(i + 1);
  };
  return (
    <div>
      <p className="hint">Карточка {i + 1} из {cards.length}</p>
      <div className="card center">
        <h1>{c.vocab.word}</h1>
        <p className="hint">{c.vocab.transcription}</p>
        <AudioButton url={c.vocab.audioUrl} text={c.vocab.word} />
        {shown && <><h2>{c.vocab.translation}</h2><p className="hint">{c.vocab.example}</p></>}
      </div>
      {!shown
        ? <button className="block" onClick={() => setShown(true)}>Показать перевод</button>
        : <div className="row">{RATINGS.map(([r, t]) => <button key={r} style={{ flex: 1 }} className={r === 1 ? 'ghost' : ''} onClick={() => rate(r)}>{t}</button>)}</div>}
    </div>
  );
}
