# Changelog

Changes on top of upstream `modelcontextprotocol/example-remote-server` at `b65aa7b`.

## [0.1.1] - 2026-12-12
### Changed
- Package name and description describe this repo; the CI workflow is named `CI`.
- Removed the empty upstream `.git-blame-ignore-revs`.

## [0.1.0] - 2026-12-12
### Added
- `search_docs`, `read_doc` and `list_docs` MCP tools over a local Markdown folder (`DOCS_DIR`). BM25 search over heading-aware sections, with `path#Lstart-Lend` citations and structured results.
- `docs://` resources and resource template.
- `createMcpServer({ docs })` option, so tests and embedders can inject a docs service.
- 11 Jest tests, including an end-to-end MCP client test over the in-memory transport.

### Changed
- The upstream README moved to `UPSTREAM_README.md`.
