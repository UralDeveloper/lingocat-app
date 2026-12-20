// Блокировка после серии неудач: max неудач в окне -> блок на blockMs. Состояние в памяти процесса.
export function makeFailLimiter(max = 5, blockMs = 15 * 60000) {
  const m = new Map<string, { n: number; since: number; until: number }>();
  const live = (k: string, now: number) => {
    const e = m.get(k);
    if (e && e.until <= now && now - e.since >= blockMs) { m.delete(k); return undefined; }
    return e;
  };
  return {
    // сколько секунд осталось до конца блока (0 — не заблокирован)
    blocked(k: string, now = Date.now()): number {
      const e = live(k, now);
      if (e && e.until > now) return Math.ceil((e.until - now) / 1000);
      if (e && e.until && e.until <= now) m.delete(k);
      return 0;
    },
    fail(k: string, now = Date.now()) {
      let e = live(k, now);
      if (!e || e.until) e = { n: 0, since: now, until: 0 };
      e.n++;
      if (e.n >= max) e.until = now + blockMs;
      m.set(k, e);
      if (m.size > 10000) for (const [key, v] of m) if (v.until <= now && now - v.since >= blockMs) m.delete(key);
    },
    reset(k: string) { m.delete(k); },
  };
}
