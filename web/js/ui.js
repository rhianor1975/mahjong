/** Ultimate Mahjong — small DOM + feedback helpers. */

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

let toastTimer = null;
export function toast(message, ms = 2600) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const node = el('div', { class: 'toast', text: message });
  document.body.append(node);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.remove(), ms);
  return node;
}

/**
 * Open a modal. Returns a promise that resolves with the value passed to
 * `close(value)`; the buttons call it for you.
 */
export function openModal({ title, subtitle, body, buttons = [], dismissible = true, width = null }) {
  return new Promise((resolve) => {
    const backdrop = el('div', { class: 'modal-backdrop' });
    const close = (value) => { backdrop.remove(); resolve(value); };
    const modal = el('div', { class: 'modal', style: width ? { width } : {} });
    if (title) modal.append(el('h2', { text: title }));
    if (subtitle) modal.append(el('div', { class: 'sub', text: subtitle }));
    if (body) modal.append(typeof body === 'string' ? el('div', { html: body }) : body);

    const row = el('div', { class: 'row' });
    for (const b of buttons) {
      row.append(el('button', {
        class: `btn ${b.className || ''}`,
        text: b.label,
        onclick: () => close(b.value),
      }));
    }
    if (buttons.length) modal.append(row);

    if (dismissible) {
      backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(null); });
      const onKey = (e) => { if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); close(null); } };
      document.addEventListener('keydown', onKey);
    }
    backdrop.append(modal);
    document.body.append(backdrop);
    // tiles are buttons too, and a focus frame on one looks like the winning tile
    const chosen = buttons.findIndex((b) => b.focus);
    const first = chosen >= 0 ? row.querySelectorAll('button')[chosen]
      : [...modal.querySelectorAll('button')].find((b) => !b.classList.contains('tile'));
    if (first) first.focus();
  });
}

export function confirmDialog(title, subtitle, okLabel = 'Confirm', cancelLabel = 'Cancel') {
  return openModal({
    title,
    subtitle,
    buttons: [
      { label: cancelLabel, value: false },
      { label: okLabel, value: true, className: 'btn-primary' },
    ],
  });
}

/** Format a signed score for display. */
export function fmtScore(n) {
  if (n > 0) return `+${n}`;
  return String(n);
}

/** True inside the Mac, Linux or Windows app (desktop/), false in a browser. */
export const isDesktopApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
