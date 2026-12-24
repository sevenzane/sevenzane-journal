export type Locale = "en" | "zh-CN";
export type Copy = { en: string; zh: string };
export const normalizeLocale = (language: string): Locale =>
  language.toLowerCase().startsWith("zh") ? "zh-CN" : "en";
export const currentLocale = () =>
  normalizeLocale(document.documentElement.dataset.lang ?? "en");
export const pair = (en: string, zh: string): Copy => ({ en, zh });

// Only the server-rendered development badge needs this label.
export const draftLabel = pair("Draft", "草稿");

export const ui = {
  breadcrumb: pair("Breadcrumb", "面包屑导航"),
  footerNav: pair("Footer navigation", "页脚导航"),
  backToTop: pair("Back to top", "返回顶部"),
  readingProgress: pair("Reading progress", "阅读进度"),
  save: pair("Save", "收藏"),
  saved: pair("Saved", "已收藏"),
  bookmarked: pair("Bookmarked", "已收藏"),
  library: pair("Library", "个人收藏"),
  resumeReading: pair("Resume reading at {n}%?", "继续上次的阅读进度（{n}%）？"),
  resume: pair("Resume", "继续阅读"),
  dismiss: pair("Dismiss", "忽略"),
  copyMarkdown: pair("Copy Markdown", "复制 Markdown"),
  sourceFormat: pair(
    "Markdown/MDX source with title, without frontmatter",
    "含标题的 Markdown/MDX 源码，不含 frontmatter",
  ),
  downloadSource: pair("Download source", "下载源码"),
  sourceError: pair("Could not load the source.", "无法加载源码。"),
  manualCopy: pair("Copy the selected text", "请手动复制选中的文本"),
  cite: pair("Cite", "引用"),
  plainText: pair("Plain text", "纯文本"),
  bibtex: pair("BibTeX", "BibTeX"),
  print: pair("Print", "打印"),
  references: pair("References", "参考资料"),
  copyLink: pair("Copy section link", "复制章节链接"),
  manualLink: pair(
    "Copy the URL from the address bar",
    "请手动复制地址栏中的链接",
  ),
  continueReading: pair("Continue reading", "延伸阅读"),
  allArticles: pair("← All articles", "← 全部文章"),
  skipToContent: pair("Skip to main content", "跳到正文内容"),
  home: pair("Home", "首页"),
  articles: pair("Articles", "文章"),
  knowledgeTree: pair("Knowledge Tree", "知识目录"),
  toggleTree: pair("Toggle knowledge tree", "展开或收起知识目录"),
  resizeTree: pair("Resize knowledge tree", "调整知识目录宽度"),
  collapseTree: pair("Collapse knowledge tree", "收起知识目录"),
  collapseAll: pair("Collapse all folders", "收起全部文件夹"),
  revealCurrent: pair("Reveal current article", "定位当前文章"),
  filterTree: pair("Filter tree", "筛选目录"),
  treePlaceholder: pair("Filter tree…", "筛选目录…"),
  clear: pair("Clear", "清空"),
  toggleFolder: pair("Toggle folder", "展开或收起文件夹"),
  subcategories: pair("Subcategories", "子分类"),
  filterArticles: pair("Filter articles", "筛选文章"),
  filterPlaceholder: pair("Filter articles…", "筛选文章…"),
  filters: pair("Filters", "筛选条件"),
  removeFilter: pair("Remove filter: {n}", "移除筛选：{n}"),
  moreTags: pair("+{n} more", "展开更多 (+{n})"),
  fewerTags: pair("Show fewer", "收起标签"),
  sortBy: pair("Sort by", "排序方式"),
  newest: pair("Newest first", "最新发布"),
  oldest: pair("Oldest first", "最早发布"),
  recentlyUpdated: pair("Recently updated", "最近更新"),
  shortest: pair("Shortest reading time", "阅读时长（短→长）"),
  showing: pair("Showing {n} of {total}", "显示 {n} / {total} 篇"),
  clearFilters: pair("Clear filters", "清空筛选"),
  tagMatchHint: pair("Matches all selected tags", "匹配所有已选标签"),
  allCategories: pair("All", "全部"),
  noMatches: pair("No matching articles.", "没有符合条件的文章。"),
  resetFilters: pair("Reset filters", "重置筛选"),
  topics: pair("Topics", "主题"),
  series: pair("Series", "系列"),
  archive: pair("Archive", "归档"),
  exploreByTag: pair("Explore by tag", "按标签探索"),
  articlesLabel: pair("articles", "篇文章"),
  startSeries: pair("Start reading", "开始阅读"),
  continueSeries: pair("Continue reading", "继续阅读"),
  reviewSeries: pair("Review", "复习"),
  seriesProgress: pair("Learning progress", "学习进度"),
  seriesProgressOf: pair(
    "{n} of {total} chapters completed",
    "共 {total} 章，已完成 {n} 章",
  ),
  prerequisites: pair("Prerequisites", "先修要求"),
  completeChapter: pair("Chapter complete", "本章已完成"),
  archiveYears: pair("Jump to year", "跳转到年份"),
  about: pair("About", "关于"),
  main: pair("Main", "主导航"),
  menu: pair("Menu", "菜单"),
  search: pair("Search", "搜索"),
  theme: pair("Theme", "主题"),
  system: pair("System", "跟随系统"),
  light: pair("Light", "浅色"),
  dark: pair("Dark", "深色"),
  readingSettings: pair("Reading settings (Aa)", "阅读设置 (Aa)"),
  contentWidth: pair("Content width", "内容宽度"),
  narrow: pair("Narrow", "窄"),
  medium: pair("Medium", "中"),
  wide: pair("Wide", "宽"),
  full: pair("Full", "铺满"),
  narrower: pair("Decrease reading width", "减小阅读宽度"),
  wider: pair("Increase reading width", "增大阅读宽度"),
  resizeReader: pair("Drag to resize reading column", "拖动调整阅读栏宽度"),
  fontSize: pair("Font size", "字号"),
  leading: pair("Line height", "行距"),
  smaller: pair("Decrease font size", "减小字号"),
  larger: pair("Increase font size", "增大字号"),
  tighter: pair("Decrease line height", "减小行距"),
  looser: pair("Increase line height", "增大行距"),
  readingPreview: pair("Reading preview", "阅读预览"),
  previewText: pair(
    "A small step changes where the next one begins.",
    "每迈出一小步，下一步的起点也随之改变。",
  ),
  focusMode: pair("Focus Mode", "专注模式"),
  defaults: pair("Reset defaults", "恢复默认"),
  language: pair("Switch language: 中文", "切换界面语言：EN"),
  switchTo: pair("中文", "EN"),
  searchArticles: pair("Search articles", "搜索文章"),
  placeholder: pair("Search articles…", "搜索文章…"),
  close: pair("Close", "关闭"),
  searchHints: pair(
    "↑↓ Navigate · ↵ Open · Esc Close",
    "↑↓ 切换 · ↵ 打开 · Esc 关闭",
  ),
  hintNavigate: pair("Navigate", "切换"),
  hintOpen: pair("Open", "打开"),
  hintClose: pair("Close", "关闭"),
  matchCategory: pair("Category", "分类"),
  matchSubcategory: pair("Subcategory", "子分类"),
  matchTag: pair("Tag", "标签"),
  matchSeries: pair("Series", "系列"),
  treeSummary: pair(
    "{n} articles · {matches} direct matches",
    "{n} 篇文章 · {matches} 个直接匹配项",
  ),
  prompt: pair("Enter a word or phrase.", "输入关键词或短语。"),
  searching: pair("Searching…", "搜索中…"),
  found: pair("{n} found", "找到 {n} 条结果"),
  empty: pair("No results", "未找到结果"),
  unavailable: pair(
    "Search is unavailable. Please try again later.",
    "搜索暂不可用，请稍后再试。",
  ),
  featured: pair("Featured article", "精选文章"),
  latest: pair("Latest Articles", "最新文章"),
  all: pair("View all", "查看全部"),
  categories: pair("Categories", "分类"),
  tags: pair("Tags", "标签"),
  part: pair("Part {n}", "第 {n} 部分"),
  chapter: pair("{n} chapter", "共 {n} 章"),
  chapters: pair("{n} chapters", "共 {n} 章"),
  sample: pair("Sample", "示例"),
  focus: pair("Journal Focus", "期刊定位"),
  areas: pair("Research Areas", "研究领域"),
  projects: pair("Projects", "项目"),
  links: pair("Links", "链接"),
  missing: pair("Page not found", "页面未找到"),
  browse: pair("Browse articles →", "浏览文章 →"),
  updated: pair("Updated {n}", "更新于 {n}"),
  reading: pair("{n} min read", "{n} 分钟阅读"),
  toc: pair("On this page", "本页目录"),
  chapterNav: pair("Chapters", "章节导航"),
  previous: pair("← Previous", "← 上一章"),
  next: pair("Next →", "下一章 →"),
  code: pair("Code", "代码"),
  copy: pair("Copy", "复制"),
  copied: pair("Copied", "已复制"),
  manual: pair("Select code to copy", "手动复制"),
  loadingDiagram: pair("Loading diagram…", "正在渲染图表…"),
  loadingChart: pair("Loading chart…", "正在渲染图表…"),
  diagramUnavailable: pair("Diagram unavailable", "图表暂不可用"),
  diagram: pair("Diagram", "示意图"),
  simulator: pair("Gradient descent simulator", "梯度下降模拟器"),
  trajectory: pair(
    "Objective, trajectory and local tangent",
    "目标函数、迭代轨迹与局部切线",
  ),
  history: pair("Loss history", "损失历史"),
  objective: pair("Objective", "目标函数"),
  quadratic: pair("Quadratic · x²/2", "二次函数 · x²/2"),
  steep: pair("Steep bowl · 2x²", "陡峭抛物线 · 2x²"),
  doubleWell: pair("Double well · (x² − 1)²/4", "双势阱 · (x² − 1)²/4"),
  rate: pair("Learning rate η", "学习率 η"),
  beta: pair("Momentum β", "动量 β"),
  start: pair("Initial x₀", "初始值 x₀"),
  loss: pair("Loss by step · peak {n}", "逐步损失 · 峰值 {n}"),
  steps: pair("Step", "步数"),
  gradient: pair("Gradient", "梯度"),
  step: pair("Step", "单步"),
  play: pair("Play", "播放"),
  pause: pair("Pause", "暂停"),
  reset: pair("Reset", "重置"),
  diverging: pair("Diverging", "发散"),
  converged: pair("Converged", "已收敛"),
  limit: pair("Step limit", "达到步数上限"),
  oscillating: pair("Oscillating", "振荡"),
  running: pair("Running", "运行中"),
  ready: pair("Ready", "就绪"),
} satisfies Record<string, Copy>;
export type Key = keyof typeof ui;
export function translate(locale: Locale, key: Key, value?: number | string) {
  return ui[key][locale === "en" ? "en" : "zh"].replace(
    "{n}",
    String(value ?? ""),
  );
}
export function dateCopy(date: Date, updated = false): Copy {
  const format = (locale: Locale) => {
    const value = new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: locale === "en" ? "short" : "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(date);
    return updated ? translate(locale, "updated", value) : value;
  };
  return pair(format("en"), format("zh-CN"));
}
export function monthCopy(month: number): Copy {
  const format = (locale: Locale) =>
    new Intl.DateTimeFormat(locale, {
      month: locale === "en" ? "long" : "numeric",
      timeZone: "UTC",
    }).format(Date.UTC(2000, month, 1));
  return pair(format("en"), format("zh-CN"));
}
export function archiveDateCopy(date: Date): Copy {
  const months = [
    "JAN", "FEB", "MAR", "APR", "MAY", "JUN",
    "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
  ];
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  return pair(
    months[month] + " " + String(day).padStart(2, "0"),
    (month + 1) + "月" + day + "日",
  );
}
export function aria(key: Key) {
  return { "aria-label": ui[key].en, "data-zh-aria": ui[key].zh };
}
