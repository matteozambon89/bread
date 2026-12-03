<p align="center">
  <a href="https://github.com/matteozambon89/bread">
    <img alt="bread" src="https://cdn.jsdelivr.net/gh/matteozambon89/bread/assets/brand/mark-light-512.png" height="64">
  </a>
</p>

# @breadai/web

Opt-in web fetch and web search. `plugin_web_fetch` reads one public https page.
`plugin_web_search` returns titles, URLs, and snippets. Both set `ask: true`. An exact
`permissions.allow` skips ask only when `permissions.ask` does not also match. A glob
allow does not.

```bash
bun add @breadai/web @breadai/provider-search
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

An agent opts in with `plugins: { web: { fetch: true, search: { provider, model } } }`. `{}`
attaches nothing. The contract is [the web page](https://matteozambon89.github.io/bread/web.html).
Search hosts are [the search section of the providers page](https://matteozambon89.github.io/bread/providers.html#search).
