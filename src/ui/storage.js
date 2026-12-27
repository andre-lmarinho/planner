/* The browser may refuse storage (private mode, full, blocked): the page works the same, it just does not remember. */
export function load(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function store(key, text) {
  try {
    text === null ? localStorage.removeItem(key) : localStorage.setItem(key, text);
  } catch {
    /* not remembered */
  }
}

/** A saved JSON value; `fallback` when there is none or it is not what `valid` accepts. */
export function loadJson(key, valid, fallback) {
  try {
    const v = JSON.parse(load(key));
    return valid(v) ? v : fallback;
  } catch {
    return fallback;
  }
}
export const storeJson = (key, value) => store(key, JSON.stringify(value));
