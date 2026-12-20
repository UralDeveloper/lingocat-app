import { useCallback, useEffect, useMemo, useState } from 'react';
import { adm, errText, loadAll, type AdminUser } from './adminApi';
import { Avatar, DataTable, Drawer, Err, Field, FilterPanel, PageCard, Pill, downloadCsv, useDebounced, type Col, type FilterDef, type FilterValue } from './ui';

export type Selected = Map<number, string>;
const DAY = 86400000;
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const name = (u: AdminUser) => u.firstName || (u.username ? '@' + u.username : String(u.tgId));
const premiumOn = (u: AdminUser) => !!u.premiumUntil && u.premiumUntil > Date.now();
const date = (t: number | null) => (t ? new Date(t).toLocaleDateString('ru-RU') : '');

export function Users({ selected, setSelected }: { selected: Selected; setSelected: (m: Selected) => void }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [items, setItems] = useState<AdminUser[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('all');
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [fOpen, setFOpen] = useState(() => window.innerWidth >= 900);
  const [edit, setEdit] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    try { setItems(await loadAll((o, l) => adm.users(dq, o, l), 100)); setErr(''); } catch (e) { setErr(errText(e)); }
    setBusy(false);
  }, [dq]);
  useEffect(() => { load(); }, [load]);

  const week = isoDay(Date.now() - 7 * DAY);
  const active = (u: AdminUser) => !!u.lastActiveDate && u.lastActiveDate >= week;
  const maxXp = Math.max(100, ...items.map((u) => u.xp));
  const defs: FilterDef[] = useMemo(() => [
    { id: 'status', title: 'Статус', kind: 'check', options: [
      { value: 'premium', label: 'Premium', count: items.filter(premiumOn).length },
      { value: 'active', label: 'Активные за 7 дней', count: items.filter(active).length },
      { value: 'muted', label: 'Заблокировали бота / без напоминаний', count: items.filter((u) => u.muted).length }] },
    { id: 'xp', title: 'Опыт (XP)', kind: 'range', min: 0, max: maxXp },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [items, maxXp]);
  const [fv, setFv] = useState<FilterValue>({ status: [], xp: [0, Infinity] });
  const status = fv.status as string[];
  const xp = fv.xp as [number, number];
  const xpOn = xp[0] > 0 || xp[1] < maxXp;

  const tabs = [
    { id: 'all', label: 'Все', count: items.length },
    { id: 'premium', label: 'Premium', count: items.filter(premiumOn).length },
    { id: 'active', label: 'Активные', count: items.filter(active).length },
    { id: 'muted', label: 'Без напоминаний', count: items.filter((u) => u.muted).length },
  ];
  const rows = items.filter((u) =>
    (tab === 'all' || (tab === 'premium' && premiumOn(u)) || (tab === 'active' && active(u)) || (tab === 'muted' && u.muted)) &&
    status.every((s) => (s === 'premium' ? premiumOn(u) : s === 'active' ? active(u) : u.muted)) &&
    (!xpOn || (u.xp >= xp[0] && u.xp <= xp[1])));

  const toggle = (u: AdminUser) => { const m = new Map(selected); if (m.has(u.id)) m.delete(u.id); else m.set(u.id, u.username ?? u.firstName ?? String(u.tgId)); setSelected(m); };
  const exportCsv = () => downloadCsv('users.csv', ['ID', 'Telegram ID', 'Имя', 'Username', 'XP', 'Серия', 'Был', 'Premium до', 'Без напоминаний'],
    rows.map((u) => [u.id, u.tgId, u.firstName, u.username, u.xp, u.streak, u.lastActiveDate, u.premiumUntil ? isoDay(u.premiumUntil) : '', u.muted ? 'да' : '']));

  const cols: Col<AdminUser>[] = [
    { key: 'sel', label: '', w: '44px', render: (u) => <input type="checkbox" className="adm-cb" checked={selected.has(u.id)} onChange={() => toggle(u)} aria-label={`Выбрать для рассылки: ${name(u)}`} /> },
    { key: 'name', label: 'Пользователь', sort: (u) => name(u).toLowerCase(), render: (u) => (
      <div className="adm-cellname"><Avatar text={name(u)} /><div><b>{name(u)}</b><small>{u.username ? '@' + u.username + ' · ' : ''}ID {u.tgId}</small></div></div>) },
    { key: 'xp', label: 'XP', sort: (u) => u.xp, render: (u) => u.xp },
    { key: 'streak', label: 'Серия', sort: (u) => u.streak, render: (u) => u.streak },
    { key: 'last', label: 'Был', sort: (u) => u.lastActiveDate ?? '', render: (u) => u.lastActiveDate ?? '—' },
    { key: 'prem', label: 'Premium', sort: (u) => u.premiumUntil ?? 0, render: (u) => premiumOn(u) ? <Pill tone="orange">до {date(u.premiumUntil)}</Pill> : <Pill>нет</Pill> },
    { key: 'muted', label: 'Напоминания', sort: (u) => (u.muted ? 1 : 0), render: (u) => u.muted ? <Pill tone="red">выключены</Pill> : <Pill tone="green">включены</Pill> },
    { key: 'act', label: '', w: '110px', render: (u) => <button type="button" className="adm-btn adm-btn--gray adm-btn--sm" onClick={() => setEdit(u)}>Premium</button> },
  ];
  const card = (u: AdminUser) => (
    <>
      <div className="adm-cellname"><Avatar text={name(u)} size={40} /><div><b>{name(u)}</b><small>ID {u.tgId}</small></div></div>
      <div className="adm-mini-row"><span>XP {u.xp} · серия {u.streak}</span>{premiumOn(u) ? <Pill tone="orange">Premium</Pill> : null}</div>
      <div className="adm-mini-row"><label className="adm-inline"><input type="checkbox" className="adm-cb" checked={selected.has(u.id)} onChange={() => toggle(u)} /> В рассылку</label>
        <button type="button" className="adm-btn adm-btn--gray adm-btn--sm" onClick={() => setEdit(u)}>Premium</button></div>
    </>
  );

  return (
    <>
      <Err>{err}</Err>
      <PageCard title="Пользователи" q={q} onQ={setQ} searchLabel="Поиск: имя, @username или Telegram ID" onExport={exportCsv}
        tabs={tabs} tab={tab} onTab={setTab} view={view} onView={setView}
        filtersOpen={fOpen} onFilters={() => setFOpen(!fOpen)} filtersActive={status.length + (xpOn ? 1 : 0)}
        side={fOpen && <FilterPanel key={items.length} defs={defs} value={fv} onApply={setFv} onClose={() => setFOpen(false)} />}>
        <p className="adm-note">Выбрано для рассылки: {selected.size}{selected.size > 0 && <button type="button" className="adm-link" onClick={() => setSelected(new Map())}>сбросить</button>}</p>
        <DataTable rows={rows} cols={cols} rowKey={(u) => u.id} view={view} card={card} label="Таблица пользователей" loading={busy} unit="Пользователей" />
      </PageCard>
      {edit && <PremiumDrawer user={items.find((u) => u.id === edit.id) ?? edit} onClose={() => setEdit(null)} onChanged={load} />}
    </>
  );
}

function PremiumDrawer({ user, onClose, onChanged }: { user: AdminUser; onClose: () => void; onChanged: () => void }) {
  const [days, setDays] = useState('30');
  const [err, setErr] = useState('');
  const act = async (f: () => Promise<unknown>) => { try { await f(); setErr(''); onChanged(); } catch (e) { setErr(errText(e)); } };
  return (
    <Drawer title={name(user)} onClose={onClose}>
      <div className="adm-kv">
        <span>Telegram ID</span><b>{user.tgId}</b>
        <span>XP / серия</span><b>{user.xp} / {user.streak}</b>
        <span>Был</span><b>{user.lastActiveDate ?? '—'}</b>
        <span>Напоминания</span><b>{user.muted ? 'выключены' : 'включены'}</b>
        <span>Premium</span><b>{premiumOn(user) ? 'до ' + date(user.premiumUntil) : 'нет'}</b>
      </div>
      <Err>{err}</Err>
      <Field label="Дней premium"><input type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
      <div className="adm-actions">
        <button type="button" className="adm-btn adm-btn--accent" onClick={() => act(() => adm.grant(user.id, Number(days)))}>Выдать premium</button>
        {user.premiumUntil ? <button type="button" className="adm-btn adm-btn--gray" onClick={() => act(() => adm.revoke(user.id))}>Снять premium</button> : null}
      </div>
    </Drawer>
  );
}
