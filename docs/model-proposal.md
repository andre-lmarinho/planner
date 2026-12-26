# Proposta: modelo de dados da etapa 2

Status: **aprovada e implementada** (etapa 2). O núcleo está em `src/model/`. A interface tem a visão Sistema, abre e baixa `architecture.json`, e o prompt sai do documento quando ele é a origem. Requisitos têm prioridade, critério verificável e ligação a peças, editáveis na tela (etapa 3). Decisões se registram na tela com motivo, comparação com e sem a peça e aviso quando algo existente já resolve; peças novas se propõem na tela (etapa 4). A divisão em PRs só do que muda, para o formulário, fica para a etapa 5.
Exemplo completo: [`examples/turistar.architecture.json`](examples/turistar.architecture.json).

## Problema do modelo atual

Hoje a configuração é um conjunto de respostas globais (`db`, `orm`, `jobs`, `serverCache`…) e um único servidor principal (`hostApp`). Desse formulário nascem as "unidades". Isso impede quatro coisas:

1. **Mais de uma peça do mesmo tipo.** Não existem dois bancos, e uma segunda API não tem ligação com dados.
2. **Saber quem usa o quê.** Sem conexões, o Kafka sem consumidor conta como atendendo o requisito.
3. **Sistema existente.** Toda peça é sempre nova, por isso o plano recria tudo.
4. **Decidir.** Não há onde guardar o motivo, a alternativa ou o resultado da decisão.

## Proposta em uma frase

Um documento de arquitetura (`architecture.json`) com cinco listas: **peças**, **conexões**, **requisitos**, **decisões** e **fluxos**. Tudo o que hoje é calculado (unidades, PRs, lacunas, prompt) passa a ser derivado delas. O formulário atual vira só uma forma de criar peças.

```text
ArchitectureDocument
├── project       nome, modo (new | existing), repositório
├── strategies    políticas transversais (sessão, autorização, invalidação…)
├── pieces[]      o que existe ou pode existir, com status
├── connections[] quem fala com quem, e como
├── requirements[] o que precisa ser verdade, com prioridade e critério
├── decisions[]   trazer, adiar ou recusar uma peça, com motivo
└── flows[]       caminhos explícitos (opcional; o resto é derivado)
```

## Entidades

### Piece (peça)

```ts
type Piece = {
  id: string;                 // estável, kebab-case: "web", "supabase-realtime"
  kind: PieceKind;
  tech: string;               // id do catálogo ("nextjs") ou "custom"
  custom?: { name: string; docs?: string };
  label?: string;             // padrão: rótulo do catálogo
  status: 'existing' | 'proposed' | 'removing';
  partOf?: string;            // peça-plataforma que a contém (Supabase → Auth, Realtime…)
  app?: { role: 'web' | 'site' | 'api' | 'worker' | 'mobile'; eco: Eco; path?: string };
  settings?: Record<string, string>;  // escolhas da própria peça: orm, validation, logger…
  provides?: Capability[];    // sobrescreve o que o catálogo diz
  notes?: string;
};

type PieceKind =
  | 'app' | 'platform' | 'database' | 'analytics-db' | 'cache' | 'queue' | 'realtime'
  | 'auth' | 'storage' | 'search' | 'email' | 'payments' | 'external'
  | 'observability' | 'ci' | 'hosting' | 'tooling';
```

- **Várias do mesmo tipo** é o padrão: duas APIs, dois bancos, um Redis só para fila.
- **`settings` por peça** substitui as respostas globais. O ORM pertence à API que acessa o banco, não ao projeto inteiro. Com isso, `hostApp` deixa de existir.
- **`partOf`** resolve o Supabase: uma peça `platform` contém Postgres, Auth e Realtime. Cada uma pode ser ligada, contada e removida separadamente. O mesmo vale para Firebase ou AWS.
- **`status`**: `existing` (já está no sistema), `proposed` (estamos decidindo) e `removing` (vai sair). Uma peça recusada continua no documento como `proposed` com decisão `reject`; aparece apagada no mapa e não entra no plano.
- **Tipos novos pedidos**: `realtime` (Supabase Realtime, Pusher, Ably, Socket.IO), `external` (Geoapify, CARTO, qualquer API de terceiro), `search` (Meilisearch, Typesense, OpenSearch, Postgres FTS), `analytics-db` (ClickHouse, BigQuery, DuckDB) e `platform` (Supabase, Firebase).

### Capability (o que uma peça oferece e o que ela exige)

O catálogo diz, para cada tecnologia, o que ela **oferece** e o que **exige** para funcionar:

```ts
// catalog entry (extract)
redis:             { provides: ['cache.shared', 'ratelimit.shared', 'queue.backend'] }
river:             { kind: 'queue', provides: ['jobs.background'],
                     requires: [{ connection: 'consumes', from: { kind: 'app', role: 'worker', sameEcoAs: 'producer' } },
                                { piece: { tech: 'postgres' } }] }
stripe:            { provides: ['payments'], requires: [{ capability: 'persistence', reason: 'webhook event log' }] }
supabase-realtime: { kind: 'realtime', provides: ['realtime.broadcast', 'realtime.db-changes'],
                     requires: [{ connection: 'subscribes' }] }
custom:            { provides: [] }   // o usuário diz o que oferece; nada é suposto
```

As regras que hoje estão escritas à mão em `validate()` (pagamento sem banco, River sem worker, multi-tenant sem organização) viram dados do catálogo, verificados por uma função genérica.

Uma capacidade só **conta** quando a peça cumpre o que exige. O Kafka sem consumidor não atende "tarefas em segundo plano". Uma peça `custom` não oferece nada até que o usuário diga o que ela oferece.

### Connection (conexão)

```ts
type Connection = {
  id: string;
  from: string;               // piece id
  to: string;                 // piece id
  kind: 'calls' | 'reads' | 'writes' | 'reads-writes' | 'subscribes'
      | 'publishes' | 'consumes' | 'authenticates' | 'proxies' | 'deploys';
  via?: string;               // 'trpc', 'http', 'sql', 'websocket', 'rpc'…
  side?: 'client' | 'server'; // para apps que rodam nos dois lados (Next.js)
  status: 'existing' | 'proposed' | 'removing';
  label?: string;             // "viewer.events.append", "/api/places/*"
};
```

- Responde "quem usa qual banco". Uma segunda API sem conexão com dados passa a gerar um aviso.
- **`side`** separa o que o navegador do Next.js faz (assinar o Realtime, entrar com o Supabase Auth) do que o servidor faz (consultar o Postgres, chamar a Geoapify). No Turistar isso é central.
- Peças órfãs (`proposed` sem nenhuma conexão) geram aviso.

### Requirement (requisito)

```ts
type Requirement = {
  id: string;
  text: string;
  source: 'catalog' | 'free';
  catalogId?: string;          // "payments", "background"…
  priority: 'must' | 'should' | 'could';
  acceptance: string;          // critério verificável
  needs?: Capability[];        // catálogo preenche; requisito livre pode escolher
  pieces?: string[];           // ligação explícita (obrigatória para livre sem `needs`)
};
```

- **Prioridade.** Só `must` bloqueia o prompt. `should` sem solução vira aviso; `could` vira apenas informação.
- **Critério verificável.** É obrigatório para `must`. Ele entra no *Definition of Done* do prompt. Exemplo: "duas pessoas editando o mesmo roteiro veem a mudança da outra sem recarregar".
- **Requisito livre ligado ao mapa.** "Exportar PDFs pesados sem travar a tela" pode declarar `needs: ['jobs.background']` ou apontar `pieces: ['worker']`. Assim, remover o worker derruba o requisito.
- Um requisito é **atendido** quando existe uma peça `existing`, ou `proposed` com decisão `adopt`, que fornece a capacidade e cumpre os próprios `requires`.

### Decision (decisão)

```ts
type Decision = {
  id: string;
  subject: { pieces: string[] };   // uma ou mais peças decididas juntas
  question: string;                // "Trazer Redis para cache compartilhado?"
  reason: string;                  // obrigatório
  outcome: 'pending' | 'adopt' | 'defer' | 'reject';
  condition?: string;              // obrigatório quando outcome = 'defer'
  requirements?: string[];         // requisitos que motivaram a peça
  alternatives?: string[];         // ids de peças ou de tecnologias consideradas
  decidedBy?: string;
  decidedOn?: string;              // data informada pela pessoa (YYYY-MM-DD), nunca gerada
};
```

- **Toda peça `proposed` precisa de uma decisão.** Sem decisão, ou com `pending`, o prompt fica bloqueado.
- Peças `existing` não precisam de decisão. Pode-se registrar uma decisão histórica, como "por que Supabase Realtime e não um servidor de WebSocket próprio".
- **A comparação com e sem a peça não fica salva.** Ela é calculada sempre que a decisão é aberta (ver abaixo), então não fica desatualizada.

### Flow (fluxo explícito, opcional)

```ts
type Flow = { id: string; title: string;
  steps: { piece: string; side?: 'client' | 'server'; via?: string; checks?: string[] }[] };
```

Os seis fluxos atuais continuam sendo **derivados** das peças e conexões. Um fluxo explícito serve para documentar um caminho real de um sistema existente. O caso típico é a sincronização de roteiro do Turistar, que não se deduz só do catálogo.

## Regras que viram decisão

Todas derivadas do documento, com testes por regra:

| Regra | Nível | Achado que ela resolve |
|---|---|---|
| Peça `proposed` sem decisão, ou `pending` | bloqueia | gerar prompt com 9 pendências |
| Requisito `must` sem atendimento | bloqueia | idem |
| `requires` não cumprido (pagamento sem banco, fila sem consumidor) | bloqueia | Kafka sem consumidor |
| Peça proposta que não atende nenhum requisito e não é exigida por ninguém | aviso: "o que justifica?" | fila sem requisito; Resend no exemplo padrão |
| Peça proposta cujas capacidades já são fornecidas por outra peça | aviso: "X já resolve" | redundância Redis × CDN |
| Peça sem conexões | aviso | segunda API em Python |
| Peça cuja remoção não derruba nenhum requisito | info: "candidata a sair" | remover o Redis sem efeito |
| Nenhum requisito declarado | aviso | desmarcar tudo e manter 27 peças |

### Comparação com e sem a peça

Ao abrir a decisão de uma peça, o modelo é calculado duas vezes e mostra a diferença:

- **O que entra junto:** peças exigidas (Redis → cliente Redis; River → worker Go + Postgres), conexões e variáveis de ambiente.
- **O que passa a exigir manutenção:** serviços a operar, toolchains novas, segredos e workflows de CI.
- **Qual requisito cai** sem ela e qual passa a ser atendido com ela.
- **Quem já resolve:** outras peças que fornecem as mesmas capacidades.

## Plano e prompt

- `project.mode = 'new'`: o plano inclui toda peça `existing` ou adotada (comportamento de hoje).
- `project.mode = 'existing'`: as peças `existing` são **contexto**. Aparecem no prompt como "não altere", e o plano só cria PRs para peças adotadas, conexões novas e peças `removing`. Remover algo vira um PR com "retire as chamadas e só depois a dependência".
- Peças com decisão `defer` aparecem no prompt em *Deferred*, com a condição. As recusadas aparecem em *Rejected*, com o motivo, para o agente não reintroduzi-las.

## Compatibilidade

- O formato atual (`config.v3`) é convertido para o documento por uma função `fromLegacyConfig`. Ela cria uma peça `existing` para cada unidade, no modo `new`.
- Os testes da etapa 1 congelam o prompt atual. Depois da conversão, o prompt de um projeto novo precisa sair igual, com exceção das seções novas (decisões, contexto).
- O formulário de hoje continua sendo a porta de entrada: responder "banco = Postgres" cria a peça e a conexão.
- O documento é serializado com as listas ordenadas por `id` e sem datas geradas. O mesmo documento gera sempre o mesmo arquivo e o mesmo prompt.

## O exemplo do Turistar

[`examples/turistar.architecture.json`](examples/turistar.architecture.json) foi escrito a partir de `ARCHITECTURE.md`, `INFRASTRUCTURE.md`, `PRODUCT.md`, do README de eventos e do `package.json` do Turistar.

- **Peças e conexões:** 19 peças e 12 conexões. São o Next.js (`web`), o Supabase como plataforma (Postgres, Auth e Realtime), quatro serviços externos (Geoapify, CARTO, Wikidata, PostHog), a hospedagem na Vercel, o CI no GitHub Actions e as ferramentas de qualidade.
- **Tempo real no mapa:** `supabase-realtime` é uma peça. Ela tem duas conexões: o Postgres publica `plan_events` e o navegador assina o canal. Há também o fluxo explícito `itinerary-sync`, que segue o diagrama do `ARCHITECTURE.md`.
- **Supabase Storage:** não é peça. Está habilitado no `config.toml` local, mas nenhum código usa. O modelo mostra só o que está em uso.
- **Decisões:**
  - Uma **adiada**: armazenamento local persistente para edição offline. O motivo e a condição saem da seção *Limits* do README de eventos. O requisito "editar offline" (`could`) fica sem atendimento por causa dela, sem bloquear o prompt.
  - Uma histórica, adotada: Supabase Realtime em vez de um servidor de WebSocket próprio. Os documentos do Turistar não dizem por quê; o motivo é **inferido** e está marcado como "INFERRED, confirm".
- **Verificação com um script descartável:** as referências são válidas, nenhuma peça proposta está sem decisão e nenhum requisito `must` está sem atendimento. Tirando o `supabase-realtime`, cai exatamente o requisito "colaboração em tempo real".
- Os critérios de aceite e as prioridades são **sugestões minhas**, derivadas do `PRODUCT.md`. Revise antes de usarmos o arquivo como referência.

## Perguntas para você

1. **Capacidades.** Elas podem viver só no catálogo, com sobrescrita opcional por peça. Ou cada peça declara as suas sempre. Recomendo a primeira, para o documento ficar curto.
2. **Requisitos do catálogo.** Mantenho os 15 de hoje como atalhos, convertidos para o novo formato. Ok?
3. **Arquivo no repositório.** Proponho o nome `architecture.json` na raiz de cada projeto. Pode também ficar em `docs/`.
4. **Responsáveis.** `decidedBy` é texto livre, sem contas, como pede o escopo. Basta?
