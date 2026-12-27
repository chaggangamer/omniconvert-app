// App-wide state: language, theme, the network-tools switch, recents and
// favorites. All of it lives on this device.
import {
  createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode,
} from "react";
import { inDesktop } from "../lib/env.ts";
import { t, type Lang, type StringKey } from "../strings/index.ts";
import {
  clearAll, favoriteTools, forgetAll, forgetFavorites, forgetRecents, readPref, recentTools,
  rememberTool, toggleFavorite as flipFavorite, writePref, type KeyValue,
} from "./store.ts";

export type ThemePref = "system" | "light" | "dark";

type AppValue = {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: StringKey, params?: Record<string, string | number>) => string;
  theme: ThemePref;
  setTheme: (theme: ThemePref) => void;
  isDark: boolean;
  network: boolean;
  setNetwork: (allowed: boolean) => void;
  recents: string[];
  favorites: string[];
  remember: (id: string) => void;
  toggleFavorite: (id: string) => void;
  clearMemory: () => void;
  clearRecents: () => void;
  clearFavorites: () => void;
  clearAllData: () => void;
  desktop: boolean;
  /** Send a result file into the routing pipeline ("use in next tool"). */
  useResult: (file: File) => void;
  /** App sets this once on mount to register the real routing callback. */
  setUseResult: (fn: (file: File) => void) => void;
};

const AppContext = createContext<AppValue | null>(null);

function browserStorage(): KeyValue | null {
  try {
    return window.localStorage;
  } catch {
    return null; // Storage blocked: settings last for the session only.
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const store = useMemo(browserStorage, []);
  const desktop = useMemo(inDesktop, []);
  const [lang, setLangState] = useState<Lang>(() => (readPref(store, "lang") === "hi" ? "hi" : "en"));
  const [theme, setThemeState] = useState<ThemePref>(() => {
    const saved = readPref(store, "theme");
    // Dark is the product default (design spec, Phase 4); "system" stays a
    // valid explicit choice for people who want the OS to decide.
    return saved === "light" || saved === "dark" || saved === "system" ? saved : "dark";
  });
  const [network, setNetworkState] = useState(() => readPref(store, "network") === "on");
  const [isDark, setIsDark] = useState(() => theme !== "light");
  const [recents, setRecents] = useState<string[]>(() => recentTools(store));
  const [favorites, setFavorites] = useState<string[]>(() => favoriteTools(store));

  useEffect(() => {
    // No attribute means "follow the system"; shared/tokens.css covers both.
    if (theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setIsDark(theme === "dark" || (theme === "system" && media.matches));
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    writePref(store, "lang", next);
  }, [store]);
  const setTheme = useCallback((next: ThemePref) => {
    setThemeState(next);
    writePref(store, "theme", next);
  }, [store]);
  const setNetwork = useCallback((next: boolean) => {
    setNetworkState(next);
    writePref(store, "network", next ? "on" : "off");
  }, [store]);
  const remember = useCallback((id: string) => setRecents(rememberTool(store, id)), [store]);
  const toggleFavorite = useCallback((id: string) => setFavorites(flipFavorite(store, id)), [store]);
  const clearMemory = useCallback(() => {
    forgetAll(store);
    setRecents([]);
    setFavorites([]);
  }, [store]);
  const clearRecents = useCallback(() => {
    forgetRecents(store);
    setRecents([]);
  }, [store]);
  const clearFavorites = useCallback(() => {
    forgetFavorites(store);
    setFavorites([]);
  }, [store]);
  // Every preference goes too, so the app returns to its defaults.
  const clearAllData = useCallback(() => {
    clearAll(store);
    setRecents([]);
    setFavorites([]);
    setLangState("en");
    setThemeState("system");
    setNetworkState(false);
  }, [store]);
  const translate = useCallback(
    (key: StringKey, params?: Record<string, string | number>) => t(lang, key, params),
    [lang],
  );
  // Set by App so "use in next tool" can hand a result file to the same
  // routing pipeline as a drop. App registers it on mount.
  const [useResult, setUseResult] = useState<(file: File) => void>(() => () => {});

  const value = useMemo<AppValue>(() => ({
    lang, setLang, t: translate, theme, setTheme, isDark, network, setNetwork,
    recents, favorites, remember, toggleFavorite, clearMemory, clearRecents,
    clearFavorites, clearAllData, desktop, useResult, setUseResult,
  }), [
    lang, setLang, translate, theme, setTheme, isDark, network, setNetwork,
    recents, favorites, remember, toggleFavorite, clearMemory, clearRecents,
    clearFavorites, clearAllData, desktop, useResult, setUseResult,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
