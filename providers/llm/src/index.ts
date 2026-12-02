import type { LanguageModel } from 'ai'
import { BreadError, type ProviderRegistry, type ProviderToolRegistry } from '@breadai/core'

interface CatalogEntry {
  pkg: string
  export: string
  // Env vars this provider's zero-config factory reads for auth (best-effort
  // hint for `bread provider add/list` — the @ai-sdk/* package itself is the
  // actual source of truth and throws its own error if one is missing).
  envVars: string[]
  // No default instance — construct via createXxx(fromEnv()).
  create?: {
    fromEnv: () => Record<string, string>
  }
}

const WORKERS_AI_ENV = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'] as const
const OPENAI_COMPATIBLE_ENV = ['OPENAI_COMPATIBLE_BASE_URL'] as const

// Every official @ai-sdk/* provider that exposes a default `provider(modelId)`
// instance, plus catalog entries that construct one from env (see `create`).
// Each is an optional peer dep, imported lazily so installing this catalog
// doesn't pull in every SDK.
const ENTRIES: Record<string, CatalogEntry> = {
  openai: { pkg: '@ai-sdk/openai', export: 'openai', envVars: ['OPENAI_API_KEY'] },
  anthropic: { pkg: '@ai-sdk/anthropic', export: 'anthropic', envVars: ['ANTHROPIC_API_KEY'] },
  google: { pkg: '@ai-sdk/google', export: 'google', envVars: ['GOOGLE_GENERATIVE_AI_API_KEY'] },
  'google-vertex': {
    pkg: '@ai-sdk/google-vertex',
    export: 'vertex',
    envVars: ['GOOGLE_VERTEX_PROJECT', 'GOOGLE_VERTEX_LOCATION', 'GOOGLE_APPLICATION_CREDENTIALS'],
  },
  azure: { pkg: '@ai-sdk/azure', export: 'azure', envVars: ['AZURE_API_KEY', 'AZURE_RESOURCE_NAME'] },
  'amazon-bedrock': {
    pkg: '@ai-sdk/amazon-bedrock',
    export: 'bedrock',
    envVars: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION'],
  },
  mistral: { pkg: '@ai-sdk/mistral', export: 'mistral', envVars: ['MISTRAL_API_KEY'] },
  groq: { pkg: '@ai-sdk/groq', export: 'groq', envVars: ['GROQ_API_KEY'] },
  cohere: { pkg: '@ai-sdk/cohere', export: 'cohere', envVars: ['COHERE_API_KEY'] },
  xai: { pkg: '@ai-sdk/xai', export: 'xai', envVars: ['XAI_API_KEY'] },
  deepseek: { pkg: '@ai-sdk/deepseek', export: 'deepseek', envVars: ['DEEPSEEK_API_KEY'] },
  togetherai: { pkg: '@ai-sdk/togetherai', export: 'togetherai', envVars: ['TOGETHER_AI_API_KEY'] },
  fireworks: { pkg: '@ai-sdk/fireworks', export: 'fireworks', envVars: ['FIREWORKS_API_KEY'] },
  deepinfra: { pkg: '@ai-sdk/deepinfra', export: 'deepinfra', envVars: ['DEEPINFRA_API_KEY'] },
  cerebras: { pkg: '@ai-sdk/cerebras', export: 'cerebras', envVars: ['CEREBRAS_API_KEY'] },
  perplexity: { pkg: '@ai-sdk/perplexity', export: 'perplexity', envVars: ['PERPLEXITY_API_KEY'] },
  baseten: { pkg: '@ai-sdk/baseten', export: 'baseten', envVars: ['BASETEN_API_KEY'] },
  // Zero-config against a local server — OLLAMA_BASE_URL is optional, not required.
  ollama: { pkg: 'ollama-ai-provider-v2', export: 'ollama', envVars: [] },
  openrouter: {
    pkg: '@openrouter/ai-sdk-provider',
    export: 'openrouter',
    envVars: ['OPENROUTER_API_KEY'],
  },
  'workers-ai': {
    pkg: 'workers-ai-provider',
    export: 'createWorkersAI',
    envVars: [...WORKERS_AI_ENV],
    create: {
      fromEnv: () => {
        const unset = WORKERS_AI_ENV.filter((name) => !process.env[name])
        if (unset.length > 0) {
          throw new BreadError(
            `Provider "workers-ai" is not configured. Missing env vars: ${unset.join(', ')}`,
            'PROVIDER_NOT_CONFIGURED',
            { provider: 'workers-ai', unset },
          )
        }
        return {
          accountId: process.env.CLOUDFLARE_ACCOUNT_ID!,
          apiKey: process.env.CLOUDFLARE_API_TOKEN!,
        }
      },
    },
  },
  'openai-compatible': {
    pkg: '@ai-sdk/openai-compatible',
    export: 'createOpenAICompatible',
    envVars: [...OPENAI_COMPATIBLE_ENV],
    create: {
      fromEnv: () => {
        const unset = OPENAI_COMPATIBLE_ENV.filter((name) => !process.env[name])
        if (unset.length > 0) {
          throw new BreadError(
            `Provider "openai-compatible" is not configured. Missing env vars: ${unset.join(', ')}`,
            'PROVIDER_NOT_CONFIGURED',
            { provider: 'openai-compatible', unset },
          )
        }
        const settings: Record<string, string> = {
          name: 'openai-compatible',
          baseURL: process.env.OPENAI_COMPATIBLE_BASE_URL!,
        }
        const apiKey = process.env.OPENAI_COMPATIBLE_API_KEY
        if (apiKey) settings.apiKey = apiKey
        return settings
      },
    },
  },
}

function missingProvider(provider: string, pkg: string): never {
  throw new BreadError(`Provider ${pkg} is not installed. Run: bun add ${pkg}`, 'MISSING_PROVIDER', {
    provider,
  })
}

async function loadExport(provider: string, entry: CatalogEntry): Promise<(...args: unknown[]) => unknown> {
  const m = await import(entry.pkg).catch(() => missingProvider(provider, entry.pkg))
  const factory = (m as Record<string, unknown>)[entry.export]
  if (typeof factory !== 'function') {
    throw new BreadError(
      `Provider package ${entry.pkg} has no "${entry.export}" export`,
      'PROVIDER_EXPORT_MISSING',
      { provider },
    )
  }
  return factory as (...args: unknown[]) => unknown
}

const createdProviders = new Map<string, (modelId: string) => LanguageModel>()

async function resolveEntry(provider: string, entry: CatalogEntry, modelId: string): Promise<LanguageModel> {
  if (entry.create) {
    const cached = createdProviders.get(provider)
    if (cached) return cached(modelId)

    const factory = await loadExport(provider, entry)
    const settings = entry.create.fromEnv()
    const instance = factory(settings) as (id: string) => LanguageModel
    createdProviders.set(provider, instance)
    return instance(modelId)
  }

  const factory = await loadExport(provider, entry)
  return (factory as (id: string) => LanguageModel)(modelId)
}

// The 21 catalog providers, ready to use as `config.providers` (or spread into
// a larger registry alongside custom entries):
//
//   import { providerLlm } from '@breadai/provider-llm'
//   export default defineConfig({ providers: providerLlm })
//
// Each factory lazy-imports its optional peer on first use, so spreading this
// object never throws — env is checked on the first resolveModel only.
//
// openai-compatible constructs via createOpenAICompatible(fromEnv()) —
// OPENAI_COMPATIBLE_BASE_URL is required; OPENAI_COMPATIBLE_API_KEY is optional.
export const providerLlm: ProviderRegistry = Object.fromEntries(
  Object.entries(ENTRIES).map(([provider, entry]) => [
    provider,
    (modelId: string) => resolveEntry(provider, entry, modelId),
  ]),
)

// Read-only view of the same catalog data (pkg name + auth env var hints),
// for tooling like `bread provider list`/`add` — kept as one source of truth
// instead of a second hardcoded provider->package map.
export type { CatalogEntry }
export const providerEntries: Readonly<Record<string, CatalogEntry>> = ENTRIES

interface ToolBag {
  tools: Record<string, (options?: Record<string, unknown>) => unknown>
}

async function oneWebSearchTool(
  provider: string,
  entry: CatalogEntry,
  name: string,
  call: (tools: ToolBag['tools']) => unknown,
): Promise<Record<string, unknown>> {
  const factory = await loadExport(provider, entry)
  const tools = (factory as unknown as ToolBag).tools
  if (!tools) {
    throw new BreadError(`Provider package ${entry.pkg} has no web search tool`, 'PROVIDER_EXPORT_MISSING', { provider })
  }
  return { [name]: call(tools) }
}

const DATED_WEB_SEARCH = /^webSearch_\d{8}$/

function anthropicWebSearch(tools: ToolBag['tools']): unknown {
  const pinned = tools.webSearch_20260318
  if (typeof pinned === 'function') return pinned
  let greatest: string | undefined
  for (const key of Object.keys(tools)) {
    if (!DATED_WEB_SEARCH.test(key) || typeof tools[key] !== 'function') continue
    if (greatest === undefined || key > greatest) greatest = key
  }
  return greatest === undefined ? undefined : tools[greatest]
}

// Vendor web search. Importing this does not enable it. An agent sets model.webSearch: true.
// Each tool comes from the same default export providerLlm calls.
export const providerWebSearch: ProviderToolRegistry = {
  openai: async () =>
    oneWebSearchTool('openai', ENTRIES.openai!, 'web_search', (tools) => {
      const webSearch = tools.webSearch
      if (typeof webSearch !== 'function') {
        throw new BreadError('Provider package @ai-sdk/openai has no webSearch tool', 'PROVIDER_EXPORT_MISSING', { provider: 'openai' })
      }
      return webSearch()
    }),
  anthropic: async () =>
    oneWebSearchTool('anthropic', ENTRIES.anthropic!, 'web_search', (tools) => {
      const webSearch = anthropicWebSearch(tools)
      if (typeof webSearch !== 'function') {
        throw new BreadError('Provider package @ai-sdk/anthropic has no web search tool', 'PROVIDER_EXPORT_MISSING', { provider: 'anthropic' })
      }
      return webSearch({ maxUses: 5 })
    }),
  google: async () =>
    oneWebSearchTool('google', ENTRIES.google!, 'google_search', (tools) => {
      const googleSearch = tools.googleSearch
      if (typeof googleSearch !== 'function') {
        throw new BreadError('Provider package @ai-sdk/google has no googleSearch tool', 'PROVIDER_EXPORT_MISSING', { provider: 'google' })
      }
      return googleSearch({})
    }),
}
