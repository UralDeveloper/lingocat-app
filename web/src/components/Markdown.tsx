import type { ReactNode } from 'react';

const inline = (t: string): ReactNode[] =>
  t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p));

// Минимальный рендер markdown: заголовки, списки, таблицы, абзацы, жирный
export function Markdown({ src }: { src: string }) {
  const out: ReactNode[] = [];
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^#+ /.test(l)) out.push(<h2 key={i}>{inline(l.replace(/^#+ /, ''))}</h2>);
    else if (l.startsWith('- ')) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2));
      i--;
      out.push(<ul key={i}>{items.map((x, k) => <li key={k}>{inline(x)}</li>)}</ul>);
    } else if (l.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|[-| ]+\|$/.test(lines[i])) rows.push(lines[i].split('|').slice(1, -1).map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(<table key={i}><tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, b) => (a ? <td key={b}>{inline(c)}</td> : <th key={b}>{c}</th>))}</tr>)}</tbody></table>);
    } else if (l.trim()) out.push(<p key={i}>{inline(l)}</p>);
  }
  return <div className="md">{out}</div>;
}
