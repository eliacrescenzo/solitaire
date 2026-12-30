import { Session, moveOf, type StartInfo } from '../app/session.ts';
import { evaluateMove, recommend, type Recommendation } from '../coach/coach.ts';
import { RATING_LABEL, type CoachMode } from '../coach/types.ts';
import type { Position } from '../game/board.ts';
import { MOVES, applyMove, countSweeps, moveName, type Move } from '../game/moves.ts';
import { STARTS } from '../game/starts.ts';
import type { PositionFacts } from '../solver/analyze.ts';
import { SolverClient } from '../solver/client.ts';
import { DEFAULT_SETTINGS, parseSession, parseSettings, type Settings } from '../storage/schema.ts';
import { browserStorage } from '../storage/storage.ts';
import { ContestClient } from '../contest/client.ts';
import type { ContestMode, Finished } from '../contest/types.ts';
import { clock, contestView, message } from './contest-view.ts';
import { analysisView } from './analysis-view.ts';
import { BoardView } from './board-view.ts';
import { confirmSheet, h, icon } from './dom.ts';
import { openComparison, openNewGame, openSettings, openSolutions } from './sheets.ts';
import { statsView, type StatsFilter } from './stats-view.ts';
import { History, recordOf } from '../storage/history.ts';
import type { GameRecord } from '../coach/learning.ts';

const MODES: [CoachMode, string][] = [['tip', 'Auf Nachfrage'], ['strategy', 'Strategisch'], ['best', 'Bester Zug']];
type Tab = 'game' | 'contest' | 'analysis' | 'stats';
/** Adresse des Wettkampf-Servers. Fehlt sie, gibt es den Bereich in der App nicht. */
const CONTEST_URL: string | undefined = import.meta.env.VITE_CONTEST_URL;
const TABS: [Tab, string, string][] = [['game', 'Spiel', 'board'], ...(CONTEST_URL ? [['contest', 'Wettkampf', 'trophy'] as [Tab, string, string]] : []), ['analysis', 'Analyse', 'search'], ['stats', 'Statistik', 'chart']];
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const keyOf = (p: Position) => `${p.lo},${p.hi}`;

export class App {
  private readonly storage = browserStorage();
  private readonly history = new History(this.storage);
  private readonly client = new SolverClient();
  private readonly contest = CONTEST_URL ? new ContestClient(CONTEST_URL, this.storage) : null;
  private readonly settings: Settings;
  private session: Session;
  private readonly factsCache = new Map<string, Promise<PositionFacts>>();
  /** Tipp, der gerade angezeigt wird (im Modus „Auf Nachfrage“ erst nach dem Antippen). */
  private tipFor = '';

  private tab: Tab = 'game';
  private statsFilter: StatsFilter = 'classic';
  /** Partie in der Analyseansicht; null = die zuletzt beendete. */
  private shownRecord: GameRecord | null = null;
  /** Partie, die gerade live zu Ende gespielt wurde und deren Analyse sich gleich öffnet. */
  private justFinished = false;

  private readonly gameView: HTMLElement;
  private readonly pageView = h('main', { class: 'view scroll', hidden: true });
  private readonly tabBtns = new Map<Tab, HTMLButtonElement>();
  private readonly board: BoardView;
  private readonly title = h('h1');
  private readonly moveNum = h('span', { class: 'big-num' });
  private readonly pegNum = h('span', { class: 'big-num' });
  private readonly timeNum = h('span', { class: 'big-num' });
  private readonly sweepNum = h('span', { class: 'big-num' });
  private readonly undoBtn: HTMLButtonElement;
  private readonly tipBtn: HTMLButtonElement;
  private readonly panel = h('section', { class: 'panel', 'aria-live': 'polite', 'aria-label': 'Coach' });
  private readonly practiceActions = h('div', { class: 'actions' });
  private readonly contestActions = h('div', { class: 'actions' });
  private readonly retryBtn = h('button', { onclick: () => this.retryClassic() }, 'Neuer Versuch');
  /** Ergebnis der zuletzt beendeten Wettkampf-Partie. */
  private contestResult: { id: string; result?: Finished; problem?: string } | null = null;
  private readonly modeBtns = new Map<CoachMode, HTMLButtonElement>();

  constructor(root: HTMLElement) {
    this.settings = this.storage.read('settings', parseSettings) ?? { ...DEFAULT_SETTINGS };
    this.session = this.savedContest() ?? this.savedGame();

    this.board = new BoardView((m) => this.play(m));
    this.undoBtn = h('button', { class: 'corner-btn', onclick: () => this.undo() }, icon('undo'), 'Zurück');
    this.tipBtn = h('button', { class: 'corner-btn tip', onclick: () => this.askTip() }, icon('bulb'), 'Tipp');
    this.board.el.append(
      h('div', { class: 'corner tl' }, this.moveNum, h('small', null, 'Züge')),
      h('div', { class: 'corner tr' }, this.pegNum, h('small', null, 'Steine')),
      h('div', { class: 'corner bl' }, this.undoBtn, h('span', { class: 'live' }, this.timeNum, h('small', null, 'Zeit'))),
      h('div', { class: 'corner br' }, this.tipBtn, h('span', { class: 'live' }, this.sweepNum, h('small', null, 'Zugfolgen'))));
    const modes = h('div', { class: 'modes', role: 'group', 'aria-label': 'Coach-Modus' });
    for (const [mode, label] of MODES) {
      const b = h('button', { onclick: () => { this.settings.mode = mode; this.tipFor = ''; this.applySettings(); this.refresh(); } }, label);
      this.modeBtns.set(mode, b);
      modes.append(b);
    }
    this.gameView = h('main', { class: 'view game' }, this.board.el, modes, this.panel, this.practiceActions, this.contestActions);
    this.practiceActions.append(
      h('button', { onclick: () => this.guard('Neues Spiel beginnen?', () => openNewGame(this.client, (s) => this.begin(s))) }, icon('plus'), 'Neu'),
      h('button', { onclick: () => this.guard('Von vorn beginnen?', () => this.begin(this.session.start)) }, icon('restart'), 'Neustart'),
      h('button', { onclick: () => this.compare() }, icon('list'), 'Züge'),
      h('button', { onclick: () => this.solutions() }, icon('route'), 'Lösung'));
    this.contestActions.append(
      h('button', { onclick: () => this.leaveContest() }, 'Zur Übung'), this.retryBtn,
      h('button', { onclick: () => this.showTab('contest') }, 'Rangliste'));
    setInterval(() => this.tick(), 500);
    window.addEventListener('online', () => void this.contest?.flush());
    void this.contest?.flush();
    root.append(h('header', { class: 'top' }, this.title,
      h('button', { class: 'icon-btn', 'aria-label': 'Einstellungen', onclick: () => openSettings(this.settings, () => this.applySettings(), () => this.wipe()) }, icon('gear'))), this.gameView, this.pageView, h('nav', { class: 'tabs', 'aria-label': 'Ansichten' }, ...TABS.map(([tab, label, ic]) => {
      const b = h('button', { onclick: () => { this.shownRecord = null; this.showTab(tab); } }, icon(ic), label);
      this.tabBtns.set(tab, b);
      return b;
    })));
    this.showTab('game');
    this.applySettings();
    this.board.setPosition(this.session.game.position);
    this.refresh();
  }

  // ---------- Ansichten ----------

  private showTab(tab: Tab): void {
    this.tab = tab;
    this.gameView.hidden = tab !== 'game';
    this.pageView.hidden = tab === 'game';
    for (const [t, b] of this.tabBtns) {
      if (t === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    this.title.textContent = tab === 'game' ? this.session.start.name : tab === 'analysis' ? 'Analyse' : tab === 'contest' ? 'Wettkampf' : 'Statistik';
    if (tab === 'game') { this.pageView.replaceChildren(); return; }
    if (tab === 'contest') {
      this.pageView.replaceChildren(contestView(this.contest!, {
        start: (mode) => this.startContest(mode),
        running: () => this.savedContest()?.contest?.mode ?? null,
        resume: () => { const s = this.savedContest(); if (s) this.enter(s); },
        reload: () => { if (this.tab === 'contest') this.showTab('contest'); },
      }));
      this.pageView.scrollTop = 0;
      return;
    }
    const all = this.history.all();
    this.pageView.replaceChildren(tab === 'analysis'
      ? analysisView(this.shownRecord ?? all.at(-1) ?? null, all, {
        facts: (p) => this.facts(p),
        practice: (s) => this.guard('Diese Stellung üben?', () => { this.begin(s); this.showTab('game'); }),
        newGame: () => this.guard('Neues Spiel beginnen?', () => { this.showTab('game'); openNewGame(this.client, (s) => this.begin(s)); }),
      })
      : statsView(all, this.statsFilter, (f) => { this.statsFilter = f; this.showTab('stats'); }, (r) => { this.shownRecord = r; this.showTab('analysis'); }));
    this.pageView.scrollTop = 0;
  }

  /** Trägt die beendete Partie ein und öffnet nach kurzer Pause ihre Analyse. */
  private finish(session: Session): void {
    if (!this.justFinished) return;
    this.justFinished = false;
    const saved = this.history.put(recordOf(session, Date.now()));
    if (session.contest) return;
    this.showResult(session, saved);
    setTimeout(() => {
      if (this.session === session && session.game.isOver && this.tab === 'game' && !document.querySelector('dialog[open]')) this.showTab('analysis');
    }, 1600);
  }

  // ---------- Wettkampf ----------

  private savedGame(): Session {
    const saved = this.storage.read('game', parseSession);
    return saved ? Session.restore(saved) : new Session(STARTS[0]!, newId());
  }

  /** Angefangene Wettkampf-Partie auf diesem Gerät. */
  private savedContest(): Session | null {
    const saved = this.contest ? this.storage.read('contest', parseSession) : null;
    if (!saved?.contest) return null;
    // Meldet sich jemand anderes an, bleibt die Partie liegen, bis ihr Spieler zurück ist.
    if (saved.contest.player !== this.contest!.login?.name) return null;
    const session = Session.restore(saved);
    return session.game.isOver ? null : session;
  }

  private enter(session: Session): void {
    this.session = session;
    this.tipFor = '';
    this.contestResult = null;
    this.board.setPosition(session.game.position);
    this.showTab('game');
    this.refresh();
  }

  private async startContest(mode: ContestMode): Promise<void> {
    const a = await this.contest!.start(mode);
    const saved = this.savedContest();
    if (saved?.contest?.attemptId === a.id && saved.game.moveCount >= a.moves.length) { this.enter(saved); return; }
    const name = mode === 'daily' ? 'Tagesaufgabe' : 'Klassischer Wettkampf';
    const start = { id: mode === 'daily' ? 'daily' : 'classic', name, position: { lo: a.lo, hi: a.hi } };
    const session = new Session(start, newId(), { contest: { attemptId: a.id, player: this.contest!.login!.name, mode, startedAt: Date.now() - a.elapsedMs } });
    for (const id of a.moves) session.play(MOVES[id]!);
    this.enter(session);
    if (session.game.isOver) void this.submitContest(session);
  }

  private retryClassic(): void {
    const go = () => void this.startContest('classic').catch((e) => this.show(h('p', null, message(e))));
    if (this.session.game.isOver || this.session.game.moveCount === 0) go();
    else confirmSheet('Neuen Versuch starten?', 'Der laufende Versuch wird verworfen und zählt nicht.', 'Neu starten', go);
  }

  /** Zurück zur Übungspartie. Eine laufende Wettkampf-Partie bleibt gespeichert, ihre Uhr läuft weiter. */
  private leaveContest(): void { this.enter(this.savedGame()); }

  /** Sendet die Partie sofort nach dem letzten Zug, damit die Bewertung im Hintergrund keine Zeit kostet. */
  private async submitContest(session: Session): Promise<void> {
    const id = session.contest!.attemptId;
    this.contestResult = { id };
    this.storage.remove('contest');
    this.showContest(session);
    try { this.contestResult = { id, result: await this.contest!.submit(id, session.game.moveIds, session.contest!.player) }; }
    catch (e) { this.contestResult = { id, problem: message(e) + (this.contest!.hasPending ? ' Deine Partie ist gespeichert und wird automatisch nachgereicht. Bis dahin läuft die Uhr weiter.' : '') }; }
    if (this.session === session) this.showContest(session);
  }

  private showContest(session: Session): void {
    if (!session.game.isOver) {
      this.show(h('p', null, 'Wettkampf: keine Tipps, kein Zurücknehmen. Jeder Zug zählt.'),
        h('p', { class: 'muted small' }, 'Wenige Zugfolgen bringen dich bei Gleichstand nach vorn: Lass denselben Stein mehrmals hintereinander springen.'));
      return;
    }
    const { result, problem } = this.contestResult ?? {};
    const { pegs, status } = session.game;
    this.show(h('div', { class: 'panel-title' }, status === 'won' ? 'Perfekt: ein Stein in der Mitte' : `${pegs} ${pegs === 1 ? 'Stein' : 'Steine'} übrig`),
      result ? h('p', null, `${session.contest!.mode === 'daily' ? `${result.points} Punkte. ` : ''}${result.sweeps} Zugfolgen in ${clock(result.ms)}. Du stehst auf Platz ${result.rank} von ${result.players}.`)
        : h('p', null, problem ?? (this.contestResult ? 'Ergebnis wird gesendet …' : 'Diese Partie ist beendet.')),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn primary compact', onclick: () => this.showTab('contest') }, 'Rangliste'), h('button', { class: 'btn compact', onclick: () => this.showTab('analysis') }, 'Analyse')));
  }

  private tick(): void {
    const { contest, game } = this.session;
    if (contest && !game.isOver) this.timeNum.textContent = clock(Date.now() - contest.startedAt);
    else if (contest && this.contestResult?.result) this.timeNum.textContent = clock(this.contestResult.result.ms);
  }

  // ---------- Partie ----------

  private begin(start: StartInfo): void { this.enter(new Session(start, newId())); }

  /** Fragt nach, bevor eine angefangene Partie verloren geht. */
  private guard(title: string, action: () => void): void {
    // Aus dem Wettkampf heraus geht es um die Übungspartie, die im Hintergrund wartet.
    const game = this.session.contest ? this.savedGame().game : this.session.game;
    if (game.moveCount === 0 || game.isOver) action();
    else confirmSheet(title, 'Die laufende Partie wird verworfen und nicht in der Statistik gezählt.', 'Ja, weiter', action);
  }

  private play(move: Move): void {
    this.session.play(move);
    this.justFinished = this.session.game.isOver;
    this.tipFor = '';
    this.board.animateMove(move, this.session.game.position, this.board.draggedMove);
    this.refresh();
    const { contest, game } = this.session;
    if (contest && game.isOver) void this.submitContest(this.session);
    else if (contest?.mode === 'daily') this.contest?.progress(contest.attemptId, game.moveIds);
  }

  private undo(): void {
    if (this.session.contest) return;
    const move = this.session.undo();
    if (!move) return;
    this.tipFor = '';
    this.board.animateUndo(move, this.session.game.position);
    this.refresh();
  }

  private backTo(ply: number): void {
    while (this.session.game.moveCount > ply) this.session.undo();
    this.tipFor = '';
    this.board.setPosition(this.session.game.position);
    this.refresh();
  }

  // ---------- Coach ----------

  private facts(p: Position): Promise<PositionFacts> {
    const key = keyOf(p);
    let job = this.factsCache.get(key);
    if (!job) {
      job = this.client.request('analyze', { position: p }).result;
      job.catch(() => this.factsCache.delete(key));
      this.factsCache.set(key, job);
      if (this.factsCache.size > 200) this.factsCache.delete(this.factsCache.keys().next().value!);
    }
    return job;
  }

  private askTip(): void {
    if (this.session.contest) return;
    this.session.hints++;
    this.tipFor = keyOf(this.session.game.position);
    this.refresh();
  }

  private compare(): void {
    const session = this.session;
    const p = session.game.position;
    this.facts(p).then((f) => openComparison(p, f, (m) => { session.markShown(p, m); this.save(); }), () => this.coachFailed());
  }

  private solutions(): void {
    const session = this.session;
    let p = session.game.position;
    openSolutions(this.client, p, (path) => {
      for (const id of path.moves) {
        session.markShown(p, id);
        p = applyMove(p, MOVES[id]!);
      }
      p = session.game.position;
      this.save();
    });
  }

  private refresh(): void {
    const { game } = this.session;
    const p = game.position;
    if (this.tab === 'game') this.title.textContent = this.session.start.name;
    this.moveNum.textContent = String(game.moveCount);
    this.pegNum.textContent = String(game.pegs);
    this.undoBtn.disabled = game.moveCount === 0;
    this.tipBtn.disabled = game.isOver;
    this.board.setRecommended(null);
    const { contest } = this.session;
    this.gameView.classList.toggle('contest', contest !== null);
    this.practiceActions.hidden = contest !== null;
    this.contestActions.hidden = contest === null;
    this.retryBtn.hidden = contest?.mode !== 'classic';
    this.sweepNum.textContent = String(countSweeps(game.moveIds));
    this.tick();
    if (contest) this.showContest(this.session);
    this.save();
    void this.updateCoach(this.session, p);
  }

  /** Bewertet offene Entscheidungen und zeigt danach den passenden Coach-Text. */
  private async updateCoach(session: Session, p: Position): Promise<void> {
    const slow = setTimeout(() => session.contest === null && this.show(h('p', { class: 'muted' }, 'Der Coach rechnet …')), 250);
    try {
      const current = session.game.isOver ? null : this.facts(p);
      for (const d of session.unrated()) session.rate(d, await this.facts({ lo: d.lo, hi: d.hi }));
      const facts = await current;
      if (session !== this.session || keyOf(session.game.position) !== keyOf(p)) return;
      clearTimeout(slow);
      this.save();
      if (session.game.isOver) {
        if (this.justFinished) this.finish(session);
        else if (!session.contest) this.showResult(session);
        return;
      }
      if (session.contest) return;
      await this.render(session, p, facts);
    } catch {
      clearTimeout(slow);
      if (session !== this.session) return;
      if (session.game.isOver) this.finish(session);
      else if (!session.contest) this.coachFailed();
    } finally { clearTimeout(slow); }
  }

  private async render(session: Session, p: Position, facts: PositionFacts | null): Promise<void> {
    const { mode } = this.settings;
    if (!facts) return;
    const parts: Node[] = [];
    const last = session.last();
    if (last && mode !== 'tip') {
      const e = evaluateMove({ lo: last.lo, hi: last.hi }, await this.facts({ lo: last.lo, hi: last.hi }), last.move);
      if (session !== this.session || keyOf(session.game.position) !== keyOf(p)) return;
      if (mode === 'strategy' && e.rating !== 'good') session.markShown({ lo: last.lo, hi: last.hi }, e.best);
      if (mode === 'strategy' || e.rating !== 'good') {
        parts.push(h('div', { class: 'panel-title' }, h('span', { class: `chip ${e.rating}` }, RATING_LABEL[e.rating]), moveName(moveOf(last))));
        parts.push(h('p', null, e.text));
        if (mode === 'strategy' && e.better) parts.push(h('p', null, e.better));
        if (mode === 'strategy' && e.principle) parts.push(h('p', { class: 'muted small' }, `Merke: ${e.principle}`));
      }
    }
    const wantsTip = mode === 'best' || this.tipFor === keyOf(p);
    const r = wantsTip ? recommend(p, facts) : null;
    if (r) {
      session.markShown(p, r.move.id);
      this.board.setRecommended(r.move);
      if (mode === 'strategy') parts.length = 0;
      parts.push(...this.tipNodes(r));
    }
    const back = session.lastSolvablePly();
    if (facts.solvable === false && back !== null && (r || mode !== 'tip')) {
      const n = session.game.moveCount - back;
      parts.push(h('div', { class: 'row-btns' }, h('button', { class: 'btn compact', onclick: () => this.backTo(back) }, `${n === 1 ? 'Einen Zug' : `${n} Züge`} zurück, dort ist das Ziel noch offen`)));
    }
    if (parts.length === 0) {
      parts.push(h('p', null, mode === 'tip' ? 'Du spielst allein. Tippe auf „Tipp“, wenn du Hilfe möchtest.' : 'Mach deinen ersten Zug. Danach sage ich dir, wie gut er war und warum.'));
      if (session.game.moveCount === 0) parts.push(h('p', { class: 'muted small' }, 'Tippe erst einen Stein und dann das freie Feld an, oder zieh den Stein dorthin.'));
    }
    this.show(...parts);
    this.save();
  }

  private tipNodes(r: Recommendation): Node[] {
    return [h('div', { class: 'panel-title' }, `Tipp: ${moveName(r.move)}`), h('p', null, r.text), h('ul', null, ...r.reasons.map((t) => h('li', null, t)))];
  }

  private showResult(session: Session, saved = true): void {
    const { status, pegs } = session.game;
    const text = status === 'won' ? 'Geschafft! Ein Stein, genau in der Mitte.' : status === 'one-left' ? 'Nur ein Stein übrig, aber nicht in der Mitte.' : `Kein Zug mehr möglich. ${pegs} Steine sind übrig.`;
    this.show(h('div', { class: 'panel-title' }, status === 'won' ? 'Gewonnen' : 'Partie beendet'), h('p', null, text),
      saved ? null : h('p', null, 'Die Partie konnte nicht gespeichert werden. Vielleicht ist der Speicher voll oder du surfst privat.'),
      h('div', { class: 'row-btns' }, h('button', { class: 'btn primary compact', onclick: () => this.showTab('analysis') }, 'Zur Analyse')));
  }

  private coachFailed(): void {
    this.show(h('p', null, 'Der Coach ist gerade nicht verfügbar. Du kannst normal weiterspielen. Lade die App neu, um es noch einmal zu versuchen.'));
  }

  private show(...nodes: (Node | null)[]): void {
    this.panel.replaceChildren(...nodes.filter((n) => n !== null));
    this.panel.scrollTop = 0;
  }

  // ---------- Einstellungen und Speicher ----------

  private applySettings(): void {
    this.board.el.classList.toggle('no-names', !this.settings.names);
    this.board.el.classList.toggle('show-movable', this.settings.movable);
    for (const [mode, b] of this.modeBtns) b.setAttribute('aria-pressed', String(mode === this.settings.mode));
    this.storage.write('settings', this.settings);
  }

  private save(): void {
    if (this.session.contest && this.session.game.isOver) return;
    this.storage.write(this.session.contest ? 'contest' : 'game', this.session.toData());
  }

  private wipe(): void {
    this.history.clear();
    this.shownRecord = null;
    this.storage.remove('game');
    this.storage.remove('contest');
    this.contest?.forget();
    this.begin(STARTS[0]!);
    this.showTab('game');
  }
}
