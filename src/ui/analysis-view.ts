import { evaluateMove } from '../coach/coach.ts';
import { reportGame, type GameRecord, type RecordedDecision } from '../coach/learning.ts';
import { THEMES } from '../coach/themes.ts';
import { RATING_LABEL } from '../coach/types.ts';
import type { StartInfo } from '../app/session.ts';
import type { Position } from '../game/board.ts';
import { MOVES, moveName } from '../game/moves.ts';
import type { PositionFacts } from '../solver/analyze.ts';
import { miniBoard } from './board-view.ts';
import { h } from './dom.ts';
import { percent } from './sheets.ts';

export interface AnalysisActions {
  facts(p: Position): Promise<PositionFacts>;
  practice(start: StartInfo): void;
  newGame(): void;
}

const name = (id: number) => moveName(MOVES[id]!);

export function headline(r: GameRecord): string {
  if (r.status === 'won') return 'Klassisches Ziel erreicht: ein Stein in der Mitte.';
  if (r.status === 'one-left') return 'Fast perfekt: ein Stein übrig, aber nicht in der Mitte.';
  return `Klassisches Ziel nicht erreicht: ${r.pegs} Steine sind übrig.`;
}

export function analysisView(record: GameRecord | null, history: readonly GameRecord[], act: AnalysisActions): HTMLElement {
  const page = h('div', { class: 'page' });
  if (!record) {
    page.append(h('h2', null, 'Noch keine Analyse'), h('p', null, 'Spiel eine Partie zu Ende. Danach siehst du hier, welche Züge entscheidend waren und was du daraus lernen kannst.'),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: act.newGame }, 'Neues Spiel')));
    return page;
  }
  const report = reportGame(record, history);
  page.append(
    h('h2', null, headline(record)),
    h('p', { class: 'muted small' }, `${record.startName}, ${new Date(record.finishedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}`),
    h('dl', { class: 'figures' },
      figure('Züge gespielt', String(record.moves)), figure('Steine übrig', String(record.pegs)),
      figure('Spielqualität', record.quality === null ? '–' : percent(record.quality))));
  if (record.undos || record.hints) page.append(h('p', { class: 'small muted' }, `${record.undos}-mal zurückgenommen, ${record.hints}-mal Tipp geholt.`));

  if (record.decisions.length === 0) {
    page.append(h('p', null, 'Zu dieser älteren Partie sind nur noch die Eckdaten gespeichert.'));
    return page;
  }

  const line = record.decisions.filter((d) => !d.undone).sort((a, b) => a.ply - b.ply);
  page.append(h('h2', null, 'Verlauf'),
    h('div', { class: 'timeline', role: 'img', 'aria-label': `Bewertung aller ${line.length} Züge` }, ...line.map((d) =>
      h('span', { class: d.rating ?? '', title: `Zug ${d.ply + 1}: ${name(d.move)}, ${d.rating ? RATING_LABEL[d.rating] : 'nicht bewertet'}` }))),
    h('div', { class: 'legend' }, ...(['good', 'inaccurate', 'mistake'] as const).map((r) =>
      h('span', null, h('i', { class: `dot-${r}` }), `${RATING_LABEL[r]} (${line.filter((d) => d.rating === r).length})`))));
  const t = report.turningPoint;
  if (t) page.append(h('p', { style: 'margin-top:10px' }, `Wendepunkt war Zug ${t.ply + 1} (${name(t.move)}). Bis dahin war ein Stein in der Mitte noch möglich.`));
  else if (record.status === 'won') page.append(h('p', { style: 'margin-top:10px' }, 'Das Ziel war in jeder Stellung deiner Partie erreichbar.'));

  page.append(h('h2', null, 'Wichtigste Fehler'));
  if (report.mistakes.length === 0) page.append(h('p', null, record.quality === null ? 'In dieser Partie gab es keine eigenen Entscheidungen zu bewerten.' : 'Kein eigener Fehler in dieser Partie.'));
  for (const d of report.mistakes) page.append(card(d, act));

  page.append(h('h2', null, 'Verpasste bessere Züge'));
  if (report.missed.length === 0) page.append(h('p', null, 'Keine Ungenauigkeiten gefunden.'));
  for (const d of report.missed) page.append(card(d, act));

  page.append(h('h2', null, 'Besonders gute Entscheidungen'));
  if (report.highlights.length === 0) page.append(h('p', null, 'Diesmal gab es keine Stellung, in der du aus vielen falschen Zügen einen seltenen richtigen gefunden hast.'));
  for (const d of report.highlights) {
    page.append(h('div', { class: 'card split' }, miniBoard({ lo: d.lo, hi: d.hi }, [{ move: MOVES[d.move]!, kind: 'good' }]),
      h('div', null, h('h3', null, `Zug ${d.ply + 1}: ${name(d.move)}`), h('p', { class: 'small' }, `Nur ${d.winning} von ${d.legal} Zügen ${d.winning === 1 ? 'hielt' : 'hielten'} das Ziel offen. Du hast ${d.winning === 1 ? 'ihn' : 'einen davon'} gefunden.`))));
  }

  page.append(h('h2', null, 'Drei Regeln für die nächste Partie'),
    h('ol', { class: 'rules' }, ...report.rules.map((r) => h('li', null, r.rule, h('div', { class: 'small muted' }, r.reason)))),
    h('div', { class: 'row-btns' }, h('button', { class: 'btn primary', onclick: act.newGame }, 'Nächste Partie')));
  return page;
}

function figure(label: string, value: string): HTMLElement {
  return h('div', null, h('dt', null, label), h('dd', null, value));
}
export { figure };

function card(d: RecordedDecision, act: AnalysisActions): HTMLElement {
  const p = { lo: d.lo, hi: d.hi };
  const text = h('div', { class: 'small' }, h('p', { class: 'muted' }, 'Begründung wird geladen …'));
  act.facts(p).then((f) => {
    const e = evaluateMove(p, f, d.move);
    text.replaceChildren(h('p', null, e.text), ...(e.better ? [h('p', { style: 'margin-top:6px' }, e.better)] : []));
  }).catch(() => text.replaceChildren(h('p', null, d.best === null ? '' : `Besser war ${name(d.best)}.`)));
  return h('div', { class: 'card split' },
    miniBoard(p, [{ move: MOVES[d.move]!, kind: 'bad' }, ...(d.best === null ? [] : [{ move: MOVES[d.best]!, kind: 'good' }])]),
    h('div', null,
      h('h3', null, `Zug ${d.ply + 1}: ${name(d.move)}`),
      h('p', { class: 'small muted' }, `${d.theme ? THEMES[d.theme].title : ''}${d.undone ? ' (zurückgenommen)' : ''}`),
      text,
      h('button', { class: 'link small', onclick: () => act.practice({ id: 'practice', name: `Übung ab Zug ${d.ply + 1}`, position: p }) }, 'Diese Stellung üben')));
}
