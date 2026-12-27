// Output sanitizers and input-name guards. Everything that is rendered from
// user content, or used as a file name, goes through here first.
//
// Rule zero elsewhere in the app: never assign innerHTML with raw input. These
// helpers are the second layer for the cases where markup is unavoidable
// (SVG previews, the Markdown pipeline) or where a string becomes a file name.
import { decodeHtmlEntities } from "./text.ts";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** HTML-escape a string for safe interpolation into markup. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ESCAPES[ch] ?? ch);
}

/**
 * URL that may go into href or src: relative references pass through, absolute
 * URLs only when http(s) or mailto. javascript:, data:, vbscript: and friends
 * return null.
 */
export function safeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  // Relative reference: no scheme at all, or an anchor/query/path start.
  if (/^[/#?]/.test(value) || !/^[a-z][a-z0-9+.-]*:/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return url.href;
    }
  } catch {
    // Unparseable absolute URL is rejected below.
  }
  return null;
}

/**
 * Strip active content from SVG text: script blocks, foreignObject, event
 * handler attributes, external references, comments, and DTD/entity
 * declarations. What survives is shapes, styles and internal fragment links.
 */
export function sanitizeSvg(svg: string): string {
  let out = svg;
  // Comments and declarations can smuggle payloads past naive parsers.
  out = out.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<!\s*DOCTYPE[^>]*>/gi, "");
  out = out.replace(/<!\s*ENTITY[^>]*>/gi, "");
  // Script and foreignObject go with their content.
  out = out.replace(/<script[\s\S]*?<\/script\s*>/gi, "");
  out = out.replace(/<script\b[^>]*\/?\s*>/gi, "");
  out = out.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "");
  // SMIL animation and event elements have no static-display purpose and can
  // set handlers at render time (<set attributeName="onload" to="alert(1)">),
  // which the on*= attribute rule above never sees. Drop them whole; a
  // dangling close tag left by malformed input is inert.
  out = out.replace(/<(animate|animateTransform|animateMotion|set|handler)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  out = out.replace(/<(animate|animateTransform|animateMotion|set|handler)\b[^>]*\/?>/gi, "");
  // Event handlers: on*="...", on*='...', on*=unquoted.
  out = out.replace(/\son[a-z-]+\s*=\s*"[^"]*"/gi, "");
  out = out.replace(/\son[a-z-]+\s*=\s*'[^']*'/gi, "");
  out = out.replace(/\son[a-z-]+\s*=\s*[^\s>]+/gi, "");
  // href/xlink:href: keep internal fragments and relative (local) references
  // such as image href="photo.png" — those stay on the user's machine and the
  // zero-egress policy blocks any fetch anyway. Any scheme (raw, decoded, or
  // entity/tab-obfuscated like "jav&#x09;ascript:") is dropped: no remote
  // loads, no script schemes.
  const keepHref = (url: string) => {
    const decoded = decodeHtmlEntities(url.trim()).replace(/[\s\x00-\x1f]/g, "");
    if (decoded.startsWith("#")) return true;
    // A scheme prefix of any kind (javascript:, data:, http:, mailto:, …)
    // means drop; a plain relative path has none.
    return !/^[a-z][a-z0-9+.-]*:/i.test(decoded);
  };
  out = out.replace(/\b(xlink:href|href)\s*=\s*"([^"]*)"/gi, (_m, attr: string, url: string) =>
    keepHref(url) ? ` ${attr}="${url}"` : "");
  out = out.replace(/\b(xlink:href|href)\s*=\s*'([^']*)'/gi, (_m, attr: string, url: string) =>
    keepHref(url) ? ` ${attr}='${url}'` : "");
  // javascript: in any remaining attribute value.
  out = out.replace(/\s[a-z-]+\s*=\s*"[\s\S]*?javascript:[^"]*"/gi, "");
  out = out.replace(/\s[a-z-]+\s*=\s*'[\s\S]*?javascript:[^']*'/gi, "");
  return out;
}

// Tags and attributes the Markdown preview may emit. Everything else is
// dropped; URLs in href/src must pass safeUrl. The Markdown renderer itself
// escapes first, so this is a guard against renderer bugs, not raw user HTML.
const HTML_ALLOWED_TAGS = new Set([
  "p", "br", "hr", "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "blockquote", "pre", "code", "em", "strong", "del",
  "a", "img", "table", "thead", "tbody", "tr", "th", "td", "span", "div",
]);
const HTML_VOID_TAGS = new Set(["br", "hr", "img"]);
const HTML_URL_ATTRS = new Set(["href", "src"]);
const HTML_PLAIN_ATTRS = new Set(["alt", "title", "class", "colspan", "rowspan", "start"]);

/** Filter an HTML fragment down to the allowlisted tags and attributes. */
export function sanitizeHtmlFragment(html: string): string {
  let out = html.replace(/<!--[\s\S]*?-->/g, "");
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g,
    (whole, rawName: string, rawAttrs: string) => {
      const name = rawName.toLowerCase();
      if (!HTML_ALLOWED_TAGS.has(name)) return "";
      if (whole.startsWith("</")) return `</${name}>`;
      if (HTML_VOID_TAGS.has(name)) return `<${name}>`;
      const attrs: string[] = [];
      const attrPattern = /([a-zA-Z-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let match: RegExpExecArray | null;
      while ((match = attrPattern.exec(rawAttrs)) !== null) {
        const attr = match[1].toLowerCase();
        const value = match[3] ?? match[4] ?? "";
        if (HTML_URL_ATTRS.has(attr)) {
          const safe = safeUrl(value);
          if (safe !== null) attrs.push(`${attr}="${escapeHtml(safe)}"`);
        } else if (HTML_PLAIN_ATTRS.has(attr)) {
          attrs.push(`${attr}="${escapeHtml(value)}"`);
        }
      }
      return `<${name}${attrs.length ? " " + attrs.join(" ") : ""}>`;
    });
  return out;
}

/**
 * Flatten an untrusted string into a safe file name: drops path components,
 * control characters and Windows-reserved names. Returns `fallback` when
 * nothing usable remains.
 */
export function safeFileName(raw: string, fallback = "file"): string {
  const last = raw.split(/[\\/]/).pop() ?? "";
  let name = last.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) name = `_${name}`;
  if (!name || name === "." || name === "..") name = fallback;
  return name.slice(0, 180);
}
