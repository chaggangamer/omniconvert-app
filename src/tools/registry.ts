// Every tool in one list. Ready tools come from their batch modules; the rest
// come from the catalog with the reason they are unavailable.
import { catalog } from "./catalog.ts";
import { dataTools } from "./data.ts";
import { archiveTools } from "./archives.ts";
import { extraTools } from "./extras-batch.ts";
import { mediaTools } from "./media.ts";
import { ocrTools } from "./ocr.ts";
import { videoTools } from "./video.ts";
import { sheetTools } from "./sheets.ts";
import { devTools } from "./devtools.ts";
import { generatorTools } from "./generators.ts";
import { numberTools } from "./numbers.ts";
import { parityTools } from "./parity.ts";
import { parityToolsB } from "./parity-b.ts";
import { parityToolsC } from "./parity-c.ts";
import { parityToolsD } from "./parity-d.ts";
import { parityToolsE } from "./parity-e.ts";
import { parityToolsF } from "./parity-f.ts";
import { parityToolsG } from "./parity-g.ts";
import { pdfTools } from "./pdf.ts";
import { regexTools } from "./regex.ts";
import { secretTools } from "./secret.ts";
import { textTools } from "./text.ts";
import type { Category, Tool } from "./types.ts";

const ready: Tool[] = [...textTools, ...dataTools, ...secretTools, ...regexTools, ...numberTools, ...pdfTools, ...devTools, ...generatorTools, ...archiveTools, ...sheetTools, ...mediaTools, ...ocrTools, ...parityTools, ...parityToolsB, ...parityToolsC, ...parityToolsD, ...parityToolsE, ...parityToolsF, ...parityToolsG, ...extraTools, ...videoTools];

const ORDER: Category[] = ["convert", "pdf", "media", "dev", "design"];

const rank = (tool: Tool) => ORDER.indexOf(tool.category) + (tool.status === "ready" ? 0 : ORDER.length);

/** All tools: the ready ones first, then by category, then by name. */
export const tools: Tool[] = [...ready, ...catalog].sort((left, right) =>
  rank(left) - rank(right) || left.name.en.localeCompare(right.name.en));

export const categories: Category[] = ORDER;

export function findTool(id: string): Tool | undefined {
  return tools.find((tool) => tool.id === id);
}

/** Tools to show. Network tools stay hidden until the user turns them on. */
export function visibleTools(list: Tool[], allowNetwork: boolean): Tool[] {
  return allowNetwork ? list : list.filter((tool) => !tool.network);
}
