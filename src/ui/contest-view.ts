import { ContestError, type ContestClient } from '../contest/client.ts';
import type { Board, BoardKind, ContestMode, GameRow, PointsRow } from '../contest/types.ts';
import { confirmSheet, h, openSheet } from './dom.ts';

export interface ContestActions {
  start(mode: ContestMode): Promise<void>;
  /** Läuft auf diesem Gerät gerade eine Wettkampf-Partie? */
  running(): ContestMode | null;
  resume(): void;
  reload(): void;
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

const BOARDS: [BoardKind, string][] = [['daily', 'Heute'], ['month', 'Monat'], ['total', 'Gesamt'], ['classic', 'Klassisch']];
let shownBoard: BoardKind = 'daily';

export function contestView(client: ContestClient, act: ContestActions): HTMLElement {
  const page = h('div', { class: 'page' });
  if (client.login) page.append(playerPart(client, act));
  else page.append(loginPart(client, act));
  page.append(h('h2', null, 'Rangliste'), boardPart(client));
  return page;
}

function openContestRules(): void {
  openSheet('So funktioniert der Wettkampf', () => [
    h('p', null, 'Im Wettkampf spielst du ohne Coach, ohne Lösungen und ohne Zurücknehmen.'),
    h('p', null, h('b', null, 'Tagesaufgabe: '), 'Alle bekommen dieselbe lösbare Stellung. Um Mitternacht kommt die nächste.'),
    h('p', null, h('b', null, 'Klassisches Brett: '), 'Das volle Brett mit 32 Steinen, jeden Tag dasselbe.'),
    h('p', null, 'Beides kannst du einmal am Tag spielen. Was du spielst, zählt. Üben kannst du außerhalb des Wettkampfs, so oft du willst.'),
    h('h3', { style: 'margin-top:16px' }, 'Wer steht vorn?'),
    h('ol', { class: 'rules' }, h('li', null, 'Wer weniger Steine übrig hat.'), h('li', null, 'Bei einem Stein: wer ihn in der Mitte hat.'),
      h('li', null, 'Wer weniger Zugfolgen braucht. Springt derselbe Stein mehrmals hintereinander, zählt das als eine.'), h('li', null, 'Wer schneller war. Die Uhr läuft ab dem Start, auch wenn du die App schließt.')),
    h('h3', { style: 'margin-top:16px' }, 'Punkte je Runde'),
    h('p', null, 'Ein Stein in der Mitte 100, ein Stein woanders 80, zwei Steine 60, drei 45, vier 30, fünf 20, sechs 10, mehr 5.'),
    h('p', null, 'Das gilt für beide Wettkämpfe. Pro Tag sind also bis zu 200 Punkte möglich.'),
  ]);
}

function loginPart(client: ContestClient, act: ContestActions): HTMLElement {
  const name = h('input', { name: 'name', autocomplete: 'username', maxlength: 16, required: true, autocapitalize: 'words', spellcheck: 'false' });
  const pin = h('input', { name: 'pin', type: 'password', inputmode: 'numeric', maxlength: 8, required: true, autocomplete: 'current-password' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const buttons: HTMLButtonElement[] = [];
  const go = async (kind: 'register' | 'login') => {
    error.textContent = '';
    for (const b of buttons) b.disabled = true;
    try {
      await client.enter(kind, name.value, pin.value);
      await client.flush();
      act.reload();
    } catch (e) {
      error.textContent = message(e);
    } finally { for (const b of buttons) b.disabled = false; }
  };
  buttons.push(h('button', { type: 'submit', class: 'btn primary' }, 'Neuen Spieler anlegen'), h('button', { type: 'button', class: 'btn', onclick: () => void go('login') }, 'Anmelden'));
  return h('section', null,
    h('h2', null, 'Tritt gegen andere an'),
    h('p', null, 'Jeden Tag dieselbe Aufgabe für alle, ohne Hilfe. Leg dir einen Spieler an, dann geht es los.'),
    h('form', { class: 'card', onsubmit: (e: Event) => { e.preventDefault(); void go('register'); } },
      h('label', { class: 'field' }, 'Spielername', name),
      h('label', { class: 'field' }, 'PIN (4 bis 8 Ziffern)', pin), error,
      h('div', { class: 'row-btns' }, ...buttons),
      h('p', { class: 'small muted', style: 'margin-top:10px' }, 'Dein Name und deine Ergebnisse sind für alle sichtbar, nimm also einen Spitznamen. Benutze keine PIN, die du woanders verwendest, und merk sie dir: Sie lässt sich nicht zurücksetzen.')),
    h('button', { class: 'link', onclick: openContestRules }, 'So funktioniert der Wettkampf'));
}

const MODES: readonly { mode: ContestMode; title: string; open: string; done: string }[] = [
  { mode: 'daily', title: 'Tagesaufgabe', open: 'Heute noch offen. Alle spielen dieselbe Stellung.', done: 'Für heute erledigt. Um Mitternacht kommt die nächste.' },
  { mode: 'classic', title: 'Klassisches Brett', open: 'Heute noch offen. Das volle Brett mit 32 Steinen.', done: 'Für heute erledigt. Ab Mitternacht hast du wieder einen Versuch.' },
];

function playerPart(client: ContestClient, act: ContestActions): HTMLElement {
  const cards = MODES.map(({ title }) => h('div', { class: 'card' }, h('h3', null, title), h('p', { class: 'muted' }, 'Wird geladen …')));
  const points = h('p', { class: 'muted' }, ' ');
  const error = h('p', { class: 'form-error', role: 'alert' });
  const start = (mode: ContestMode) => void act.start(mode).catch((e) => { error.textContent = message(e); if (!client.login) act.reload(); });
  const late = client.hasPending;

  client.flush().then(() => client.profile()).then((p) => {
    // Gerade nachgereicht: Die Rangliste darunter ist schon veraltet.
    if (late && !client.hasPending) { act.reload(); return; }
    points.textContent = `${p.monthPoints} Punkte in diesem Monat`;
    MODES.forEach(({ mode, title, open, done }, i) => {
      const here = act.running() === mode;
      const state = here ? 'running' : p[mode];
      const ask = () => confirmSheet(`${title} starten?`, 'Du hast heute genau einen Versuch. Die Uhr läuft ab dem Start, und du kannst keinen Zug zurücknehmen.', 'Los geht’s', () => start(mode));
      const button = state === 'done' ? null : h('button', { class: 'btn primary', onclick: here ? act.resume : state === 'running' ? () => start(mode) : ask }, state === 'running' ? 'Weiterspielen' : `${title} starten`);
      cards[i]!.replaceChildren(h('h3', null, title), h('p', null, state === 'done' ? done : state === 'running' ? 'Dein Versuch läuft, die Uhr auch.' : open),
        ...(button ? [h('div', { class: 'row-btns' }, button)] : []));
    });
    if (client.hasPending) error.textContent = 'Eine fertige Partie wartet noch auf das Absenden.';
  }).catch((e) => {
    if (!client.login) { act.reload(); return; }
    cards[1]!.remove();
    cards[0]!.replaceChildren(h('h3', null, 'Keine Verbindung'), h('p', null, message(e)), h('div', { class: 'row-btns' }, h('button', { class: 'btn', onclick: act.reload }, 'Noch einmal versuchen')));
  });

  return h('section', null,
    h('h2', null, client.login!.name), points, error, ...cards,
    h('div', { class: 'link-row' },
      h('button', { class: 'link', onclick: openContestRules }, 'Regeln'),
      h('button', { class: 'link', onclick: () => void client.logout().then(act.reload) }, 'Abmelden'),
      h('button', { class: 'link', onclick: () => confirmSheet('Spieler löschen?', `„${client.login?.name}“ und alle Wettkampf-Ergebnisse werden vom Server gelöscht. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen',
        () => void client.deleteAccount().then(act.reload, (e) => { error.textContent = message(e); })) }, 'Spieler löschen')));
}

function boardPart(client: ContestClient): HTMLElement {
  const box = h('div', { 'aria-live': 'polite' });
  const tabs = h('div', { class: 'modes', role: 'group', 'aria-label': 'Rangliste auswählen' });
  const show = (kind: BoardKind) => {
    shownBoard = kind;
    [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(BOARDS[i]![0] === kind)));
    if (!box.firstChild) box.append(h('p', { class: 'muted', style: 'margin-top:12px' }, 'Wird geladen …'));
    client.board(kind).then((b) => { if (shownBoard === kind) box.replaceChildren(table(b, client.login?.name)); },
      (e) => { if (shownBoard === kind) box.replaceChildren(h('p', { style: 'margin-top:12px' }, message(e))); });
  };
  for (const [kind, label] of BOARDS) tabs.append(h('button', { onclick: () => show(kind) }, label));
  show(shownBoard);
  return h('div', null, tabs, box);
}

function table(b: Board, me: string | undefined): HTMLElement {
  if (b.rows.length === 0) return h('p', { style: 'margin-top:12px' }, 'Hier steht noch niemand. Hol dir Platz 1.');
  const games = b.kind === 'daily' || b.kind === 'classic';
  const head = games ? ['', 'Name', 'Steine', 'Folgen', 'Zeit'] : ['', 'Name', 'Punkte', 'Tage', 'Siege'];
  return h('div', { class: 'table-wrap' }, h('table', { class: 'ranking' },
    h('thead', null, h('tr', null, ...head.map((t) => h('th', null, t || h('span', { class: 'sr' }, 'Platz'))))),
    h('tbody', null, ...b.rows.map((r) => {
      const cells = games ? [`${(r as GameRow).pegs}${(r as GameRow).center ? ' Mitte' : ''}`, String((r as GameRow).sweeps), clock((r as GameRow).ms)]
        : [String((r as PointsRow).points), String((r as PointsRow).days), String((r as PointsRow).wins)];
      return h('tr', { class: r.name === me ? 'me' : '' }, h('td', null, h('span', { class: r.rank <= 3 ? `place p${r.rank}` : 'place' }, String(r.rank))), h('td', { class: 'who' }, r.name), ...cells.map((c) => h('td', null, c)));
    }))));
}

export const message = (e: unknown) => (e instanceof ContestError ? e.message : 'Das hat nicht geklappt. Bitte versuche es noch einmal.');
