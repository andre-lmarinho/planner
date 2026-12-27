/** What a scope of the plan is about, in the order PRs build them. */
export const CATEGORIES = {
  found: { label: 'Foundation', en: 'Repository Foundation', color: '#4fd1b5' },
  app: { label: 'Application', en: 'Applications', color: '#7aa7ff' },
  data: { label: 'Data & access', en: 'Data, Identity & Access', color: '#c39bff' },
  runtime: { label: 'Cross-cutting', en: 'Cross-cutting Runtime', color: '#ff7eb6' },
  integ: { label: 'Integration', en: 'Integrations', color: '#5cc8ff' },
  qual: { label: 'Quality', en: 'Quality & Testing', color: '#b6e35a' },
  deliv: { label: 'Delivery', en: 'CI & Delivery', color: '#ff9f5a' },
};

/** The rail of the form, top to bottom. */
export const SECTIONS = [
  { id: 'product', label: 'Product', group: 'base' },
  { id: 'repo', label: 'Repository', group: 'base' },
  { id: 'apps', label: 'Applications', group: 'base' },
  { id: 'workspace', label: 'Workspace & toolchains', group: 'base' },
  { id: 'data', label: 'Data & contracts', group: 'base' },
  {
    id: 'auth',
    label: 'Authentication & access',
    group: 'glue',
    why: 'Where identity comes from, how the session lives and where each request is stopped.',
  },
  {
    id: 'cache',
    label: 'Rendering & caching',
    group: 'glue',
    why: 'Which layers may reuse a response, and how it stops being valid.',
  },
  {
    id: 'integrations',
    label: 'Integrations & async',
    group: 'glue',
    why: 'What leaves the request cycle: queues, files, email and payments.',
  },
  {
    id: 'operations',
    label: 'Operations & resilience',
    group: 'glue',
    why: 'What runs through everything: configuration, errors, validation, logs, traces and limits.',
  },
  { id: 'quality', label: 'Quality & testing', group: 'ship' },
  { id: 'delivery', label: 'Delivery', group: 'ship' },
  { id: 'strategy', label: 'PR strategy', group: 'ship' },
];
export const GROUPS = { base: 'Structure', glue: 'The glue · cross-cutting strategies', ship: 'Quality & execution' };
