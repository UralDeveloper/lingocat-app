import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsLeft, ChevronsRight, Download, LayoutGrid, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react';

// Общие компоненты админки: карточка раздела, таблица, панель фильтров, боковая панель, CSV

export const num = (n: number) => n.toLocaleString('ru-RU');

export function useDebounced<T>(v: T, ms = 250): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

// CSV на клиенте: BOM для Excel, экранирование кавычек, защита от формул
export function downloadCsv(name: string, head: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (x: string | number | null | undefined) => {
    let s = x === null || x === undefined ? '' : String(x);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[";\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const HUES = [14, 28, 160, 200, 260, 330];
export function Avatar({ text, size = 32 }: { text: string; size?: number }) {
  const t = (text || '?').trim();
  const h = HUES[[...t].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
  return <span className="adm-ava" aria-hidden style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${h} 85% 94%)`, color: `hsl(${h} 60% 38%)` }}>{[...t][0]?.toUpperCase()}</span>;
}

export function Pill({ children, tone = 'gray' }: { children: ReactNode; tone?: 'gray' | 'orange' | 'green' | 'red' }) {
  return <span className={`adm-pill adm-pill--${tone}`}>{children}</span>;
}

export function Err({ children }: { children?: ReactNode }) {
  return children ? <p className="adm-err" role="alert">{children}</p> : null;
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <label className="adm-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

// Боковая панель редактирования (на телефоне на весь экран)
export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const first = el.querySelector<HTMLElement>('input:not([type=hidden]),select,textarea,button:not(.adm-icon-btn)');
    (first ?? el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),select,textarea,[tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="adm-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="adm-drawer" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}>
        <div className="adm-drawer-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="adm-icon-btn" onClick={onClose} aria-label="Закрыть"><X size={18} /></button>
        </div>
        <div className="adm-drawer-body">{children}</div>
      </div>
    </div>
  );
}

export interface Tab { id: string; label: string; count?: number }

// Белая карточка раздела: заголовок, поиск, экспорт, добавление, табы со счётчиками, переключатель вида
export function PageCard(p: {
  title: string; q?: string; onQ?: (v: string) => void; searchLabel?: string;
  onExport?: () => void; addLabel?: string; onAdd?: () => void;
  tabs?: Tab[]; tab?: string; onTab?: (id: string) => void;
  view?: 'list' | 'grid'; onView?: (v: 'list' | 'grid') => void;
  filtersOpen?: boolean; onFilters?: () => void; filtersActive?: number;
  children: ReactNode; side?: ReactNode;
}) {
  return (
    <div className={`adm-split${p.side ? ' adm-split--side' : ''}`}>
      <section className="adm-card adm-page" aria-label={p.title}>
        <div className="adm-page-head">
          <h2>{p.title}</h2>
          <div className="adm-tools">
            {p.onQ && (
              <label className="adm-search adm-search--sm">
                <Search size={16} aria-hidden />
                <input type="search" value={p.q ?? ''} onChange={(e) => p.onQ!(e.target.value)} placeholder="Поиск" aria-label={p.searchLabel ?? 'Поиск'} />
              </label>
            )}
            {p.onExport && <button type="button" className="adm-btn adm-btn--gray" onClick={p.onExport}><span>Экспорт</span><Download size={16} aria-hidden /></button>}
            {p.onAdd && <button type="button" className="adm-btn adm-btn--accent" onClick={p.onAdd}><span>{p.addLabel ?? 'Добавить'}</span><Plus size={16} aria-hidden /></button>}
            {p.onFilters && (
              <button type="button" className={`adm-icon-btn adm-icon-btn--sq${p.filtersOpen ? ' is-on' : ''}`} onClick={p.onFilters} aria-label="Фильтры" aria-expanded={!!p.filtersOpen}>
                <SlidersHorizontal size={16} />{!!p.filtersActive && <i className="adm-dot" aria-hidden />}
              </button>
            )}
          </div>
        </div>
        {(p.tabs || p.onView) && (
          <div className="adm-subbar">
            {p.tabs && (
              <div className="adm-tabs" role="tablist">
                {p.tabs.map((t) => (
                  <button key={t.id} type="button" role="tab" aria-selected={p.tab === t.id} className={`adm-tab${p.tab === t.id ? ' is-on' : ''}`} onClick={() => p.onTab?.(t.id)}>
                    {t.label}{t.count !== undefined && <span className="adm-count">{t.count > 9999 ? Math.round(t.count / 1000) + 'k' : t.count}</span>}
                  </button>
                ))}
              </div>
            )}
            {p.onView && (
              <div className="adm-seg" role="group" aria-label="Вид">
                <button type="button" className={p.view === 'list' ? 'is-on' : ''} onClick={() => p.onView!('list')} aria-label="Список" aria-pressed={p.view === 'list'}><List size={16} /></button>
                <button type="button" className={p.view === 'grid' ? 'is-on' : ''} onClick={() => p.onView!('grid')} aria-label="Сетка" aria-pressed={p.view === 'grid'}><LayoutGrid size={16} /></button>
              </div>
            )}
          </div>
        )}
        {p.children}
      </section>
      {p.side}
    </div>
  );
}

export interface Col<T> { key: string; label: string; render: (r: T) => ReactNode; sort?: (r: T) => string | number | null | undefined; className?: string; w?: string }

// Таблица с сортировкой по колонкам и пагинацией; в режиме «сетка» рисует карточки
export function DataTable<T>(p: { rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string | number; view?: 'list' | 'grid'; card?: (r: T) => ReactNode; label: string; empty?: string; loading?: boolean; unit?: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [size, setSize] = useState(10);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const c = p.cols.find((x) => x.key === sort?.key);
    if (!c?.sort || !sort) return p.rows;
    const f = c.sort;
    return [...p.rows].sort((a, b) => {
      const x = f(a) ?? '', y = f(b) ?? '';
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ru');
      return r * sort.dir;
    });
  }, [p.rows, p.cols, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const cur = Math.min(page, pages - 1);
  const slice = sorted.slice(cur * size, cur * size + size);
  const go = (n: number) => setPage(Math.max(0, Math.min(pages - 1, n)));
  const grid = p.view === 'grid' && p.card;
  return (
    <>
      <div className="adm-tablewrap" tabIndex={0} role="region" aria-label={p.label}>
        {grid ? (
          <div className="adm-cards">{slice.map((r) => <div className="adm-mini" key={p.rowKey(r)}>{p.card!(r)}</div>)}</div>
        ) : (
          <table className="adm-table">
            <thead><tr>
              {p.cols.map((c) => {
                const on = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" style={c.w ? { width: c.w } : undefined} className={c.className} aria-sort={on ? (sort!.dir === 1 ? 'ascending' : 'descending') : undefined}>
                    {c.sort
                      ? <button type="button" className="adm-th" onClick={() => setSort(on && sort!.dir === -1 ? null : { key: c.key, dir: on ? -1 : 1 })}>
                          {c.label}{on ? (sort!.dir === 1 ? <ChevronUp size={14} /> : <ChevronDown size={14} />) : <ArrowDownUp size={13} className="adm-th-idle" />}
                        </button>
                      : c.label}
                  </th>
                );
              })}
            </tr></thead>
            <tbody>{slice.map((r) => <tr key={p.rowKey(r)}>{p.cols.map((c) => <td key={c.key} className={c.className}>{c.render(r)}</td>)}</tr>)}</tbody>
          </table>
        )}
        {!slice.length && <p className="adm-empty">{p.loading ? 'Загрузка…' : p.empty ?? 'Ничего не найдено'}</p>}
      </div>
      <div className="adm-pager">
        <span className="adm-pager-total">{p.unit ?? 'Строк'}: {num(sorted.length)}</span>
        <label className="adm-rows">Строк на странице
          <span className="adm-select"><select value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }}>{[10, 25, 50, 100].map((n) => <option key={n}>{n}</option>)}</select><ChevronDown size={14} aria-hidden /></span>
        </label>
        <span className="adm-pager-page" aria-live="polite">Страница {cur + 1} из {pages}</span>
        <div className="adm-pager-btns">
          <button type="button" className="adm-icon-btn adm-icon-btn--sq" disabled={cur === 0} onClick={() => go(0)} aria-label="Первая страница"><ChevronsLeft size={16} /></button>
          <button type="button" className="adm-icon-btn adm-icon-btn--sq" disabled={cur === 0} onClick={() => go(cur - 1)} aria-label="Назад"><ChevronLeft size={16} /></button>
          <button type="button" className="adm-icon-btn adm-icon-btn--sq adm-pager-hot" disabled={cur >= pages - 1} onClick={() => go(cur + 1)} aria-label="Вперёд"><ChevronRight size={16} /></button>
          <button type="button" className="adm-icon-btn adm-icon-btn--sq adm-pager-hot" disabled={cur >= pages - 1} onClick={() => go(pages - 1)} aria-label="Последняя страница"><ChevronsRight size={16} /></button>
        </div>
      </div>
    </>
  );
}

export type FilterDef =
  | { id: string; title: string; kind: 'check'; options: { value: string; label: string; count: number }[] }
  | { id: string; title: string; kind: 'range'; min: number; max: number };
export type FilterValue = Record<string, string[] | [number, number]>;

export const emptyFilter = (defs: FilterDef[]): FilterValue => Object.fromEntries(defs.map((d) => [d.id, d.kind === 'check' ? [] : [d.min, d.max]]));

function DualRange({ min, max, value, onChange, label }: { min: number; max: number; value: [number, number]; onChange: (v: [number, number]) => void; label: string }) {
  const span = Math.max(1, max - min);
  const a = ((value[0] - min) / span) * 100, b = ((value[1] - min) / span) * 100;
  return (
    <div className="adm-range">
      <span className="adm-range-tip" style={{ left: `clamp(18px, ${b}%, calc(100% - 18px))` }}>{num(value[1])}</span>
      <div className="adm-range-track" style={{ background: `linear-gradient(90deg,#e6e8ee ${a}%,var(--adm-accent) ${a}%,var(--adm-accent) ${b}%,#e6e8ee ${b}%)` }} />
      <input type="range" min={min} max={max} value={value[0]} aria-label={`${label}: от`} onChange={(e) => onChange([Math.min(Number(e.target.value), value[1]), value[1]])} />
      <input type="range" min={min} max={max} value={value[1]} aria-label={`${label}: до`} onChange={(e) => onChange([value[0], Math.max(Number(e.target.value), value[0])])} />
    </div>
  );
}

// Выдвижная панель фильтров: чекбоксы с количеством, диапазон, «Применить»
export function FilterPanel({ defs, value, onApply, onClose }: { defs: FilterDef[]; value: FilterValue; onApply: (v: FilterValue) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<FilterValue>(() => Object.fromEntries(defs.map((d) => [d.id, d.kind === 'range'
    ? [Math.max(d.min, (value[d.id] as number[])[0]), Math.min(d.max, (value[d.id] as number[])[1])] as [number, number]
    : value[d.id]])));
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const toggle = (id: string, v: string) => {
    const cur = draft[id] as string[];
    setDraft({ ...draft, [id]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  return (
    <>
      <div className="adm-sheet-bg" onClick={onClose} aria-hidden />
      <aside className="adm-card adm-filters" aria-label="Фильтры">
        <div className="adm-filters-head">
          <h2>Фильтры</h2>
          <button type="button" className="adm-icon-btn adm-icon-btn--sq" onClick={onClose} aria-label="Закрыть фильтры"><X size={16} /></button>
        </div>
        <div className="adm-filters-body">
          {defs.map((d) => (
            <fieldset key={d.id} className="adm-fgroup">
              <legend>
                <button type="button" onClick={() => setShut({ ...shut, [d.id]: !shut[d.id] })} aria-expanded={!shut[d.id]}>{d.title}{shut[d.id] ? <ChevronDown size={16} /> : <ChevronUp size={16} />}</button>
              </legend>
              {!shut[d.id] && (d.kind === 'check'
                ? d.options.map((o) => (
                    <label className="adm-check" key={o.value}>
                      <input type="checkbox" checked={(draft[d.id] as string[]).includes(o.value)} onChange={() => toggle(d.id, o.value)} />
                      <span className="adm-cbx" aria-hidden />
                      <span className="adm-check-l">{o.label}</span>
                      <span className="adm-check-n">{num(o.count)}</span>
                    </label>
                  ))
                : (
                  <>
                    <DualRange min={d.min} max={d.max} value={draft[d.id] as [number, number]} label={d.title} onChange={(v) => setDraft({ ...draft, [d.id]: v })} />
                    <div className="adm-range-vals"><span>{num((draft[d.id] as number[])[0])}</span><i>—</i><span>{num((draft[d.id] as number[])[1])}</span></div>
                  </>
                ))}
            </fieldset>
          ))}
        </div>
        <div className="adm-filters-foot">
          <button type="button" className="adm-btn adm-btn--accent adm-btn--block" onClick={() => { onApply(draft); if (window.innerWidth < 900) onClose(); }}>Применить</button>
          <button type="button" className="adm-link" onClick={() => { const e = emptyFilter(defs); setDraft(e); onApply(e); }}>Сбросить</button>
        </div>
      </aside>
    </>
  );
}
