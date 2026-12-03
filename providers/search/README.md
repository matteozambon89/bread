<p align="center">
  <a href="https://github.com/matteozambon89/bread">
    <img alt="bread" src="https://cdn.jsdelivr.net/gh/matteozambon89/bread/assets/brand/mark-light-512.png" height="64">
  </a>
</p>

# @breadai/provider-search

Search hosts as a `SearchRegistry` for `config.search`. Each factory is lazy: importing this
package does not call a host.

```bash
bun add @breadai/provider-search
```

```ts
import { defineConfig } from '@breadai/core'
import { providerSearch } from '@breadai/provider-search'
import { web } from '@breadai/web'

const search = providerSearch

export default defineConfig({
  entrypoints: ['researcher'],
  search,
  plugins: [web({ search })],
})
```

Pass that same object to `web({ search })`. `defineConfig` does not copy it. The catalog, the
model ids, the env vars, and the engines that are not keys are in
[the search section of the providers page](https://matteozambon89.github.io/bread/providers.html#search).
Tool opt-in is [the web page](https://matteozambon89.github.io/bread/web.html).
