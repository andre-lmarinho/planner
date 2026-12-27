/** How the work is split into PRs. */
export const STRATEGIES = {
  single: {
    label: 'Single PR',
    desc: 'The whole bootstrap in one PR, one commit per stage.',
    en: 'Single bootstrap PR',
  },
  'per-tech': {
    label: 'One PR per technology',
    desc: 'Each tool on its own, in dependency order.',
    en: 'One PR per technology or tool',
  },
  grouped: {
    label: 'Grouped by dependency',
    desc: 'Coherent stages by responsibility.',
    en: 'PRs grouped by responsibility and dependencies',
  },
};
