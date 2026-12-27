import type { AppRole, Capability, Condition } from './vocabulary.ts';

/** What comes with a capability, whoever provides it (a custom piece included). */
export const CAPABILITY_REQUIRES: Record<Capability, Condition[]> = {
  payments: [{ capability: 'persistence', reason: 'webhook event log' }],
  'tenancy.isolation': [{ capability: 'authz.organizations', reason: 'tenants are organizations' }],
  'auth.magic-link': [{ capability: 'email.auth-messages', reason: 'sends the sign-in link' }],
  'jobs.background': [{ connection: 'consumes', reason: 'something has to run the jobs' }],
  'realtime.broadcast': [{ connection: 'subscribes', reason: 'clients receive the messages' }],
  'realtime.db-changes': [{ connection: 'subscribes', reason: 'clients receive the changes' }],
};

/** What an application provides by its role. */
export const APP_ROLE_PROVIDES: Record<AppRole, Capability[]> = {
  web: ['app.web'],
  site: ['site.public'],
  api: ['api.public'],
  worker: ['app.worker'],
  mobile: ['app.mobile'],
};
