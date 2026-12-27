import { T } from '../catalog/tech.ts';
import { chosen } from './answers.js';
/** What the answers given so far say about the system: `c` is a raw configuration or its effective view. */
const appsOf = (c, kind) => c.apps.filter((a) => a.kind === kind);
const webHasServer = (a) => a.framework === 'custom' || !!T(a.framework).server;
const hostApp = (c) => appsOf(c, 'api')[0] || appsOf(c, 'web').find(webHasServer) || null;
const hasHost = (c) => !!hostApp(c);
const mainEco = (c) => {
  const h = hostApp(c);
  return h ? h.eco : c.apps[0] ? c.apps[0].eco : 'ts';
};
const mainFw = (c) => {
  const h = hostApp(c);
  return h ? h.framework : null;
};
const hasEco = (c, eco) => c.apps.some((a) => a.eco === eco);
const hasWeb = (c) => appsOf(c, 'web').length > 0;
const hasApi = (c) => appsOf(c, 'api').length > 0;
const hasWebUi = (c) => c.apps.some((a) => a.kind === 'web' || a.kind === 'site');
const hasReactUi = (c) => c.apps.some((a) => (a.kind === 'web' || a.kind === 'mobile') && T(a.framework).react);
const hasTsWeb = (c) => appsOf(c, 'web').some((a) => a.eco === 'ts');
const ssgWeb = (c) => appsOf(c, 'web').some((a) => T(a.framework).ssg);
const ssrWeb = (c) => appsOf(c, 'web').some(webHasServer);
/** The identity provider runs outside the application. */
const isManaged = (c) => {
  const { runBy } = T(c.auth);
  return !!runBy && runBy !== 'in-app';
};
const authOn = (c) => hasHost(c) && chosen(c.auth);
/** The language of the database; one the user named is taken for SQL. */
const dbSpeaks = (c) => (c.db === 'custom' ? 'sql' : T(c.db).speaks);
const allTs = (c) => c.apps.length > 0 && c.apps.every((a) => a.eco === 'ts');

export {
  webHasServer,
  hostApp,
  hasHost,
  mainEco,
  mainFw,
  hasEco,
  hasWeb,
  hasApi,
  hasWebUi,
  hasReactUi,
  hasTsWeb,
  ssgWeb,
  ssrWeb,
  isManaged,
  authOn,
  dbSpeaks,
  allTs,
};
