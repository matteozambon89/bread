# Web

`@breadai/web` gives an agent two tools. `plugin_web_fetch` reads one public https page.
`plugin_web_search` asks a [search provider](./providers.md#search) and returns titles, URLs, and
snippets. Search does not download pages. Fetch does not store a document. `core_doc_load` remains
the path that ingests a URL into the document store.

Both tools set `ask: true`. An exact `permissions.allow` of `plugin:web/fetch` or
`plugin:web/search` skips ask only when `permissions.ask` does not also match. A glob allow
does not. `permissions.deny` still removes the tool.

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

`defineConfig` does not copy `search` into the plugin. Pass the same registry to both.
`config.search` is the process registry. An optional `search` on the agent is checked first, the
same ordered walk as language-model providers. A name missing on the agent registry still resolves
on the global one.

## Opt-in

`{}` attaches nothing. `fetch: true` does not enable search.

```ts
plugins: {
  web: {
    fetch: true,
    search: { provider: 'brave', model: 'web' },
  },
},
permissions: {
  allow: ['plugin:web/fetch', 'plugin:web/search'],
},
```

The search ref is `{ provider, model }`. The model cannot pass `provider`, `model`, a URL, or
extra vendor fields. The search tool schema is `query` (at most 2000 characters) and an optional
integer `limit` from 1 to 10. A search ref with no registry throws `SEARCH_NOT_CONFIGURED`. An
unknown key throws `UNKNOWN_SEARCH_PROVIDER` and lists the registered keys. The provider string
must be an own property of the registry.

Leaf names are `plugin_web_fetch` and `plugin_web_search`.

## Fetch

`web_fetch` calls `fetchPublicHttps` from `@breadai/core`. That client is https only, rejects a
username or password, pins DNS to a public address, and follows at most five redirects, checking
every hop again. `loadDocumentSource` stays the only file entry and is not this plugin's API.

The plugin consumer adds:

- `GET`, with TLS verification on. `Host` and SNI come from the parsed URL.
- No caller headers, no cookie jar, and no `Set-Cookie` replay. The tool declares no credentials.
- One deadline for the whole redirect chain. The default is 10 seconds and the ceiling is 30.
  The run's `ctx.signal` aborts the same socket.
- A raw-byte cap on the final body. The default is 256 KiB and the ceiling is 1 MiB. A
  non-positive operator value is an error. Redirect bodies are not the page. A redirect body
  over 64 KiB fails the fetch and is not followed. The final document body of `core_doc_load`
  stays uncapped.
- `Content-Encoding` other than `identity` is rejected. The body is not decompressed.
- The content type must be `text/html`, `text/plain`, or `application/xhtml+xml`, with a missing
  charset or `utf-8`. A missing, repeated, or other type is an error. A non-2xx body is not returned.
- At most four fetches in flight for one run. A finished call releases its slot.
- HTML becomes text with word wrap off. `script` and `style` are skipped, including an unclosed
  `script`. The text is sliced to `maxChars`. That conversion is not a trust boundary. The result
  is ordinary untrusted tool output.
- The argument `url` is 1 to 2048 characters. The result is `{ url, text }`. `url` is the final
  URL after redirects. `maxChars` defaults to 20000, and 20000 is the ceiling.

`urlAllowlist` is an optional list of exact hostnames, checked again on each redirect. It does
not override the public-address check. Block errors omit the URL, the host, the address, and the
body.

Plugin options `timeoutMs`, `maxBytes`, and `maxChars` override the defaults and stay under the
ceilings.

## Search results

A hit is `{ title, url, snippet }`. Title is at most 300 characters, the URL at most 2000, and
the snippet at most 500. Page-body and answer fields are dropped, not copied into the snippet.
A hit is dropped when its title, URL, or snippet contains the header secret. For `dataforseo`
and `oxylabs` that secret is the Basic token plus the raw login and password. A hit URL that is
not `http` or `https`, or that has a username or password, is dropped. The result list is at
most the requested limit.

The catalog reads `process.env` inside `search()`. The tool declares no credentials and does not
call `ctx.credentials`. A missing variable throws `PROVIDER_NOT_CONFIGURED` and names the
variables, never the values. The key is a header and is not put on the URL. `searxng` and
`search-compatible` use the operator base URL. The other hosts use a fixed origin. A header
value that contains CR, LF, or NUL is rejected before the request is built. A redirect is an
error and is not followed. `plugin_web_search` passes the run's `ctx.signal` into the search
client, and the pinned request aborts when that signal aborts.

An adapter whose vendor documents a query cap below 2000 characters rejects a longer query with
the provider name and that limit. It does not truncate. `baidu` standard rejects a weighted
length over 72, counting a code point above 255 as two. `turbo` rejects over 2000 characters.
Neither truncates.

See [providers.md](./providers.md#search) for the twenty keys and the engines that are not keys.
OpenAI, Anthropic, and Google also offer web search as a model tool. That is a different
grant, `model.webSearch`, documented in [providers.md](./providers.md#provider-web-search).
It does not call `plugin_web_fetch` or `plugin_web_search`.
