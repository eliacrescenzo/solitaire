# Solitaire Coach: spielen, installieren, ändern

**Link:** https://eliacrescenzo.github.io/solitaire/

## Auf dem Handy installieren

**iPhone:** Link in **Safari** öffnen → **Teilen** → **Zum Home-Bildschirm** → **Hinzufügen**. Die App danach einmal mit Internet starten und etwa zehn Sekunden offen lassen. Dann läuft sie offline.

**Android:** Link in Chrome öffnen → **⋮** → **App installieren**.

Installierte App und Browser speichern Spielstände getrennt. Wer die App löscht, löscht auch die Statistik.

## Änderungen veröffentlichen

Im Ordner `solitaire`:

```powershell
git add .
git commit -m "Was sich geändert hat"
git push
```

GitHub führt dann alle Tests aus, baut die App und stellt sie online. Das dauert wenige Minuten und ist unter **Actions** zu sehen. Schlägt ein Test fehl, bleibt die alte Version online. In der App erscheint danach „Eine neue Version ist da“.

Voraussetzung: Unter **Settings → Pages** steht bei **Source** „GitHub Actions“.
