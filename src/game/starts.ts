import { CLASSIC_START, parseBoard, type Position } from './board.ts';

export interface StartPosition {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly position: Position;
}

/** Alle Startstellungen sind mit einem letzten Stein in der Mitte lösbar (per Test bewiesen). */
export const STARTS: readonly StartPosition[] = [
  { id: 'classic', name: 'Klassisch', hint: '32 Steine, Mitte frei', position: CLASSIC_START },
  {
    id: 'cross', name: 'Kreuz', hint: '6 Steine, zum Einstieg',
    position: parseBoard(['       ', '   o   ', '  ooo  ', '   o   ', '   o   ', '       ', '       ']),
  },
  {
    id: 'plus', name: 'Plus', hint: '9 Steine, leicht',
    position: parseBoard(['       ', '   o   ', '   o   ', ' ooooo ', '   o   ', '   o   ', '       ']),
  },
  {
    id: 'fireplace', name: 'Kamin', hint: '11 Steine, mittel',
    position: parseBoard(['  ooo  ', '  ooo  ', '  ooo  ', '  o o  ', '       ', '       ', '       ']),
  },
  {
    id: 'pyramid', name: 'Pyramide', hint: '16 Steine, mittel',
    position: parseBoard(['       ', '   o   ', '  ooo  ', ' ooooo ', 'ooooooo', '       ', '       ']),
  },
  {
    id: 'arrow', name: 'Pfeil', hint: '17 Steine, schwer',
    position: parseBoard(['   o   ', '  ooo  ', ' ooooo ', '   o   ', '   o   ', '  ooo  ', '  ooo  ']),
  },
  {
    id: 'diamond', name: 'Diamant', hint: '24 Steine, schwer',
    position: parseBoard(['   o   ', '  ooo  ', ' ooooo ', 'ooo ooo', ' ooooo ', '  ooo  ', '   o   ']),
  },
];

export function startById(id: string): StartPosition | undefined {
  return STARTS.find((s) => s.id === id);
}
