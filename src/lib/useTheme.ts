import { useEffect, useState } from "react";

export type ThemeMode = "auto" | "light" | "dark";
const KEY = "stw.theme";
const NIGHT = "#0d1020", DAY = "#f7f4ee";

function load(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "auto") return v;
  } catch { /* storage blocked */ }
  return "auto";
}

/** Light / dark / follow the device. index.html applies the saved choice
 *  before the first paint, so there is no flash; this keeps it in step */
export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(load);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const light = mode === "light" || (mode === "auto" && !!mq?.matches);
      document.documentElement.classList.toggle("light", light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? DAY : NIGHT);
    };
    apply();
    if (mode !== "auto" || !mq) return;
    mq.addEventListener?.("change", apply);
    return () => mq.removeEventListener?.("change", apply);
  }, [mode]);
  const setMode = (m: ThemeMode) => {
    setModeState(m);
    try { localStorage.setItem(KEY, m); } catch { /* ignore */ }
  };
  return { mode, setMode };
}
