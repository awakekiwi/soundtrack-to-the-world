import { useCallback, useMemo, useState } from "react";
import type { Station } from "./stations";

const KEY = "stw.favourites.v1";

function read(): Station[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Station[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(list: Station[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: favourites last until the page closes */
  }
}

/**
 * Favourite stations, kept on this device. The whole station is saved (not
 * just its id), so a favourite found with "Dig deeper" is still on the globe
 * next time, even though it isn't in the usual station list.
 */
export function useFavorites() {
  const [favs, setFavs] = useState<Station[]>(read);
  const ids = useMemo(() => new Set(favs.map((s) => s.id)), [favs]);

  const toggle = useCallback((s: Station) => {
    setFavs((prev) => {
      const next = prev.some((x) => x.id === s.id) ? prev.filter((x) => x.id !== s.id) : [s, ...prev];
      write(next);
      return next;
    });
  }, []);

  /** Swap in a whole list (from your account on another device) */
  const replaceAll = useCallback((list: Station[]) => {
    write(list);
    setFavs(list);
  }, []);

  /** Smart favourites: put one in a folder, or give it a note */
  const update = useCallback((id: string, patch: { folder?: string; note?: string }) => {
    setFavs((prev) => {
      const next = prev.map((x) => {
        if (x.id !== id) return x;
        const y = { ...x, ...patch };
        if (!y.folder?.trim()) delete y.folder;
        else y.folder = y.folder.trim().slice(0, 30);
        if (!y.note?.trim()) delete y.note;
        else y.note = y.note.trim().slice(0, 140);
        return y;
      });
      write(next);
      return next;
    });
  }, []);

  /** What you've added to each favourite, by station id */
  const meta = useMemo(() => {
    const m = new Map<string, { folder?: string; note?: string }>();
    for (const s of favs) if (s.folder || s.note) m.set(s.id, { folder: s.folder, note: s.note });
    return m;
  }, [favs]);
  const folders = useMemo(() => [...new Set(favs.map((s) => s.folder).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b)), [favs]);

  return { favs, ids, toggle, replaceAll, update, meta, folders };
}
