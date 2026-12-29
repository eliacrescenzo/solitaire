import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Trägt nach dem Bauen alle fertigen Dateien in den Service Worker ein. */
function offline(): Plugin {
  let out = 'dist';
  return {
    name: 'offline',
    apply: 'build',
    configResolved(c) { if (!c.isWorker) out = join(c.root, c.build.outDir); },
    closeBundle() {
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && f.name !== 'sw.js')
        .map((f) => relative(out, join(f.parentPath, f.name)).replaceAll('\\', '/')).sort();
      const source = readFileSync('src/sw.js', 'utf8');
      const hash = createHash('sha256').update(source);
      for (const f of files) hash.update(f).update(readFileSync(join(out, f)));
      const list = ['./', ...files.filter((f) => f !== 'index.html')];
      // Funktionen statt Texte als Ersatz, damit Sonderzeichen nicht umgedeutet werden.
      writeFileSync(join(out, 'sw.js'), source.replace("'steckhalma-__VERSION__'", () => `'steckhalma-${hash.digest('hex').slice(0, 12)}'`)
        .replace('const FILES = __FILES__', () => `const FILES = ${JSON.stringify(list)}`));
    },
  };
}

export default defineConfig({
  // Relative Pfade: läuft unter jeder Adresse, auch unter name.github.io/projekt/.
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  plugins: [offline()],
  test: { testTimeout: 60_000 },
});
