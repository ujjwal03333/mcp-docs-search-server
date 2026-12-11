# Attribution

This repository adapts **modelcontextprotocol/example-remote-server**.

- Upstream: https://github.com/modelcontextprotocol/example-remote-server
- License: MIT, Copyright (c) 2025 Anthropic, PBC (see `LICENSE`, unchanged)
- Base commit: `b65aa7b` (2026-12-02, "Merge pull request #56 from modelcontextprotocol/ochafik/pdf-js-inflate"). The full upstream history is preserved.

## Upstream work (not mine)
Everything at the base commit: the Express app, Streamable HTTP and SSE transports, OAuth 2.0 (internal, external and auth-server modes, plus a mock upstream IdP), Redis and in-memory session ownership, the MCP feature-reference tools, prompts and resources, MCP Apps examples, the upstream tests, CI, Docker Compose and docs.

## My changes (Ujjwal Singh, @ujjwal03333)
All commits after `b65aa7b`:
- New: `src/modules/docs/corpus.ts`, `search.ts`, `tools.ts`, `docs.test.ts`
- Modified: `src/modules/mcp/services/mcp.ts`, where `createMcpServer` now takes an optional `docs` service and registers its tools, resources and resource template (about 25 added lines; nothing upstream was removed)
- Docs: new `README.md`, `ATTRIBUTION.md`, `CHANGELOG.md`; the upstream README moved unedited to `UPSTREAM_README.md`
- Metadata: `package.json` / `package-lock.json` name and description now describe this repo; the CI workflow is named `CI`; the empty upstream `.git-blame-ignore-revs` was removed

Work on these changes was done with help from an AI coding assistant; the tests run without network access.
