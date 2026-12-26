const STRATEGIES = {
  single:    {label:'PR único', desc:'Todo o bootstrap em um PR, commits por etapa.', en:'Single bootstrap PR'},
  'per-tech':{label:'Um PR por tecnologia', desc:'Cada ferramenta isolada, respeitando dependências.', en:'One PR per technology or tool'},
  grouped:   {label:'Agrupado por dependência', desc:'Etapas coerentes por responsabilidade.', en:'PRs grouped by responsibility and dependencies'},
};

export { STRATEGIES };
