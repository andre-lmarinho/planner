export const byId = (id) => document.getElementById(id);
export const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

const toastEl = byId('toast');
let toastTimer = null;
export function toast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 1800);
}

export function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const tip = byId('tip');
export const showTip = (html) => {
  tip.innerHTML = html;
  tip.classList.add('on');
};
export const hideTip = () => tip.classList.remove('on');
export const moveTip = (ev) => {
  tip.style.left = Math.min(ev.clientX + 16, innerWidth - 315) + 'px';
  tip.style.top = Math.min(ev.clientY + 16, innerHeight - tip.offsetHeight - 10) + 'px';
};

/** Runs `fn` with a key pressed alone, outside the fields that use it. */
export function onShortcut(fn) {
  addEventListener('keydown', (ev) => {
    if (!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !ev.metaKey && !ev.ctrlKey && !ev.altKey)
      fn(ev.key.toLowerCase());
  });
}

/** The element a pointer left for (`mouseout`), looked up by selector. */
export const leftFor = (ev, selector) =>
  ev.relatedTarget && ev.relatedTarget.closest ? ev.relatedTarget.closest(selector) : null;
