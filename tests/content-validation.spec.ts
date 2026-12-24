import { test, expect } from "@playwright/test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = path.join(repoRoot, "scripts/validate-content.mjs");

function runValidator(args: string[]) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  return {
    status: result.status,
    output: `${result.stdout}\n${result.stderr}`,
  };
}

interface FixturePaths {
  content: string;
  dist: string;
  public: string;
  args: string[];
}

const DRAFT_TITLE = "Confidential Speculative Draft Title";
const DRAFT_TAG = "SecretDraftOnlyTag";
const DRAFT_HEADING = "Unpublished Latency Findings";

function writeFile(file: string, content: string | Buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

function makeFragment(payload: unknown) {
  const body = JSON.stringify(payload);
  return zlib.gzipSync(Buffer.concat([Buffer.from("pagefind_dcd"), Buffer.from(body)]));
}

function makeCatalogHtml(extraBody = "") {
  const catalog = [{ id: "alpha", url: "/articles/alpha/", title: "Alpha Guide" }];
  const discovery = [
    { kind: "category", title: "Machine Learning", url: "/topics/categories/machine-learning/" },
    { kind: "tag", title: "Optimization", url: "/topics/tags/optimization/" },
    { kind: "series", title: "alpha series", url: "/series/alpha-series/" },
  ];
  return [
    "<!doctype html><html><head><title>Fixture</title></head><body>",
    "<h1>Fixture Home</h1>",
    '<a href="/articles/alpha/">Alpha</a>',
    `<script type="application/json" id="articles-catalog">${JSON.stringify(catalog)}</script>`,
    `<script type="application/json" id="discovery-catalog">${JSON.stringify(discovery)}</script>`,
    extraBody,
    "</body></html>",
  ].join("\n");
}

function makeValidFixture(root: string): FixturePaths {
  const content = path.join(root, "content");
  const dist = path.join(root, "dist");
  const publicDir = path.join(root, "public");
  fs.mkdirSync(content, { recursive: true });
  fs.mkdirSync(dist, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });

  writeFile(
    path.join(content, "alpha.md"),
    [
      "---",
      "title: Alpha Guide",
      "description: A concise guide to alpha behavior.",
      "publishedAt: 2026-01-10",
      "category: Machine Learning",
      "tags: [Optimization]",
      "series: alpha-series",
      "seriesOrder: 1",
      "---",
      "",
      "## Alpha section",
      "",
      "Alpha body text explaining convergence.",
      "",
    ].join("\n"),
  );
  writeFile(
    path.join(content, "secret-notes.md"),
    [
      "---",
      `title: ${DRAFT_TITLE}`,
      "description: Unpublished working notes.",
      "publishedAt: 2026-02-10",
      "category: Secret Experiments",
      `tags: [${DRAFT_TAG}]`,
      "draft: true",
      "---",
      "",
      `## ${DRAFT_HEADING}`,
      "",
      "Private measurement notes.",
      "",
    ].join("\n"),
  );

  writeFile(path.join(publicDir, "pixel.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  writeFile(path.join(dist, "index.html"), makeCatalogHtml());
  writeFile(
    path.join(dist, "articles", "alpha", "index.html"),
    [
      "<!doctype html><html><head><title>Alpha Guide</title></head><body>",
      "<h1>Alpha Guide</h1>",
      '<h2 id="alpha-section">Alpha section</h2>',
      '<p><a href="/articles/alpha/#alpha-section">Jump</a></p>',
      '<img src="/pixel.png" alt="Single pixel">',
      "</body></html>",
    ].join("\n"),
  );
  writeFile(
    path.join(dist, "articles", "alpha.md"),
    "# Alpha Guide\n\n## Alpha section\n\nAlpha body text explaining convergence.\n",
  );
  writeFile(
    path.join(dist, "rss.xml"),
    '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Fixture</title><link>https://example.test/</link><item><title>Alpha Guide</title><link>https://example.test/articles/alpha/</link></item></channel></rss>',
  );
  writeFile(
    path.join(dist, "sitemap-0.xml"),
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.test/</loc></url><url><loc>https://example.test/articles/alpha/</loc></url></urlset>',
  );
  writeFile(
    path.join(dist, "pagefind", "pagefind-entry.json"),
    JSON.stringify({
      version: "1.6.0",
      languages: { en: { hash: "en_test", wasm: "en", page_count: 1 } },
    }),
  );
  writeFile(
    path.join(dist, "pagefind", "fragment", "en_test.pf_fragment"),
    makeFragment({
      url: "/articles/alpha/",
      content: "Alpha Guide Alpha section Alpha body text explaining convergence.",
      word_count: 8,
      filters: {},
      meta: { title: "Alpha Guide" },
      anchors: [],
    }),
  );

  return {
    content,
    dist,
    public: publicDir,
    args: ["--content", content, "--dist", dist, "--public", publicDir],
  };
}

function withFixture<T>(fn: (fixture: FixturePaths) => T): T {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sz-content-validation-"));
  try {
    return fn(makeValidFixture(tmp));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test.describe("content validator", () => {
  test("passes against the live repository build", () => {
    const result = runValidator([]);
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain("Content validation passed");
  });

  test("accepts a clean isolated fixture", () => {
    withFixture((fixture) => {
      const result = runValidator(fixture.args);
      expect(result.status, result.output).toBe(0);
    });
  });

  test("rejects malformed YAML with a frontmatter diagnostic", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.content, "broken.md"),
        [
          "---",
          'title: "Unclosed flow sequence',
          "tags: [alpha, beta",
          "category: Broken: :",
          "---",
          "",
          "## Body",
          "",
        ].join("\n"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Frontmatter: invalid YAML/i);
      expect(result.output).toMatch(/broken\.md/);
    });
  });

  test("rejects duplicate taxonomy slugs from distinct labels", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.content, "second.md"),
        [
          "---",
          "title: Second Guide",
          "description: Second post used to collide a category slug.",
          "publishedAt: 2026-03-01",
          "category: machine  learning",
          "---",
          "",
          "## Distinct section",
          "",
          "Body.",
          "",
        ].join("\n"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/duplicate taxonomy slug "machine-learning"/i);
    });
  });

  test("rejects duplicate subcategory slugs under one parent category", () => {
    withFixture((fixture) => {
      const base = fs.readFileSync(path.join(fixture.content, "alpha.md"), "utf8");
      writeFile(
        path.join(fixture.content, "alpha.md"),
        base.replace("category: Machine Learning", "category: Machine Learning\nsubcategory: Deep Learning"),
      );
      writeFile(
        path.join(fixture.content, "second.md"),
        [
          "---",
          "title: Second Guide",
          "description: Second post for subcategory slug collision.",
          "publishedAt: 2026-03-01",
          "category: Machine Learning",
          "subcategory: deep  learning",
          "---",
          "",
          "## Distinct section",
          "",
          "Body.",
          "",
        ].join("\n"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/duplicate taxonomy slug "deep-learning"/i);
    });
  });

  test("rejects a skipped heading level (H1 to H3) in generated HTML", () => {
    withFixture((fixture) => {
      const htmlPath = path.join(fixture.dist, "articles", "alpha", "index.html");
      const html = fs.readFileSync(htmlPath, "utf8").replace("<h2", "<h3").replace("</h2>", "</h3>");
      writeFile(htmlPath, html);
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/skipped heading level from H1 to H3/i);
    });
  });

  test("rejects a skipped heading level in article source body outside code fences", () => {
    withFixture((fixture) => {
      const mdPath = path.join(fixture.content, "alpha.md");
      const source = fs.readFileSync(mdPath, "utf8") + "\n#### Deep skipped section\n\nText.\n";
      writeFile(mdPath, source);
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/skipped heading level from H2 to H4/i);
    });
  });

  test("rejects missing local image and cover assets", () => {
    withFixture((fixture) => {
      const htmlPath = path.join(fixture.dist, "articles", "alpha", "index.html");
      writeFile(
        htmlPath,
        fs.readFileSync(htmlPath, "utf8").replace("/pixel.png", "/assets/missing-diagram.png"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/missing local asset.*missing-diagram\.png/i);
    });
  });

  test("rejects broken internal #hash links", () => {
    withFixture((fixture) => {
      const htmlPath = path.join(fixture.dist, "articles", "alpha", "index.html");
      writeFile(
        htmlPath,
        fs.readFileSync(htmlPath, "utf8").replace("#alpha-section", "#no-such-anchor"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/broken fragment.*no-such-anchor/i);
    });
  });

  test("rejects duplicate seriesOrder within one series", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.content, "beta.md"),
        [
          "---",
          "title: Beta Chapter",
          "description: Second chapter colliding on seriesOrder.",
          "publishedAt: 2026-01-12",
          "category: Machine Learning",
          "series: alpha-series",
          "seriesOrder: 1",
          "---",
          "",
          "## Beta section",
          "",
          "Body.",
          "",
        ].join("\n"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/duplicate seriesOrder 1 in series "alpha-series"/i);
    });
  });

  test("rejects draft title leakage in production HTML", () => {
    withFixture((fixture) => {
      writeFile(path.join(fixture.dist, "index.html"), makeCatalogHtml(`<p>${DRAFT_TITLE}</p>`));
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Draft isolation: draft title .* leaked into production HTML/i);
    });
  });

  test("rejects draft title and tag leakage in #articles-catalog", () => {
    withFixture((fixture) => {
      const htmlPath = path.join(fixture.dist, "index.html");
      const html = fs
        .readFileSync(htmlPath, "utf8")
        .replace('"title":"Alpha Guide"', `"title":"${DRAFT_TITLE} (${DRAFT_TAG})"`);
      writeFile(htmlPath, html);
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Draft isolation: draft title .*#articles-catalog/i);
      expect(result.output).toMatch(/Draft isolation: draft-only tag .*#articles-catalog/i);
    });
  });

  test("rejects draft leakage inside decompressed Pagefind fragments", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "pagefind", "fragment", "en_test.pf_fragment"),
        makeFragment({
          url: "/articles/alpha/",
          content: `Alpha Guide mentions ${DRAFT_TITLE} and ${DRAFT_HEADING}.`,
          word_count: 12,
          filters: {},
          meta: { title: "Alpha Guide" },
          anchors: [],
        }),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Draft isolation: draft title .*Pagefind fragment/i);
      expect(result.output).toMatch(/Draft isolation: draft-only heading .*Pagefind fragment/i);
    });
  });

  test("rejects draft leakage in RSS and Markdown exports", () => {
    withFixture((fixture) => {
      const rssPath = path.join(fixture.dist, "rss.xml");
      writeFile(rssPath, fs.readFileSync(rssPath, "utf8").replace("</channel>", `<item><title>${DRAFT_TAG}</title><link>https://example.test/</link></item></channel>`));
      const mdPath = path.join(fixture.dist, "articles", "alpha.md");
      writeFile(mdPath, fs.readFileSync(mdPath, "utf8") + `\n${DRAFT_HEADING}\n`);
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Draft isolation: draft-only tag .*rss\.xml/i);
      expect(result.output).toMatch(/Draft isolation: draft-only heading .*Markdown export/i);
    });
  });

  test("fails with a specific diagnostic when a Pagefind fragment cannot be gunzip-decoded", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "pagefind", "fragment", "en_test.pf_fragment"),
        Buffer.from("this is not a gzip stream"),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/fragment gunzip decompression failed/i);
    });
  });

  test("rejects showcase leakage in production dist files", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "dev", "components", "index.html"),
        "<!doctype html><html><body><h1>Component showcase</h1></body></html>",
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Showcase isolation:.*dev\/components/i);
    });
  });

  test("rejects showcase leakage in sitemap XML and Pagefind fragments", () => {
    withFixture((fixture) => {
      const sitemapPath = path.join(fixture.dist, "sitemap-0.xml");
      writeFile(
        sitemapPath,
        fs
          .readFileSync(sitemapPath, "utf8")
          .replace("</urlset>", "<url><loc>https://example.test/dev/components/</loc></url></urlset>"),
      );
      writeFile(
        path.join(fixture.dist, "pagefind", "fragment", "en_test.pf_fragment"),
        makeFragment({
          url: "/dev/components/",
          content: "Component showcase page",
          word_count: 4,
          filters: {},
          meta: {},
          anchors: [],
        }),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Showcase isolation: \/dev\/components appears in sitemap XML/i);
      expect(result.output).toMatch(/Showcase isolation: \/dev\/components appears in decompressed Pagefind fragment/i);
    });
  });

  test("R01: actual docs/article-template.mdx frontmatter parses and validates cleanly as a draft", () => {
    const templateFile = path.join(repoRoot, "docs", "article-template.mdx");
    const raw = fs.readFileSync(templateFile, "utf8");
    const match = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(raw);
    expect(match, "template has frontmatter").not.toBeNull();
    const data = parseYaml(match![1]);
    expect(data).toBeTruthy();
    expect(data.draft).toBe(true);
    expect(data.references[0].text).toContain("Adam: A Method");

    withFixture((fixture) => {
      writeFile(path.join(fixture.content, "copied-template.mdx"), raw);
      const result = runValidator(fixture.args);
      expect(result.status, result.output).toBe(0);
      expect(result.output).toContain("Content validation passed");
    });
  });

  test("R10: draft heading 'Search' causes no false positives and draft-only category 'Inference Experiments' fails", () => {
    withFixture((fixture) => {
      const draftPath = path.join(fixture.content, "secret-notes.md");
      const draftSrc = fs.readFileSync(draftPath, "utf8").replace(`## ${DRAFT_HEADING}`, "## Search");
      writeFile(draftPath, draftSrc);
      const passResult = runValidator(fixture.args);
      expect(passResult.status, passResult.output).toBe(0);
    });

    withFixture((fixture) => {
      const draftPath = path.join(fixture.content, "secret-notes.md");
      const draftSrc = fs
        .readFileSync(draftPath, "utf8")
        .replace("category: Secret Experiments", "category: Inference Experiments");
      writeFile(draftPath, draftSrc);
      writeFile(
        path.join(fixture.dist, "index.html"),
        makeCatalogHtml('<main><p>Inference Experiments</p><a href="/topics/categories/inference-experiments/">Topics</a></main>'),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Draft isolation: draft-only category "Inference Experiments"/i);
    });
  });

  test("R10: draft-only series, subcategory and tag destinations leak-detection covers catalogs, sitemaps and Pagefind", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.content, "draft-series.md"),
        [
          "---",
          'title: "Private Series Chapter"',
          "description: Private series draft.",
          "publishedAt: 2026-02-11",
          "category: Machine Learning",
          "subcategory: Private Subcategory",
          "tags: [PrivateSeriesTag]",
          "series: private-draft-series",
          "seriesOrder: 1",
          "draft: true",
          "---",
          "",
          "## Private series section",
          "",
        ].join("\n"),
      );
      // Inject draft-only series URL into discovery catalog and subcategory URL into sitemap.
      const htmlPath = path.join(fixture.dist, "index.html");
      const html = fs.readFileSync(htmlPath, "utf8").replace(
        '"url":"/series/alpha-series/"',
        '"url":"/series/private-draft-series/"',
      );
      writeFile(htmlPath, html);
      const sitemapPath = path.join(fixture.dist, "sitemap-0.xml");
      writeFile(
        sitemapPath,
        fs.readFileSync(sitemapPath, "utf8").replace(
          "</urlset>",
          "<url><loc>https://example.test/topics/categories/machine-learning/private-subcategory/</loc></url></urlset>",
        ),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/draft-only series.*destination leaked into .*#discovery-catalog|draft-only series.*leaked into .*#discovery-catalog/i);
      expect(result.output).toMatch(/draft-only subcategory.*destination leaked into .*sitemap-0\.xml/i);
    });
  });

  test("R11: validates non-first #articles-catalog instances and inspects sitemap-index.xml", () => {
    withFixture((fixture) => {
      // Put a bad #articles-catalog only in archive/index.html (index.html stays clean).
      const badCatalog = JSON.stringify([
        { id: "alpha", url: "/articles/alpha/", title: "Alpha Guide", draft: false },
      ]);
      const goodDiscovery = JSON.stringify([
        { kind: "category", title: "Machine Learning", url: "/topics/categories/machine-learning/" },
        { kind: "tag", title: "Optimization", url: "/topics/tags/optimization/" },
        { kind: "series", title: "alpha series", url: "/series/alpha-series/" },
      ]);
      writeFile(
        path.join(fixture.dist, "archive", "index.html"),
        [
          "<!doctype html><html><head><title>Archive</title></head><body>",
          "<h1>Archive</h1>",
          `<script type="application/json" id="articles-catalog">${badCatalog}</script>`,
          `<script type="application/json" id="discovery-catalog">${goodDiscovery}</script>`,
          "</body></html>",
        ].join("\n"),
      );
      const catalogResult = runValidator(fixture.args);
      expect(catalogResult.status).not.toBe(0);
      expect(catalogResult.output).toMatch(/archive\/index\.html: Publication: #articles-catalog item contains forbidden "draft" publication flag/);
    });

    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "sitemap-index.xml"),
        '<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>https://example.test/sitemap-0.xml</loc></sitemap><sitemap><loc>https://example.test/dev/components/</loc></sitemap></sitemapindex>',
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Showcase isolation: \/dev\/components appears in sitemap XML/i);
    });
  });

  test("R12: rejects extra unknown-format fragments, wrong cardinality and fragments missing URLs", () => {
    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "pagefind", "fragment", "en_extra.pf_fragment"),
        zlib.gzipSync(Buffer.from("unknown-format")),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/unsupported Pagefind fragment format: missing pagefind_dcd header/i);
      expect(result.output).toMatch(/Pagefind fragment cardinality 2 does not equal published article count 1/i);
    });

    withFixture((fixture) => {
      writeFile(
        path.join(fixture.dist, "pagefind", "fragment", "en_test.pf_fragment"),
        makeFragment({ content: "fragment with no url" }),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/missing required string "url" field/i);
    });
  });

  test("R14: rejects impossible dates, numeric tags and malformed #hash encoding with clean diagnostics", () => {
    withFixture((fixture) => {
      const mdPath = path.join(fixture.content, "alpha.md");
      writeFile(mdPath, fs.readFileSync(mdPath, "utf8").replace("publishedAt: 2026-01-10", "publishedAt: 2026-02-30"));
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Frontmatter: "publishedAt" must be a valid calendar date.*2026-02-30/);
      expect(result.output).not.toMatch(/\n\s+at\s+/);
    });

    withFixture((fixture) => {
      const mdPath = path.join(fixture.content, "alpha.md");
      writeFile(mdPath, fs.readFileSync(mdPath, "utf8").replace("tags: [Optimization]", "tags: [Optimization, 42]"));
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/"tags" must be an array of nonempty strings/);
      expect(result.output).not.toMatch(/TypeError:|\n\s+at\s+/);
    });

    withFixture((fixture) => {
      const htmlPath = path.join(fixture.dist, "articles", "alpha", "index.html");
      writeFile(
        htmlPath,
        fs.readFileSync(htmlPath, "utf8").replace("</body>", '<a href="#bad%">Bad</a></body>'),
      );
      const result = runValidator(fixture.args);
      expect(result.status).not.toBe(0);
      expect(result.output).toMatch(/Links: invalid percent-encoding in fragment.*#bad%/);
      expect(result.output).not.toMatch(/URIError:|\n\s+at\s+/);
    });
  });
});
