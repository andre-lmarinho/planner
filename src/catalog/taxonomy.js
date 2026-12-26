import { ECO_ORDER } from './ecosystems.js';
import { TECH } from './tech.js';
const CATEGORIES = {
  req:    {label:'Requisito',   en:'Requirement',  color:'#e9dfc6'},
  app:    {label:'Aplicação',   en:'Applications', color:'#7aa7ff'},
  runtime:{label:'Transversal', en:'Cross-cutting Runtime', color:'#ff7eb6'},
  data:   {label:'Dados & acesso', en:'Data, Identity & Access', color:'#c39bff'},
  integ:  {label:'Integração',  en:'Integrations', color:'#5cc8ff'},
  found:  {label:'Fundação',    en:'Repository Foundation', color:'#4fd1b5'},
  qual:   {label:'Qualidade',   en:'Quality & Testing', color:'#b6e35a'},
  deliv:  {label:'Entrega',     en:'CI & Delivery', color:'#ff9f5a'},
  gap:    {label:'Pendente',    en:'Unresolved', color:'#f5c04a'},
};
const CAT_ORDER = ['found','app','data','runtime','integ','qual','deliv'];

const REACT = new Set(['nextjs','react-router','tanstack-start','vite-react','expo']);
const APP_KINDS = {
  web:   {label:'Web app', en:'Web application', color:'#7aa7ff', name:'web'},
  site:  {label:'Site público', en:'Public site', color:'#9ec1ff', name:'landing'},
  api:   {label:'API', en:'API service', color:'#6b8cff', name:'api'},
  worker:{label:'Worker', en:'Background worker', color:'#8fa3c8', name:'worker'},
  mobile:{label:'Mobile', en:'Mobile app', color:'#a9b8ff', name:'mobile'},
};
const frameworksFor = (kind, eco) => Object.keys(TECH).filter(id => TECH[id].eco === eco && TECH[id].kinds && TECH[id].kinds.includes(kind));
const ecosForKind = kind => ECO_ORDER.filter(eco => eco === 'other' || frameworksFor(kind, eco).length);

const SECTIONS = [
  {id:'product', label:'Produto', group:'base'},
  {id:'repo', label:'Repositório', group:'base'},
  {id:'apps', label:'Aplicações', group:'base'},
  {id:'workspace', label:'Workspace & toolchains', group:'base'},
  {id:'data', label:'Dados & contratos', group:'base'},
  {id:'auth', label:'Autenticação & acesso', group:'glue', why:'Onde a identidade nasce, como a sessão vive e em que ponto cada requisição é barrada.'},
  {id:'cache', label:'Renderização & cache', group:'glue', why:'Em quais camadas uma resposta pode ser reaproveitada, e como ela deixa de valer.'},
  {id:'integrations', label:'Integrações & assíncrono', group:'glue', why:'O que sai do ciclo da requisição: filas, arquivos, e-mails e pagamentos.'},
  {id:'operations', label:'Operação & resiliência', group:'glue', why:'O que atravessa tudo: configuração, erros, validação, logs, rastros e limites.'},
  {id:'quality', label:'Qualidade & testes', group:'ship'},
  {id:'delivery', label:'Entrega', group:'ship'},
  {id:'strategy', label:'Estratégia de PR', group:'ship'},
];
const GROUPS = {base:'Estrutura', glue:'A liga · estratégias transversais', ship:'Qualidade & execução'};

export { CATEGORIES, CAT_ORDER, REACT, APP_KINDS, frameworksFor, ecosForKind, SECTIONS, GROUPS };
