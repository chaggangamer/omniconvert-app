import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, FolderOpen, Moon, Search, Settings2, Star, Sun, X } from "lucide-react";
import { listDropped, readDroppedFile } from "./lib/drops.ts";
import { applyFormat, type DonutItem } from "./desktop/dropPresets.ts";
import { formatBytes } from "./lib/files.ts";
import { sniff } from "./lib/sniff.ts";
import { pick, type StringKey } from "./strings/index.ts";
import { categories, findTool, tools as allTools, visibleTools } from "./tools/registry.ts";
import type { Tool } from "./tools/types.ts";
import { Notice } from "./ui/controls.tsx";
import { AppProvider, useApp } from "./ui/context.tsx";
import { registerUseResult } from "./lib/use-result.ts";
import { ErrorBoundary } from "./ui/ErrorBoundary.tsx";
import { CommandPalette } from "./ui/CommandPalette.tsx";
import { DropZone } from "./ui/DropZone.tsx";
import { ToolRunner } from "./ui/ToolRunner.tsx";
import { categoryHash, filterByTypes, parseHash, routeFile, toolHash } from "./ui/router.ts";

// The native-engine page only matters inside the desktop shell, so it is
// kept out of the web bundle.
const DesktopApp = lazy(() => import("./desktop/DesktopApp.tsx"));

const asset = (name: string) => `${import.meta.env.BASE_URL}${name}`;

function badgeKey(tool: Tool): StringKey | null {
  if (tool.status === "ready") return null;
  if (tool.network) return "tool.network";
  if (tool.status === "desktop") return "badge.desktop";
  if (tool.status.startsWith("gated:")) return "badge.gated";
  if (tool.status.startsWith("wont:")) return "badge.wont";
  return tool.status.startsWith("needs:") ? "badge.needs" : "badge.planned";
}

function ToolCard({ tool }: { tool: Tool }) {
  const app = useApp();
  const favorite = app.favorites.includes(tool.id);
  const badge = badgeKey(tool);
  return (
    <li className="tool-card" data-ready={tool.status === "ready"}>
      <a className="tool-card-link" href={toolHash(tool.id)}>
        <span className="tool-name">{pick(app.lang, tool.name)}</span>
        <span className="tool-summary">{pick(app.lang, tool.summary)}</span>
      </a>
      {(badge !== null || tool.status === "ready") && (
        <div className="tool-card-side">
          {badge && <span className="badge">{app.t(badge)}</span>}
          {tool.status === "ready" && (
            <button type="button" className="icon-button" aria-pressed={favorite}
              aria-label={app.t(favorite ? "tool.unfavorite" : "tool.favorite")}
              onClick={() => app.toggleFavorite(tool.id)}>
              <Star size={15} aria-hidden="true" fill={favorite ? "currentColor" : "none"} />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function ToolList({ title, list, layout, action }: {
  title: string; list: Tool[]; layout: "row" | "grid"; action?: ReactNode;
}) {
  if (list.length === 0) return null;
  return (
    <section className="tool-section">
      <div className="section-head">
        <h2 className="section-title">{title}</h2>
        {action}
      </div>
      <ul className={layout === "grid" ? "tool-grid" : "tool-row"}>{list.map((tool) => <ToolCard key={tool.id} tool={tool} />)}</ul>
    </section>
  );
}

function HomePage({ category, onFiles, onPick }: {
  category: string | null; onFiles: (files: File[]) => void;
  onPick: (files: File[], item: DonutItem) => void;
}) {
  const app = useApp();
  const { t } = app;
  const [typeQuery, setTypeQuery] = useState("");
  const shown = useMemo(() => visibleTools(allTools, app.network), [app.network]);
  const active = category !== null && (categories as string[]).includes(category) ? category : null;
  const typed = typeQuery.trim();
  const matching = typed ? filterByTypes(shown, typed) : shown;
  const scoped = active ? matching.filter((tool) => tool.category === active) : matching;
  const recents = app.recents.flatMap((id) => {
    const tool = matching.find((item) => item.id === id);
    return tool ? [tool] : [];
  });
  const favorites = matching.filter((tool) => app.favorites.includes(tool.id));
  const clearButton = (label: string, onClick: () => void) => (
    <button type="button" className="button button-quiet" aria-label={label} onClick={onClick}>{t("home.clear")}</button>
  );
  return (
    <>
      <h1 className="home-title">{t("app.tagline")}</h1>
      <DropZone onFiles={onFiles} onPick={onPick} />
      <ToolList title={t("home.recent")} list={recents} layout="row"
        action={recents.length > 0 ? clearButton(t("home.clearRecents"), app.clearRecents) : undefined} />
      <ToolList title={t("home.favorites")} list={favorites} layout="row"
        action={favorites.length > 0 ? clearButton(t("home.clearFavorites"), app.clearFavorites) : undefined} />
      <div className="type-filter">
        <input id="type-filter" className="type-filter-input" type="text" autoComplete="off" spellCheck={false}
          placeholder={t("home.filterPlaceholder")} aria-label={t("home.filterLabel")} value={typeQuery}
          onChange={(event) => setTypeQuery(event.target.value)} />
      </div>
      <nav className="tabs" aria-label={t("home.all")}>
        <a className={active === null ? "tab is-active" : "tab"} href={categoryHash(null)}
          aria-current={active === null ? "page" : undefined}>
          {t("home.all")} <span className="tab-count">{matching.filter((tool) => tool.status === "ready").length}</span>
        </a>
        {categories.map((id) => (
          <a key={id} className={active === id ? "tab is-active" : "tab"} href={categoryHash(id)}
            aria-current={active === id ? "page" : undefined}>
            {t(`category.${id}`)} <span className="tab-count">{matching.filter((tool) => tool.status === "ready" && tool.category === id).length}</span>
          </a>
        ))}
      </nav>
      <ToolList title={t("home.available")} list={scoped.filter((tool) => tool.status === "ready")} layout="grid" />
      {typed && scoped.length === 0 && <p className="type-empty muted">{t("dropzone.unknown", { names: typed })}</p>}
      {scoped.some((tool) => tool.status !== "ready") && (
        <details className="later">
          <summary>{t("home.later")} ({scoped.filter((tool) => tool.status !== "ready").length})</summary>
          <ul className="tool-grid">
            {scoped.filter((tool) => tool.status !== "ready").map((tool) => <ToolCard key={tool.id} tool={tool} />)}
          </ul>
        </details>
      )}
    </>
  );
}

function ToolPage({ id, files, nonce, presetFormat }: {
  id: string; files: File[]; nonce: number; presetFormat?: string;
}) {
  const app = useApp();
  const { t, lang, remember } = app;
  const tool = applyFormat(findTool(id), presetFormat);
  useEffect(() => {
    if (tool && tool.status === "ready") remember(tool.id);
  }, [tool, remember]);
  if (!tool) {
    return (
      <>
        <a className="back-link" href={categoryHash(null)}><ArrowLeft size={14} aria-hidden="true" />{t("nav.home")}</a>
        <Notice tone="info">{t("search.empty")}</Notice>
      </>
    );
  }
  const reason = tool.status === "desktop" ? t("tool.desktopOnly")
    : tool.status.startsWith("needs:") ? t("tool.needsPackage", { package: tool.status.slice("needs:".length) })
      : tool.status.startsWith("wont:") ? t("tool.wontFix", { reason: tool.status.slice("wont:".length) })
        : t("tool.planned");
  const formats = tool.input.length > 0
    ? [tool.input.join(", ").toUpperCase(), tool.output.join(", ").toUpperCase()].filter(Boolean).join(" to ")
    : "";
  return (
    <article className="tool-page">
      <a className="back-link" href={categoryHash(null)}><ArrowLeft size={14} aria-hidden="true" />{t("nav.home")}</a>
      <header className="tool-head">
        <h1 className="tool-title">{pick(lang, tool.name)}</h1>
        <p className="tool-summary">{pick(lang, tool.summary)}</p>
        <p className="tool-facts muted">
          {t(`category.${tool.category}`)}
          {formats && <> {formats}</>}
          {tool.network && <span className="badge">{t("tool.network")}</span>}
        </p>
      </header>
      {tool.status === "ready" && (
        <ErrorBoundary key={`${tool.id}:${nonce}`} homeHref={categoryHash(null)}
          labels={{ title: t("tool.crashTitle"), message: t("tool.crashBody"), home: t("nav.home") }}>
          <ToolRunner key={`${tool.id}:${nonce}`} tool={tool} files={files} />
        </ErrorBoundary>
      )}
      {tool.status !== "ready" && <Notice tone="info">{reason}</Notice>}
    </article>
  );
}

const SEARCH_KEYS = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "Cmd K" : "Ctrl K";

function SettingsPage() {
  const app = useApp();
  const { t, lang, setLang, theme, setTheme, network, setNetwork, clearMemory, clearAllData } = app;
  const [cleared, setCleared] = useState(false);
  const [armed, setArmed] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  // The confirm step expires, so a stray click cannot arm it forever.
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [armed]);

  const eraseAll = () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    // Capture the message before the wipe resets the language preference.
    const message = t("settings.allCleared");
    clearAllData();
    setArmed(false);
    setCleared(false);
    setDoneMessage(message);
  };

  return (
    <article className="tool-page">
      <a className="back-link" href={categoryHash(null)}><ArrowLeft size={14} aria-hidden="true" />{t("nav.home")}</a>
      <h1 className="tool-title">{t("nav.settings")}</h1>
      <section className="setting">
        <h2 className="setting-label" id="setting-theme">{t("settings.theme")}</h2>
        <div className="segmented" role="group" aria-labelledby="setting-theme">
          {(["system", "light", "dark"] as const).map((value) => (
            <button key={value} type="button" className="button button-quiet" aria-pressed={theme === value}
              onClick={() => setTheme(value)}>
              {t(`settings.theme.${value}`)}
            </button>
          ))}
        </div>
      </section>
      <section className="setting">
        <h2 className="setting-label" id="setting-lang">{t("settings.language")}</h2>
        <div className="segmented" role="group" aria-labelledby="setting-lang">
          <button type="button" className="button button-quiet" aria-pressed={lang === "en"} onClick={() => setLang("en")}>
            English
          </button>
          <button type="button" className="button button-quiet" aria-pressed={lang === "hi"} onClick={() => setLang("hi")}>
            हिन्दी
          </button>
        </div>
      </section>
      <section className="setting">
        <h2 className="setting-label" id="setting-network">{t("settings.network")}</h2>
        <p className="muted">{t("settings.networkHint")}</p>
        <button type="button" role="switch" className="switch" aria-checked={network} aria-labelledby="setting-network"
          onClick={() => setNetwork(!network)}>
          <span className="switch-knob" />
        </button>
      </section>
      <section className="setting">
        <h2 className="setting-label">{t("settings.data")}</h2>
        <div className="setting-row">
          <button type="button" className="button" onClick={() => { clearMemory(); setCleared(true); }}>
            {t("settings.reset")}
          </button>
          <button type="button" className={armed ? "button button-danger" : "button"} onClick={eraseAll}>
            {armed ? t("settings.clearAllConfirm") : t("settings.clearAll")}
          </button>
          {(cleared || doneMessage) && <span className="muted">{doneMessage ?? t("settings.cleared")}</span>}
        </div>
      </section>
      <section className="setting">
        <h2 className="setting-label" id="setting-shortcuts">{t("settings.shortcuts")}</h2>
        <dl className="shortcut-list" aria-labelledby="setting-shortcuts">
          <div className="shortcut"><dt><kbd>{SEARCH_KEYS}</kbd></dt><dd>{t("shortcut.palette")}</dd></div>
          <div className="shortcut"><dt><kbd>Esc</kbd></dt><dd>{t("shortcut.escape")}</dd></div>
          <div className="shortcut"><dt><kbd>↑</kbd> <kbd>↓</kbd></dt><dd>{t("shortcut.arrows")}</dd></div>
          <div className="shortcut"><dt><kbd>Enter</kbd></dt><dd>{t("shortcut.enter")}</dd></div>
          <div className="shortcut"><dt><kbd>Tab</kbd></dt><dd>{t("shortcut.tab")}</dd></div>
        </dl>
      </section>
      <section className="setting">
        <h2 className="setting-label">{t("settings.about")}</h2>
        <p className="muted">{t("settings.offline")}</p>
        <a className="text-link" href="#/privacy">{t("privacy.title")}</a>
      </section>
    </article>
  );
}

function PrivacyPage() {
  const app = useApp();
  const { t } = app;
  return (
    <article className="tool-page">
      <a className="back-link" href={categoryHash(null)}><ArrowLeft size={14} aria-hidden="true" />{t("nav.home")}</a>
      <h1 className="tool-title">{t("privacy.title")}</h1>
      <div className="privacy-text">
        <p className="muted">{t("privacy.local")}</p>
        <p className="muted">{t("privacy.account")}</p>
        <p className="muted">{t("privacy.network")}</p>
      </div>
    </article>
  );
}

function TopBar({ onSearch }: { onSearch: () => void }) {
  const app = useApp();
  const { t, lang, setLang, isDark, setTheme } = app;
  return (
    <header className="topbar">
      <a className="brand" href={categoryHash(null)}>
        <img src={asset("logo-mark.svg")} alt="" width="26" height="26" />
        <span className="brand-name">{t("app.name")}</span>
      </a>
      <button type="button" className="search-button" aria-label={t("search.placeholder")} onClick={onSearch}>
        <Search size={16} aria-hidden="true" />
        <span>{t("search.placeholder")}</span>
        <kbd>{SEARCH_KEYS}</kbd>
      </button>
      <div className="topbar-actions">
        <button type="button" className="icon-button" aria-label={t(isDark ? "theme.light" : "theme.dark")}
          onClick={() => setTheme(isDark ? "light" : "dark")}>
          {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <button type="button" className="button button-quiet lang-button" aria-label={t("lang.switch")}
          onClick={() => setLang(lang === "en" ? "hi" : "en")}>
          {lang === "en" ? "हिन्दी" : "English"}
        </button>
        {app.desktop && (
          <a className="icon-button" href="#/desktop" aria-label={t("nav.desktop")} title={t("nav.desktop")}>
            <FolderOpen size={18} aria-hidden="true" />
          </a>
        )}
        <a className="icon-button" href="#/settings" aria-label={t("nav.settings")} title={t("nav.settings")}>
          <Settings2 size={18} aria-hidden="true" />
        </a>
      </div>
    </header>
  );
}

async function detectedType(file: File): Promise<string | null> {
  try {
    return sniff(new Uint8Array(await file.slice(0, 16).arrayBuffer()))?.ext ?? null;
  } catch {
    return null; // Unreadable file: fall back to the name.
  }
}

function Shell() {
  const app = useApp();
  const { t } = app;
  const [hash, setHash] = useState(() => window.location.hash);
  const [palette, setPalette] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [dropped, setDropped] = useState<{ tool: string; files: File[]; nonce: number; format?: string } | null>(null);

  useEffect(() => {
    const update = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", update);
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPalette((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const route = useMemo(() => parseHash(hash), [hash]);

  // "Use in next tool": register the routing callback on the context so any
  // tool result can hand its file to the same pipeline as a drop. The
  // callback reads openFiles through a ref so registration happens once and
  // the context identity never churns.
  const openFilesRef = useRef<(files: File[]) => void>(() => {});
  useEffect(() => {
    registerUseResult((file: File) => openFilesRef.current([file]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- register once
  }, []);

  const openFiles = async (files: File[]) => {
    const targets = await Promise.all(files.map(async (file) =>
      routeFile(allTools, { ext: await detectedType(file), name: file.name })));
    const first = targets[0];
    if (first && targets.every((tool) => tool?.id === first.id)) {
      setDropped({ tool: first.id, files, nonce: Date.now() });
      setMessage(null);
      window.location.hash = toolHash(first.id);
      return;
    }
    const names = [...new Set(files.map((file) => {
      const extension = file.name.split(".").pop() ?? "";
      return file.name.includes(".") ? `.${extension.toLowerCase()}` : file.name;
    }))];
    setMessage(t(first ? "dropzone.mixed" : "dropzone.unknown", { names: names.join(", ") }));
  };
  openFilesRef.current = (files: File[]) => { void openFiles(files); };


  // A pick from the donut: open the preset's tool, preselecting its output.
  const openPreset = (files: File[], item: DonutItem) => {
    setDropped({ tool: item.toolId, files, nonce: Date.now(), format: item.format });
    setMessage(null);
    window.location.hash = toolHash(item.toolId);
  };

  // Desktop-only: the OS hands us dropped paths; the web shell needs contents.
  useEffect(() => {
    if (!app.desktop || route.page !== "home") return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void import("@tauri-apps/api/webview").then(({ getCurrentWebview }) => {
      getCurrentWebview().onDragDropEvent(async ({ payload }) => {
        if (disposed) return;
        if (payload.type === "drop" && payload.paths.length > 0) {
          try {
            // Paths are ignored: Rust recorded them, and the ids are all
            // JavaScript ever sees. Oversize entries point to the desktop app.
            const entries = await listDropped();
            const files: File[] = [];
            for (const entry of entries) {
              if (entry.size > 64 * 1024 * 1024) {
                setMessage(`${entry.name}: ${t("drop.tooBig", { size: formatBytes(entry.size) })}`);
                continue;
              }
              files.push(await readDroppedFile(entry));
            }
            if (files.length > 0) await openFiles(files);
          } catch (error) {
            setMessage(error instanceof Error ? error.message : String(error));
          }
        }
      }).then((unlisten) => {
        if (disposed) unlisten();
        else cleanup = unlisten;
      });
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [app.desktop, route.page]);

  if (route.page === "desktop" && app.desktop) {
    return (
      <Suspense fallback={null}>
        <DesktopApp />
      </Suspense>
    );
  }

  return (
    <div className="shell">
      <button type="button" className="skip-link" onClick={() => document.getElementById("main")?.focus()}>
        {t("a11y.skip")}
      </button>
      <TopBar onSearch={() => setPalette(true)} />
      {message && (
        <div className="shell-message">
          <Notice tone="info">{message}</Notice>
          <button type="button" className="icon-button" aria-label={t("a11y.close")} onClick={() => setMessage(null)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <main id="main" className="content" tabIndex={-1}>
        {route.page === "home" && <HomePage category={route.category} onFiles={(files) => void openFiles(files)} onPick={openPreset} />}
        {route.page === "tool" && (
          <ToolPage id={route.id} files={dropped?.tool === route.id ? dropped.files : []}
            nonce={dropped?.tool === route.id ? dropped.nonce : 0}
            presetFormat={dropped?.tool === route.id ? dropped.format : undefined} />
        )}
        {route.page === "settings" && <SettingsPage />}
        {route.page === "privacy" && <PrivacyPage />}
        {route.page === "desktop" && <Notice tone="info">{t("desktop.outside")}</Notice>}
      </main>
      <footer className="footer muted">
        <span>{t("settings.offline")}</span>
        <a className="text-link" href="#/privacy">{t("privacy.title")}</a>
      </footer>
      {palette && <CommandPalette tools={visibleTools(allTools, app.network)} onClose={() => setPalette(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
