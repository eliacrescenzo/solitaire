import type { Theme } from './types.ts';

export interface ThemeInfo {
  readonly title: string;
  readonly lesson: string;
  readonly rule: string;
  readonly practice: string;
}

/**
 * Die Lernthemen. Welche Merkmale zählen, wurde am Lösungsatlas gemessen
 * (Vergleich lösbarer und unlösbarer Züge in 4.200 Stellungen, siehe README).
 */
export const THEMES: Record<Theme, ThemeInfo> = {
  corners: {
    title: 'Ecksteine liegen gelassen',
    lesson: 'Über die acht Eckfelder der Arme (C1, E1, A3, G3, A5, G5, C7, E7) kann kein Stein springen. Wer dort liegt, muss selbst herausspringen. Je länger du wartest, desto schwerer wird das.',
    rule: 'Hol bei jeder Gelegenheit einen Eckstein aus seinem Arm, solange noch Nachbarn zum Überspringen da sind.',
    practice: 'Zähle vor jedem Zug die Ecksteine. Gibt es zwei gleich gute Züge, nimm den, der einen Eckstein bewegt.',
  },
  isolation: {
    title: 'Einzelne Steine zurückgelassen',
    lesson: 'Ein Stein ohne Nachbarn kann nicht springen und nicht übersprungen werden. Am Anfang ist das harmlos, ab etwa 20 Steinen wird es gefährlich.',
    rule: 'Prüfe ab der Mitte der Partie vor jedem Zug: Bleibt ein Stein ohne Nachbarn zurück? Wenn ja, brauchst du einen Plan, wie ein anderer zu ihm kommt.',
    practice: 'Spiele Endspiele mit 8 Steinen und achte nur auf dieses eine Thema.',
  },
  connection: {
    title: 'Verbindungen zu früh getrennt',
    lesson: 'Steine brauchen einander zum Springen. Zerfällt das Feld in getrennte Gruppen, muss jede Gruppe allein zurechtkommen. Das klappt selten.',
    rule: 'Halte die Steine in einer zusammenhängenden Gruppe. Spiele von außen nach innen, nicht mitten durch die Gruppe.',
    practice: 'Stell dir nach jedem Zug vor, du ziehst eine Linie um alle Steine. Brauchst du zwei Linien, such einen anderen Zug.',
  },
  onesided: {
    title: 'Zu lange in einem Bereich gespielt',
    lesson: 'Einen Arm ganz leer zu räumen ist gut. Problematisch wird es, wenn andere Arme dabei voll liegen bleiben und später die Helfer fehlen.',
    rule: 'Ist ein Arm geräumt, wechsle zu dem Arm, in dem noch die meisten Steine liegen.',
    practice: 'Schau alle fünf Züge auf die vier Arme: Welcher ist noch voll? Dort geht es weiter.',
  },
  center: {
    title: 'Weg zur Mitte vernachlässigt',
    lesson: 'Jeder Sprung geht genau zwei Felder weit. Deshalb können nur Steine von D2, B4, D4, F4 und D6 jemals in der Mitte landen. Sind sie alle weg, ist das Ziel unerreichbar.',
    rule: 'Behalte immer mindestens einen Stein auf D2, B4, D4, F4 oder D6. Nur diese fünf Felder führen in die Mitte.',
    practice: 'Merke dir im Endspiel einen Zielstein und plane rückwärts: Von wo springt er zuletzt nach D4?',
  },
  mobility: {
    title: 'Zu wenige Sprünge offen gelassen',
    lesson: 'Züge, die auf dem Lösungsweg bleiben, lassen im Schnitt mehr Sprünge übrig als Züge, die in die Sackgasse führen.',
    rule: 'Zähle bei zwei Kandidaten kurz die Sprünge danach. Im Zweifel ist der Zug mit mehr Möglichkeiten besser.',
    practice: 'Such vor jedem Zug mindestens zwei Kandidaten, bevor du ziehst.',
  },
  calculation: {
    title: 'Nicht weit genug vorausgerechnet',
    lesson: 'Der Zug sah nach den üblichen Regeln in Ordnung aus. Erst die nächsten Sprünge zeigen, warum er nicht passt. Dagegen hilft nur Vorausdenken.',
    rule: 'Rechne vor schwierigen Zügen drei Sprünge voraus: mein Zug, der nächste und der übernächste.',
    practice: 'Löse Endspiele mit 8 Steinen zuerst komplett im Kopf und zieh erst dann.',
  },
};

export const GENERAL_RULES: readonly Theme[] = ['corners', 'connection', 'center', 'mobility', 'isolation', 'onesided', 'calculation'];
