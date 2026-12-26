/* =========================================================================
   configuration/ — choices, normalization and validation
   ========================================================================= */
const DEFAULT = {
  name:'acme',
  description:'A SaaS platform where teams manage projects and clients.',
  requirements:['auth','social','persist','performance','marketing','observability','delivery'],
  customRequirements:[],
  repoType:'new', layout:'monorepo',
  apps:[
    {id:'a1', name:'web', kind:'web', eco:'ts', framework:'nextjs'},
    {id:'a2', name:'api', kind:'api', eco:'go', framework:'gin'}],
  'pm.ts':'pnpm', 'pm.go':'go-modules', mono:'task', tsStrict:'strict',
  db:'postgres', orm:'sqlc', apiLayer:'openapi', tenancy:'single',
  auth:'clerk', authMethods:['password','oauth'], authSession:'managed', authBoundary:'api-guard', authz:'ownership',
  jobs:'none', storage:'none', email:'resend', payments:'none',
  rendering:'hybrid', cdn:'swr', serverCache:'redis', clientCache:'tanstack-query', invalidation:'tags',
  validation:'go-validator', env:'typed', errors:'typed', logging:'structured', errorTracking:'sentry', tracing:'none', rateLimit:'redis',
  'lint.ts':'biome', 'test.ts':'vitest', 'lint.go':'golangci-lint', 'test.go':'go-test', hooks:'lefthook', e2e:'playwright',
  ci:'github-actions', ciMode:'parallel', deploy:'undecided',
  deferrals:{deploy:{reason:'Hosting is chosen once the first version runs end to end.', condition:'The first version is ready for real users.'}},
  strategy:'grouped', custom:{},
};
export { DEFAULT };
