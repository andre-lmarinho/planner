import { T } from '../catalog/tech.ts';

/**
 * An answer, as the plan sees it, is a catalog id or option value, null when its question does not apply, or
 * `{custom: true, name, docs}` for a solution the user typed.
 */
export const isCustom = (answer) => !!answer && answer.custom === true;
export const customAnswer = (typed) => ({
  custom: true,
  name: ((typed || {}).name || '').trim(),
  docs: ((typed || {}).docs || '').trim(),
});

/** Whether the answer brings something: not "none", not "decide later", not a question that does not apply. */
export const chosen = (answer) => !!answer && answer !== 'none' && answer !== 'undecided';

export const nameOf = (answer) =>
  !answer ? '—' : isCustom(answer) ? answer.name || 'Custom solution' : T(answer).label || answer;
export const docsOf = (answer) => (isCustom(answer) ? answer.docs || null : T(answer).docs || null);
/** A warning for whoever reads the prompt, next to the name of a solution that is not in the catalog. */
export const customNote = (answer) => (isCustom(answer) ? ' (user-specified, not in the catalog)' : '');
