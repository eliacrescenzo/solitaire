# Solitaire Coach

Das klassische englische Solitaire-Brettspiel (Steckhalma, 33 Felder) als App für iPhone, Android und Desktop. Läuft offline. Alle Daten bleiben auf dem Gerät.

## Befehle

```powershell
npm install        # einmalig: Werkzeuge laden
npm run dev        # App beim Entwickeln starten (http://localhost:5173)
npm test           # alle Tests
npm run build      # fertige App nach dist/ bauen
npm run preview    # fertige App ansehen (http://localhost:4173)
npm run atlas      # Lösungsatlas neu berechnen (ca. 1 Minute, nur nach Änderung der Startstellungen)
npm run icons      # App-Symbole neu zeichnen
```

## Aufbau

| Ordner | Aufgabe |
|---|---|
| `src/game` | Brett, Zugregeln, Partie, Startstellungen |
| `src/solver` | Suche, Lösungsatlas, Zuganalyse, Lösungswege, Web Worker |
| `src/coach` | Merkmale, Bewertung, Erklärungen, Lernthemen, Auswertung |
| `src/app` | Partieverlauf mit Entscheidungen (ohne Oberfläche) |
| `src/storage` | Lokaler Speicher mit Prüfung der Daten |
| `src/ui` | Oberfläche |
| `src/sw.js` | Offline-Betrieb |

Abhängigkeiten zeigen nur in eine Richtung: `ui → app → coach → solver → game`.

## Wie der Coach urteilt

- **Fehler:** Das Ziel (ein Stein in der Mitte) war erreichbar und ist es nach dem Zug nicht mehr. Das ist berechnet, nicht geschätzt. War das Ziel schon verloren: Der Zug kostet mindestens zwei weitere Steine.
- **Ungenau:** Das Ziel bleibt erreichbar, aber der Spielraum schrumpft deutlich gegenüber dem besten Zug. War das Ziel schon verloren: Der Zug kostet voraussichtlich einen weiteren Stein.
- **Gut:** alles andere.
- **Spielraum:** Anteil der Folgezüge, die auf dem Lösungsweg bleiben, gemittelt über die nächsten vier Züge.

Ob das Ziel erreichbar ist, steht im Lösungsatlas (`public/atlas.bin`): alle 1.679.072 lösbaren Stellungen des klassischen Bretts (ohne Spiegelungen) und 176.199 weitere aus den anderen Startstellungen. Fehlt die Datei, rechnet der Solver selbst und sagt offen, wenn die Zeit nicht reicht.

Bei „bestenfalls bleiben n Steine“ sagt der Text „mindestens“, wenn es bewiesen ist, sonst „voraussichtlich“ oder „der beste Weg, den ich gefunden habe“.

## Woher die Lernregeln stammen

Verglichen wurden lösbare und unlösbare Züge in 4.202 Stellungen. Mittlerer Unterschied (lösbar minus unlösbar), Eröffnung / Mittelspiel / Endspiel:

| Merkmal | Eröffnung | Mittelspiel | Endspiel |
|---|---|---|---|
| Mögliche Sprünge | +0,77 | +0,83 | +1,32 |
| Ecksteine | −0,26 | −0,40 | −0,51 |
| Einzelsteine | +0,01 | −0,25 | −1,11 |
| Getrennte Gruppen | −0,02 | −0,25 | −0,88 |
| Steine, die in die Mitte können | +0,11 | +0,16 | +0,29 |

Die Themen erklären, was an einem Zug auffällt. Das Urteil selbst kommt immer aus der Berechnung.

## Wettkampf (Online-Modus)

- `src/contest/score.ts`: Wertung. App und Server benutzen denselben Code; der Server spielt jede Partie nach.
- `src/contest/client.ts`: Verbindung zum Server, reicht Partien nach einem Funkloch nach.
- `server/`: kleiner Server für Cloudflare Workers mit D1-Datenbank. `server/src/pool.ts` enthält 1.500 lösbare Tagesaufgaben (`npm run pool`).
- Lokal testen: einmal `npm --prefix server install`, dann `npm run server` und in einem zweiten Fenster `npm run dev`. Der Server braucht eine Datei `server/.dev.vars` mit `SECRET=` und mindestens 16 zufälligen Zeichen.
- Die Serveradresse steht in `.env.production` (veröffentlichte App) und `.env.development` (lokal). Fehlt sie, erscheint der Bereich „Wettkampf“ nicht.
- Server aktualisieren: `npm --prefix server run deploy`. Der Schlüssel `SECRET` liegt bei Cloudflare; ändert man ihn, gelten alle PINs nicht mehr.
