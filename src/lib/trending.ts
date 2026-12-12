import { MIRRORS } from "./stations";
import { mergedInto } from "./dedupe";

/**
 * Trending: the stations whose listening is rising fastest right now, from
 * Radio Browser (counted across every app that uses it). Our own play counts
 * can be blended in later, once there are enough listeners.
 *
 * Returns station id → rank (0 = most trending). Fetched once an hour at most.
 */
const KEY = "stw.trending.v1";
const MAX_AGE = 60 * 60 * 1000;

type Row = { stationuuid: string; clicktrend: number; clickcount: number };

export async function loadTrending(): Promise<Map<string, number>> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || "null");
    if (saved && Date.now() - saved.at < MAX_AGE) return toMap(saved.ids);
  } catch {
    /* fetch fresh */
  }
  const qs = new URLSearchParams({ order: "clicktrend", reverse: "true", limit: "600", hidebroken: "true" }).toString();
  for (const base of MIRRORS) {
    try {
      const res = await fetch(`${base}/json/stations/search?${qs}`);
      if (!res.ok) continue;
      const rows = (await res.json()) as Row[];
      // Rising and actually listened to (a jump from 1 to 3 isn't a trend)
      const ids = rows
        .filter((r) => r.clicktrend > 0 && r.clickcount >= 5)
        .map((r) => mergedInto.get(r.stationuuid) ?? r.stationuuid);
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ids }));
      } catch {
        /* fine */
      }
      return toMap(ids);
    } catch {
      /* try the next mirror */
    }
  }
  return new Map();
}

function toMap(ids: string[]) {
  const m = new Map<string, number>();
  ids.forEach((id, i) => !m.has(id) && m.set(id, i));
  return m;
}
