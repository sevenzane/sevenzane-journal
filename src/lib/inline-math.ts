import katex from "katex";

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeText(text: string): string {
  return text.replace(/[&<>"']/g, (char) => entities[char]);
}

// Only single dollars delimit component math. Consume escaped characters and
// double-dollar spans as text so they can't be mistaken for inline delimiters.
export function renderInlineMath(text: string): string {
  const spans = /\\.|\$\$[\s\S]*?\$\$|\$\$|\$(?!\s)((?:\\.|[^$\\\r\n])+?)(?<!\s)\$(?![\d$])/g;
  let html = "";
  let start = 0;
  for (const match of text.matchAll(spans)) {
    html += escapeText(text.slice(start, match.index));
    html += match[1] === undefined
      ? escapeText(match[0] === "\\$" ? "$" : match[0])
      : katex.renderToString(match[1], {
          throwOnError: true,
          displayMode: false,
          strict: "warn",
        });
    start = match.index + match[0].length;
  }
  return html + escapeText(text.slice(start));
}
