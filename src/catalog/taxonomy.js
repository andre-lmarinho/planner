import { ECO_ORDER } from './ecosystems.js';
import { TECH } from './tech.js';
const CATEGORIES = {
  req:    {label:'Requirement', en:'Requirement',  color:'#e9dfc6'},
  app:    {label:'Application', en:'Applications', color:'#7aa7ff'},
  runtime:{label:'Cross-cutting', en:'Cross-cutting Runtime', color:'#ff7eb6'},
  data:   {label:'Data & access', en:'Data, Identity & Access', color:'#c39bff'},
  integ:  {label:'Integration', en:'Integrations', color:'#5cc8ff'},
  found:  {label:'Foundation', en:'Repository Foundation', color:'#4fd1b5'},
  qual:   {label:'Quality', en:'Quality & Testing', color:'#b6e35a'},
  deliv:  {label:'Delivery', en:'CI & Delivery', color:'#ff9f5a'},
  gap:    {label:'Unresolved', en:'Unresolved', color:'#f5c04a'},
};
const CAT_ORDER = ['found','app','data','runtime','integ','qual','deliv'];

const REACT = new Set(['nextjs','react-router','tanstack-start','vite-react','expo']);
const APP_KINDS = {
  web:   {label:'Web app', en:'Web application', color:'#7aa7ff', name:'web'},
  site:  {label:'Public site', en:'Public site', color:'#9ec1ff', name:'landing'},
  api:   {label:'API', en:'API service', color:'#6b8cff', name:'api'},
  worker:{label:'Worker', en:'Background worker', color:'#8fa3c8', name:'worker'},
  mobile:{label:'Mobile', en:'Mobile app', color:'#a9b8ff', name:'mobile'},
};
const frameworksFor = (kind, eco) => Object.keys(TECH).filter(id => TECH[id].eco === eco && TECH[id].kinds && TECH[id].kinds.includes(kind));
const ecosForKind = kind => ECO_ORDER.filter(eco => eco === 'other' || frameworksFor(kind, eco).length);

const SECTIONS = [
  {id:'product', label:'Product', group:'base'},
  {id:'repo', label:'Repository', group:'base'},
  {id:'apps', label:'Applications', group:'base'},
  {id:'workspace', label:'Workspace & toolchains', group:'base'},
  {id:'data', label:'Data & contracts', group:'base'},
  {id:'auth', label:'Authentication & access', group:'glue', why:'Where identity comes from, how the session lives and where each request is stopped.'},
  {id:'cache', label:'Rendering & caching', group:'glue', why:'Which layers may reuse a response, and how it stops being valid.'},
  {id:'integrations', label:'Integrations & async', group:'glue', why:'What leaves the request cycle: queues, files, email and payments.'},
  {id:'operations', label:'Operations & resilience', group:'glue', why:'What runs through everything: configuration, errors, validation, logs, traces and limits.'},
  {id:'quality', label:'Quality & testing', group:'ship'},
  {id:'delivery', label:'Delivery', group:'ship'},
  {id:'strategy', label:'PR strategy', group:'ship'},
];
const GROUPS = {base:'Structure', glue:'The glue · cross-cutting strategies', ship:'Quality & execution'};

export { CATEGORIES, CAT_ORDER, REACT, APP_KINDS, frameworksFor, ecosForKind, SECTIONS, GROUPS };
