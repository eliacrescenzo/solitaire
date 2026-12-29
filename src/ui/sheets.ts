import { criteria, rankMoves, roomPerMove } from '../coach/coach.ts';
import type { Position } from '../game/board.ts';
import { MOVES, applyMove, moveName } from '../game/moves.ts';
import { STARTS } from '../game/starts.ts';
import type { StartInfo } from '../app/session.ts';
import type { PositionFacts } from '../solver/analyze.ts';
import type { SolverClient } from '../solver/client.ts';
import type { SolutionPath } from '../solver/solutions.ts';
import type { Settings } from '../storage/schema.ts';
import { miniBoard } from './board-view.ts';
import { confirmSheet, h, icon, openSheet } from './dom.ts';

export const percent = (x: number) => `${Math.round(x * 100)} %`;

export function openNewGame(client: SolverClient, pick: (s: StartInfo) => void): void {
  openSheet('Neues Spiel', (close) => {
    const note = h('p', { class: 'small muted', role: 'status' });
    const sample = async (pegs: number, name: string) => {
      const position = await client.request('sample', { pegs }).result.catch(() => null);
      if (!position) { note.textContent = 'Zufällige Endspiele brauchen den Lösungsatlas, der gerade nicht geladen ist.'; return; }
      close();
      pick({ id: `endgame-${pegs}`, name, position });
    };
    return [
      ...STARTS.map((s) => h('button', { class: 'option', onclick: () => { close(); pick(s); } }, miniBoard(s.position), h('span', null, h('b', null, s.name), h('span', { class: 'muted small' }, s.hint)))),
      h('h3', { style: 'margin-top:20px' }, 'Endspiel üben'),
      h('p', { class: 'small muted' }, 'Zufällige Stellungen, die garantiert lösbar sind.'),
      h('div', { class: 'row-btns' }, ...[5, 8, 12].map((n) => h('button', { class: 'btn', onclick: () => sample(n, `Endspiel mit ${n} Steinen`) }, `${n} Steine`))),
      note,
    ];
  });
}

/** Alle erlaubten Züge nebeneinander; Antippen zeigt die sieben Prüfpunkte. */
export function openComparison(p: Position, facts: PositionFacts, onShown: (move: number) => void): void {
  openSheet('Alle Züge im Vergleich', () => {
    const ranked = rankMoves(p, facts);
    if (ranked.length === 0) return [h('p', null, 'Hier ist kein Zug mehr möglich.')];
    onShown(ranked[0]!.move);
    const body = h('tbody');
    for (const f of ranked) {
      const move = MOVES[f.move]!;
      const verdict = f.solvable ? h('span', { class: 'chip good' }, 'Ziel offen') : f.solvable === null ? h('span', { class: 'chip' }, 'unklar') : h('span', { class: 'chip mistake' }, 'Sackgasse');
      const detail = h('tr', { hidden: true }, h('td', { colspan: 3 }, miniBoard(p, [{ move, kind: f.solvable ? 'good' : 'bad' }]),
        ...criteria(p, f).map((c) => h('p', { class: 'small' }, h('b', null, `${c.tone === 'plus' ? '+' : c.tone === 'minus' ? '−' : '·'} ${c.label}: `), c.text))));
      const button = h('button', { class: 'link', 'aria-expanded': 'false' }, moveName(move));
      const row = h('tr', { class: 'pick' }, h('td', null, button), h('td', null, verdict),
        h('td', null, f.solvable ? percent(roomPerMove(f)) : `${f.best.exact ? '' : '≤ '}${f.best.pegs} Reststeine`));
      row.addEventListener('click', () => {
        detail.hidden = !detail.hidden;
        row.classList.toggle('open', !detail.hidden);
        button.setAttribute('aria-expanded', String(!detail.hidden));
      });
      body.append(row, detail);
    }
    return [
      h('p', { class: 'small muted' }, 'Der beste Zug steht oben. Tippe auf einen Zug für die Begründung. Spielraum: Anteil der Folgezüge, die im Schnitt der nächsten vier Züge auf dem Lösungsweg bleiben.'),
      h('div', { class: 'table-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', null, 'Zug'), h('th', null, 'Urteil'), h('th', null, 'Spielraum'))), body)),
    ];
  });
}

const PATHS: Record<SolutionPath['kind'], [string, string]> = {
  safe: ['Sicherer Weg', 'Wählt immer den Zug mit dem größten Spielraum. Am besten zum Lernen.'],
  short: ['Eleganter Weg', 'Lässt denselben Stein möglichst oft hintereinander springen.'],
  risky: ['Schmaler Grat', 'Führt auch zum Ziel, verzeiht aber kaum Fehler. Zum Vergleich.'],
  found: ['Gefundene Lösung', 'Vom Solver ohne Lösungsatlas berechnet.'],
};

export function openSolutions(client: SolverClient, p: Position, onShown: (path: SolutionPath) => void): void {
  const job = client.request('solutions', { position: p, timeLimitMs: 15000 });
  const box = h('div', null, h('p', { role: 'status' }, 'Suche Lösungswege …'), h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: () => sheet.close() }, 'Abbrechen')));
  let player: { stop(): void } | null = null;
  const sheet = openSheet('Lösungswege vergleichen', () => [box]);
  sheet.addEventListener('close', () => { job.cancel(); player?.stop(); });
  job.result.then((paths) => {
    if (!sheet.open) return;
    if (paths.length === 0) {
      box.replaceChildren(h('p', null, 'Aus dieser Stellung führt kein Weg mehr zu einem einzelnen Stein in der Mitte. Nimm Züge zurück und versuche es noch einmal.'));
      return;
    }
    const list = () => {
      player?.stop();
      player = null;
      box.replaceChildren(...paths.map((s) => h('button', { class: 'option', onclick: () => { onShown(s); player = play(s); } }, h('span', null,
        h('b', null, PATHS[s.kind][0]), h('span', { class: 'small' }, PATHS[s.kind][1]), h('br'),
        h('span', { class: 'small muted' }, `${s.moves.length} Sprünge in ${s.sweeps} Zugfolgen. Im Schnitt ${percent(s.ease)} der Züge richtig, ${s.forced}-mal nur einer.`)))));
    };
    const play = (s: SolutionPath) => {
      const stages = [p];
      for (const id of s.moves) stages.push(applyMove(stages.at(-1)!, MOVES[id]!));
      let i = 0;
      let timer = 0;
      const stop = () => { clearInterval(timer); timer = 0; };
      const show = () => {
        const next = s.moves[i];
        board.replaceChildren(miniBoard(stages[i]!, next === undefined ? [] : [{ move: MOVES[next]!, kind: 'good' }]));
        label.textContent = next === undefined ? 'Fertig: ein Stein in der Mitte.' : `Zug ${i + 1} von ${s.moves.length}: ${moveName(MOVES[next]!)}`;
        toggle.replaceChildren(icon(timer ? 'pause' : 'play'));
        toggle.setAttribute('aria-label', timer ? 'Anhalten' : 'Abspielen');
      };
      const go = (d: number) => { i = Math.max(0, Math.min(s.moves.length, i + d)); if (i === s.moves.length) stop(); show(); };
      const board = h('div', { style: 'max-width:340px;margin:0 auto' });
      const label = h('p', { 'aria-live': 'polite', style: 'text-align:center;font-weight:600;margin-top:8px' });
      const toggle = h('button', { class: 'btn', onclick: () => { if (timer) stop(); else { if (i === s.moves.length) i = 0; timer = window.setInterval(() => go(1), 1300); } show(); } });
      box.replaceChildren(board, label, h('div', { class: 'row-btns' },
        h('button', { class: 'btn', 'aria-label': 'Zug zurück', onclick: () => go(-1) }, icon('prev')), toggle,
        h('button', { class: 'btn', 'aria-label': 'Zug vor', onclick: () => go(1) }, icon('next')), h('button', { class: 'btn', onclick: list }, 'Alle Wege')));
      show();
      return { stop };
    };
    list();
  }).catch(() => box.replaceChildren(h('p', null, 'Die Suche ist fehlgeschlagen. Lade die App neu und versuche es noch einmal.')));
}

export function openRules(): void {
  openSheet('So wird gespielt', () => [
    h('p', null, 'Ein Stein springt waagerecht oder senkrecht über einen direkten Nachbarn auf das freie Feld dahinter. Der übersprungene Stein wird entfernt.'),
    h('p', null, 'Ziel: Am Ende liegt nur noch ein Stein auf dem Brett, und zwar in der Mitte (D4).'),
    h('p', null, 'Zum Ziehen tippst du erst den Stein und dann das Ziel an, oder du ziehst den Stein direkt dorthin.'),
    h('h3', { style: 'margin-top:18px' }, 'Der Coach'),
    h('p', null, h('b', null, 'Auf Nachfrage: '), 'Der Coach schweigt, bis du auf „Tipp“ tippst.'),
    h('p', null, h('b', null, 'Strategisch: '), 'Nach jedem Zug bekommst du eine Bewertung und eine bessere Alternative.'),
    h('p', null, h('b', null, 'Bester Zug: '), 'Vor jedem Zug zeigt ein gelber Pfeil den besten Sprung.'),
    h('p', { class: 'small muted' }, 'Züge, die der Coach dir vorher gezeigt hat, zählen nicht für deine Spielqualität.'),
  ]);
}

export function openSettings(settings: Settings, change: () => void, reset: () => void): void {
  openSheet('Einstellungen', (close) => {
    const toggle = (label: string, key: 'names' | 'movable') => {
      const input = h('input', { type: 'checkbox', checked: settings[key] });
      input.addEventListener('change', () => { settings[key] = input.checked; change(); });
      return h('label', { class: 'switch' }, label, input);
    };
    return [
      toggle('Feldnamen anzeigen', 'names'),
      toggle('Bewegliche Steine markieren', 'movable'),
      h('div', { class: 'row-btns' },
        h('button', { class: 'btn', onclick: () => { close(); openRules(); } }, 'Spielregeln und Coach'),
        h('button', { class: 'btn', onclick: () => { close(); confirmSheet('Alle Daten löschen?', 'Statistik, Verlauf und laufende Partie werden von diesem Gerät gelöscht. Das lässt sich nicht rückgängig machen.', 'Alles löschen', reset); } }, 'Alle Daten löschen')),
    ];
  });
}
