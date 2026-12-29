#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { parse, stringify } from "yaml";

const defaultDir = fileURLToPath(new URL("../src/content/articles/", import.meta.url));
const help = `Create a private article draft. Run pnpm new:article in a terminal for prompts.
  pnpm new:article --slug notes/first-step --title "First step" --category "Machine Learning"
  pnpm new:article --list-taxonomy [--json]

Required: --slug <kebab-case/path> --title <text> --category <label>
Optional: --description <text> --subcategory <label> --tags <a,b> (repeatable)
          --series <id> --series-order <positive integer> (supply both)
          --lang <en> --format <md|mdx> (default mdx)
          --published-at <YYYY-MM-DD> (default today in UTC)
          --dir <articles directory> --dry-run -h, --help`;

function args() {
  const string = { type: "string" };
  const boolean = { type: "boolean" };
  return parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      slug: string, title: string, description: string, category: string,
      subcategory: string, tags: { ...string, multiple: true },
      series: string, "series-order": string, lang: string, format: string,
      "published-at": string, dir: string, "dry-run": boolean,
      "list-taxonomy": boolean, json: boolean, help: { ...boolean, short: "h" },
    },
  }).values;
}

// Keep in sync with src/lib/content.ts, which depends on Astro's virtual modules.
const slug = (name) =>
  name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

function label(labels, value, field) {
  const name = value?.trim();
  if (!name) throw Error(`${field} must be nonempty`);
  const key = slug(name);
  if (!key) throw Error(`${field} "${name}" produces an empty slug`);
  if (labels.has(key) && labels.get(key) !== name)
    throw Error(`${field} slug collision for "${name}". Use "${labels.get(key)}".`);
  labels.set(key, name);
  return name;
}

function group(map, key, Type) {
  if (!map.has(key)) map.set(key, new Type());
  return map.get(key);
}

function scan(dir) {
  const existingIds = new Set();
  const categories = new Map(), subcategories = new Map(), tags = new Map(), series = new Map();
  const entries = existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }) : [];
  for (const entry of entries) {
    if (!entry.isFile() || !/\.mdx?$/i.test(entry.name) || entry.name.startsWith(".")) continue;
    const file = path.join(entry.parentPath, entry.name);
    const rel = path.relative(dir, file).split(path.sep).join("/");
    const id = rel.replace(/\.(md|mdx)$/i, "").toLowerCase();
    existingIds.add(id);
    existingIds.add(id.replace(/\/index$/i, ""));
    try {
      const raw = readFileSync(file, "utf8");
      const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
      if (!match) throw Error("Missing YAML frontmatter");
      const data = parse(match[1]);
      const category = label(categories, data.category, "category");
      if (data.subcategory !== undefined)
        label(group(subcategories, category, Map), data.subcategory, "subcategory");
      for (const tag of data.tags ?? []) label(tags, tag, "tag");
      if (data.series) group(series, data.series, Set).add(data.seriesOrder);
    } catch (error) {
      throw Error(`${rel}: ${error.message}`);
    }
  }
  return { existingIds, categories, subcategories, tags, series };
}

const names = (labels) => [...labels.values()].sort();
const nextOrder = (orders) => Math.max(0, ...orders) + 1;

function listTaxonomy({ categories, subcategories, tags, series }, json) {
  const result = {
    categories: names(categories),
    subcategories: Object.fromEntries(names(categories).map((parent) =>
      [parent, names(subcategories.get(parent) ?? new Map())])),
    tags: names(tags),
    series: [...series.keys()].sort().map((id) => ({
      id, orders: [...series.get(id)].sort((a, b) => a - b), nextOrder: nextOrder(series.get(id)),
    })),
  };
  if (json) return console.log(JSON.stringify(result, null, 2));
  console.log("Categories and subcategories");
  for (const name of result.categories)
    console.log("  " + [name, ...result.subcategories[name]].join(" / "));
  console.log("Tags:", result.tags.join(", ") || "None");
  console.log("Series");
  for (const { id, nextOrder } of result.series) console.log(`  ${id} (next order: ${nextOrder})`);
}

async function prompt(options, taxonomy) {
  listTaxonomy(taxonomy, false);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    options.slug = await rl.question("Slug: ");
    options.title = await rl.question("Title: ");
    options.category = await rl.question("Category: ");
    const tags = await rl.question("Tags (comma-separated, optional): ");
    if (tags.trim()) options.tags = [tags];
    options.format = (await rl.question("Format [mdx]: ")).trim() || "mdx";
  } finally {
    rl.close();
  }
}

function metadata(options, taxonomy) {
  const title = options.title?.trim();
  if (!title) throw Error("--title must be nonempty");
  const description = (options.description ?? `Working notes on ${title}.`).trim();
  if (!description) throw Error("--description must be nonempty");
  const publishedAt = options["published-at"] ?? new Date().toISOString().slice(0, 10);
  const date = new Date(publishedAt);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(publishedAt) || !Number.isFinite(+date) ||
      date.toISOString().slice(0, 10) !== publishedAt)
    throw Error("--published-at must be a valid calendar date (YYYY-MM-DD)");
  const lang = options.lang ?? "en";
  if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(lang))
    throw Error("--lang must be a BCP-47 language tag such as en or zh-CN");
  const category = label(taxonomy.categories, options.category, "--category");
  const subcategory = options.subcategory === undefined ? undefined
    : label(group(taxonomy.subcategories, category, Map), options.subcategory, "--subcategory");
  const data = { title, description, publishedAt, category, subcategory, tags: [] };
  for (const raw of options.tags ?? []) {
    for (const part of raw.split(",")) {
      const tag = label(taxonomy.tags, part, "--tags");
      if (data.tags.includes(tag)) throw Error(`Duplicate tag "${tag}"`);
      data.tags.push(tag);
    }
  }
  const series = options.series, order = options["series-order"];
  if ((series === undefined) !== (order === undefined))
    throw Error("Provide --series and --series-order together");
  if (series !== undefined) {
    if (series.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(series))
      throw Error("--series must be a kebab-case ID of at most 160 characters");
    if (!/^[1-9]\d*$/.test(order) || !Number.isSafeInteger(Number(order)))
      throw Error("--series-order must be a positive integer");
    const orders = taxonomy.series.get(series);
    if (orders?.has(Number(order)))
      throw Error(`Duplicate seriesOrder ${order} in "${series}". Next order: ${nextOrder(orders)}.`);
    data.series = series;
    data.seriesOrder = Number(order);
  }
  if (lang !== "en") data.lang = lang;
  data.draft = true;
  return data;
}

function starter(frontmatter, format, nestedDepth) {
  const yaml = stringify(frontmatter, {
    lineWidth: 0, defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN",
  });
  const blocks = [`---\n${yaml}---`];
  if (format === "mdx") {
    const base = "../".repeat(2 + nestedDepth) + "components/content/";
    blocks.push(`import Callout from '${base}Callout.astro'`, `{/*
import ConceptCard from '${base}ConceptCard.astro'
import ComparisonTable from '${base}ComparisonTable.astro'
import ArchitectureDiagram from '${base}ArchitectureDiagram.astro'
import MermaidDiagram from '${base}MermaidDiagram'
import Chart from '${base}Chart'
import GradientDescentSimulator from '${base}GradientDescentSimulator'
import KnowledgeCheck from '${base}KnowledgeCheck.astro'
*/}`);
  }
  blocks.push("## Working draft overview", "What question does this article answer?");
  if (format === "mdx")
    blocks.push('<Callout type="note" title="Scope">\n  Define the assumptions behind the example.\n</Callout>');
  blocks.push("### Implementation notes", "Walk through one example with inputs, units and expected results.",
    "## Draft verification checklist",
    "- Check the example against its sources.\n- Preview the article on narrow and wide screens.");
  return blocks.join("\n\n") + "\n";
}

async function main() {
  const options = args();
  if (options.help) return console.log(help);
  if (options.json && !options["list-taxonomy"]) throw Error("--json requires --list-taxonomy");
  if (options.dir?.trim() === "") throw Error("--dir must be nonempty");
  const dir = path.resolve(options.dir ?? defaultDir);
  const taxonomy = scan(dir);
  if (options["list-taxonomy"]) return listTaxonomy(taxonomy, options.json);
  if (process.stdin.isTTY && process.stdout.isTTY && Object.keys(options).every((key) => key === "dir"))
    await prompt(options, taxonomy);
  const id = options.slug;
  if (!id || id.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(id))
    throw Error("--slug requires a lowercase kebab-case path of at most 160 characters. See --help.");
  if (/(^|\/)index$/.test(id)) throw Error("--slug cannot end with the reserved index segment");
  const format = options.format ?? "mdx";
  if (!["md", "mdx"].includes(format)) throw Error("--format must be md or mdx");
  const file = path.join(dir, id + "." + format);
  if (taxonomy.existingIds.has(id.toLowerCase()) || existsSync(file))
    throw Error(`Article "${id}" already exists. Choose another --slug.`);
  const body = starter(metadata(options, taxonomy), format, id.split("/").length - 1);
  if (options["dry-run"]) {
    console.log(`Dry run: ${file}\n\n${body}`);
  } else {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, body, { encoding: "utf8", flag: "wx" });
    console.log(`Created draft: ${file}`);
  }
  console.log(`Next steps:\n  ${options["dry-run"] ? "Run again without --dry-run. " : ""}Edit the draft and preview /articles/${id}/ with pnpm dev.
  Open /dev/components/ for snippets. Keep draft: true until approved.
  Run pnpm verify:publish and pnpm test before publishing.`);
}

try {
  await main();
} catch (error) {
  console.error("new:article:", error.message);
  process.exitCode = 1;
}
