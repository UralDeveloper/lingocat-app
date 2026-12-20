import { useEffect, useState } from 'react';
import { BookOpen, Crown, GraduationCap, Layers, Library, Megaphone, Users as UsersIcon, Zap, type LucideIcon } from 'lucide-react';
import { adm, errText } from './adminApi';
import { Err, num } from './ui';

type Stats = Awaited<ReturnType<typeof adm.stats>>;

function Ring({ value, total, label, tone }: { value: number; total: number; label: string; tone: string }) {
  const r = 42, c = 2 * Math.PI * r;
  const p = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <figure className="adm-ring" aria-label={`${label}: ${Math.round(p * 100)}%`}>
      <svg viewBox="0 0 100 100" role="img" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="#eef0f4" strokeWidth="10" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={tone} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${p * c} ${c}`} transform="rotate(-90 50 50)" />
        <text x="50" y="56" textAnchor="middle" fontSize="20" fontWeight="600" fill="#1c1f26">{Math.round(p * 100)}%</text>
      </svg>
      <figcaption>{label}<small>{num(value)} из {num(total)}</small></figcaption>
    </figure>
  );
}

function Metric({ icon: I, label, value, note }: { icon: LucideIcon; label: string; value: number | string; note?: string }) {
  return (
    <div className="adm-card adm-metric">
      <span className="adm-metric-ico" aria-hidden><I size={18} /></span>
      <div><small>{label}</small><b>{typeof value === 'number' ? num(value) : value}</b>{note && <em>{note}</em>}</div>
    </div>
  );
}

export function Dashboard({ go }: { go: (t: 'content' | 'vocab' | 'users' | 'broadcast') => void }) {
  const [s, setS] = useState<Stats | null>(null);
  const [c, setC] = useState<{ courses: number; units: number; lessons: number; vocab: number } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    adm.stats().then(setS).catch((e) => setErr(errText(e)));
    Promise.all([adm.tree(), adm.vocab('', 0, 1)]).then(([t, v]) => setC({
      courses: t.length, units: t.reduce((a, x) => a + x.units.length, 0), lessons: t.reduce((a, x) => a + x.units.reduce((b, u) => b + u.lessons.length, 0), 0), vocab: v.total,
    })).catch(() => {});
  }, []);
  if (err) return <Err>{err}</Err>;
  if (!s) return <p className="adm-note">Загрузка…</p>;
  const free = Math.max(0, s.users - s.premium);
  const idle = Math.max(0, s.users - s.active7d);
  const seg = [['Premium', s.premium, '#f4713a'], ['Остальные активные', Math.max(0, s.active7d - Math.min(s.premium, s.active7d)), '#f9b48f'], ['Неактивные', Math.max(0, idle - 0), '#e6e8ee']] as const;
  const sum = seg.reduce((a, x) => a + x[1], 0) || 1;
  return (
    <div className="adm-dash">
      <div className="adm-metrics">
        <Metric icon={UsersIcon} label="Пользователей" value={s.users} />
        <Metric icon={Zap} label="Активных за 7 дней" value={s.active7d} />
        <Metric icon={GraduationCap} label="Уроков пройдено" value={s.lessonsCompleted} />
        <Metric icon={Crown} label="Premium" value={s.premium} />
        <Metric icon={Megaphone} label="Наград за рекламу" value={s.adRewards} />
      </div>
      <div className="adm-dash-row">
        <section className="adm-card adm-panel" aria-label="Аудитория">
          <h3>Аудитория</h3>
          <div className="adm-rings">
            <Ring value={s.active7d} total={s.users} label="Активные за 7 дней" tone="#f4713a" />
            <Ring value={s.premium} total={s.users} label="Premium" tone="#e0a100" />
            <Ring value={free} total={s.users} label="Без premium" tone="#8a93a6" />
          </div>
          <div className="adm-stack" role="img" aria-label="Структура аудитории">
            {seg.map(([l, v, col]) => <i key={l} style={{ width: `${(v / sum) * 100}%`, background: col }} />)}
          </div>
          <ul className="adm-legend">{seg.map(([l, v, col]) => <li key={l}><i style={{ background: col }} />{l}<b>{num(v)}</b></li>)}</ul>
        </section>
        <section className="adm-card adm-panel" aria-label="Контент">
          <h3>Контент</h3>
          <div className="adm-tiles">
            <button type="button" onClick={() => go('content')}><Layers size={18} /><b>{c ? num(c.courses) : '…'}</b><small>курсов</small></button>
            <button type="button" onClick={() => go('content')}><BookOpen size={18} /><b>{c ? num(c.units) : '…'}</b><small>юнитов</small></button>
            <button type="button" onClick={() => go('content')}><GraduationCap size={18} /><b>{c ? num(c.lessons) : '…'}</b><small>уроков</small></button>
            <button type="button" onClick={() => go('vocab')}><Library size={18} /><b>{c ? num(c.vocab) : '…'}</b><small>слов</small></button>
          </div>
          <div className="adm-actions">
            <button type="button" className="adm-btn adm-btn--accent" onClick={() => go('broadcast')}>Новая рассылка</button>
            <button type="button" className="adm-btn adm-btn--gray" onClick={() => go('users')}>Пользователи</button>
          </div>
        </section>
      </div>
    </div>
  );
}
