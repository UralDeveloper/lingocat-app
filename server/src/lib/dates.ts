export const today = (d = new Date()) => d.toISOString().slice(0, 10);
export const startOfDayMs = (d = new Date()) => Date.parse(today(d) + 'T00:00:00Z');
export const yesterday = (d = new Date()) => today(new Date(d.getTime() - 86400000));
