export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** Whether a value read from outside is a plain object. */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** A copy sorted by id, the same in every locale. */
export const sortedById = <T extends { id: string }>(items: T[]): T[] =>
  [...items].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

export const unique = <T>(items: T[]): T[] => [...new Set(items)];
