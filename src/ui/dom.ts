type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Kleiner Helfer zum Bauen von HTML-Elementen. Texte werden nie als HTML gelesen. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props?: Props | null, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, children);
  return el;
}

export function svg(tag: string, props?: Props | null, ...children: (Child | Child[])[]): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  setProps(el, props);
  append(el, children);
  return el;
}

function setProps(el: Element, props?: Props | null): void {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    } else {
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
}

function append(el: Element, children: (Child | Child[])[]): void {
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
}

const ICONS: Record<string, string> = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.6.6.8 1.2.8 2.4h6c0-1.2.2-1.8.8-2.4A6 6 0 0 0 12 3Z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  plus: 'M12 5v14M5 12h14',
  restart: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5',
  list: 'M4 6h16M4 12h16M4 18h10',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h7a3.5 3.5 0 0 0 0-7H9a3 3 0 0 1 0-6h5',
  board: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM20 20l-4.8-4.8',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0ZM8 5H4.5c0 3 1 5 3.8 5M16 5h3.5c0 3-1 5-3.8 5M12 13v4M8.5 20h7M12 17v3',
  chart: 'M4 19h16M6 15l4-5 4 3 5-7',
  close: 'M6 6l12 12M18 6 6 18',
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  play: 'M8 5v14l11-7Z',
  pause: 'M8 5v14M16 5v14',
  help: 'M9.2 9a3 3 0 1 1 4.3 2.7c-1 .5-1.5 1.1-1.5 2.3M12 17.5v.1',
};

export function icon(name: string): SVGElement {
  return svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, svg('path', { d: ICONS[name] }));
}

/** Fenster, das auf dem Handy von unten hereinkommt. */
export function openSheet(title: string, content: (close: () => void) => Child[]): HTMLDialogElement {
  const dialog = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => dialog.close();
  dialog.append(
    h('div', { class: 'sheet-head' }, h('h2', null, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Schließen', onclick: close }, icon('close'))),
    h('div', { class: 'sheet-body' }, ...content(close)),
  );
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function confirmSheet(title: string, text: string, yes: string, action: () => void): void {
  openSheet(title, (close) => [
    h('p', null, text),
    h('div', { class: 'row-btns' },
      h('button', { class: 'btn', onclick: close }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: () => { close(); action(); } }, yes)),
  ]);
}
