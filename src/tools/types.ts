// The shape of a tool. The registry lists every tool and the page is rendered
// from these definitions, so a tool is data plus one run function.
import type { Lang, Text } from "../strings/index.ts";

export type Category = "convert" | "pdf" | "dev" | "design" | "media";
// "gated" marks a tool whose run function exists but only works where a
// runtime condition holds — data files installed, or a browser capability.
// The reason travels in the status string; gated tools never count as ready.
// "wont" marks a tool that will not be built at all — a real blocker such as
// a licence or a trust problem (docs/TOOLS_CLASSIFICATION.md); the reason
// travels in the status string.
export type Status = "ready" | "planned" | "desktop" | `needs:${string}` | `gated:${string}` | `wont:${string}`;
export type Option = { value: string; label: Text };

export type Field =
  | { type: "textarea"; id: string; label: Text; placeholder?: string }
  | { type: "text"; id: string; label: Text; placeholder?: string }
  | { type: "number"; id: string; label: Text; default?: number; min?: number; max?: number; step?: number }
  | { type: "select"; id: string; label: Text; options: Option[]; optionsFrom?: (values: Input) => Option[]; default: string }
  | { type: "toggle"; id: string; label: Text; default?: boolean }
  | { type: "file"; id: string; label: Text; accept: string[]; multiple?: boolean };

export type Output =
  | { kind: "text"; text: string; fileName?: string; mime?: string }
  | { kind: "html"; html: string; fileName?: string }
  | { kind: "file"; blob: Blob; fileName: string }
  | { kind: "files"; files: { blob: Blob; fileName: string }[] };

export type RunContext = {
  signal: AbortSignal;
  progress: (fraction: number) => void;
  /** UI language, so a tool can label its output in it. */
  lang: Lang;
};

/** Values by field id: strings, numbers, booleans, File or File[]. */
export type Input = Record<string, unknown>;

type RunFn = (input: Input, context: RunContext) => Output | Promise<Output>;

export interface Tool {
  id: string;
  name: Text;
  summary: Text;
  category: Category;
  input: string[];
  output: string[];
  /** "browser", "desktop", or the id of the native engine that does the work. */
  engine: string;
  runsIn: "browser" | "desktop";
  network: boolean;
  status: Status;
  /** Extensions (lower case, no dot) that route a dropped file to this tool. */
  accepts?: string[];
  fields?: Field[];
  run?: RunFn;
  /** Cheap text tools re-run on every change instead of using the Run button. */
  live?: boolean;
  /** Bytes a run may need at its worst, for the memory warning. */
  memory?: (input: Input) => number;
  /** One plain hint line under the fields ("video barely compresses in a ZIP"). */
  note?: Text;
  /** Specialised input UI rendered above the plain fields. */
  preview?: "crop";
}

/** An error with a message in both languages. Tool code throws this. */
export class ToolError extends Error {
  text: Text;
  constructor(en: string, hi: string) {
    super(en);
    this.name = "ToolError";
    this.text = { en, hi };
  }
}
