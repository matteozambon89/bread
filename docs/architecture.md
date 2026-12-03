# Architecture

bread turns a directory of agent folders into a running, observable HTTP service. This page maps
the moving parts.

## Packages

| Package | Responsibility |
|---------|----------------|
| `@breadai/core` | SDK: `defineAgent`/`defineTool`/…, the runner, sessions, memories, documents, checkpoints, plugins, types |
| `@breadai/server` | File-system loader + Hono server (importable library) |
| `@breadai/cli` | The `bread` binary |
| `@breadai/runtime-bun`, `@breadai/runtime-node` | Listen adapters (`Bun.serve` / `@hono/node-server`, or mTLS when `config.server.tls` is set); CLI selects via `--runtime` / `config.server.runtime` |
| `@breadai/store-postgres`, `@breadai/store-sqlite`, `@breadai/store-memory` | `BreadStore` backends — see [store.md](./store.md) |
| `@breadai/graph-neo4j` | `Graph.run` for named catalog queries. Not a `BreadStore` — see [graph.md](./graph.md) |
| `@breadai/provider-llm` | The 21 language-model providers as a `ProviderRegistry`. `@breadai/provider-catalog` re-exports it — see [providers.md](./providers.md) |
| `@breadai/provider-embeddings` | 16 embedding providers as an `EmbeddingRegistry` for `config.embeddings` — see [providers.md](./providers.md#embedding-models) and [store.md](./store.md#semantic-vector-search) |
| `@breadai/provider-decisions` | System One hosts as a `DecisionRegistry` for `config.decisions` — see [decisions.md](./decisions.md) |
| `@breadai/provider-search` | Search hosts as a `SearchRegistry` for `config.search` — see [providers.md](./providers.md#search) |
| `@breadai/memory`, `@breadai/otel`, `@breadai/web`, `@breadai/protocol-ag-ui`, `@breadai/protocol-a2a-server`, `@breadai/a2ui`, `@breadai/protocol-mcp-client`, `@breadai/protocol-mcp-server` | Plugins |
| `@breadai/auth-api-key`, `@breadai/auth-jwt`, `@breadai/auth-oauth2`, `@breadai/auth-trusted` | Standalone `BreadAuthStrategy`/`BreadSigner` factories — not plugins themselves; wrap with `@breadai/server`'s `authPlugin()` to attach — see [auth.md](./auth.md) |
| `@breadai/transport-http-chunked`, `@breadai/transport-http-sse` | HTTP ingress `BreadTransport`s — `mount()` the four streaming routes + `remoteAgent()` for `config.remoteAgents` (`transports/http-chunked`, `transports/http-sse`) — see [transports.md](./transports.md) |
| `@breadai/transport-redis` | Redis Streams `BreadTransport` — cross-replica crumb fan-out, no `mount` (`transports/redis`) |
| `@breadai/transport-stdout` | Terminal-rendering `BreadTransport` (`sink`) for `bread chat`/`bread invoke` (`transports/stdout`) |

## Package families

Beyond `packages/*` (core/server/cli), everything installable lives in one of six workspace
folders, each with its own `@breadai/*` npm prefix:

| Folder | npm packages | Covers |
|--------|--------------|--------|
| `stores/` | `@breadai/store-postgres`, `@breadai/store-sqlite`, `@breadai/store-memory` | `BreadStore` backends — see [store.md](./store.md) |
| `providers/` | `@breadai/provider-llm`, `@breadai/provider-catalog`, `@breadai/provider-embeddings`, `@breadai/provider-decisions`, `@breadai/provider-search` | Language-model registries, the embedding `EmbeddingRegistry`, the System One `DecisionRegistry`, and the search `SearchRegistry`. `provider-catalog` re-exports `provider-llm` — see [providers.md](./providers.md) and [decisions.md](./decisions.md) |
| `protocols/` | `@breadai/protocol-ag-ui`, `@breadai/protocol-a2a-server`, `@breadai/protocol-mcp-client`, `@breadai/protocol-mcp-server` | Wire-protocol adapters (`BreadPlugin`s) |
| `extensions/` | `@breadai/memory`, `@breadai/otel`, `@breadai/web`, `@breadai/a2ui` (attach as `BreadPlugin`s); `@breadai/auth-api-key`, `@breadai/auth-jwt`, `@breadai/auth-oauth2`, `@breadai/auth-trusted` (standalone auth factories, see [auth.md](./auth.md)) | Memory, web fetch and search, observability, UI generation, auth strategies/signers |
| `transports/` | `@breadai/transport-http-chunked`, `@breadai/transport-http-sse`, `@breadai/transport-redis`, `@breadai/transport-stdout` | `BreadTransport` implementations — see [transports.md](./transports.md) |
| `graphs/` | `@breadai/graph-neo4j` | `Graph` driver. Not a `BreadStore` — see [graph.md](./graph.md) |

Protocols and most extensions plug in through the same `BreadPlugin` mechanism (see
[plugins.md](./plugins.md)) — the folder split is a naming/discovery convention, not a second
plugin system. The four `@breadai/auth-*` extensions are the one exception: they're standalone
`BreadAuthStrategy`/`BreadSigner` factories, not `BreadPlugin`s — see [auth.md](./auth.md).
`graphs/` is a config seam (`Graph`), not a `BreadPlugin` and not a `BreadStore`.

## From folder to running service

```mermaid
flowchart LR
  A[agents/*/agent.ts] --> L[loadAgents]
  P[bread.config.ts] --> L
  L --> R[AgentRegistry\nMap id→AgentDefinition]
  R --> C[createBread config, agents, tasks]
  C --> S[Hono server]
  S --> M["config.transport.mount(app, bread)"]
  M -->|POST /agents/:id/run| RUN[runAgent]
  RUN --> CP{{choke point\nseq + log + fan-out}}
  CP -->|crumb frames\nNDJSON or SSE| Client
  CP --> Plugins[bread.on 'crumb']
  CP --> LOG[(crumb log\nBreadStore)]
  CP --> BUS[(BreadTransport\nother replicas)]
```

The loader reads each `agents/<id>/` folder, attaches `prompt.md`, `tools/`, and `skills/`
metadata onto the agent's config as private fields (`_systemPrompt`, `_tools`, `_humanTools`,
`_skills`, `_agentDir`), and builds an **`AgentRegistry`** (`Map<string, AgentDefinition>`).
`createBread(config, agents, tasks)` returns a `BreadInstance`; the server wraps it.

## One crumb stream: the choke point

Every public stream (`run`, `resume`, `runPipeline`, sync mode) passes through one per-run
**choke point** inside the instance. As each crumb is yielded it gets its per-run monotonic
`seq`, is appended to the durable **crumb log** (`text:delta`s aggregated into windows), reaches
local `bread.on('crumb'/'human:required')` listeners, and is published to the **transport**
(`config.transport` — the embedded Stream by default, `@breadai/transport-redis` for multi-replica
deployments). Nothing below the choke point emits anywhere, so the plugin view, the transport
view, the log, and the NDJSON stream are the same well-defined stream. The store is truth
(replay/`Last-Event-ID` catch-up); the transport is liveness. See [transports.md](./transports.md).

## Crumbs

A run is a stream of typed **crumbs** (the project lexicon — Crumb, Plugin — is defined
in the [glossary](./glossary.md)):

`agent:run:start` · `text:delta` · `source` · `reasoning:delta` · `file:generated` · `tool:call` ·
`tool:input:start` · `tool:input:delta` · `tool:input:end` · `tool:result` · `tool:result:partial` ·
`tool:error` · `human:required` · `human:resumed` · `subagent:run:start` · `subagent:run:end` ·
`pipeline:step:start` · `pipeline:step:end` · `loop:start` · `loop:iteration:start` ·
`loop:iteration:end` · `loop:end` · `task:start` · `task:end` · `agent:run:end` · `agent:error`.

A `source` crumb carries `url` and an optional `title`.

A run that calls a human tool ends its stream at `human:required`; [`resume`](./hitl.md) replays it
from the store and returns the continuation starting with `human:resumed`.

## The public instance surface

Ingresses (the HTTP server, `@breadai/protocol-mcp-server`, or your own) consume only the public
`BreadInstance` API: `run` / `resume` / `runPipeline` / `runTask`, the `bus` and `store`
getters, and the `agents` / `tasks` / `pluginTools` / `credentials` registries. The internal
`RunnerContext` is exactly that — internal (`@internal` export for the CLI loader and tests
only). See the "bring your own ingress" guide in [transports.md](./transports.md).

## Plugin lifecycle

```mermaid
sequenceDiagram
  participant App
  participant Bread
  participant Plugin
  App->>Bread: start()
  Bread->>Plugin: merge providers/agents
  Bread->>Plugin: init(bread)
  Note over Bread,Plugin: crumbs flow via bread.on('crumb')
  App->>Bread: stop()
  Bread->>Plugin: close()
```

See [plugins.md](./plugins.md) for the `BreadPlugin` interface.

## Storage

All state — sessions, HITL checkpoints, memories, documents, and task-run audit records —
persists through a single **`BreadStore`** interface, set as `config.store`. PostgreSQL is the recommended backend
(`@breadai/store-postgres`'s `store()` reads `DATABASE_URL` itself); SQLite (`@breadai/store-sqlite`, `bun:sqlite`) and
in-memory implementations ship as alternatives, and any custom backend can be passed as `store`. Neither core nor
the CLI bundles a driver, and nothing is wired implicitly — an unset `store` throws
`STORE_NOT_CONFIGURED`. See [store.md](./store.md).
