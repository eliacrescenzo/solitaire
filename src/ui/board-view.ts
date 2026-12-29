import { CELLS, CENTER, cellAt, cellName, hasPeg, type Position } from '../game/board.ts';
import { MOVES, isLegal, type Move } from '../game/moves.ts';
import { h, svg } from './dom.ts';

const pct = (n: number) => `${(n / 7) * 100}%`;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Umriss des Kreuzes mit runden Ecken (700 × 700 Einheiten). */
const CROSS = (() => {
  const pts = [[200, 0], [500, 0], [500, 200], [700, 200], [700, 500], [500, 500], [500, 700], [200, 700], [200, 500], [0, 500], [0, 200], [200, 200]] as const;
  let d = '';
  pts.forEach((p, i) => {
    const prev = pts[(i + 11) % 12]!;
    const next = pts[(i + 1) % 12]!;
    const r = i % 3 === 2 ? 22 : 48;
    const toward = (q: readonly [number, number]) => [p[0] + Math.sign(q[0] - p[0]) * r, p[1] + Math.sign(q[1] - p[1]) * r];
    d += `${i === 0 ? 'M' : 'L'}${toward(prev).join(' ')}Q${p[0]} ${p[1]} ${toward(next).join(' ')}`;
  });
  return `${d}Z`;
})();

export function boardShape(): SVGElement {
  return svg('svg', { class: 'board-shape', viewBox: '-8 -8 716 716', 'aria-hidden': 'true' }, svg('path', { d: CROSS }));
}

/** Pfeil von Feld zu Feld, gemessen in Brett-Einheiten. */
export function arrow(move: Move, className: string): SVGElement {
  const a = CELLS[move.from]!;
  const b = CELLS[move.to]!;
  const dx = Math.sign(b.col - a.col);
  const dy = Math.sign(b.row - a.row);
  const x1 = a.col * 100 + 50 + dx * 40;
  const y1 = a.row * 100 + 50 + dy * 40;
  const x2 = b.col * 100 + 50 - dx * 12;
  const y2 = b.row * 100 + 50 - dy * 12;
  const head = `M${x2 - dx * 30 - dy * 24} ${y2 - dy * 30 - dx * 24}L${x2} ${y2}L${x2 - dx * 30 + dy * 24} ${y2 - dy * 30 + dx * 24}`;
  return svg('g', { class: className }, svg('path', { d: `M${x1} ${y1}L${x2} ${y2}` }), svg('path', { d: head }));
}

/** Kleines, nicht bedienbares Brett für Analyse und Lösungswege. */
export function miniBoard(p: Position, arrows: { move: Move; kind: string }[] = []): HTMLElement {
  const root = svg('svg', { class: 'mini-board', viewBox: '-8 -8 716 716', role: 'img', 'aria-label': 'Stellung' }, svg('path', { class: 'mini-shape', d: CROSS }));
  for (const c of CELLS) {
    const peg = hasPeg(p, c.index);
    root.append(svg('circle', { class: peg ? 'mini-peg' : 'mini-hole', cx: c.col * 100 + 50, cy: c.row * 100 + 50, r: peg ? 38 : 20 }));
  }
  for (const a of arrows) root.append(arrow(a.move, `arrow ${a.kind}`));
  return h('div', { class: 'mini-wrap' }, root);
}

interface Drag { cell: number; id: number; x: number; y: number; active: boolean }

export class BoardView {
  readonly el: HTMLElement;
  private position: Position = { lo: 0, hi: 0 };
  private readonly cells: HTMLButtonElement[] = [];
  private readonly pegs = new Map<number, HTMLElement>();
  private readonly pegLayer = h('div', { class: 'pegs', 'aria-hidden': 'true' });
  private readonly overlay = svg('svg', { class: 'overlay', viewBox: '0 0 700 700', 'aria-hidden': 'true' });
  private readonly onMove: (move: Move) => void;
  private selected = -1;
  private recommended: Move | null = null;
  private drag: Drag | null = null;
  private suppressClick = false;

  constructor(onMove: (move: Move) => void) {
    this.onMove = onMove;
    const grid = h('div', { class: 'cells', role: 'group', 'aria-label': 'Spielbrett' });
    for (const c of CELLS) {
      const btn = h('button', {
        type: 'button', class: c.index === CENTER ? 'cell center' : 'cell', 'data-cell': c.index,
        style: `left:${pct(c.col)};top:${pct(c.row)}`, tabindex: c.index === CENTER ? 0 : -1,
      }, h('span', { class: 'cell-name' }, cellName(c.index)));
      this.cells.push(btn);
      grid.append(btn);
    }
    this.el = h('div', { class: 'board' }, boardShape(), grid, this.pegLayer, this.overlay as unknown as HTMLElement);
    grid.addEventListener('click', (e) => {
      const cell = this.cellOf(e.target);
      if (this.suppressClick) { this.suppressClick = false; return; }
      if (cell >= 0) this.tap(cell);
    });
    grid.addEventListener('keydown', (e) => this.key(e));
    grid.addEventListener('pointerdown', (e) => this.pointerDown(e));
    this.el.addEventListener('pointermove', (e) => this.pointerMove(e));
    this.el.addEventListener('pointerup', (e) => this.pointerEnd(e, true));
    this.el.addEventListener('pointercancel', (e) => this.pointerEnd(e, false));
  }

  /** Zeigt eine Stellung ohne Animation. */
  setPosition(p: Position): void {
    this.position = p;
    for (const el of this.pegs.values()) el.remove();
    this.pegs.clear();
    this.pegLayer.replaceChildren();
    for (const c of CELLS) if (hasPeg(p, c.index)) this.addPeg(c.index);
    this.select(-1);
  }

  setRecommended(move: Move | null): void {
    this.recommended = move;
    this.paint();
  }

  animateMove(move: Move, after: Position, dragged = false): void {
    this.position = after;
    const peg = this.pegs.get(move.from);
    const gone = this.pegs.get(move.over);
    this.pegs.delete(move.from);
    this.pegs.delete(move.over);
    if (peg) {
      this.pegs.set(move.to, peg);
      this.place(peg, move.to);
      if (!dragged) this.hop(peg, move.from, move.to);
    }
    if (gone) {
      if (reducedMotion()) gone.remove();
      else {
        setTimeout(() => gone.remove(), 420);
        gone.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.12)', opacity: 1, offset: 0.25 }, { transform: 'scale(0.2)', opacity: 0 }],
          { duration: 260, delay: dragged ? 0 : 110, easing: 'ease-in', fill: 'forwards' });
      }
    }
    this.select(-1);
  }

  animateUndo(move: Move, after: Position): void {
    this.position = after;
    const peg = this.pegs.get(move.to);
    if (peg) {
      this.pegs.delete(move.to);
      this.pegs.set(move.from, peg);
      this.place(peg, move.from);
      this.hop(peg, move.to, move.from);
    }
    const back = this.addPeg(move.over);
    if (!reducedMotion()) back.animate([{ transform: 'scale(0.2)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 220, easing: 'ease-out' });
    this.select(-1);
  }

  private hop(peg: HTMLElement, from: number, to: number): void {
    if (reducedMotion()) return;
    const a = CELLS[from]!;
    const b = CELLS[to]!;
    const dx = (a.col - b.col) * 100;
    const dy = (a.row - b.row) * 100;
    peg.classList.add('moving');
    const done = () => peg.classList.remove('moving');
    peg.animate([
      { transform: `translate(${dx}%, ${dy}%) scale(1)` },
      { transform: `translate(${dx / 2}%, ${dy / 2 - 14}%) scale(1.2)`, offset: 0.5 },
      { transform: 'translate(0, 0) scale(1)' },
    ], { duration: 280, easing: 'cubic-bezier(.35,.05,.3,1)' }).finished.then(done, done);
  }

  private addPeg(cell: number): HTMLElement {
    const el = h('div', { class: 'peg' }, h('div', { class: 'marble' }, h('span', null, cellName(cell))));
    this.place(el, cell);
    this.pegs.set(cell, el);
    this.pegLayer.append(el);
    return el;
  }

  private place(el: HTMLElement, cell: number): void {
    const c = CELLS[cell]!;
    el.style.left = pct(c.col);
    el.style.top = pct(c.row);
    el.querySelector('span')!.textContent = cellName(cell);
  }

  private movesFrom(cell: number): Move[] {
    return MOVES.filter((m) => m.from === cell && isLegal(this.position, m));
  }

  private select(cell: number): void {
    this.selected = cell;
    this.paint();
  }

  private paint(): void {
    const targets = new Set(this.selected >= 0 ? this.movesFrom(this.selected).map((m) => m.to) : []);
    for (const { index } of CELLS) {
      const peg = hasPeg(this.position, index);
      const movable = peg && this.movesFrom(index).length > 0;
      const btn = this.cells[index]!;
      btn.classList.toggle('target', targets.has(index));
      btn.setAttribute('aria-label', `${cellName(index)}, ${peg ? 'Stein' : 'frei'}${movable ? ', kann springen' : ''}${targets.has(index) ? ', mögliches Ziel' : ''}`);
      btn.setAttribute('aria-pressed', String(index === this.selected));
      const el = this.pegs.get(index);
      el?.classList.toggle('movable', movable);
      el?.classList.toggle('selected', index === this.selected);
    }
    this.overlay.replaceChildren(...(this.recommended ? [arrow(this.recommended, 'arrow coach')] : []));
  }

  private tap(cell: number): void {
    if (this.selected >= 0) {
      const move = this.movesFrom(this.selected).find((m) => m.to === cell);
      if (move) { this.onMove(move); return; }
      if (cell === this.selected) { this.select(-1); return; }
    }
    if (this.movesFrom(cell).length > 0) { this.select(cell); return; }
    const peg = this.pegs.get(cell);
    if (peg && !reducedMotion()) {
      peg.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6%)' }, { transform: 'translateX(6%)' }, { transform: 'translateX(0)' }], { duration: 180 });
    }
    this.select(-1);
  }

  private key(e: KeyboardEvent): void {
    const step = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (e.key === 'Escape') this.select(-1);
    if (!step) return;
    e.preventDefault();
    const from = CELLS[this.cellOf(e.target)];
    if (!from) return;
    const next = cellAt(from.row + step[0], from.col + step[1]);
    if (next < 0) return;
    this.cells[from.index]!.tabIndex = -1;
    this.cells[next]!.tabIndex = 0;
    this.cells[next]!.focus();
  }

  private cellOf(target: EventTarget | null): number {
    const el = target instanceof Element ? target.closest<HTMLElement>('[data-cell]') : null;
    return el ? Number(el.dataset.cell) : -1;
  }

  private cellAtPoint(x: number, y: number): number {
    const r = this.el.getBoundingClientRect();
    return cellAt(Math.floor(((y - r.top) / r.height) * 7), Math.floor(((x - r.left) / r.width) * 7));
  }

  private pointerDown(e: PointerEvent): void {
    this.suppressClick = false;
    if (this.drag || !e.isPrimary || e.button !== 0) return;
    const cell = this.cellOf(e.target);
    if (cell < 0 || this.movesFrom(cell).length === 0) return;
    this.drag = { cell, id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
  }

  private pointerMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.hypot(dx, dy) < 8) return;
      d.active = true;
      this.el.setPointerCapture(e.pointerId);
      this.select(d.cell);
      this.pegs.get(d.cell)?.classList.add('dragging');
    }
    const peg = this.pegs.get(d.cell);
    if (peg) peg.style.transform = `translate(${dx}px, ${dy}px) scale(1.15)`;
    const over = this.cellAtPoint(e.clientX, e.clientY);
    for (const btn of this.cells) btn.classList.toggle('hover', Number(btn.dataset.cell) === over);
  }

  private pointerEnd(e: PointerEvent, drop: boolean): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (!d.active) return;
    this.suppressClick = true;
    setTimeout(() => { this.suppressClick = false; }, 60);
    for (const btn of this.cells) btn.classList.remove('hover');
    const peg = this.pegs.get(d.cell);
    const held = peg?.style.transform ?? '';
    if (peg) { peg.style.transform = ''; peg.classList.remove('dragging'); }
    const target = this.cellAtPoint(e.clientX, e.clientY);
    const move = drop ? this.movesFrom(d.cell).find((m) => m.to === target) : undefined;
    if (move) this.onDragMove(move);
    else {
      if (peg && !reducedMotion()) peg.animate([{ transform: held }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
      this.select(-1);
    }
  }

  /** Wird beim Ziehen aufgerufen; der Stein liegt schon am Ziel, also ohne Sprung-Animation. */
  draggedMove = false;
  private onDragMove(move: Move): void {
    this.draggedMove = true;
    this.onMove(move);
    this.draggedMove = false;
  }
}
