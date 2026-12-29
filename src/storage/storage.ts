/** Sicherer Zugriff auf den lokalen Speicher. Defekte Daten führen nie zum Absturz. */
const PREFIX = 'steckhalma:';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class Storage {
  private readonly backend: KeyValueStore | null;
  constructor(backend: KeyValueStore | null) { this.backend = backend; }

  /** Liest einen Wert; `check` prüft die Form und gibt null zurück, wenn etwas nicht stimmt. */
  read<T>(key: string, check: (raw: unknown) => T | null): T | null {
    try {
      const text = this.backend?.getItem(PREFIX + key);
      return text ? check(JSON.parse(text)) : null;
    } catch { return null; }
  }

  write(key: string, value: unknown): boolean {
    try {
      if (!this.backend) return false;
      this.backend.setItem(PREFIX + key, JSON.stringify(value));
      return true;
    } catch { return false; }
  }

  remove(key: string): void {
    try { this.backend?.removeItem(PREFIX + key); } catch { /* Speicher gesperrt */ }
  }
}

export function browserStorage(): Storage {
  try { return new Storage(window.localStorage); } catch { return new Storage(null); }
}
