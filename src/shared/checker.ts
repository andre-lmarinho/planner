import { isObject } from './data.ts';

/** Ids and references to ids: letters, numbers, ":", "_" and "-" only, so none can carry markup. */
const ID_PATTERN = /^[A-Za-z0-9:_-]+$/;
const isSafeId = (value: unknown): value is string => typeof value === 'string' && ID_PATTERN.test(value);

type Fields = Record<string, unknown>;
/** A wrong value as it is quoted in a problem. */
export const show = (v: unknown) => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 40 ? s.slice(0, 37) + '…' : s;
};

/** Checks data that comes from outside field by field; `fail` throws every problem found, naming the field and where it is. */
export class Checker {
  problems: string[] = [];
  add(where: string, what: string) {
    this.problems.push(`${where}: ${what}`);
  }
  object(where: string, v: unknown, required = true): v is Fields {
    if (isObject(v)) return true;
    if (v !== undefined) this.add(where, 'must be an object');
    else if (required) this.add(where, 'is missing');
    return false;
  }
  list(where: string, v: unknown, required = true): v is unknown[] {
    if (Array.isArray(v)) return true;
    if (v !== undefined) this.add(where, 'must be a list');
    else if (required) this.add(where, 'is missing');
    return false;
  }
  id(where: string, v: unknown, required = true) {
    if (v === undefined && !required) return;
    if (!isSafeId(v)) this.add(where, `${show(v)} is not a valid id (letters, numbers, ":", "_" and "-" only)`);
  }
  text(where: string, v: unknown, { required = false, nonEmpty = false } = {}) {
    if (v === undefined && !required) return;
    if (typeof v !== 'string') return this.add(where, v === undefined ? 'is missing' : 'must be text');
    if (nonEmpty && !v.trim()) this.add(where, 'is empty');
  }
  oneOf(where: string, v: unknown, allowed: readonly string[], required = true) {
    if (v === undefined && !required) return;
    if (v === undefined) return this.add(where, `is missing (one of ${allowed.join(', ')})`);
    if (!allowed.includes(v as string)) this.add(where, `${show(v)} is not one of ${allowed.join(', ')}`);
  }
  /** An object whose every value is text. */
  fields(where: string, v: Fields) {
    for (const [k, x] of Object.entries(v)) this.text(`${where}.${k}`, x);
  }
  texts(where: string, v: unknown) {
    if (v === undefined) return;
    if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) this.add(where, 'must be a list of texts');
  }
  ids(where: string, v: unknown, required = false) {
    if (this.list(where, v, required)) v.forEach((x, i) => this.id(`${where}[${i}]`, x));
  }
  /** Each object of a list, checked by `check` with where it sits: `pieces[2] (web)`. */
  each(list: string, v: unknown, check: (where: string, x: Fields) => void, required = false) {
    if (!this.list(list, v, required)) return;
    v.forEach((x, i) => {
      const where = `${list}[${i}]${isObject(x) && isSafeId(x.id) ? ` (${x.id})` : ''}`;
      if (this.object(where, x)) check(where, x);
    });
  }
  fail() {
    const [first, ...rest] = this.problems;
    if (first === undefined) return;
    const more = rest.length
      ? ` (and ${rest.length} more: ${rest.slice(0, 2).join('; ')}${rest.length > 2 ? '; …' : ''})`
      : '';
    throw new Error(first + more);
  }
}
