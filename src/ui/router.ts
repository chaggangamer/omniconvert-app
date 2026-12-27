// Routing on the URL hash, drop routing and search. Pure functions so they
// are tested without a DOM.
import type { Lang } from "../strings/index.ts";
import type { Tool } from "../tools/types.ts";

export type Route =
  | { page: "home"; category: string | null }
  | { page: "tool"; id: string }
  | { page: "settings" }
  | { page: "privacy" }
  | { page: "desktop" };

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Read a route from the URL hash. Unknown paths land on the home page. */
export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split(/[?&]/, 1)[0].split("/").filter(Boolean).map(decode);
  if (parts[0] === "tool" && parts[1]) return { page: "tool", id: parts[1] };
  if (parts[0] === "settings") return { page: "settings" };
  if (parts[0] === "privacy") return { page: "privacy" };
  if (parts[0] === "desktop") return { page: "desktop" };
  if (parts[0] === "category" && parts[1]) return { page: "home", category: parts[1] };
  return { page: "home", category: null };
}

export function toolHash(id: string): string {
  return `#/tool/${encodeURIComponent(id)}`;
}

export function categoryHash(category: string | null): string {
  return category ? `#/category/${encodeURIComponent(category)}` : "#/";
}

/**
 * The tool a dropped file should open: by the type read from its bytes first,
 * then by the extension in its name. Ready tools win over planned ones.
 */
export function routeFile(list: Tool[], file: { ext: string | null; name: string }): Tool | undefined {
  const declared = (file.name.split(".").pop() ?? "").toLowerCase();
  const wanted = [file.ext, declared].filter((ext): ext is string => Boolean(ext));
  const matches = list.filter((tool) => tool.accepts?.some((ext) => wanted.includes(ext)));
  return matches.find((tool) => tool.status === "ready") ?? matches[0];
}

/**
 * Filter tools by file type: a tool stays when any typed extension appears in
 * its accepted, input or output list. ".png" and "png" mean the same thing.
 */
export function filterByTypes(list: Tool[], query: string): Tool[] {
  const types = query.toLowerCase().split(/[\s,]+/).map((term) => term.replace(/^\./, "")).filter(Boolean);
  if (types.length === 0) return list;
  return list.filter((tool) => {
    const extensions = new Set([...(tool.accepts ?? []), ...tool.input, ...tool.output]);
    return types.some((type) => extensions.has(type));
  });
}

/** Rank tools against a query in either language. Every term must match somewhere. */export function searchTools(list: Tool[], query: string, lang: Lang): Tool[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const scored: { tool: Tool; score: number }[] = [];
  for (const tool of list) {
    const name = tool.name[lang].toLowerCase();
    const haystack = [tool.id.replace(/-/g, " "), tool.name.en, tool.name.hi, tool.summary.en, ...(tool.accepts ?? [])]
      .join(" ")
      .toLowerCase();
    let score = tool.status === "ready" ? 2 : 0;
    for (const term of terms) {
      if (name.startsWith(term)) score += 4;
      else if (name.includes(term)) score += 3;
      else if (haystack.includes(term)) score += 1;
      else {
        score = -1;
        break;
      }
    }
    if (score > 0) scored.push({ tool, score });
  }
  return scored
    .sort((left, right) => right.score - left.score || left.tool.name.en.localeCompare(right.tool.name.en))
    .map((item) => item.tool);
}
