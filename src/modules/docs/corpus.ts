/**
 * Local documentation corpus: loads Markdown/text files from a directory and
 * splits them into heading-delimited sections that remember their line range,
 * so search results can cite `path#L10-L24`.
 */
import fs from "node:fs/promises";
import path from "node:path";

export const DOC_EXTENSIONS = new Set([".md", ".mdx", ".markdown", ".txt"]);
export const MAX_FILE_BYTES = 1_000_000;
const MAX_SECTION_LINES = 60;

export interface DocSection {
  /** Stable id: `<relative path>#L<start>-L<end>` */
  id: string;
  path: string;
  heading: string;
  startLine: number;
  endLine: number;
  text: string;
}

export interface DocFile {
  path: string;
  title: string;
  lines: string[];
  bytes: number;
}

export interface Corpus {
  root: string;
  files: Map<string, DocFile>;
  sections: DocSection[];
}

/** Resolve a user-supplied relative path inside root; throws on traversal. */
export function resolveInside(root: string, relPath: string): string {
  const abs = path.resolve(root, relPath);
  const rel = path.relative(root, abs);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path is outside the docs directory: ${relPath}`);
  }
  return abs;
}

export function splitSections(relPath: string, lines: string[]): DocSection[] {
  const sections: DocSection[] = [];
  let start = 0;
  let heading = relPath;
  let inFence = false;

  const flush = (end: number) => {
    // end is exclusive (0-based)
    for (let s = start; s < end; s += MAX_SECTION_LINES) {
      const e = Math.min(end, s + MAX_SECTION_LINES);
      const text = lines.slice(s, e).join("\n").trim();
      if (text) {
        sections.push({
          id: `${relPath}#L${s + 1}-L${e}`,
          path: relPath,
          heading,
          startLine: s + 1,
          endLine: e,
          text,
        });
      }
    }
  };

  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const m = !inFence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m && i > start) {
      flush(i);
      start = i;
    }
    if (m) heading = m[2];
  });
  flush(lines.length);
  return sections;
}

async function walk(dir: string, root: string, out: string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(abs, root, out);
    else if (entry.isFile() && DOC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(path.relative(root, abs).split(path.sep).join("/"));
    }
  }
}

export async function loadCorpus(root: string): Promise<Corpus> {
  const absRoot = path.resolve(root);
  const relPaths: string[] = [];
  await walk(absRoot, absRoot, relPaths);
  relPaths.sort();

  const files = new Map<string, DocFile>();
  const sections: DocSection[] = [];
  for (const rel of relPaths) {
    const abs = resolveInside(absRoot, rel);
    const stat = await fs.stat(abs);
    if (stat.size > MAX_FILE_BYTES) continue;
    const content = await fs.readFile(abs, "utf-8");
    const lines = content.split(/\r?\n/);
    const titleLine = lines.find((l) => /^#\s+/.test(l));
    files.set(rel, {
      path: rel,
      title: titleLine ? titleLine.replace(/^#\s+/, "").trim() : rel,
      lines,
      bytes: stat.size,
    });
    sections.push(...splitSections(rel, lines));
  }
  return { root: absRoot, files, sections };
}
