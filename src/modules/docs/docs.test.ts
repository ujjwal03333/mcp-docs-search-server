import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createMcpServer } from "../mcp/services/mcp.js";
import { loadCorpus, resolveInside, splitSections } from "./corpus.js";
import { buildIndex, makeSnippet, tokenize } from "./search.js";
import { createDocsService } from "./tools.js";

let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "docs-"));
  await fs.mkdir(path.join(dir, "guides"));
  await fs.writeFile(
    path.join(dir, "deploy.md"),
    [
      "# Deploying",
      "",
      "Run the container behind a reverse proxy.",
      "",
      "## Rollbacks",
      "",
      "To roll back, redeploy the previous image tag.",
      "",
      "```bash",
      "# not a heading inside a fence",
      "kubectl rollout undo deployment/api",
      "```",
    ].join("\n"),
  );
  await fs.writeFile(
    path.join(dir, "guides", "tokens.md"),
    "# Access tokens\n\nTokens expire after one hour. Refresh tokens rotate on every use.\n",
  );
  await fs.writeFile(path.join(dir, "notes.txt"), "Plain text notes about caching layers.\n");
  await fs.writeFile(path.join(dir, "image.png"), "binary");
  await fs.mkdir(path.join(dir, ".hidden"));
  await fs.writeFile(path.join(dir, ".hidden", "secret.md"), "# Hidden\nshould not be indexed");
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("corpus", () => {
  it("splits on headings, ignores fenced code, keeps line ranges", () => {
    const lines = ["# A", "one", "## B", "```", "# fake", "```", "two"];
    const sections = splitSections("x.md", lines);
    expect(sections.map((s) => [s.heading, s.startLine, s.endLine])).toEqual([
      ["A", 1, 2],
      ["B", 3, 7],
    ]);
    expect(sections[1].id).toBe("x.md#L3-L7");
  });

  it("loads md/txt recursively and skips hidden folders and other types", async () => {
    const corpus = await loadCorpus(dir);
    expect([...corpus.files.keys()]).toEqual(["deploy.md", "guides/tokens.md", "notes.txt"]);
    expect(corpus.files.get("guides/tokens.md")?.title).toBe("Access tokens");
  });

  it("rejects paths that escape the root", () => {
    expect(() => resolveInside(dir, "../etc/passwd")).toThrow(/outside/);
    expect(resolveInside(dir, "guides/tokens.md")).toBe(path.join(dir, "guides", "tokens.md"));
  });
});

describe("search", () => {
  it("tokenizes and drops stopwords", () => {
    expect(tokenize("How do I roll back the API?")).toEqual(["roll", "back", "api"]);
  });

  it("ranks the matching section first", async () => {
    const corpus = await loadCorpus(dir);
    const index = buildIndex(corpus.sections);
    expect(index.search("roll back previous image")[0].section.heading).toBe("Rollbacks");
    expect(index.search("refresh token expiry")[0].section.path).toBe("guides/tokens.md");
    expect(index.search("the of and")).toEqual([]);
  });

  it("centres snippets on the first matching term", () => {
    const text = `${"filler ".repeat(80)}needle here ${"tail ".repeat(80)}`;
    const snip = makeSnippet(text, ["needle"], 100);
    expect(snip).toContain("needle");
    expect(snip.startsWith("…")).toBe(true);
  });
});

describe("docs tools", () => {
  it("search_docs returns citations and structured results", async () => {
    const svc = createDocsService(dir);
    const res = await svc.call("search_docs", { query: "rollback image", limit: 2 });
    expect(res?.isError).toBeUndefined();
    const body = (res?.content[0] as { text: string }).text;
    expect(body).toMatch(/^\[1\] deploy\.md#L5-L12 — Rollbacks/);
    const results = (res?.structuredContent as { results: { citation: string }[] }).results;
    expect(results[0].citation).toBe("deploy.md#L5-L12");
  });

  it("read_doc returns numbered lines and handles ranges and errors", async () => {
    const svc = createDocsService(dir);
    const res = await svc.call("read_doc", { path: "deploy.md#L5-L12", startLine: 5, endLine: 7 });
    const body = (res?.content[0] as { text: string }).text;
    expect(body).toContain("deploy.md lines 5-7");
    expect(body).toContain("   7| To roll back");
    expect(body).toContain("more lines");
    expect((await svc.call("read_doc", { path: "../secret.md" }))?.isError).toBe(true);
    expect((await svc.call("read_doc", { path: "deploy.md", startLine: 999 }))?.isError).toBe(true);
    expect((await svc.call("search_docs", { query: "" }))?.isError).toBe(true);
  });

  it("ignores tool names it does not own", async () => {
    expect(await createDocsService(dir).call("echo", {})).toBeNull();
  });

  it("reports an empty folder plainly", async () => {
    const empty = await fs.mkdtemp(path.join(os.tmpdir(), "docs-empty-"));
    const res = await createDocsService(empty).call("list_docs", {});
    expect((res?.content[0] as { text: string }).text).toMatch(/No documents found/);
    await fs.rm(empty, { recursive: true, force: true });
  });
});

describe("over MCP (in-memory transport)", () => {
  it("lists, calls and reads docs through a real client", async () => {
    const { server, cleanup } = createMcpServer({ docs: createDocsService(dir) });
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverT), client.connect(clientT)]);
    try {
      const { tools } = await client.listTools();
      const names = tools.map((t) => t.name);
      expect(names).toEqual(expect.arrayContaining(["echo", "search_docs", "read_doc", "list_docs"]));

      const list = await client.callTool({ name: "list_docs", arguments: {} });
      expect((list.content as { text: string }[])[0].text).toContain("3 documents");

      const hit = await client.callTool({ name: "search_docs", arguments: { query: "tokens expire" } });
      expect((hit.content as { text: string }[])[0].text).toContain("guides/tokens.md#L1-L");

      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri)).toContain("docs://guides/tokens.md");
      const read = await client.readResource({ uri: "docs://guides/tokens.md" });
      expect((read.contents[0] as { text: string }).text).toContain("Refresh tokens rotate");

      // Upstream tools still work.
      const echo = await client.callTool({ name: "echo", arguments: { message: "hi" } });
      expect((echo.content as { text: string }[])[0].text).toBe("Echo: hi");
    } finally {
      await client.close();
      await cleanup();
    }
  });
});
