import type { Capability, Eco } from './vocabulary.ts';

type Apps = { id: string }[];
interface Answers { cdn: string | null; site: Apps; api: Apps; mobile: Apps; ecos: Eco[] }

/** A business requirement offered as a shortcut. */
interface CatalogRequirement {
  id: string;
  /** Its button. */
  label: string;
  text: string;
  needs: Capability[];
  acceptance: string;
  /** The scopes of the form's plan that meet it, when it is met. */
  scopes: (e: Answers) => string[];
  /** What the form shows when nothing meets it, and the section and question that solve it. */
  gap: { label: string; en: string; band: string; s: string; q?: string; hint: string };
}
const apps = (list: Apps) => list.map((a) => `app:${a.id}`);

export const REQUIREMENTS: CatalogRequirement[] = [
  {
    id: 'auth', label: 'Users sign up and sign in', text: 'Users can sign up and sign in', needs: ['auth.sessions'],
    acceptance: 'Sign-up, sign-in and sign-out work, and a protected page redirects anonymous visitors to sign-in.',
    scopes: () => ['auth'],
    gap: { label: 'Authentication', en: 'Authentication', band: 'data', s: 'auth', q: 'auth', hint: 'No identity provider selected.' },
  },
  {
    id: 'social', label: 'Sign in with Google or GitHub', text: 'Sign in with Google or GitHub', needs: ['auth.oauth'],
    acceptance: 'A user can sign in with a Google or GitHub account and lands signed in.',
    scopes: () => ['auth'],
    gap: { label: 'Social sign-in', en: 'Social sign-in', band: 'data', s: 'auth', q: 'authMethods', hint: 'Turn on “Google / GitHub” in the sign-in methods.' },
  },
  {
    id: 'roles', label: 'Roles and permissions', text: 'Roles and permissions', needs: ['authz.roles'],
    acceptance: 'An action outside a user\'s role is refused on the server, not only hidden in the interface.',
    scopes: () => ['authz'],
    gap: { label: 'Authorization', en: 'Authorization model', band: 'data', s: 'auth', q: 'authz', hint: 'Choose RBAC or Organizations.' },
  },
  {
    id: 'teams', label: 'Teams and organizations', text: 'Teams and organizations (multi-tenant)', needs: ['authz.organizations', 'tenancy.isolation'],
    acceptance: 'A member of one organization cannot read or change another organization\'s data through any endpoint.',
    scopes: () => ['authz', 'tenancy'],
    gap: { label: 'Multi-tenant', en: 'Tenant isolation', band: 'data', s: 'data', q: 'tenancy', hint: 'Needs authorization by organization and isolation between tenants.' },
  },
  {
    id: 'persist', label: 'Data is saved', text: 'Data persists between sessions', needs: ['persistence'],
    acceptance: 'Data saved by a user is the same after a reload and on another device.',
    scopes: () => ['db'],
    gap: { label: 'Database', en: 'Persistence layer', band: 'data', s: 'data', q: 'db', hint: 'No database selected.' },
  },
  {
    id: 'performance', label: 'Fast reads under load', text: 'Fast reads under load', needs: ['cache.read'],
    acceptance: 'Repeated reads of the same data are served from a cache, and a write invalidates what it changed.',
    scopes: (e) => e.cdn === 'swr' ? ['cache', 'cdn'] : ['cache'],
    gap: { label: 'Caching strategy', en: 'Caching strategy', band: 'runtime', s: 'cache', q: 'serverCache', hint: 'No server cache and no CDN with SWR.' },
  },
  {
    id: 'uploads', label: 'Users upload files', text: 'Users upload files', needs: ['storage.files'],
    acceptance: 'A user uploads a file and downloads the same file later; the server never streams it through its own memory.',
    scopes: () => ['storage'],
    gap: { label: 'File storage', en: 'File storage', band: 'integ', s: 'integrations', q: 'storage', hint: 'Choose a file storage.' },
  },
  {
    id: 'background', label: 'Background tasks', text: 'Background processing', needs: ['jobs.background'],
    acceptance: 'A slow task runs outside the request, is retried on failure and its result is visible when it ends.',
    scopes: () => ['jobs'],
    gap: { label: 'Queues / jobs', en: 'Background jobs', band: 'integ', s: 'integrations', q: 'jobs', hint: 'Choose an async work strategy.' },
  },
  {
    id: 'email', label: 'Transactional email', text: 'Transactional email', needs: ['email.transactional'],
    acceptance: 'A transactional email is sent from a real provider in production and captured locally in development.',
    scopes: () => ['email'],
    gap: { label: 'Email', en: 'Email provider', band: 'integ', s: 'integrations', q: 'email', hint: 'Choose an email provider.' },
  },
  {
    id: 'payments', label: 'Billing and subscriptions', text: 'Billing and subscriptions', needs: ['payments'],
    acceptance: 'A test payment changes the subscription state through a verified webhook, and replaying the webhook changes nothing.',
    scopes: () => ['payments'],
    gap: { label: 'Payments', en: 'Payments provider', band: 'integ', s: 'integrations', q: 'payments', hint: 'Choose a payments provider.' },
  },
  {
    id: 'marketing', label: 'Public marketing site with SEO', text: 'Public marketing site with SEO', needs: ['site.public'],
    acceptance: 'Public pages are rendered on the server or at build time and have titles, descriptions and a sitemap.',
    scopes: (e) => apps(e.site),
    gap: { label: 'Public site', en: 'Public marketing site', band: 'app', s: 'apps', hint: 'Add a “Public site” application.' },
  },
  {
    id: 'partners', label: 'Partners consume an API', text: 'Partners consume an API', needs: ['api.public'],
    acceptance: 'The API has a published contract and rejects calls without valid credentials.',
    scopes: (e) => apps(e.api),
    gap: { label: 'Public API', en: 'Public API service', band: 'app', s: 'apps', hint: 'Add an “API” application.' },
  },
  {
    id: 'mobile', label: 'Mobile app', text: 'Mobile app', needs: ['app.mobile'],
    acceptance: 'The mobile app builds for iOS and Android and signs in against the same backend.',
    scopes: (e) => apps(e.mobile),
    gap: { label: 'Mobile app', en: 'Mobile application', band: 'app', s: 'apps', hint: 'Add a “Mobile” application.' },
  },
  {
    id: 'observability', label: 'Know when something breaks', text: 'Know when something breaks in production', needs: ['observability.errors'],
    acceptance: 'An unhandled error in production reaches the error tracker with the release and request context.',
    scopes: () => ['observability'],
    gap: { label: 'Observability', en: 'Error tracking / tracing', band: 'runtime', s: 'operations', q: 'errorTracking', hint: 'Turn on Sentry, OpenTelemetry or a custom solution.' },
  },
  {
    id: 'delivery', label: 'Frequent, safe releases', text: 'Frequent, safe releases', needs: ['delivery.ci', 'quality.tests'],
    acceptance: 'Every pull request runs lint, type checks and tests before it can be merged.',
    scopes: (e) => ['ci', ...e.ecos.map((eco) => `test:${eco}`)],
    gap: { label: 'CI + tests', en: 'CI with automated tests', band: 'deliv', s: 'delivery', q: 'ci', hint: 'Needs CI and automated tests.' },
  },
];
export const requirementById = (id: string): CatalogRequirement | undefined => REQUIREMENTS.find((r) => r.id === id);
