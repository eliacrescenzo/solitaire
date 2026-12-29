import { CENTER, cellName, type Position } from '../game/board.ts';
import { MOVES, applyMove, moveName, type Move } from '../game/moves.ts';
import { ROOM_DEPTH, type MoveFacts, type PositionFacts } from '../solver/analyze.ts';
import { features, regionOf, type Features, type Region } from './features.ts';
import { THEMES } from './themes.ts';
import { POINTS, type Rating, type Theme } from './types.ts';

export interface Criterion {
  readonly label: string;
  readonly text: string;
  readonly tone: 'plus' | 'minus' | 'neutral';
}
export interface Evaluation {
  readonly rating: Rating;
  readonly theme: Theme | null;
  readonly best: number;
  readonly lostGoal: boolean;
  readonly winning: number;
  readonly legal: number;
  readonly chance: number;
  readonly text: string;
  /** Was wäre besser gewesen? Nur wenn der Zug nicht gut war. */
  readonly better: string | null;
  readonly principle: string | null;
}
export interface Recommendation {
  readonly move: Move;
  readonly solvable: boolean | null;
  readonly text: string;
  readonly reasons: readonly string[];
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const names = (cells: readonly number[]) => cells.map(cellName).join(', ');
const ARM: Record<Region, string> = { oben: 'oberen Arm', unten: 'unteren Arm', links: 'linken Arm', rechts: 'rechten Arm', Mitte: 'Mittelfeld' };

/** Spielraum je Zug: durchschnittlicher Anteil der Folgezüge, die auf Lösungskurs bleiben. */
export function roomPerMove(f: MoveFacts): number {
  return f.room ** (1 / ROOM_DEPTH);
}

type Phase = 0 | 1 | 2;
const phaseOf = (pegs: number): Phase => (pegs > 21 ? 0 : pegs > 11 ? 1 : 2);

/** Wie stark ein Merkmal je Phase zählt (Eröffnung, Mittelspiel, Endspiel). Werte folgen der Atlas-Messung. */
const WEIGHT: Record<Exclude<Theme, 'calculation'>, readonly [number, number, number]> = {
  corners: [1, 1, 1],
  isolation: [0, 0.6, 1],
  connection: [0, 0.9, 1],
  onesided: [0.7, 0.7, 0.8],
  center: [0.3, 0.8, 0.9],
  mobility: [0.25, 0.25, 0.3],
};

const armCounts = (f: Features) => [f.arms.oben, f.arms.unten, f.arms.links, f.arms.rechts];
const neglected = (f: Features, phase: Phase) => armCounts(f).filter((n) => (phase === 2 ? n > 0 : n >= 4)).length;

/** Nachteile von `a` gegenüber `b`, je Thema. Positiv = a ist schlechter. */
function disadvantages(a: Features, b: Features): [Theme, number][] {
  const ph = phaseOf(a.pegs);
  const raw: Record<Exclude<Theme, 'calculation'>, number> = {
    center: a.targets === 0 && b.targets > 0 ? 5 : b.targets - a.targets,
    corners: a.corners - b.corners,
    connection: a.groups - b.groups,
    isolation: a.isolated.length - b.isolated.length,
    onesided: neglected(a, ph) - neglected(b, ph),
    mobility: b.mobility - a.mobility,
  };
  return (Object.keys(raw) as (keyof typeof raw)[]).map((t): [Theme, number] => [t, raw[t] * WEIGHT[t][ph]]).sort((x, y) => y[1] - x[1]);
}

/** Sortiert alle Züge, bester zuerst. Die Lösbarkeit entscheidet immer vor allem anderen. */
export function rankMoves(p: Position, facts: PositionFacts): MoveFacts[] {
  const score = (f: MoveFacts) => {
    const after = features(applyMove(p, MOVES[f.move]!));
    const ph = phaseOf(after.pegs);
    const shape = after.mobility * WEIGHT.mobility[ph] - after.corners - after.groups * WEIGHT.connection[ph] - after.isolated.length * WEIGHT.isolation[ph];
    if (f.solvable) return 1000 + roomPerMove(f) * 100 + shape * 0.5;
    if (f.solvable === null) return 500 + shape;
    return -f.best.pegs * 100 + shape;
  };
  return facts.moves.map((f) => ({ f, s: score(f) })).sort((a, b) => b.s - a.s || a.f.move - b.f.move).map((x) => x.f);
}

export function rate(facts: PositionFacts, played: MoveFacts, best: MoveFacts): Rating {
  if (facts.moves.length === 1 || played.move === best.move) return 'good';
  if (facts.solvable === true) {
    if (played.solvable === false) return 'mistake';
    if (played.solvable === null) return 'inaccurate';
    const [x, b] = [roomPerMove(played), roomPerMove(best)];
    return x < b * 0.8 && b - x >= 0.05 ? 'inaccurate' : 'good';
  }
  if (facts.solvable === null) return 'good';
  // Ziel schon verloren: Jetzt zählt, wie wenige Steine noch möglich sind.
  const lost = played.best.pegs - best.best.pegs;
  if (lost >= 2 && played.best.exact) return 'mistake';
  return lost >= 1 ? 'inaccurate' : 'good';
}

function outcome(f: MoveFacts, status: Features): string {
  if (f.solvable) {
    if (status.pegs === 1) return 'Das ist der letzte Sprung: ein Stein, genau in der Mitte.';
    if (f.winningReplies === f.replies) return 'Das Ziel bleibt erreichbar, und jeder Folgezug hält es offen.';
    return `Das Ziel bleibt erreichbar: ${f.winningReplies} von ${plural(f.replies, 'Folgezug', 'Folgezügen')} ${f.winningReplies === 1 ? 'hält' : 'halten'} es offen.`;
  }
  if (f.solvable === null) return 'Ob das Ziel danach noch erreichbar ist, konnte ich in der kurzen Zeit nicht berechnen.';
  if (status.pegs === 1) return 'Ein Stein bleibt übrig, aber nicht in der Mitte.';
  return f.best.exact
    ? `Danach bleiben mindestens ${f.best.pegs} Steine übrig.`
    : `Danach ist das Ziel nicht mehr erreichbar. Der beste Weg, den ich gefunden habe, endet mit ${f.best.pegs} Steinen.`;
}

/** Die sieben Prüfpunkte zu einem Zug, in Alltagssprache. */
export function criteria(p: Position, f: MoveFacts): Criterion[] {
  const move = MOVES[f.move]!;
  const before = features(p);
  const after = features(applyMove(p, move));
  const ph = phaseOf(after.pegs);
  const from = regionOf(move.from);
  const to = regionOf(move.to);
  const out: Criterion[] = [];
  out.push({ label: 'Entfernt', text: `Der Stein auf ${cellName(move.over)} verschwindet (${regionOf(move.over) === 'Mitte' ? 'Mittelfeld' : ARM[regionOf(move.over)]}).`, tone: 'neutral' });

  const cornerDelta = after.corners - before.corners;
  if (cornerDelta < 0) out.push({ label: 'Bereiche', text: `Holt den Eckstein ${cellName(move.from)} heraus. Er könnte sonst leicht liegen bleiben.`, tone: 'plus' });
  else if (cornerDelta > 0) out.push({ label: 'Bereiche', text: `Setzt einen Stein auf das Eckfeld ${cellName(move.to)}. Von dort kommt er schwer wieder weg.`, tone: 'minus' });
  else if (from !== 'Mitte' && to === 'Mitte') out.push({ label: 'Bereiche', text: `Räumt den ${ARM[from]} auf und bringt den Stein ins Mittelfeld${after.arms[from] === 0 ? '. Der Arm ist damit leer' : ''}.`, tone: 'plus' });
  else if (from === 'Mitte' && to !== 'Mitte') out.push({ label: 'Bereiche', text: `Schickt einen Stein aus dem Mittelfeld in den ${ARM[to]}.`, tone: 'minus' });
  else out.push({ label: 'Bereiche', text: from === 'Mitte' ? 'Spielt nur im Mittelfeld, die Arme bleiben unverändert.' : `Bewegt sich im ${ARM[from]}.`, tone: 'neutral' });

  const groupDelta = after.groups - before.groups;
  out.push({
    label: 'Verbindung',
    text: groupDelta > 0 ? `Trennt die Steine in ${after.groups} Gruppen.` : groupDelta < 0 ? (after.groups === 1 ? 'Führt alle Steine wieder zu einer Gruppe zusammen.' : `Verringert die Zahl der Gruppen auf ${after.groups}.`)
      : after.groups === 1 ? 'Alle Steine bleiben in einer Gruppe.' : `Es bleibt bei ${after.groups} getrennten Gruppen.`,
    tone: groupDelta > 0 ? 'minus' : groupDelta < 0 ? 'plus' : 'neutral',
  });

  const fresh = after.isolated.filter((c) => !before.isolated.includes(c));
  const helped = before.isolated.length - after.isolated.length;
  out.push({
    label: 'Einzelsteine',
    text: fresh.length ? `Ohne Nachbarn ${fresh.length === 1 ? 'steht' : 'stehen'} danach neu: ${names(fresh)}.${ph === 0 ? ' So früh ist das noch kein Problem.' : ''}`
      : helped > 0 ? `${helped === 1 ? 'Ein einzelner Stein bekommt' : `${helped} einzelne Steine bekommen`} wieder Anschluss.` : 'Kein neuer Einzelstein.',
    tone: fresh.length && ph > 0 ? 'minus' : helped > 0 ? 'plus' : 'neutral',
  });

  const mob = after.mobility - before.mobility;
  out.push({
    label: 'Beweglichkeit',
    text: `Danach ${after.mobility === 1 ? 'ist 1 Sprung' : `sind ${after.mobility} Sprünge`} möglich (vorher ${before.mobility}).`,
    tone: mob >= 1 ? 'plus' : mob <= -3 ? 'minus' : 'neutral',
  });

  out.push({
    label: 'Mitte',
    text: after.targets === 0 ? 'Kein Stein kann danach je wieder in der Mitte landen.'
      : after.pegs === 1 ? 'Der letzte Stein steht in der Mitte.'
        : `${plural(after.targets, 'Stein kann', 'Steine können')} noch in der Mitte landen${after.targets < before.targets ? ', einer weniger als vorher' : ''}.`,
    tone: after.targets === 0 ? 'minus' : after.targets < before.targets && after.targets <= 2 ? 'minus' : move.to === CENTER && after.pegs < 6 ? 'plus' : 'neutral',
  });

  out.push({ label: 'Langfristig', text: outcome(f, after), tone: f.solvable ? 'plus' : f.solvable === false ? 'minus' : 'neutral' });
  return out;
}

export function recommend(p: Position, facts: PositionFacts): Recommendation | null {
  const best = rankMoves(p, facts)[0];
  if (!best) return null;
  const move = MOVES[best.move]!;
  const list = criteria(p, best);
  const long = list.find((c) => c.label === 'Langfristig')!;
  const reasons = list.filter((c) => c.tone === 'plus' && c !== long).map((c) => c.text);
  if (reasons.length === 0) {
    const quiet = list.find((c) => c.label === 'Verbindung' && c.tone === 'neutral') ?? list.find((c) => c.label === 'Beweglichkeit')!;
    reasons.push(quiet.text);
  }
  const winning = facts.moves.filter((m) => m.solvable).length;
  let text = long.text;
  if (facts.moves.length === 1) text = `Das ist der einzige mögliche Zug. ${text}`;
  else if (best.solvable && winning === 1) text = `Nur dieser Zug hält das Ziel noch offen. ${text}`;
  else if (facts.solvable === false) text = `Der letzte Stein in der Mitte ist nicht mehr möglich. ${best.best.pegs === 1 ? '' : `Mit diesem Zug kannst du noch auf ${best.best.pegs} Steine kommen.`}`.trim();
  const others = facts.moves.filter((m) => m.solvable && m.move !== best.move);
  const top = reasons.slice(0, 2);
  if (best.solvable && others.length > 0) {
    const widest = others.every((m) => m.room < best.room - 1e-9);
    top.push(`${winning} von ${facts.moves.length} Zügen halten das Ziel offen${widest ? '. Dieser verzeiht in den nächsten Zügen am meisten' : ''}.`);
  }
  return { move, solvable: best.solvable, text, reasons: top };
}

/** Vergleicht zwei Züge in einem Satz zum gewählten Thema. */
function compare(theme: Theme, played: Features, best: Features, bestName: string): string {
  const ph = phaseOf(played.pegs);
  switch (theme) {
    case 'corners': return `Bei dir liegen danach noch ${plural(played.corners, 'Eckstein', 'Ecksteine')}, nach ${bestName} ${best.corners === 0 ? 'keiner mehr' : `nur ${best.corners}`}.`;
    case 'isolation': return `Dein Zug lässt ${plural(played.isolated.length, 'Stein', 'Steine')} ohne Nachbarn stehen (${names(played.isolated)}), ${bestName} ${best.isolated.length === 0 ? 'keinen' : `nur ${best.isolated.length}`}.`;
    case 'connection': return `Danach zerfallen die Steine in ${played.groups} Gruppen, mit ${bestName} ${best.groups === 1 ? 'bleibt es eine' : `sind es ${best.groups}`}.`;
    case 'onesided': return ph === 2
      ? `Danach liegen noch in ${plural(neglected(played, ph), 'Arm', 'Armen')} Steine, nach ${bestName} ${neglected(best, ph) === 0 ? 'in keinem' : `nur in ${neglected(best, ph)}`}.`
      : `${plural(neglected(played, ph), 'Arm ist', 'Arme sind')} noch fast voll, nach ${bestName} ${neglected(best, ph) === 0 ? 'keiner' : neglected(best, ph)}.`;
    case 'center': return played.targets === 0
      ? `Kein übriger Stein kann jetzt noch die Mitte erreichen, denn dorthin führen nur Sprünge von D2, B4, F4 und D6.`
      : `Bei dir ${played.targets === 1 ? 'kann noch 1 Stein' : `können noch ${played.targets} Steine`} in der Mitte landen, nach ${bestName} ${best.targets}.`;
    case 'mobility': return `Danach ${played.mobility === 1 ? 'ist 1 Sprung' : `sind ${played.mobility} Sprünge`} möglich, nach ${bestName} ${best.mobility}.`;
    case 'calculation': return 'Äußerlich wirkt der Zug unauffällig. Dass er schwächer ist, zeigt erst das Vorausrechnen.';
  }
}

export function evaluateMove(p: Position, facts: PositionFacts, moveId: number): Evaluation {
  const played = facts.moves.find((m) => m.move === moveId);
  const best = rankMoves(p, facts)[0];
  if (!played || !best) throw new Error('Zug gehört nicht zu dieser Stellung');
  const winning = facts.moves.filter((m) => m.solvable).length;
  const legal = facts.moves.length;
  const rating = rate(facts, played, best);
  const lostGoal = facts.solvable === true && played.solvable === false;
  const after = features(applyMove(p, MOVES[moveId]!));
  const chance = facts.moves.reduce((s, m) => s + POINTS[rate(facts, m, best)], 0) / legal;
  const base = { rating, best: best.move, lostGoal, winning, legal, chance };

  if (rating === 'good') {
    let text: string;
    if (legal === 1) text = `Das war der einzige mögliche Zug. ${outcome(played, after)}`;
    else if (facts.solvable && winning <= legal / 3) text = `Stark! Nur ${winning} von ${legal} Zügen ${winning === 1 ? 'hielt' : 'hielten'} das Ziel offen. ${outcome(played, after)}`;
    else if (facts.solvable) text = outcome(played, after);
    else if (facts.solvable === null) text = outcome(played, after);
    else text = `Das Ziel war schon vorher nicht mehr erreichbar. ${after.pegs === played.best.pegs ? 'Mehr war hier nicht drin.' : `Du kannst noch auf ${plural(played.best.pegs, 'Stein', 'Steine')} kommen.`}`;
    const why = criteria(p, played).filter((c) => c.tone === 'plus' && c.label !== 'Langfristig')[0]?.text;
    return { ...base, theme: null, text: why ? `${why} ${text}` : text, better: null, principle: null };
  }

  const bestMove = MOVES[best.move]!;
  const bestAfter = features(applyMove(p, bestMove));
  const [topTheme, weight] = disadvantages(after, bestAfter)[0]!;
  const theme: Theme = weight >= 0.5 ? topTheme : 'calculation';
  const name = moveName(bestMove);
  let text: string;
  if (lostGoal) text = after.pegs === 1 ? 'Der letzte Stein steht nicht in der Mitte.' : `Sackgasse: Ein einzelner Stein in der Mitte ist ab hier nicht mehr möglich. ${outcome(played, after).replace('Danach ist das Ziel nicht mehr erreichbar. ', '')}`;
  else if (facts.solvable) text = `Das Ziel ist noch erreichbar, aber der Weg wird schmaler. ${played.solvable === null ? outcome(played, after) : `${played.winningReplies} von ${plural(played.replies, 'Folgezug', 'Folgezügen')} ${played.winningReplies === 1 ? 'hält' : 'halten'} ihn offen.`}`;
  else text = `Das Ziel war schon verloren, aber hier verschenkst du etwas: Es bleiben ${played.best.exact ? 'mindestens' : 'voraussichtlich'} ${played.best.pegs} statt ${best.best.pegs} Steine.`;
  const better = `Besser: ${name}. ${compare(theme, after, bestAfter, name)}${best.solvable && best.replies > 0 ? best.winningReplies === best.replies ? ' Dort hält jeder Folgezug das Ziel offen.' : ` Dort ${best.winningReplies === 1 ? 'hält' : 'halten'} ${best.winningReplies} von ${plural(best.replies, 'Folgezug', 'Folgezügen')} das Ziel offen.` : ''}`;
  return { ...base, theme, text, better, principle: THEMES[theme].rule };
}

