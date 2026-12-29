import { computeStats, recurring, type GameRecord, type ThemeTrend } from '../coach/learning.ts';
import { THEMES } from '../coach/themes.ts';
import { figure } from './analysis-view.ts';
import { h, svg } from './dom.ts';
import { percent } from './sheets.ts';

const num = (x: number | null, digits = 1) => (x === null ? '–' : x.toLocaleString('de-DE', { maximumFractionDigits: digits }));
const day = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
const TREND: Record<ThemeTrend['trend'], string> = { better: ', wird seltener', worse: ', wird häufiger', same: ', unverändert', unknown: '' };

export type StatsFilter = 'classic' | 'practice';

export function statsView(all: readonly GameRecord[], filter: StatsFilter, setFilter: (f: StatsFilter) => void, open: (r: GameRecord) => void): HTMLElement {
  const page = h('div', { class: 'page' });
  const records = all.filter((r) => (r.startId === 'classic') === (filter === 'classic'));
  const s = computeStats(records);
  page.append(h('div', { class: 'modes', role: 'group', 'aria-label': 'Partien auswählen' },
    h('button', { 'aria-pressed': String(filter === 'classic'), onclick: () => setFilter('classic') }, 'Klassisches Brett'),
    h('button', { 'aria-pressed': String(filter === 'practice'), onclick: () => setFilter('practice') }, 'Übungen')));
  if (records.length === 0) {
    page.append(h('p', { style: 'margin-top:16px' }, filter === 'classic' ? 'Noch keine klassische Partie beendet. Nach der ersten erscheinen hier deine Werte.' : 'Noch keine Übung beendet. Andere Startstellungen findest du unter „Neu“.'));
  } else {
    page.append(h('dl', { class: 'figures' },
      figure('Partien', String(s.played)), figure('Gewonnen (Stein in der Mitte)', String(s.won)), figure('Erfolgsquote', s.winRate === null ? '–' : percent(s.winRate)),
      figure('Steine übrig im Schnitt', num(s.avgPegs)), figure('Bestwert: wenigste Steine', num(s.bestPegs, 0)), figure('Züge im Schnitt', num(s.avgMoves))),
    h('p', { class: 'small muted' }, `Ohne Hilfe und ohne Zurücknehmen gewonnen: ${s.wonClean}. Partien mit nur einem Stein am Ende: ${s.oneLeft}.`),
    h('h2', null, 'Spielqualität'),
    h('p', { class: 'small muted' }, '0 % heißt: nicht besser als blindes Ziehen. 100 % heißt: immer richtig entschieden. Vom Coach gezeigte Züge zählen nicht.'),
    qualityChart(records.filter((r) => r.quality !== null).slice(-30), open));
  }

  page.append(h('h2', null, 'Deine Lernthemen'));
  const themes = recurring(all);
  if (themes.length === 0) page.append(h('p', null, 'Sobald du Partien mit eigenen Entscheidungen beendet hast, siehst du hier, welche Fehler sich wiederholen.'));
  else {
    const max = themes[0]!.count;
    page.append(h('p', { class: 'small muted' }, `Häufigste Fehler und Ungenauigkeiten aus ${themes[0]!.of === 1 ? 'deiner letzten Partie' : `deinen letzten ${themes[0]!.of} Partien`}, Übungen eingeschlossen.`),
      ...themes.map((t) => h('div', { class: 'bar-row' }, h('span', null, THEMES[t.theme].title), h('span', { class: 'small muted' }, `${t.count}-mal${TREND[t.trend]}`),
        h('div', { class: 'bar' }, h('i', { style: `width:${(t.count / max) * 100}%` })))));
    page.append(h('h2', null, 'Daran arbeitest du am besten'));
    for (const t of themes.slice(0, 3)) {
      const i = THEMES[t.theme];
      page.append(h('div', { class: 'card' }, h('h3', null, i.title), h('p', null, i.lesson), h('p', null, h('b', null, 'So übst du: '), i.practice)));
    }
  }

  if (records.length) {
    page.append(h('h2', null, 'Verlauf'));
    for (const r of [...records].reverse().slice(0, 50)) {
      page.append(h('button', { class: 'list-btn', onclick: () => open(r) },
        h('span', null, r.status === 'won' ? 'Gewonnen' : `${r.pegs} ${r.pegs === 1 ? 'Stein' : 'Steine'} übrig`, h('br'), h('span', { class: 'small muted' }, `${day(r.finishedAt)}, ${r.startName}`)),
        h('span', { class: 'muted small' }, r.quality === null ? 'ohne Wertung' : `Qualität ${percent(r.quality)}`)));
    }
  }
  return page;
}

/** Liniendiagramm der Spielqualität. Dieselben Zahlen stehen als Liste unter „Verlauf“. */
function qualityChart(records: readonly GameRecord[], open: (r: GameRecord) => void): HTMLElement {
  if (records.length < 2) return h('p', null, records.length ? `Bisher ${percent(records[0]!.quality!)}. Ab der zweiten Partie siehst du hier die Entwicklung.` : 'Noch keine bewertete Partie.');
  const [W, H, L, R, T, B] = [340, 170, 36, 12, 12, 24];
  const x = (i: number) => L + (i / (records.length - 1)) * (W - L - R);
  const y = (q: number) => T + (1 - q) * (H - T - B);
  const pts = records.map((r, i) => [x(i), y(r.quality!)] as const);
  const label = h('p', { class: 'small', 'aria-live': 'polite', style: 'min-height:22px;font-weight:600' });
  const guide = svg('line', { class: 'guide', y1: T, y2: H - B });
  const dot = svg('circle', { class: 'chart-dot', r: 5 });
  let active = records.length - 1;
  const focus = (i: number) => {
    active = i;
    const [px, py] = pts[i]!;
    guide.setAttribute('x1', String(px)); guide.setAttribute('x2', String(px));
    dot.setAttribute('cx', String(px)); dot.setAttribute('cy', String(py));
    const r = records[i]!;
    label.textContent = `${day(r.finishedAt)}: ${percent(r.quality!)}, ${r.pegs} ${r.pegs === 1 ? 'Stein' : 'Steine'} übrig`;
  };
  const chart = svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `Spielqualität der letzten ${records.length} Partien, zuletzt ${percent(records.at(-1)!.quality!)}` },
    ...[0, 0.5, 1].flatMap((q) => [svg('line', { class: 'grid', x1: L, x2: W - R, y1: y(q), y2: y(q) }), svg('text', { x: L - 6, y: y(q) + 4, 'text-anchor': 'end' }, `${q * 100} %`)]),
    svg('text', { x: L, y: H - 6 }, day(records[0]!.finishedAt)), svg('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, day(records.at(-1)!.finishedAt)),
    guide, svg('polyline', { class: 'chart-line', points: pts.map((p) => p.join(',')).join(' ') }), dot);
  const near = (e: PointerEvent | MouseEvent) => {
    const box = chart.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    return pts.reduce((best, p, i) => (Math.abs(p[0] - px) < Math.abs(pts[best]![0] - px) ? i : best), 0);
  };
  chart.addEventListener('pointermove', (e) => focus(near(e as PointerEvent)));
  chart.addEventListener('click', (e) => focus(near(e as MouseEvent)));
  chart.addEventListener('keydown', (e) => {
    const k = (e as KeyboardEvent).key;
    if (k === 'ArrowLeft') focus(Math.max(0, active - 1));
    if (k === 'ArrowRight') focus(Math.min(records.length - 1, active + 1));
    if (k === 'Enter') open(records[active]!);
  });
  focus(active);
  return h('div', null, label, chart);
}
