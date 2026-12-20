import { useCallback, useEffect, useState } from 'react';
import { api, type Course, type Me } from './api';
import { Home } from './screens/Home';
import { Lesson } from './screens/Lesson';
import { Review } from './screens/Review';
import { Profile } from './screens/Profile';

type Tab = 'home' | 'review' | 'profile';

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [tab, setTab] = useState<Tab>('home');
  const [lessonId, setLessonId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setCourses(await api.courses());
    setMe(await api.me());
  }, []);

  useEffect(() => {
    api.login().then((m) => { setMe(m); return api.courses(); }).then(setCourses)
      .catch(() => setError('Не удалось войти. Откройте приложение из Telegram.'));
  }, []);

  const exitLesson = useCallback(() => { setLessonId(null); refresh(); }, [refresh]);

  if (error) return <div className="app"><div className="card">{error}</div></div>;
  if (!me) return <div className="app"><p className="hint">Загрузка…</p></div>;

  if (lessonId !== null) return <div className="app"><Lesson id={lessonId} onExit={exitLesson} onMe={setMe} /></div>;

  return (
    <div className="app">
      {tab === 'home' && <Home me={me} courses={courses} onLesson={setLessonId} />}
      {tab === 'review' && <Review />}
      {tab === 'profile' && <Profile me={me} onMe={setMe} />}
      <nav className="nav">
        {([['home', '📚 Уроки'], ['review', '🔁 Слова'], ['profile', '👤 Профиль']] as const).map(([t, l]) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>
        ))}
      </nav>
    </div>
  );
}
