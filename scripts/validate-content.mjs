#!/usr/bin/env node
// Publication and authoring validator. Runs against a fresh production build
// and source content; isolated fixtures pass --content, --dist and --public.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const options = {
    content: path.join(repoRoot, "src/content/articles"),
    dist: path.join(repoRoot, "dist"),
    public: path.join(repoRoot, "public"),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const [flag, inline] = arg.slice(2).split("=", 2);
    const key = flag === "public" ? "public" : flag;
    if (!(key in options)) continue;
    const value = inline ?? argv[++i];
    if (value) options[key] = path.resolve(process.cwd(), value);
  }
  return options;
}

const dirs = parseArgs(process.argv.slice(2));
const errors = [];
const errorKeys = new Set();
function report(file, reason) {
  const label = path.isAbsolute(file) ? path.relative(repoRoot, file) || file : file;
  const message = `${label}: ${reason}`;
  if (!errorKeys.has(message)) {
    errorKeys.add(message);
    errors.push(message);
  }
}

function listFiles(dir, filter = () => true) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, filter));
    else if (entry.isFile() && filter(full)) out.push(full);
  }
  return out;
}
const existsFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();
const existsDir = (p) => fs.existsSync(p) && fs.statSync(p).isDirectory();
const toPosix = (p) => p.split(path.sep).join("/");

// Same slug rule as src/lib/content.ts.
const slug = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");

function decodeEntities(text) {
  return text.replace(
    /&(amp|lt|gt|quot|apos|nbsp|#x[0-9a-fA-F]+|#\d+);/g,
    (all, entity) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity === "nbsp") return " ";
      const code =
        entity[1].toLowerCase() === "x"
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : all;
    },
  );
}

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);
const RAW_TEXT_TAGS = new Set([
  "script", "style", "title", "textarea", "xmp", "iframe", "noembed",
  "noframes", "plaintext",
]);

// Deterministic HTML5-style scanner: builds a lightweight element tree while
// treating raw-text elements (script/style/etc.) as opaque text. Never parses
// nested markup with regular expressions.
function parseHtml(source) {
  const root = { tag: "#document", attrs: {}, children: [], parent: null, rawText: "" };
  let current = root;
  let i = 0;
  const n = source.length;
  // Sticky (/y) regexes match at lastIndex; do not combine with ^ anchor.
  const tagStartRe = /<([a-zA-Z][^\s/>]*)/y;
  const closeRe = /<\/\s*([a-zA-Z][^\s>]*)/y;
  const attrNameRe = /[^\s=/>]+/y;
  const spaceRe = /\s+/y;

  while (i < n) {
    if (source.charCodeAt(i) !== 60) {
      const next = source.indexOf("<", i);
      const end = next === -1 ? n : next;
      current.children.push({ tag: "#text", text: decodeEntities(source.slice(i, end)), children: [], parent: current });
      i = end;
      continue;
    }
    if (source.startsWith("<!--", i)) {
      const end = source.indexOf("-->", i + 4);
      i = end === -1 ? n : end + 3;
      continue;
    }
    if (source[i + 1] === "!" || source[i + 1] === "?") {
      const end = source.indexOf(">", i + 2);
      i = end === -1 ? n : end + 1;
      continue;
    }
    closeRe.lastIndex = i;
    const closing = closeRe.exec(source);
    if (closing) {
      const end = source.indexOf(">", i + closing[0].length);
      i = end === -1 ? n : end + 1;
      let node = current;
      while (node !== root && node.tag !== closing[1].toLowerCase()) node = node.parent;
      if (node !== root) current = node.parent;
      continue;
    }
    tagStartRe.lastIndex = i;
    const opening = tagStartRe.exec(source);
    if (!opening) {
      current.children.push({ tag: "#text", text: "<", children: [], parent: current });
      i += 1;
      continue;
    }
    const tag = opening[1].toLowerCase();
    const attrs = {};
    let pos = i + opening[0].length;
    let selfClosing = false;
    while (pos < n) {
      spaceRe.lastIndex = pos;
      const ws = spaceRe.exec(source);
      if (ws) pos += ws[0].length;
      if (source[pos] === ">") {
        pos += 1;
        break;
      }
      if (source[pos] === "/") {
        let afterSlash = pos + 1;
        spaceRe.lastIndex = afterSlash;
        const slashWs = spaceRe.exec(source);
        if (slashWs) afterSlash += slashWs[0].length;
        if (source[afterSlash] === ">") {
          selfClosing = true;
          pos = afterSlash + 1;
          break;
        }
        pos += 1;
        continue;
      }
      attrNameRe.lastIndex = pos;
      const nameMatch = attrNameRe.exec(source);
      if (!nameMatch) {
        pos += 1;
        continue;
      }
      const attrName = nameMatch[0].toLowerCase();
      pos += nameMatch[0].length;
      spaceRe.lastIndex = pos;
      const eqWs = spaceRe.exec(source);
      if (eqWs) pos += eqWs[0].length;
      let value = "";
      if (source[pos] === "=") {
        pos += 1;
        spaceRe.lastIndex = pos;
        const valWs = spaceRe.exec(source);
        if (valWs) pos += valWs[0].length;
        const quote = source[pos];
        if (quote === '"' || quote === "'") {
          const endQuote = source.indexOf(quote, pos + 1);
          value = source.slice(pos + 1, endQuote === -1 ? n : endQuote);
          pos = endQuote === -1 ? n : endQuote + 1;
        } else {
          const start = pos;
          while (pos < n && !/[\s>]/.test(source[pos])) pos++;
          value = source.slice(start, pos);
        }
      }
      if (!(attrName in attrs)) attrs[attrName] = decodeEntities(value);
    }
    const node = { tag, attrs, children: [], parent: current, rawText: "" };
    current.children.push(node);
    i = pos;
    if (RAW_TEXT_TAGS.has(tag)) {
      const closePattern = new RegExp(`</${tag}(?=[\\s>])`, "ig");
      closePattern.lastIndex = i;
      const found = closePattern.exec(source);
      if (!found) {
        node.rawText = source.slice(i);
        i = n;
      } else {
        node.rawText = source.slice(i, found.index);
        const end = source.indexOf(">", found.index + found[0].length);
        i = end === -1 ? n : end + 1;
      }
    } else if (!VOID_TAGS.has(tag) && !selfClosing) {
      current = node;
    }
  }
  return root;
}

function walkElements(node, visit, skipTags = new Set(["script", "style", "template", "noscript"])) {
  for (const child of node.children) {
    if (child.tag === "#text" || skipTags.has(child.tag)) continue;
    visit(child);
    walkElements(child, visit, skipTags);
  }
}

function findElement(root, predicate) {
  let found = null;
  walkElements(root, (el) => {
    if (!found && predicate(el)) found = el;
  }, new Set());
  return found;
}

const SKIP_TEXT_TAGS = new Set(["script", "style", "template", "noscript"]);
function textContent(node, extraSkip = null) {
  let out = "";
  for (const child of node.children) {
    if (child.tag === "#text") out += child.text;
    else if (!SKIP_TEXT_TAGS.has(child.tag) && !(extraSkip && extraSkip(child))) {
      out += textContent(child, extraSkip);
    }
  }
  return out;
}
const normalizeText = (s) => s.replace(/\s+/g, " ").trim();

// Source frontmatter and headings ------------------------------------------------
function parseFrontmatterFile(file) {
  const raw = fs.readFileSync(file, "utf8");
  const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
  const rel = toPosix(path.relative(dirs.content, file));
  const id = rel.replace(/\.(md|mdx)$/i, "");
  if (!match) {
    report(rel, "Frontmatter: missing or unterminated YAML frontmatter block");
    return { file, rel, id, body: raw, data: {}, ok: false, headings: [] };
  }
  let data;
  try {
    data = parseYaml(match[1]);
  } catch (err) {
    report(rel, `Frontmatter: invalid YAML (${err.message.split("\n")[0]})`);
    return { file, rel, id, body: raw.slice(match[0].length), data: {}, ok: false, headings: [] };
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    report(rel, "Frontmatter: YAML frontmatter must be a mapping of fields");
    data = {};
    return { file, rel, id, body: raw.slice(match[0].length), data, ok: false, headings: [] };
  }
  return {
    file,
    rel,
    id,
    body: raw.slice(match[0].length),
    data,
    ok: true,
    headings: extractSourceHeadings(raw.slice(match[0].length)),
  };
}

function cleanInlineMarkdown(text) {
  return normalizeText(
    text
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[`*_~]/g, "")
      .replace(/<[^>]+>/g, ""),
  );
}

function extractSourceHeadings(body) {
  const headings = [];
  let fence = null;
  const lines = body.split(/\r?\n/);
  for (let lineNo = 0; lineNo < lines.length; lineNo++) {
    const line = lines[lineNo];
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = { marker, size: fenceMatch[1].length };
      else if (fence.marker === marker && fenceMatch[1].length >= fence.size && !fenceMatch[2].trim()) fence = null;
      continue;
    }
    if (fence) continue;
    const atx = /^ {0,3}(#{1,6})(?:\s+(.*))?$/.exec(line);
    if (atx) {
      const text = cleanInlineMarkdown((atx[2] || "").replace(/\s+#+\s*$/, ""));
      headings.push({ level: atx[1].length, text, line: lineNo + 1 });
    } else if (/<h1\b/i.test(line)) {
      headings.push({ level: 1, text: cleanInlineMarkdown(line), line: lineNo + 1 });
    }
  }
  return headings;
}

// Pagefind fragment decoding (empirically verified against Pagefind 1.6.0:
// gzip decompresses to ASCII "pagefind_dcd" immediately followed by JSON).
const PAGEFIND_PREFIX = "pagefind_dcd";
function decodeFragment(file) {
  let buffer;
  try {
    buffer = fs.readFileSync(file);
  } catch (err) {
    return { file, ok: false, reason: `cannot read fragment file (${err.message})` };
  }
  let inflated;
  try {
    inflated = zlib.gunzipSync(buffer);
  } catch (err) {
    return { file, ok: false, reason: `fragment gunzip decompression failed (${err.message})` };
  }
  const text = inflated.toString("utf8");
  const payload = text.startsWith(PAGEFIND_PREFIX) ? text.slice(PAGEFIND_PREFIX.length) : text;
  const trimmed = payload.trimStart();
  if (trimmed.startsWith("{")) {
    try {
      const data = JSON.parse(trimmed);
      return {
        file,
        ok: true,
        text: trimmed,
        data,
        url: typeof data?.url === "string" ? data.url : undefined,
      };
    } catch (err) {
      return {
        file,
        ok: false,
        reason: `unsupported Pagefind fragment format: invalid JSON after ${PAGEFIND_PREFIX} header (${err.message.split("\n")[0]})`,
      };
    }
  }
  const printableUtf8 = !inflated.includes(0);
  if (printableUtf8) return { file, ok: true, text, data: null, url: undefined };
  return {
    file,
    ok: false,
    reason: `unsupported Pagefind fragment format: expected gzip-compressed ${PAGEFIND_PREFIX} JSON`,
  };
}

function parseHttpUrl(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const u = new URL(trimmed);
    return (u.protocol === "http:" || u.protocol === "https:") && Boolean(u.hostname);
  } catch {
    return false;
  }
}

function isValidDateValue(value) {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value !== "string" || !value.trim()) return false;
  if (!/^\d{4}-\d{2}-\d{2}/.test(value.trim())) return false;
  return !Number.isNaN(new Date(value).getTime());
}

const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;
const articleUrl = (id) => `/articles/${id}/`;
const articleRoutePath = (relHtml) => {
  if (relHtml === "index.html") return "/";
  if (relHtml.endsWith("/index.html")) return "/" + relHtml.slice(0, -"index.html".length);
  return "/" + relHtml;
};
const normPathname = (p) => (p.length > 1 && !p.endsWith("/") && !path.posix.extname(p) ? p + "/" : p);

// Load source posts ----------------------------------------------------------------
let posts = [];
try {
  if (!existsDir(dirs.content)) {
    report(dirs.content, "Content directory does not exist");
  } else {
    const files = listFiles(
      dirs.content,
      (f) => /\.(md|mdx)$/i.test(f) && !path.basename(f).startsWith("."),
    );
    posts = files.map(parseFrontmatterFile);
  }
} catch (err) {
  report(dirs.content, `Failed to scan content directory: ${err.message}`);
}

const published = posts.filter((p) => p.ok && p.data.draft !== true);
const drafts = posts.filter((p) => p.ok && p.data.draft === true);
const publishedIds = new Set(published.map((p) => p.id));
const publishedUrls = new Set(published.map((p) => articleUrl(p.id)));

// Group 1: Frontmatter ------------------------------------------------------------
for (const post of posts) {
  if (!post.ok) continue;
  const d = post.data;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(post.id)) {
    report(post.rel, `Frontmatter: invalid post ID "${post.id}" (use lowercase kebab-case path segments)`);
  }
  for (const field of ["title", "description", "category"]) {
    if (!isNonEmptyString(d[field])) report(post.rel, `Frontmatter: "${field}" must be a nonempty string`);
  }
  if (d.subcategory !== undefined && !isNonEmptyString(d.subcategory)) {
    report(post.rel, 'Frontmatter: "subcategory" must be a nonempty string when present');
  }
  if (!isValidDateValue(d.publishedAt)) {
    report(post.rel, 'Frontmatter: "publishedAt" must be a parseable YYYY-MM-DD or ISO date');
  }
  if (d.updatedAt !== undefined && !isValidDateValue(d.updatedAt)) {
    report(post.rel, 'Frontmatter: "updatedAt" must be a parseable YYYY-MM-DD or ISO date');
  }
  if (d.tags !== undefined) {
    if (!Array.isArray(d.tags) || d.tags.some((t) => !isNonEmptyString(t))) {
      report(post.rel, 'Frontmatter: "tags" must be an array of nonempty strings');
    }
  }
  const hasSeries = d.series !== undefined;
  const hasOrder = d.seriesOrder !== undefined;
  if (hasSeries !== hasOrder) {
    report(post.rel, 'Frontmatter: "series" and "seriesOrder" must be provided together (or both omitted)');
  }
  if (hasSeries && (typeof d.series !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.series))) {
    report(post.rel, `Frontmatter: "series" must be a lowercase kebab-case ID, got ${JSON.stringify(d.series)}`);
  }
  if (hasOrder && (typeof d.seriesOrder !== "number" || !Number.isInteger(d.seriesOrder) || d.seriesOrder <= 0)) {
    report(post.rel, `Frontmatter: "seriesOrder" must be a positive integer, got ${JSON.stringify(d.seriesOrder)}`);
  }
  if (d.cover !== undefined) {
    const c = d.cover;
    if (!c || typeof c !== "object" || Array.isArray(c) || !isNonEmptyString(c.src) || !isNonEmptyString(c.alt)) {
      report(post.rel, 'Frontmatter: "cover" requires nonempty "src" and "alt" strings');
    } else if (c.caption !== undefined && !isNonEmptyString(c.caption)) {
      report(post.rel, 'Frontmatter: "cover.caption" must be a nonempty string when present');
    }
  }
  if (d.references !== undefined) {
    if (!Array.isArray(d.references)) {
      report(post.rel, 'Frontmatter: "references" must be an array');
    } else {
      for (const [i, ref] of d.references.entries()) {
        if (!ref || typeof ref !== "object" || !isNonEmptyString(ref.text)) {
          report(post.rel, `Frontmatter: references[${i}] needs nonempty "text"`);
        }
        if (ref && typeof ref === "object" && ref.url !== undefined && !parseHttpUrl(ref.url)) {
          report(post.rel, `Frontmatter: references[${i}] URL must use http or https, got ${JSON.stringify(ref.url)}`);
        }
      }
    }
  }
  for (const flag of ["draft", "featured", "sample"]) {
    if (d[flag] !== undefined && typeof d[flag] !== "boolean") {
      report(post.rel, `Frontmatter: "${flag}" must be a boolean`);
    }
  }
}

// Group 2: Uniqueness -------------------------------------------------------------
{
  const byFoldedId = new Map();
  for (const post of posts) {
    const key = post.id.toLowerCase();
    if (!byFoldedId.has(key)) byFoldedId.set(key, []);
    byFoldedId.get(key).push(post.rel);
  }
  for (const [key, files] of byFoldedId) {
    if (files.length > 1) report(files[0], `Uniqueness: duplicate case-folded article ID/path "${key}" in ${files.join(", ")}`);
  }

  const checkTaxonomySlugs = (labels, scopeLabel) => {
    const bySlug = new Map();
    for (const label of labels) {
      if (!isNonEmptyString(label)) continue;
      const s = slug(label);
      if (!bySlug.has(s)) bySlug.set(s, new Set());
      bySlug.get(s).add(label);
    }
    for (const [s, names] of bySlug) {
      if (names.size > 1) {
        report(dirs.content, `Uniqueness: duplicate taxonomy slug "${s}" for distinct ${scopeLabel} labels (${[...names].join(", ")})`);
      }
    }
  };
  checkTaxonomySlugs(posts.map((p) => p.data.category), "category");
  checkTaxonomySlugs(posts.flatMap((p) => (Array.isArray(p.data.tags) ? p.data.tags : [])), "tag");

  const subByParent = new Map();
  for (const p of posts) {
    if (!isNonEmptyString(p.data.subcategory) || !isNonEmptyString(p.data.category)) continue;
    const parent = slug(p.data.category);
    if (!subByParent.has(parent)) subByParent.set(parent, []);
    subByParent.get(parent).push(p.data.subcategory);
  }
  for (const [parent, subs] of subByParent) {
    checkTaxonomySlugs(subs, `subcategory under category "${parent}"`);
  }

  for (const post of posts) {
    if (!Array.isArray(post.data.tags)) continue;
    const seenTag = new Set();
    const seenSlug = new Set();
    for (const tag of post.data.tags) {
      if (typeof tag !== "string") continue;
      if (seenTag.has(tag) || seenSlug.has(slug(tag))) {
        report(post.rel, `Uniqueness: duplicate tag "${tag}" within the same post`);
      }
      seenTag.add(tag);
      seenSlug.add(slug(tag));
    }
  }

  const seriesOrders = new Map();
  for (const p of posts) {
    if (typeof p.data.series !== "string" || typeof p.data.seriesOrder !== "number") continue;
    const key = `${p.data.series}::${p.data.seriesOrder}`;
    if (!seriesOrders.has(key)) seriesOrders.set(key, []);
    seriesOrders.get(key).push(p.rel);
  }
  for (const [key, files] of seriesOrders) {
    if (files.length > 1) {
      const [seriesId, order] = key.split("::");
      report(files[0], `Uniqueness: duplicate seriesOrder ${order} in series "${seriesId}" (${files.join(", ")})`);
    }
  }
}

// Group 3: Source headings + generated HTML headings -------------------------------
for (const post of posts) {
  if (!post.ok) continue;
  const seen = new Set();
  let prevLevel = 1; // Layout supplies the H1.
  for (const h of post.headings) {
    if (h.level === 1) {
      report(post.rel, `Headings: article source must not contain H1 ("${h.text || h.line}"); the layout supplies H1`);
    }
    if (!h.text) report(post.rel, `Headings: empty heading text at line ${h.line}`);
    const key = h.text.toLowerCase();
    if (h.text && seen.has(key)) report(post.rel, `Headings: duplicate heading text "${h.text}" in article`);
    seen.add(key);
    if (h.level > prevLevel + 1) {
      report(post.rel, `Headings: skipped heading level from H${prevLevel} to H${h.level} at line ${h.line} ("${h.text}")`);
    }
    prevLevel = h.level;
  }
}

// Collect dist files and parse HTML once --------------------------------------------
const distHtmlFiles = listFiles(dirs.dist, (f) => f.endsWith(".html"));
const parsedHtml = new Map(); // file -> { doc, ids, headings }
for (const file of distHtmlFiles) {
  try {
    const doc = parseHtml(fs.readFileSync(file, "utf8"));
    const ids = new Set();
    const headings = [];
    walkElements(doc, (el) => {
      if (el.attrs.id) ids.add(el.attrs.id);
      if (/^h[1-6]$/.test(el.tag)) {
        headings.push({
          level: Number(el.tag[1]),
          text: normalizeText(textContent(el, (child) => (child.attrs.class || "").split(/\s+/).includes("heading-anchor"))),
        });
      }
    });
    parsedHtml.set(file, { doc, ids, headings });
  } catch (err) {
    report(file, `Headings: failed to parse generated HTML (${err.message})`);
  }
}

for (const [file, info] of parsedHtml) {
  const rel = toPosix(path.relative(dirs.dist, file));
  const h1Count = info.headings.filter((h) => h.level === 1).length;
  if (h1Count !== 1) report(rel, `Headings: expected exactly one H1 in generated HTML, found ${h1Count}`);
  for (let i = 0; i < info.headings.length; i++) {
    const h = info.headings[i];
    if (!h.text) report(rel, `Headings: empty heading text on H${h.level}`);
    if (i > 0 && h.level > info.headings[i - 1].level + 1) {
      report(
        rel,
        `Headings: skipped heading level from H${info.headings[i - 1].level} to H${h.level} ("${h.text}")`,
      );
    }
  }
  const seenHeadings = new Set();
  for (const h of info.headings) {
    const key = h.text.toLowerCase();
    if (h.text && seenHeadings.has(key)) report(rel, `Headings: duplicate heading text "${h.text}" in generated HTML`);
    seenHeadings.add(key);
  }
}

// Catalog JSON extraction from inline script elements --------------------------------
function extractCatalogById(scriptId) {
  const ordered = [
    path.join(dirs.dist, "index.html"),
    path.join(dirs.dist, "articles", "index.html"),
    ...distHtmlFiles,
  ];
  const tried = new Set();
  for (const file of ordered) {
    if (tried.has(file) || !parsedHtml.has(file)) continue;
    tried.add(file);
    const script = findElement(parsedHtml.get(file).doc, (el) => el.tag === "script" && el.attrs.id === scriptId);
    if (!script) continue;
    let parsed = null;
    try {
      parsed = JSON.parse(script.rawText);
    } catch (err) {
      report(toPosix(path.relative(dirs.dist, file)), `Publication: #${scriptId} contains invalid JSON (${err.message.split("\n")[0]})`);
      return { raw: script.rawText, data: null, found: true };
    }
    if (!Array.isArray(parsed)) {
      report(toPosix(path.relative(dirs.dist, file)), `Publication: #${scriptId} must contain a JSON array`);
      return { raw: script.rawText, data: null, found: true };
    }
    return { raw: script.rawText, data: parsed, found: true };
  }
  return { raw: "", data: null, found: false };
}

const articlesCatalog = extractCatalogById("articles-catalog");
const discoveryCatalog = extractCatalogById("discovery-catalog");

// Group 4: Links & assets ------------------------------------------------------------
function resolveInternalHtmlOrFile(pathname) {
  const clean = decodeURIComponent(pathname).replace(/^\/+|\/+$/g, "");
  const candidates = [
    path.join(dirs.dist, clean),
    path.join(dirs.dist, clean, "index.html"),
    path.join(dirs.dist, clean + ".html"),
  ];
  for (const candidate of candidates) {
    if (existsFile(candidate)) return candidate;
  }
  return null;
}
const assetExists = (pathname) => {
  const clean = decodeURIComponent(pathname).replace(/^\/+/, "");
  return existsFile(path.join(dirs.dist, clean)) || existsFile(path.join(dirs.public, clean));
};

for (const [file, info] of parsedHtml) {
  const rel = toPosix(path.relative(dirs.dist, file));
  const base = new URL(articleRoutePath(toPosix(path.relative(dirs.dist, file))), "https://validator.local");
  walkElements(info.doc, (el) => {
    if ((el.tag === "a" || el.tag === "area") && el.attrs.href !== undefined) {
      const rawHref = el.attrs.href;
      const compact = rawHref.replace(/[\t\n\r\u0000]+/g, "").trim();
      if (/^(javascript|data):/i.test(compact)) {
        report(rel, `Links: forbidden URL scheme in href ${JSON.stringify(rawHref)}`);
        return;
      }
      if (/^\/\//.test(compact) || /^[a-z][a-z0-9+.-]*:/i.test(compact)) return;
      let url;
      try {
        url = new URL(compact, base);
      } catch {
        report(rel, `Links: unparseable href ${JSON.stringify(rawHref)}`);
        return;
      }
      if (url.origin !== base.origin) return;
      let target = null;
      try {
        target = resolveInternalHtmlOrFile(url.pathname);
      } catch {
        report(rel, `Links: invalid URL encoding in href ${JSON.stringify(rawHref)}`);
        return;
      }
      if (!target) {
        // Fall back to public static files for non-page download links.
        if (!assetExists(url.pathname)) {
          report(rel, `Links: broken internal href destination "${url.pathname}" (from ${JSON.stringify(rawHref)})`);
        }
        return;
      }
      if (url.hash) {
        const fragment = decodeURIComponent(url.hash.slice(1));
        if (fragment) {
          if (!target.endsWith(".html")) {
            report(rel, `Links: fragment #${fragment} targets non-HTML file ${url.pathname}`);
          } else {
            const targetIds = parsedHtml.get(target)?.ids ?? new Set();
            if (!targetIds.has(fragment)) {
              report(rel, `Links: broken fragment "#${fragment}" — target ID not found in ${toPosix(path.relative(dirs.dist, target))}`);
            }
          }
        }
      }
    } else if (el.tag === "img" && el.attrs.src !== undefined) {
      const src = el.attrs.src.trim();
      if (!src) {
        report(rel, "Links: <img> has an empty src attribute");
        return;
      }
      if (/^(javascript):/i.test(src)) {
        report(rel, `Links: forbidden URL scheme in img src ${JSON.stringify(src)}`);
        return;
      }
      if (/^(https?:|data:|\/\/)/i.test(src)) return;
      try {
        const u = new URL(src, base);
        if (!assetExists(u.pathname)) {
          report(rel, `Links: missing local asset "${u.pathname}" referenced by img src ${JSON.stringify(src)}`);
        }
      } catch {
        report(rel, `Links: unparseable img src ${JSON.stringify(src)}`);
      }
    }
  });
}
for (const post of posts) {
  if (post.data.cover && typeof post.data.cover.src === "string") {
    const src = post.data.cover.src;
    if (/^(javascript|data):/i.test(src.trim())) {
      report(post.rel, `Links: forbidden URL scheme in cover.src ${JSON.stringify(src)}`);
    } else if (!/^(https?:|\/\/)/i.test(src)) {
      try {
        if (!assetExists(new URL(src, "https://validator.local").pathname)) {
          report(post.rel, `Links: missing cover asset "${src}" (checked dist/ and public/)`);
        }
      } catch {
        report(post.rel, `Links: unparseable cover.src ${JSON.stringify(src)}`);
      }
    }
  }
}

// Pagefind fragments (decoded once for groups 6, 7 and 8) ----------------------------
const fragmentDir = path.join(dirs.dist, "pagefind", "fragment");
const fragmentFiles = listFiles(fragmentDir, (f) => f.endsWith(".pf_fragment"));
const fragments = fragmentFiles.map(decodeFragment);
for (const frag of fragments) {
  if (!frag.ok) report(frag.file, `Search/Draft isolation: ${frag.reason}`);
}

// Sitemaps, RSS and Markdown exports -------------------------------------------------
const sitemapFiles = fs.existsSync(dirs.dist)
  ? fs.readdirSync(dirs.dist).filter((f) => /^sitemap-.*\.xml$/.test(f) && f !== "sitemap-index.xml").sort().map((f) => path.join(dirs.dist, f))
  : [];
const sitemapXmls = sitemapFiles.map((f) => {
  try {
    return { file: f, text: fs.readFileSync(f, "utf8") };
  } catch (err) {
    report(f, `Publication: cannot read sitemap (${err.message})`);
    return { file: f, text: "" };
  }
});
const rssFile = path.join(dirs.dist, "rss.xml");
const rssText = fs.existsSync(rssFile) ? fs.readFileSync(rssFile, "utf8") : null;

const extractLocs = (xml) => [...xml.matchAll(/<loc>([\s\S]*?)<\/loc>/g)].map((m) => decodeEntities(m[1]).trim());
const pathnameOf = (value) => {
  try {
    return new URL(value, "https://validator.local").pathname;
  } catch {
    return value;
  }
};
const toArticleSlug = (urlPath) => {
  const m = /^\/articles\/(.+?)\/?$/.exec(urlPath);
  return m && !m[1].endsWith(".md") ? m[1] : null;
};

// Group 5: Publication parity --------------------------------------------------------
{
  const expectedArticlesSet = new Set(publishedIds);
  for (const p of published) {
    const htmlPath = path.join(dirs.dist, "articles", p.id, "index.html");
    const mdPath = path.join(dirs.dist, "articles", p.id + ".md");
    if (!existsFile(htmlPath)) report(htmlPath, `Publication: missing published article page /articles/${p.id}/`);
    if (!existsFile(mdPath)) {
      report(mdPath, `Publication: missing published Markdown export /articles/${p.id}.md`);
    } else {
      const md = fs.readFileSync(mdPath, "utf8").replace(/\r\n/g, "\n");
      const expectedHeading = `# ${p.data.title}`;
      if (md.startsWith("---") || !md.startsWith(expectedHeading + "\n") && md.trim() !== expectedHeading) {
        report(mdPath, `Publication: Markdown export must start with "# ${p.data.title}" without YAML frontmatter`);
      }
    }
  }
  // Unexpected article pages or markdown exports not in the published source set.
  const allDistArticleFiles = listFiles(path.join(dirs.dist, "articles"));
  for (const file of allDistArticleFiles) {
    const relToArticles = toPosix(path.relative(path.join(dirs.dist, "articles"), file));
    if (relToArticles === "index.html") continue;
    if (relToArticles.endsWith("/index.html")) {
      const id = relToArticles.slice(0, -"/index.html".length);
      if (!expectedArticlesSet.has(id)) {
        report(file, `Publication: unexpected article HTML route for unpublished or draft article "${id}"`);
      }
    } else if (relToArticles.endsWith(".md")) {
      const id = relToArticles.slice(0, -3);
      if (!expectedArticlesSet.has(id)) {
        report(file, `Publication: unexpected Markdown export for unpublished or draft article "${id}"`);
      }
    }
  }

  if (!articlesCatalog.found) {
    report(dirs.dist, "Publication: #articles-catalog script not found in generated HTML");
  } else if (articlesCatalog.data) {
    const urls = articlesCatalog.data.map((item) => item?.url).filter((u) => typeof u === "string");
    const actualUrls = new Set(urls);
    const missing = [...publishedUrls].filter((u) => !actualUrls.has(u));
    const extra = [...actualUrls].filter((u) => !publishedUrls.has(u));
    if (missing.length || extra.length || urls.length !== articlesCatalog.data.length) {
      report("#articles-catalog", `Publication: catalog article set differs from published source set (missing: ${missing.join(", ") || "none"}; unexpected: ${extra.join(", ") || "none"})`);
    }
    for (const item of articlesCatalog.data) {
      if (item && typeof item === "object" && "draft" in item) {
        report("#articles-catalog", 'Publication: catalog item contains forbidden "draft" publication flag');
      }
    }
  }

  // Expected discovery taxonomy destinations from published posts.
  const expectedDiscoveryUrls = new Set();
  for (const p of published) {
    const d = p.data;
    if (isNonEmptyString(d.category)) {
      expectedDiscoveryUrls.add(`/topics/categories/${slug(d.category)}/`);
      if (isNonEmptyString(d.subcategory)) {
        expectedDiscoveryUrls.add(`/topics/categories/${slug(d.category)}/${slug(d.subcategory)}/`);
      }
    }
    if (Array.isArray(d.tags)) {
      for (const tag of d.tags) if (isNonEmptyString(tag)) expectedDiscoveryUrls.add(`/topics/tags/${slug(tag)}/`);
    }
    if (isNonEmptyString(d.series)) expectedDiscoveryUrls.add(`/series/${d.series}/`);
  }
  if (!discoveryCatalog.found) {
    report(dirs.dist, "Publication: #discovery-catalog script not found in generated HTML");
  } else if (discoveryCatalog.data) {
    const urls = discoveryCatalog.data.map((item) => item?.url).filter((u) => typeof u === "string");
    const actual = new Set(urls);
    const missing = [...expectedDiscoveryUrls].filter((u) => !actual.has(u));
    const extra = [...actual].filter((u) => !expectedDiscoveryUrls.has(u));
    if (missing.length || extra.length) {
      report("#discovery-catalog", `Publication: discovery taxonomy set differs from published source set (missing: ${missing.join(", ") || "none"}; unexpected: ${extra.join(", ") || "none"})`);
    }
  }

  if (rssText === null) {
    report(rssFile, "Publication: rss.xml missing from dist/");
  } else {
    const rssLinks = [...rssText.matchAll(/<item>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<\/item>/g)].map((m) => pathnameOf(decodeEntities(m[1])));
    const rssArticleUrls = rssLinks.filter((p) => toArticleSlug(p) !== null).map((p) => normPathname(p));
    const rssSet = new Set(rssArticleUrls);
    const missing = [...publishedUrls].filter((u) => !rssSet.has(u));
    const extra = [...rssSet].filter((u) => !publishedUrls.has(u));
    if (missing.length || extra.length) {
      report(rssFile, `Publication: RSS article set differs from published source set (missing: ${missing.join(", ") || "none"}; unexpected: ${extra.join(", ") || "none"})`);
    }
  }

  if (!sitemapXmls.length) {
    report(dirs.dist, "Publication: sitemap-*.xml not found in dist/");
  } else {
    const sitemapPaths = sitemapXmls.flatMap((s) => extractLocs(s.text).map(pathnameOf));
    const sitemapArticles = new Set(sitemapPaths.filter((p) => toArticleSlug(p) !== null).map(normPathname));
    const missing = [...publishedUrls].filter((u) => !sitemapArticles.has(u));
    const extra = [...sitemapArticles].filter((u) => !publishedUrls.has(u));
    if (missing.length || extra.length) {
      report(sitemapFiles.join(", "), `Publication: sitemap article URLs differ from published source set (missing: ${missing.join(", ") || "none"}; unexpected: ${extra.join(", ") || "none"})`);
    }
  }
}

// Group 6: Draft isolation -----------------------------------------------------------
{
  const publishedTagLower = new Set(published.flatMap((p) => (Array.isArray(p.data.tags) ? p.data.tags : [])).map((t) => t.toLowerCase()));
  const publishedSubLower = new Set(published.map((p) => p.data.subcategory).filter(isNonEmptyString).map((s) => s.toLowerCase()));
  const publishedHeadingsLower = new Set(published.flatMap((p) => p.headings.map((h) => h.text.toLowerCase()).filter(Boolean)));

  const surfaces = [];
  for (const [file] of parsedHtml) {
    const text = fs.readFileSync(file, "utf8");
    surfaces.push({ label: `production HTML ${toPosix(path.relative(dirs.dist, file))}`, text });
  }
  surfaces.push({ label: "#articles-catalog", text: articlesCatalog.raw });
  surfaces.push({ label: "#discovery-catalog", text: discoveryCatalog.raw });
  if (rssText !== null) surfaces.push({ label: "rss.xml", text: rssText });
  for (const s of sitemapXmls) surfaces.push({ label: toPosix(path.relative(dirs.dist, s.file)), text: s.text });
  for (const file of listFiles(dirs.dist, (f) => f.endsWith(".md"))) {
    surfaces.push({ label: `Markdown export ${toPosix(path.relative(dirs.dist, file))}`, text: fs.readFileSync(file, "utf8") });
  }
  for (const frag of fragments) {
    if (frag.ok) surfaces.push({ label: `Pagefind fragment ${toPosix(path.relative(dirs.dist, frag.file))}`, text: frag.text });
  }

  for (const draft of drafts) {
    const d = draft.data;
    const tokens = [];
    if (draft.id) tokens.push({ kind: "draft ID", value: draft.id });
    if (isNonEmptyString(d.title)) tokens.push({ kind: "draft title", value: d.title.trim() });
    if (Array.isArray(d.tags)) {
      for (const tag of d.tags) {
        if (isNonEmptyString(tag) && !publishedTagLower.has(tag.toLowerCase())) {
          tokens.push({ kind: "draft-only tag", value: tag });
        }
      }
    }
    if (isNonEmptyString(d.subcategory) && !publishedSubLower.has(d.subcategory.toLowerCase())) {
      tokens.push({ kind: "draft-only subcategory", value: d.subcategory });
    }
    for (const h of draft.headings) {
      if (h.text && !publishedHeadingsLower.has(h.text.toLowerCase())) {
        tokens.push({ kind: "draft-only heading", value: h.text });
      }
    }
    for (const { kind, value } of tokens) {
      for (const surface of surfaces) {
        if (surface.text && surface.text.includes(value)) {
          report(draft.rel, `Draft isolation: ${kind} "${value}" leaked into ${surface.label}`);
        }
      }
    }
  }
}

// Group 7: Search index --------------------------------------------------------------
{
  const entryFile = path.join(dirs.dist, "pagefind", "pagefind-entry.json");
  if (!existsFile(entryFile)) {
    report(entryFile, "Search index: pagefind-entry.json missing from dist/pagefind/");
  } else {
    try {
      const entry = JSON.parse(fs.readFileSync(entryFile, "utf8"));
      const languages = entry?.languages ?? {};
      const keys = Object.keys(languages);
      if (keys.length !== 1 || keys[0] !== "en") {
        report(entryFile, `Search index: expected exactly one language "en", found [${keys.join(", ")}]`);
      } else {
        const pageCount = languages.en.page_count;
        if (pageCount !== published.length) {
          report(entryFile, `Search index: page_count ${pageCount} does not agree with published article count ${published.length}`);
        }
      }
    } catch (err) {
      report(entryFile, `Search index: cannot parse pagefind-entry.json (${err.message})`);
    }
  }

  const indexedUrls = [];
  for (const frag of fragments) {
    if (frag.ok && frag.url) indexedUrls.push(normPathname(pathnameOf(frag.url)));
  }
  const indexedSet = new Set(indexedUrls);
  const missingUrls = [...publishedUrls].filter((u) => !indexedSet.has(u));
  const extraUrls = [...indexedSet].filter((u) => !publishedUrls.has(u));
  if (missingUrls.length || extraUrls.length) {
    report(fragmentDir, `Search index: decoded Pagefind fragment URLs do not match published article URLs (missing: ${missingUrls.join(", ") || "none"}; unexpected: ${extraUrls.join(", ") || "none"})`);
  }
}

// Group 8: Showcase isolation --------------------------------------------------------
{
  const showcaseNeedle = "/dev/components";
  const devRouteFiles = listFiles(path.join(dirs.dist, "dev"));
  for (const f of devRouteFiles) {
    const rel = toPosix(path.relative(dirs.dist, f));
    if (rel.startsWith("dev/components")) {
      report(f, "Showcase isolation: /dev/components must not be generated in production dist/");
    }
  }
  for (const s of sitemapXmls) {
    if (s.text.includes(showcaseNeedle)) report(s.file, "Showcase isolation: /dev/components appears in sitemap XML");
  }
  if (rssText !== null && rssText.includes(showcaseNeedle)) {
    report(rssFile, "Showcase isolation: /dev/components appears in rss.xml");
  }
  if (articlesCatalog.raw.includes(showcaseNeedle)) {
    report("#articles-catalog", "Showcase isolation: /dev/components appears in #articles-catalog");
  }
  if (discoveryCatalog.raw.includes(showcaseNeedle)) {
    report("#discovery-catalog", "Showcase isolation: /dev/components appears in #discovery-catalog");
  }
  for (const frag of fragments) {
    if (frag.ok && (frag.text.includes(showcaseNeedle) || frag.url?.includes(showcaseNeedle))) {
      report(frag.file, "Showcase isolation: /dev/components appears in decompressed Pagefind fragment");
    }
  }
}

if (errors.length) {
  console.error(`Content validation failed with ${errors.length} error(s):`);
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}
console.log(
  `Content validation passed: ${published.length} published article(s), ${drafts.length} draft(s), ${fragmentFiles.length} Pagefind fragment(s), no draft or showcase leakage.`,
);
