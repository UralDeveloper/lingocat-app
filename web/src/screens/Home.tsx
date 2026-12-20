import type { Course, Me } from '../api';

export function Stats({ me }: { me: Me }) {
  return (
    <div className="stats">
      <div className="card"><b>⭐ {me.xp}</b><span className="hint">XP</span></div>
      <div className="card"><b>🔥 {me.streak}</b><span className="hint">стрик</span></div>
      <div className="card"><b>⚡ {me.energy.unlimited ? '∞' : me.energy.left}</b><span className="hint">энергия</span></div>
    </div>
  );
}

export function Home({ me, courses, onLesson }: { me: Me; courses: Course[]; onLesson: (id: number) => void }) {
  return (
    <div>
      <Stats me={me} />
      {courses.map((c) => (
        <section key={c.id}>
          <h1>{c.title} <span className="hint">{c.level}</span></h1>
          {c.units.map((u) => (
            <div key={u.id}>
              <h2>{u.title}</h2>
              {u.lessons.map((l) => (
                <button key={l.id} className="lesson-item" onClick={() => onLesson(l.id)}>
                  <span>{l.completed ? '✅' : '📘'} {l.title}</span><span className="hint">+{l.xpReward} XP</span>
                </button>
              ))}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
