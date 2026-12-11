# mcp-docs-search-server

A remote MCP server that lets an AI client (Claude, Cursor, MCP Inspector) search and read a folder of your Markdown docs. The tools are read-only and their results cite file and line range. It runs over Streamable HTTP with OAuth 2.0, so it can sit behind real auth instead of running only as a local stdio process.

> **Built on [modelcontextprotocol/example-remote-server](https://github.com/modelcontextprotocol/example-remote-server)** (MIT, © 2025 Anthropic, PBC). The transport, OAuth (internal and external auth server modes), Redis or in-memory session handling, and the feature-reference tools, prompts and resources are all upstream work. My additions are the documentation tools below; see [ATTRIBUTION.md](ATTRIBUTION.md) and [CHANGELOG.md](CHANGELOG.md). The original README is kept as [UPSTREAM_README.md](UPSTREAM_README.md) and still describes auth, sessions and deployment.

## Tools I added

| Tool | Input | What it returns |
|---|---|---|
| `search_docs` | `query`, `limit` (1–20, default 5) | Ranked sections with a snippet and a citation like `guides/tokens.md#L1-L3`. Also returned as `structuredContent.results` |
| `read_doc` | `path`, optional `startLine` / `endLine` | Line-numbered text, at most 400 lines per call, with a hint for the next page. A path taken straight from a citation works |
| `list_docs` | none | Indexed files with titles, line counts and section counts |

The files are also exposed as resources (`docs://<relative path>`, plus a resource template). All three tools are annotated `readOnlyHint: true` and `openWorldHint: false`.

How it works (`src/modules/docs/`):
- `corpus.ts` walks `DOCS_DIR` (default `./docs`) for `.md`, `.mdx`, `.markdown` and `.txt` files. It skips hidden folders and files over 1 MB, and splits each file into sections at headings. Fenced code is ignored, so `# comment` lines in bash blocks don't count as headings. Sections longer than 60 lines are split, and each section keeps its line range.
- `search.ts` is BM25 over the sections, with headings and path words weighted higher, plus a snippet centred on the first matching term.
- `tools.ts` defines the tool schemas (zod → JSON Schema), validates arguments, returns errors as `isError` results rather than exceptions, and blocks path traversal.
- `mcp.ts` (upstream) has a small hook: `createMcpServer({ docs })` adds these tools and resources next to the existing ones.

## Run

```bash
npm install
DOCS_DIR=/path/to/your/docs npm run dev:internal   # MCP endpoint at http://localhost:3232/mcp
npx @modelcontextprotocol/inspector                # then connect to the URL above
```

Without `DOCS_DIR`, it indexes this repo's own `docs/` folder (upstream's OAuth and session notes), which is handy for a quick try.

## Checks

```bash
npm test          # jest: upstream suites plus src/modules/docs/docs.test.ts
npm run lint
npm run build
```

`docs.test.ts` covers the corpus, search and tool handlers on a temporary folder. It also runs one end-to-end test that connects a real MCP `Client` to `createMcpServer` over the SDK's in-memory transport, lists and calls the tools, reads a `docs://` resource, and checks that the upstream `echo` tool still works. No network or Redis is needed.

## Limits

- The index is built once per server process. Restart the server, or call `reload()` in code, after changing files. There's no file watching.
- Search is lexical (BM25), so it won't match synonyms. Embedding search would be the next step.
- One docs folder per server; there are no per-user collections or per-user permissions on documents beyond the server's OAuth.
- The upstream demo tools (echo, add, sampleLLM and others) are still registered, and I left them in on purpose. Remove them in `mcp.ts` for a production deployment.

## License

MIT, same as upstream; the upstream copyright notice is kept in [LICENSE](LICENSE).
