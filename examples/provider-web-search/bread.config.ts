import { defineConfig } from '@breadai/core'
import { providerLlm, providerWebSearch } from '@breadai/provider-llm'
import { store } from '@breadai/store-sqlite'
import { transport } from '@breadai/transport-http-chunked'

export default defineConfig({
  entrypoints: ['scout'],
  store: store({ path: './bread.db' }),
  transport: transport(),
  providers: providerLlm,
  providerTools: providerWebSearch,
})
