# Providers

Core has no built-in model providers of its own — `model.provider` resolves against named
instances registered in `providers` (`BreadConfig.providers`, global) or an agent's own
`providers` (`AgentConfig.providers`, checked first, wins on a name collision).

## The built-in catalog

Install [`@breadai/provider-llm`](https://www.npmjs.com/package/@breadai/provider-llm) for the
21 common built-ins (`openai`, `anthropic`, `google`, `google-vertex`, `azure`,
`amazon-bedrock`, `mistral`, `groq`, `cohere`, `xai`, `deepseek`, `togetherai`, `fireworks`,
`deepinfra`, `cerebras`, `perplexity`, `baseten`, `ollama`, `openrouter`, `workers-ai`,
`openai-compatible`), each imported lazily so only the provider you actually use pulls in its
optional peer dependency. `@breadai/provider-catalog` re-exports `providerLlm` and
`providerEntries` from that package. `openai` reads `OPENAI_API_KEY` and optionally `OPENAI_BASE_URL`.
`openrouter` reads `OPENROUTER_API_KEY` (e.g. `openai/gpt-4o-mini`). `workers-ai` reads
`CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (e.g. `@cf/meta/llama-3.1-8b-instruct`).
`openai-compatible` reads `OPENAI_COMPATIBLE_BASE_URL` and optionally `OPENAI_COMPATIBLE_API_KEY`.

```ts
import { defineConfig } from '@breadai/core'
import { providerLlm } from '@breadai/provider-llm'

export default defineConfig({
  entrypoints: ['writer'],
  providers: providerLlm,
})
```

Point a model at a local or self-hosted OpenAI-compatible server with
`model: { provider: 'openai-compatible', model: '<id>' }` and `OPENAI_COMPATIBLE_BASE_URL`
(optional `OPENAI_COMPATIBLE_API_KEY` — local servers often need no key). For a second named host,
spread `createOpenAICompatible` into `providers` under whatever name you like.

## Bring your own

`providers` is a plain `ProviderRegistry` — a map of provider-key to a factory taking a model id
and returning a `LanguageModel`. Hand-write one to add a provider the catalog doesn't cover, or to
override a catalog entry:

```ts
import type { ProviderRegistry } from '@breadai/core'
import { openai } from '@ai-sdk/openai'

const providers: ProviderRegistry = {
  openai: (modelId) => openai(modelId),
}
```

## Running the examples against a local model

Every agent and task under [`examples/`](https://github.com/matteozambon89/bread/tree/HEAD/examples) takes the same two env overrides, so an
example can be driven end to end without a cloud API key:

```ts
model: {
  provider: process.env.BREAD_PROVIDER ?? 'anthropic',
  model: process.env.BREAD_MODEL ?? 'claude-opus-4-8',
},
```

With neither set, every example resolves `anthropic/claude-opus-4-8` as before. Point them at a
local [Ollama](https://ollama.com) instead:

```bash
BREAD_PROVIDER=ollama BREAD_MODEL=gemma4:e2b bread dev --idle-timeout 240
```

`gemma4:e2b` is the recommended local default — it's the smallest model verified on both axes the
examples need: schema-compliant structured output (`generateObject`, e.g.
`examples/knowledge-graph`'s task) *and* reliable tool calling on blunt instructions (HITL
approval, loop tools, `core_delegate`). Every example already spreads `providerLlm`, whose
`ollama` entry is lazy, so its optional peer (`ollama-ai-provider-v2`) is the only extra install —
already a dependency of each example.

Two caveats worth knowing before you read too much into a local run:

- **Schema-valid is not semantically right**, and small models fail semantically first — they'll
  happily put a plausible-looking wrong value in a well-typed field. For examples where the
  *output quality* is the demonstration (`examples/pipeline`'s `CustomFormat` line-splitting,
  `examples/knowledge-graph`'s entity extraction), use a larger local model such as
  `gemma4:latest`. `e2b` answers "is the wiring correct", which is what most verification needs.
- **Raise `--idle-timeout`.** Bun's 10-second default kills a slow local-model run mid-stream and
  surfaces it as `RUN_CANCELLED`. Bun rejects anything above **255**, so 240 is a practical
  ceiling — a local model that needs longer than that per step wants a smaller model, not a bigger
  timeout.

## Resolution and errors

Per-agent `providers` is checked first; the global `BreadConfig.providers` is the fallback. An
unresolvable `model.provider` throws `UNKNOWN_PROVIDER` naming whatever *is* registered, so a
missing catalog import fails loudly at run time rather than silently picking the wrong model.

See [agents.md](./agents.md#providers) for where `model`/`providers` sit in `AgentConfig`.
Decision hosts are a separate registry, `config.decisions` — see [decisions.md](./decisions.md).

## Embedding models

`providers` returns a `LanguageModel`. Embeddings are not that registry.
`BreadConfig.embeddings` is an `EmbeddingRegistry`: a provider name to a factory
that takes a model id and returns an AI SDK `EmbeddingModel`.

Install [`@breadai/provider-embeddings`](https://www.npmjs.com/package/@breadai/provider-embeddings)
for 16 lazily-imported peers. A key that also exists on `@breadai/provider-llm`
uses that same name. `voyage` and `alibaba` are embedding-only.
Language-model-only keys (`anthropic`, `groq`, `xai`, `deepseek`, `cerebras`,
`openrouter`, `workers-ai`) are not included.

```ts
import { defineConfig } from '@breadai/core'
import { providerEmbeddings } from '@breadai/provider-embeddings'

export default defineConfig({
  entrypoints: ['memory'],
  embeddings: providerEmbeddings,
})
```

| Key | Package | Auth |
| --- | --- | --- |
| `openai` | `@ai-sdk/openai` | `OPENAI_API_KEY`. Optional `OPENAI_BASE_URL`. |
| `azure` | `@ai-sdk/azure` | `AZURE_API_KEY`, `AZURE_RESOURCE_NAME` |
| `google` | `@ai-sdk/google` | `GOOGLE_GENERATIVE_AI_API_KEY` |
| `google-vertex` | `@ai-sdk/google-vertex` | `GOOGLE_VERTEX_PROJECT`, `GOOGLE_VERTEX_LOCATION`, `GOOGLE_APPLICATION_CREDENTIALS` |
| `amazon-bedrock` | `@ai-sdk/amazon-bedrock` | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` |
| `mistral` | `@ai-sdk/mistral` | `MISTRAL_API_KEY` |
| `cohere` | `@ai-sdk/cohere` | `COHERE_API_KEY` |
| `togetherai` | `@ai-sdk/togetherai` | `TOGETHER_AI_API_KEY` |
| `fireworks` | `@ai-sdk/fireworks` | `FIREWORKS_API_KEY` |
| `deepinfra` | `@ai-sdk/deepinfra` | `DEEPINFRA_API_KEY` |
| `perplexity` | `@ai-sdk/perplexity` | `PERPLEXITY_API_KEY` |
| `baseten` | `@ai-sdk/baseten` | `BASETEN_API_KEY`. Embeddings also require `BASETEN_MODEL_URL` (`/sync` or `/sync/v1`). |
| `ollama` | `ollama-ai-provider-v2` | None. Local server. Optional `OLLAMA_BASE_URL`. |
| `openai-compatible` | `@ai-sdk/openai-compatible` | `OPENAI_COMPATIBLE_BASE_URL`. Optional `OPENAI_COMPATIBLE_API_KEY`. |
| `voyage` | `@ai-sdk/voyage` | `VOYAGE_API_KEY` |
| `alibaba` | `@ai-sdk/alibaba` | `ALIBABA_API_KEY` |

`ollama` is the local embedding provider. `openai-compatible` is the escape hatch
for a server that speaks the embeddings API: the factory calls
`createOpenAICompatible(...).embeddingModel(modelId)`. Spread your own
`embeddingModel` factory under another key for a second host.

Registering `embeddings` does not turn on vector search by itself. Postgres
`embed` accepts either a function or a `{ provider, model }` ref. The ref is
resolved on document ingest, document search, memory write, and
memory search, not when the config is imported, from the
`config.embeddings` object bound to that store. A function is called as-is and
does not read the registry. SQLite and memory stay keyword-only and take no
`embed` option. See [store.md](./store.md#semantic-vector-search).

```ts
store: store({
  embed: { provider: 'ollama', model: 'nomic-embed-text' },
})
```

```ts
store: store({
  embed: async (text) => [text.length, 1],
})
```

[`examples/knowledge-graph`](https://github.com/matteozambon89/bread/tree/HEAD/examples/knowledge-graph)
passes the `ollama` / `nomic-embed-text` ref for documents and memories.
Nothing is pasted into a later run.
[`examples/custom-embed`](https://github.com/matteozambon89/bread/tree/HEAD/examples/custom-embed)
passes a function.
`ollama` reads optional `OLLAMA_BASE_URL` via `createOllama({ baseURL })`.
`baseten` embeddings call `createBaseten({ modelURL })` with `BASETEN_MODEL_URL`.

## Search

`config.search` is a `SearchRegistry`: a provider name to a factory that takes a model id and
returns a `SearchClient`. The client has one method, `search({ query, limit, signal? })`, and returns
`{ title, url, snippet }[]`. Core ships no hosts. An unset registry throws `SEARCH_NOT_CONFIGURED`.
An unknown name throws `UNKNOWN_SEARCH_PROVIDER`.

Install [`@breadai/provider-search`](https://www.npmjs.com/package/@breadai/provider-search) and
pass the same object to `config.search` and to [`web({ search })`](./web.md). Importing the
package calls nothing. Each factory reads its env vars inside `search()`.

The key is the host that returns a result list, not the name of a consumer search engine. The
model id is an allowlist and is never part of the origin. An unknown model throws. A query is one
JSON field or one query-string parameter, never a path segment. Page text and written answers are
dropped.

| Key | Models | Auth |
| --- | --- | --- |
| `brave` | `web` | `BRAVE_API_KEY` in `X-Subscription-Token`. Web results only. |
| `tavily` | `basic`, `fast`, `advanced`, `ultra-fast` | `TAVILY_API_KEY` as Bearer. The key is not a JSON field. |
| `exa` | `auto`, `fast`, `deep` | `EXA_API_KEY` as Bearer. No page-contents payload. |
| `parallel` | `turbo`, `fast`, `basic`, `advanced` | `PARALLEL_API_KEY` in `x-api-key`. The query is copied into `objective` and `search_queries`. |
| `you` | `web` | `YDC_API_KEY` in `X-API-Key`. |
| `linkup` | `web` | `LINKUP_API_KEY` as Bearer. |
| `perplexity` | `web` | `PERPLEXITY_API_KEY` as Bearer on `POST /search`. This is the result API, not the Sonar chat model. |
| `kagi` | `web` | `KAGI_API_KEY` as `Authorization: Bot`. |
| `bocha` | `web` | `BOCHA_API_KEY` as Bearer. |
| `jina` | `web` | `JINA_API_KEY` as Bearer on `POST` search. Not the reader host. |
| `firecrawl` | `web` | `FIRECRAWL_API_KEY` as Bearer. Search only, not scrape. |
| `serper` | `web` | `SERPER_API_KEY` in `X-API-KEY`. Organic results only. |
| `dataforseo` | `live` | `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` as Basic. Not the on-page API. |
| `oxylabs` | `web` | `OXYLABS_USERNAME` and `OXYLABS_PASSWORD` as Basic. Not the universal scraper. |
| `brightdata` | `web` | `BRIGHTDATA_API_KEY` as Bearer, plus `BRIGHTDATA_ZONE` (letters, digits, `.`, `_`, `-`). The search URL is fixed by the adapter. |
| `microsoft` | `web` | `MICROSOFT_API_KEY` in `x-apikey`. Web IQ on `api.microsoft.ai`. Passage text only. |
| `yandex` | `ru`, `tr`, `international` | `YANDEX_API_KEY` as `Api-Key`, plus `YANDEX_FOLDER_ID`. |
| `baidu` | `standard`, `turbo` | `BAIDU_API_KEY` as Bearer. Web references only. |
| `searxng` | `web` | `SEARXNG_BASE_URL`. Optional `SEARXNG_API_KEY` as Bearer. |
| `search-compatible` | `web` | `SEARCH_COMPATIBLE_BASE_URL`. Optional `SEARCH_COMPATIBLE_API_KEY` as Bearer. |

`searxng` and `search-compatible` check the operator URL on every call. The URL rejects a
username, a query, and a hash. `localhost`, `127.0.0.1`, and `::1` may be `http` or `https`.
Any other host is public https. Private addresses, link-local, and the cloud metadata address
are refused, and the key is not sent.

`search-compatible` is the escape for a host this catalog does not name. The wire is
`POST { "query", "limit" }` and `{ "results": [{ "title", "url", "snippet" }] }`. An app can
also assign its own factory on `config.search` or on the agent. That factory may close over a
secret. It must not put the secret on the client, the tool result, or an error. Catalog keys
are process-global. A principal, a run body, or a tool argument cannot supply a key, a base
URL, or a factory.

These are not keys. DuckDuckGo's Instant Answer API is not a result list, and DuckDuckGo does
not syndicate one. Google has no self-serve public-web results API. Custom Search JSON API is
closed to new customers and ends 1 Jan 2027. `serper` returns Google's result page.
`dataforseo`, `oxylabs`, and `brightdata` can too. Bing Search API v7 retired on 11 Aug 2025.
The Bing-index result list is the `microsoft` key. Yahoo BOSS shut down on 31 Mar 2016. Qwant,
Ecosia, and Startpage have no header-auth results API. Mojeek, SerpAPI, SearchAPI, Zenserp,
ScaleSERP, ScrapingDog, and CrawlerData document the credential as a query parameter. An
operator can front one of those with `search-compatible`. OpenAI web search, Anthropic web
search, and Google Search grounding are model tools, documented under
[provider web search](#provider-web-search). They are not keys in this registry.

## Provider web search

`@breadai/provider-llm` does not enable vendor web search by being imported.
`providerLlm` only builds language models. The vendor tools are a separate export,
`providerWebSearch`, and they run only when an agent sets `model.webSearch: true`.

```ts
import { providerLlm, providerWebSearch } from '@breadai/provider-llm'

export default defineConfig({
  providers: providerLlm,
  providerTools: providerWebSearch,
})
```

```ts
model: {
  provider: 'anthropic',
  model: 'claude-opus-4-8',
  webSearch: true,
}
```

`true` is the only value that turns the tool on. Omitted, `false`, and any other value do not.
`providerOptions.webSearch` does not turn it on. `permissions.allow`, `permissions.ask`, and
`permissions.deny` do not see these tools, so an allowlist is not a closed set while the flag
is on. The flag is the only gate. The model chooses the query from the conversation and sends
it to that provider's search service on the same account as the language-model call. Bread
does not redact that query and does not fetch the source URLs.

The built-ins are `openai`, `anthropic`, and `google`. Each returns one tool from the same
default instance `providerLlm` uses. OpenAI attaches `webSearch`. Anthropic calls
`webSearch_20260318` when that function exists, otherwise the greatest `webSearch_YYYYMMDD`
key, with `maxUses: 5`. Google attaches `googleSearch` for web results only. The model id
does not select a different tool. An unknown provider throws `WEB_SEARCH_NOT_SUPPORTED` and
lists the registered keys.

`generateObject` and tasks ignore the flag. When `model.webSearch` is true and the agent's
`providers` map has that provider name, bread throws `WEB_SEARCH_NOT_SUPPORTED` and does not
call the tool factory.

A returned tool that has `execute` is rejected before the model call. A collision is only an
exact assembled key `web_search` or `google_search`. An agent tool named `web_search` is
`tool_web_search` and does not throw. Source
crumbs carry `url` and an optional plain-text `title`. Only `http` and `https` URLs without
a username or password are kept. A URL longer than 2000 characters is dropped, not
truncated. Titles are capped at 300 characters. At most eight sources are emitted for one
`streamText` call. Google's `renderedContent` HTML is not stored and is not a crumb. Hidden
and mediate supervisors do not forward source crumbs.
