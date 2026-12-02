import { defineConfig } from '@breadai/core'
import { providerLlm } from '@breadai/provider-llm'
import { providerSearch } from '@breadai/provider-search'
import { store } from '@breadai/store-sqlite'
import { transport } from '@breadai/transport-http-chunked'
import { web } from '@breadai/web'

const search = providerSearch

export default defineConfig({
  entrypoints: ['editor', 'researcher', 'fact-checker', 'writer'],
  store: store({ path: './bread.db' }),
  transport: transport(),
  providers: providerLlm,
  search,
  plugins: [web({ search })],
})
