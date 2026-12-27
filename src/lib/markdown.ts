// A small, strict Markdown renderer. Text is escaped before any markup is
// added, so only this function's own tags ever reach the page.
import { escapeHtml, safeUrl } from "./sanitize.ts";

function inline(text: string): string {
  let value = escapeHtml(text);
  value = value.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);
  value = value.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  value = value.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  value = value.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  value = value.replace(/!\[([^\]]*)\]\(([^()\s]+)\)/g, (m, alt: string, url: string) => {
    const safe = safeUrl(url);
    return safe === null ? m : `<img src="${escapeHtml(safe)}" alt="${alt}">`;
  });
  value = value.replace(/\[([^\]]+)\]\(([^()\s]+)\)/g, (m, label: string, url: string) => {
    const safe = safeUrl(url);
    return safe === null ? m : `<a href="${escapeHtml(safe)}">${label}</a>`;
  });
  return value;
}

const isListItem = (line: string) => /^[-*]\s+/.test(line) || /^\d+\.\s+/.test(line);

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    if (/^```\w*\s*$/.test(line)) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1; // skip the closing fence, or run out of lines
      out.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push("<hr>");
      index += 1;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoted.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      out.push(`<blockquote><p>${inline(quoted.join("\n")).replace(/\n/g, "<br>")}</p></blockquote>`);
      continue;
    }
    if (isListItem(line)) {
      const ordered = /^\d+\.\s/.test(line);
      const items: string[] = [];
      while (index < lines.length && isListItem(lines[index])) {
        items.push(inline(lines[index].replace(/^([-*]|\d+\.)\s+/, "")));
        index += 1;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>${items.map((item) => `<li>${item}</li>`).join("")}</${tag}>`);
      continue;
    }
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() !== "" && !isListItem(lines[index])
      && !/^(#{1,6}\s|>|```)/.test(lines[index])) {
      paragraph.push(lines[index]);
      index += 1;
    }
    out.push(`<p>${inline(paragraph.join("\n")).replace(/\n/g, "<br>")}</p>`);
  }
  return out.join("\n");
}
