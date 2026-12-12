import { useCallback, useEffect, useRef, useState } from "react";
import { PROXY_URL } from "./config";
import type { Station } from "./stations";
import { cleanTrack } from "./useNowPlaying";

/**
 * Song radar (Pro): name a few artists, and while the app is open it peeks
 * at what your favourite stations are playing. When one of them comes on,
 * you hear about it and can tune straight in.
 *
 * Each look is one small request to the helper Worker per station, so it's
 * kept gentle: only while the app is on screen, at most 10 stations a round,
 * a round every two minutes, and never in Data saver.
 */

const KEY = "stw.radar.v1";
const ROUND_MS = 2 * 60 * 1000;
const PER_ROUND = 10;

export interface RadarHit {
  artist: string;
  song: string | null;
  station: Station;
  at: number;
}

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Does this artist credit include one you're watching? ("Daft Punk feat. X" counts for Daft Punk) */
export function matchArtist(credit: string, watched: string[]): string | null {
  const c = ` ${norm(credit)} `;
  return watched.find((w) => norm(w) && c.includes(` ${norm(w)} `)) ?? null;
}

export function useRadar({
  on,
  favs,
  currentId,
  saver,
}: {
  /** Pro, and allowed to look */
  on: boolean;
  favs: Station[];
  currentId?: string;
  saver?: boolean;
}) {
  const [watched, setWatched] = useState<string[]>(read);
  const [hit, setHit] = useState<RadarHit | null>(null);
  const [hits, setHits] = useState<RadarHit[]>([]);
  const told = useRef(new Set<string>());
  const turn = useRef(0);
  const live = useRef({ favs, currentId, watched });
  live.current = { favs, currentId, watched };

  const save = (list: string[]) => {
    setWatched(list);
    try {
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch {
      /* fine */
    }
  };
  const add = useCallback((artist: string) => {
    const a = artist.trim().slice(0, 60);
    if (!a) return;
    const list = read();
    if (list.some((x) => norm(x) === norm(a))) return;
    save([...list, a].slice(-30));
  }, []);
  const remove = useCallback((artist: string) => save(read().filter((x) => x !== artist)), []);

  const active = on && !saver && !!PROXY_URL && watched.length > 0 && favs.length > 0;

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const round = async () => {
      if (document.hidden) return;
      const { favs, currentId, watched } = live.current;
      const pool = favs.filter((s) => !s.hls && s.url && s.id !== currentId);
      if (!pool.length) return;
      // Take turns through a long list of favourites
      const start = (turn.current * PER_ROUND) % pool.length;
      turn.current++;
      const batch = [...pool, ...pool].slice(start, start + Math.min(PER_ROUND, pool.length));
      for (const s of batch) {
        if (cancelled) return;
        try {
          const res = await fetch(`${PROXY_URL}/meta?url=${encodeURIComponent(s.url)}`);
          if (!res.ok) continue;
          const data = (await res.json()) as { title?: string };
          if (!data.title) continue;
          const t = cleanTrack(data.title);
          const who = t.artist ? matchArtist(t.artist, watched) : null;
          const key = `${s.id}|${t.title}`;
          if (who && !told.current.has(key)) {
            told.current.add(key);
            const h = { artist: t.artist ?? who, song: t.song, station: s, at: Date.now() };
            setHit(h);
            setHits((prev) => [h, ...prev].slice(0, 20));
          }
        } catch {
          /* that station didn't answer: next */
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    };
    const first = window.setTimeout(round, 8000);
    const timer = window.setInterval(round, ROUND_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [active]);

  return { watched, add, remove, hit, clearHit: () => setHit(null), hits, active, possible: !!PROXY_URL };
}
