import { ECO_ORDER, ECOSYSTEMS } from './ecosystems.js';
import { TECH, T, tl } from './tech.js';
import { hostApp, hasHost, mainEco, mainFw, hasEco, hasWeb, hasApi, hasWebUi, hasReactUi, hasTsWeb, ssgWeb, ssrWeb, isManaged, authOn, sqlDb, allTs } from './predicates.js';
/* ---------- questions ----------
   scope 'host': options are filtered by the main server ecosystem/framework (TECH eco | ecos | fw | notFw).
   custom: offers an "Outro" option for a solution that is not in the catalog.
   Order matters: normalize() walks this list, and later options depend on earlier answers. */
const ecoQuestions = (kind, section, cat, label) => ECO_ORDER.filter(eco => ECOSYSTEMS[eco].tools).map(eco => ({
  id:`${kind}.${eco}`, s:section, cat, eco, custom:true, label:`${label} · ${ECOSYSTEMS[eco].label}`,
  when:c => hasEco(c, eco), opts: ECOSYSTEMS[eco].tools[kind].concat(kind === 'test' ? [{v:'none', label:'Nenhum', desc:'Excluir'}] : []),
}));
const QUESTIONS = [
  {id:'repoType', s:'repo', label:'Ponto de partida', opts:[
    {v:'new', label:'Repositório novo', desc:'Começar do zero'},
    {v:'existing', label:'Repositório existente', desc:'Inspecionar e adaptar'}]},
  {id:'layout', s:'repo', label:'Organização', opts:[
    {v:'monorepo', label:'Monorepo', desc:'Várias apps + pacotes'},
    {v:'single', label:'Pacote único', desc:'Uma app na raiz'}]},
  ...ecoQuestions('pm', 'workspace', 'found', 'Toolchain'),
  {id:'mono', s:'workspace', label:'Orquestrador de tarefas', cat:'found', custom:true, when:c=>c.layout==='monorepo', opts:[
    {v:'turborepo', when:allTs}, 'nx', 'moon', 'task', {v:'none', label:'Nenhum', desc:'Comandos por app'}]},
  {id:'tsStrict', s:'workspace', label:'TypeScript', cat:'found', when:c=>hasEco(c,'ts'), opts:[
    {v:'strict', label:'Strict+', desc:'+ noUncheckedIndexedAccess'}, {v:'standard', label:'Strict', desc:'strict: true'}]},
  {id:'db', s:'data', label:'Banco de dados', cat:'data', custom:true, when:hasHost, opts:[
    'postgres', 'mysql', 'sqlite', 'mongodb', {v:'none', label:'Nenhum', desc:'Sem persistência'}]},
  {id:'orm', s:'data', label:'Acesso a dados', cat:'data', scope:'host', custom:true, when:c=>hasHost(c) && c.db!=='none',
    opts: Object.keys(TECH).filter(id => TECH[id].db).map(id => ({v:id, when:c => T(id).db==='any' ? true : T(id).db==='mongo' ? c.db==='mongodb' : sqlDb(c)}))},
  {id:'apiLayer', s:'data', label:'Contrato web ↔ servidor', cat:'data', custom:true,
    when:c => hasTsWeb(c) && (hasApi(c) || (hostApp(c) && hostApp(c).eco==='ts')), opts:[
    {v:'openapi', when:hasApi}, {v:'trpc', when:c => mainEco(c)==='ts'}, {v:'graphql', when:hasApi},
    {v:'connect', when:c => hasApi(c) && ['ts','go','rust','jvm','dotnet','python'].includes(mainEco(c))},
    {v:'none', label:'Nenhum', desc:'Chamadas diretas'}]},
  {id:'auth', s:'auth', label:'Provedor de identidade', cat:'data', scope:'host', custom:true, when:hasHost, opts:[
    'better-auth','authjs','django-allauth','fastapi-users','authlib','goth','axum-login','laravel-fortify','symfony-security',
    'spring-security','aspnet-identity','devise','rodauth','clerk','workos','auth0','keycloak', {v:'none', label:'Nenhum', desc:'Sem login'}]},
  {id:'authMethods', s:'auth', label:'Métodos de entrada', cat:'data', multi:true, when:authOn, opts:[
    {v:'password', label:'E-mail + senha', desc:'Clássico'}, {v:'magic', label:'Magic link', desc:'Exige provedor de e-mail'},
    {v:'oauth', label:'Google / GitHub', desc:'OAuth social'}, {v:'passkey', label:'Passkeys', desc:'WebAuthn, sem senha'}]},
  {id:'authSession', s:'auth', label:'Modelo de sessão', cat:'data', when:authOn,
    hint:'Define se uma sessão pode ser revogada na hora e se cada requisição consulta estado.', opts:[
    {v:'db-session', label:'Sessão em banco', desc:'Cookie httpOnly, revogável', when:c=>!isManaged(c) && c.db!=='none'},
    {v:'jwt', label:'JWT stateless', desc:'Access curto + refresh', when:c=>!isManaged(c)},
    {v:'managed', label:'Do provedor', desc:'Ciclo de vida gerenciado', when:isManaged}]},
  {id:'authBoundary', s:'auth', label:'Onde a requisição é barrada', cat:'data', when:authOn,
    hint:'É aqui que a autenticação liga o front ao back.', opts:[
    {v:'server', label:'No servidor, por rota', desc:'Checagem onde o dado é lido'},
    {v:'middleware', label:'Middleware + recheck', desc:'Redireciona cedo na borda', when:ssrWeb},
    {v:'api-guard', label:'Guard na API', desc:'Web repassa cookie/token', when:hasApi}]},
  {id:'authz', s:'auth', label:'Autorização', cat:'data', when:authOn, opts:[
    {v:'none', label:'Só autenticado', desc:'Logado acessa tudo'}, {v:'ownership', label:'Dono do recurso', desc:'Cada um vê o seu'},
    {v:'rbac', label:'Papéis (RBAC)', desc:'admin, membro…'}, {v:'org', label:'Organizações', desc:'Times + papéis'}]},
  {id:'tenancy', s:'data', label:'Isolamento entre clientes', cat:'data', when:c=>c.db && c.db!=='none' && authOn(c), opts:[
    {v:'single', label:'Single-tenant', desc:'Sem isolamento por cliente'},
    {v:'tenant-column', label:'tenantId compartilhado', desc:'Filtro obrigatório nas queries'},
    {v:'rls', label:'Row-Level Security', desc:'Isolamento no Postgres', when:c=>c.db==='postgres'},
    {v:'schema', label:'Schema por tenant', desc:'Isolamento forte, mais ops', when:c=>c.db==='postgres'}]},
  {id:'jobs', s:'integrations', label:'Trabalho em segundo plano', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'bullmq', {v:'pg-boss', when:c=>c.db==='postgres'}, 'celery', 'rq', 'asynq', {v:'river', when:c=>c.db==='postgres'}, 'apalis',
    'laravel-queue', 'symfony-messenger', 'jobrunr', 'hangfire', 'sidekiq', 'solid-queue', 'temporal', 'inngest', 'trigger',
    {v:'none', label:'Nenhum', desc:'Tudo síncrono'}]},
  {id:'storage', s:'integrations', label:'Arquivos', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    's3', 'gcs', 'vercel-blob', 'uploadthing', {v:'none', label:'Nenhum', desc:'Sem uploads'}]},
  {id:'email', s:'integrations', label:'E-mail transacional', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'resend', 'postmark', 'ses', 'smtp', {v:'none', label:'Nenhum', desc:'Sem e-mails'}]},
  {id:'payments', s:'integrations', label:'Pagamentos', cat:'integ', scope:'host', custom:true, when:hasHost, opts:[
    'stripe', 'lemonsqueezy', 'paddle', {v:'none', label:'Nenhum', desc:'Sem cobrança'}]},
  {id:'rendering', s:'cache', label:'Renderização web', cat:'runtime', when:hasWeb, opts:[
    {v:'hybrid', label:'Híbrida', desc:'Estático + revalidação', when:ssgWeb}, {v:'ssr', label:'SSR', desc:'Servidor a cada requisição', when:ssrWeb},
    {v:'spa', label:'SPA', desc:'Render no cliente', when:hasTsWeb}]},
  {id:'cdn', s:'cache', label:'Cache HTTP / CDN', cat:'runtime', when:hasWebUi,
    hint:'Só respostas públicas podem ser compartilhadas na CDN.', opts:[
    {v:'swr', label:'CDN + SWR', desc:'s-maxage + stale-while-revalidate'}, {v:'static-only', label:'Só assets', desc:'HTML sempre dinâmico'}]},
  {id:'serverCache', s:'cache', label:'Cache no servidor', cat:'runtime', custom:true, when:hasHost, opts:[
    {v:'redis', desc:c => `Compartilhado · ${tl(ECOSYSTEMS[mainEco(c)].redis) || 'cliente Redis'}`},
    {v:'memory', desc:c => `Por instância · ${ECOSYSTEMS[mainEco(c)].memory ? tl(ECOSYSTEMS[mainEco(c)].memory) : 'sem infra'}`},
    {v:'framework', label:c => T(mainFw(c)).cache, desc:'Abstração nativa', icon:c => mainFw(c), when:c => !!T(mainFw(c)).cache},
    {v:'none', label:'Nenhum', desc:'Sempre vai ao banco'}]},
  {id:'clientCache', s:'cache', label:'Cache no cliente', cat:'runtime', custom:true, when:hasReactUi, opts:[
    'tanstack-query', 'swr', {v:'none', label:'Nenhum', desc:'fetch direto'}]},
  {id:'invalidation', s:'cache', label:'Invalidação', cat:'runtime',
    when:c=>(hasHost(c) && c.serverCache && c.serverCache!=='none') || (hasWebUi(c) && c.cdn==='swr'),
    hint:'A parte difícil do cache: quando um dado muda, o que deixa de valer?', opts:[
    {v:'ttl', label:'Por tempo (TTL)', desc:'Simples, eventual'}, {v:'tags', label:'Por tags', desc:'A mutação invalida o que mudou'},
    {v:'events', label:'Por eventos', desc:'Publica invalidação', when:c=>c.serverCache==='redis' || (c.jobs && c.jobs!=='none')}]},
  {id:'validation', s:'operations', label:'Validação de entrada', cat:'runtime', scope:'host', custom:true, opts:[
    'zod','valibot','pydantic','go-validator','validator-rs','framework-validation','bean-validation','fluentvalidation','data-annotations','active-model','dry-validation']},
  {id:'env', s:'operations', label:'Configuração', cat:'runtime', opts:[
    {v:'typed', label:'Env tipado no boot', desc:'Falha cedo e legível'}, {v:'plain', label:'Leitura direta', desc:'Sem verificação'}]},
  {id:'errors', s:'operations', label:'Erros', cat:'runtime', when:hasHost, opts:[
    {v:'typed', label:'Erros tipados na borda', desc:'AppError → HTTP uma vez'}, {v:'default', label:'Padrão do framework', desc:'Sem convenção'}]},
  {id:'logging', s:'operations', label:'Logs', cat:'runtime', custom:true, when:hasHost, opts:[
    {v:'structured', label:c => `${tl(ECOSYSTEMS[mainEco(c)].logger || 'structlog')} estruturado`, desc:'JSON + request id', icon:c => ECOSYSTEMS[mainEco(c)].logger},
    {v:'plain', label:'Saída simples', desc:'Sem estrutura'}]},
  {id:'errorTracking', s:'operations', label:'Rastreamento de erros', cat:'runtime', custom:true, opts:[
    'sentry', {v:'none', label:'Nenhum', desc:'Só logs'}]},
  {id:'tracing', s:'operations', label:'Tracing distribuído', cat:'runtime', custom:true, when:hasHost, opts:[
    'opentelemetry', {v:'none', label:'Nenhum', desc:'Sem traces'}]},
  {id:'rateLimit', s:'operations', label:'Rate limiting', cat:'runtime', when:hasHost, opts:[
    {v:'redis', label:'Redis', desc:'Janela deslizante, global'}, {v:'memory', label:'Em memória', desc:'Por instância'}, {v:'none', label:'Nenhum', desc:'Sem limites'}]},
  ...ecoQuestions('lint', 'quality', 'qual', 'Lint & formatação'),
  ...ecoQuestions('test', 'quality', 'qual', 'Testes'),
  {id:'hooks', s:'quality', label:'Git hooks', cat:'qual', custom:true, opts:[
    {v:'husky', when:allTs}, 'lefthook', 'pre-commit', {v:'none', label:'Nenhum', desc:'Sem pre-commit'}]},
  {id:'e2e', s:'quality', label:'Testes end-to-end', cat:'qual', custom:true, when:hasWebUi, opts:[
    'playwright', 'cypress', {v:'none', label:'Nenhum', desc:'Excluir'}]},
  {id:'ci', s:'delivery', label:'Integração contínua', cat:'deliv', custom:true, opts:[
    'github-actions', 'gitlab-ci', {v:'none', label:'Nenhuma', desc:'Sem CI'}]},
  {id:'ciMode', s:'delivery', label:'Formato do pipeline', cat:'deliv', when:c=>c.ci!=='none', opts:[
    {v:'parallel', label:'Jobs paralelos', desc:'lint ‖ tipos ‖ testes'}, {v:'single', label:'Job único', desc:'Sequencial, simples'}]},
  {id:'deploy', s:'delivery', label:'Destino de deploy', cat:'deliv', custom:true, opts:[
    'vercel', 'cloudflare', 'fly', 'railway', 'render', 'docker', 'kubernetes',
    {v:'undecided', label:'Decidir depois', desc:'Fica pendente'}, {v:'none', label:'Fora do escopo', desc:'Excluir'}]},
].map(q => Object.assign(q, {opts: q.opts.map(o => typeof o === 'string' ? {v:o} : o)}));
const Q_BY_ID = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));

export { ecoQuestions, QUESTIONS, Q_BY_ID };
