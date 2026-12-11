/**
 * MCP tools and resources for searching a local documentation folder:
 *   search_docs  – BM25 search, results cite path and line range
 *   read_doc     – read a file (or a line range) by relative path
 *   list_docs    – list indexed files with titles and section counts
 * Resources: docs://<relative path>
 */
import type { CallToolResult, Resource, Tool } from "@modelcontextprotocol/sdk/types.js";
import path from "node:path";
import { z } from "zod/v4";
import { type Corpus, loadCorpus } from "./corpus.js";
import { buildIndex, type SearchIndex } from "./search.js";

export const DOCS_URI_PREFIX = "docs://";
const MAX_READ_LINES = 400;

export const SearchDocsSchema = z.object({
  query: z.string().min(1).describe("What to look for, in plain words"),
  limit: z.number().int().min(1).max(20).default(5).describe("Maximum results (1-20)"),
});

export const ReadDocSchema = z.object({
  path: z.string().min(1).describe("Relative path as returned by search_docs or list_docs"),
  startLine: z.number().int().min(1).optional().describe("First line to return (1-based)"),
  endLine: z.number().int().min(1).optional().describe("Last line to return (inclusive)"),
});

export const ListDocsSchema = z.object({});

export enum DocsToolName {
  SEARCH = "search_docs",
  READ = "read_doc",
  LIST = "list_docs",
}

export interface DocsService {
  tools(): Tool[];
  /** Returns null when the tool name isn't a docs tool. */
  call(name: string, args: unknown): Promise<CallToolResult | null>;
  resources(): Promise<Resource[]>;
  /** Returns null when the uri isn't a docs:// uri. */
  read(uri: string): Promise<{ contents: { uri: string; mimeType: string; text: string }[] } | null>;
  reload(): Promise<void>;
}

const text = (t: string, isError = false): CallToolResult => ({
  content: [{ type: "text", text: t }],
  ...(isError ? { isError: true } : {}),
});

export function defaultDocsDir(): string {
  return process.env.DOCS_DIR || path.resolve(process.cwd(), "docs");
}

export function createDocsService(docsDir: string = defaultDocsDir()): DocsService {
  let state: Promise<{ corpus: Corpus; index: SearchIndex }> | null = null;
  const load = () => {
    state ??= loadCorpus(docsDir).then((corpus) => ({ corpus, index: buildIndex(corpus.sections) }));
    return state;
  };

  const toJson = (schema: z.ZodType) => z.toJSONSchema(schema) as Tool["inputSchema"];

  return {
    tools: () => [
      {
        name: DocsToolName.SEARCH,
        description:
          "Search the local documentation. Returns ranked sections with a snippet and a citation (path#Lstart-Lend). Use read_doc to open a result.",
        inputSchema: toJson(SearchDocsSchema),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      {
        name: DocsToolName.READ,
        description: `Read a documentation file by relative path, optionally a line range (max ${MAX_READ_LINES} lines per call).`,
        inputSchema: toJson(ReadDocSchema),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      {
        name: DocsToolName.LIST,
        description: "List the documentation files that are indexed, with titles.",
        inputSchema: toJson(ListDocsSchema),
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
    ],

    async call(name, args) {
      if (!Object.values<string>(DocsToolName).includes(name)) return null;
      const { corpus, index } = await load();

      if (name === DocsToolName.LIST) {
        if (corpus.files.size === 0) return text(`No documents found in ${docsDir}.`);
        const counts = new Map<string, number>();
        for (const s of corpus.sections) counts.set(s.path, (counts.get(s.path) ?? 0) + 1);
        const lines = [...corpus.files.values()].map(
          (f) => `- ${f.path}: ${f.title} (${f.lines.length} lines, ${counts.get(f.path) ?? 0} sections)`,
        );
        return text(`${corpus.files.size} documents:\n${lines.join("\n")}`);
      }

      if (name === DocsToolName.SEARCH) {
        const parsed = SearchDocsSchema.safeParse(args);
        if (!parsed.success) return text(`Invalid arguments: ${parsed.error.message}`, true);
        const hits = index.search(parsed.data.query, parsed.data.limit);
        if (hits.length === 0) return text(`No matches for "${parsed.data.query}".`);
        const body = hits
          .map(
            (h, i) =>
              `[${i + 1}] ${h.section.id} — ${h.section.heading} (score ${h.score})\n${h.snippet}`,
          )
          .join("\n\n");
        return {
          content: [{ type: "text", text: body }],
          structuredContent: {
            results: hits.map((h) => ({
              citation: h.section.id,
              path: h.section.path,
              heading: h.section.heading,
              startLine: h.section.startLine,
              endLine: h.section.endLine,
              score: h.score,
              snippet: h.snippet,
            })),
          },
        };
      }

      // read_doc
      const parsed = ReadDocSchema.safeParse(args);
      if (!parsed.success) return text(`Invalid arguments: ${parsed.error.message}`, true);
      const rel = parsed.data.path.replace(/^docs:\/\//, "").replace(/#.*$/, "");
      const file = corpus.files.get(path.posix.normalize(rel));
      if (!file) return text(`Not found: ${rel}. Use list_docs to see available paths.`, true);
      const start = parsed.data.startLine ?? 1;
      const end = Math.min(parsed.data.endLine ?? file.lines.length, file.lines.length, start + MAX_READ_LINES - 1);
      if (start > file.lines.length || end < start) {
        return text(`Line range ${start}-${parsed.data.endLine ?? ""} is outside ${file.path} (${file.lines.length} lines).`, true);
      }
      const numbered = file.lines
        .slice(start - 1, end)
        .map((l, i) => `${String(start + i).padStart(4)}| ${l}`)
        .join("\n");
      const more = end < file.lines.length ? `\n… (${file.lines.length - end} more lines; call again with startLine=${end + 1})` : "";
      return text(`${file.path} lines ${start}-${end}\n${numbered}${more}`);
    },

    async resources() {
      const { corpus } = await load();
      return [...corpus.files.values()].map((f) => ({
        uri: `${DOCS_URI_PREFIX}${f.path}`,
        name: f.title,
        mimeType: "text/markdown",
      }));
    },

    async read(uri) {
      if (!uri.startsWith(DOCS_URI_PREFIX)) return null;
      const { corpus } = await load();
      const rel = uri.slice(DOCS_URI_PREFIX.length);
      const file = corpus.files.get(rel);
      if (!file) throw new Error(`Unknown document: ${rel}`);
      return { contents: [{ uri, mimeType: "text/markdown", text: file.lines.join("\n") }] };
    },

    async reload() {
      state = null;
      await load();
    },
  };
}
