import { useCallback, useEffect, useRef, useState } from "react";
import { PROXY_URL } from "./config";
import type { Station } from "./stations";

export interface Track {
  title: string;
  artist: string | null;
  song: string | null;
  /** Album art, when the station sends a link to it */
  art?: string;
}

/**
 * Turns whatever a station puts in its title slot into a clean song and
 * artist. Most send "Artist - Song", but some (iHeart-run stations, for
 * one) pack in extra data like:
 *   Ella Langley - text="Choosin Texas" song_spot="M" length="00:03:47"
 *   amgArtworkURL="https://i.iheart.com/..." ...
 * where the song is in text="…" and there's a link to the album art.
 */
export function cleanTrack(raw: string): Track {
  const title = raw.trim();
  const attr = (k: string) => title.match(new RegExp(`\\b${k}="([^"]*)"`, "i"))?.[1]?.trim();

  if (/\b\w+="[^"]*"/.test(title)) {
    // Key="value" style
    // Whatever's left once every key="value" is taken out (usually the artist)
    const head = title.replace(/(^|\s)[\w.-]+="[^"]*"/g, " ").replace(/\s+/g, " ").trim();
    const song = attr("text") || attr("title") || attr("song") || null;
    let artist = attr("artist") || null;
    if (!artist && head) artist = head.replace(/\s*-\s*$/, "").trim() || null;
    let art = attr("amgArtworkURL") || attr("artworkURL") || attr("image") || attr("img") || undefined;
    if (art && !/^https:\/\//.test(art)) art = undefined;
    const clean = [artist, song].filter(Boolean).join(" - ") || head || title;
    return { title: clean, artist, song: song ?? (artist ? null : clean), art };
  }

  const i = title.indexOf(" - ");
  if (i > 0) return { title, artist: title.slice(0, i).trim(), song: title.slice(i + 3).trim() };
  return { title, artist: null, song: title };
}

/**
 * A show or DJ set rather than a song: "hosted by Jen Symmetry", "Live from
 * Minneapolis Nov 12"... Mix stations send these instead of track names.
 * Songs nearly always come as "Artist - Song", so only titles without that
 * split are checked.
 */
export function isShow(t: Track) {
  if (t.artist) return false;
  const x = t.title;
  return (
    /\b(hosted by|presented by|live from|live at|live with|live set|in the mix|mixed by|guest mix|on air|podcast|episode|ep\.?\s?\d+|broadcast)\b/i.test(x) ||
    /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)\.? \d{1,2}\b/i.test(x) ||
    /\b\d{1,2}[/.]\d{1,2}([/.]\d{2,4})?\b/.test(x)
  );
}

export interface HeardTrack extends Track {
  stationId: string;
  stationName: string;
  at: number;
}

const POLL_MS = 25000;
/** Checked more often while ad skip is on, to catch breaks quickly */
const AD_POLL_MS = 10000;
const SAVER_POLL_MS = 60000;
const LOG_KEY = "stw.heard.v1";
const LOG_MAX = 150;

function readLog(): HeardTrack[] {
  try {
    const raw = localStorage.getItem(LOG_KEY);
    // Tidy entries saved before titles were cleaned up
    return raw ? (JSON.parse(raw) as HeardTrack[]).map((h) => (/\w+="/.test(h.title) ? { ...h, ...cleanTrack(h.title) } : h)) : [];
  } catch {
    return [];
  }
}

function writeLog(log: HeardTrack[]) {
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
  } catch {
    /* storage unavailable: the list just won't survive a reload */
  }
}

/** Titles stations send for ads, idents and other in-between bits rather than songs */
export const AD_MARKER =
  /\b(spot ?block|spot break|commercial|advert(isement|ising)?s?|ad ?break|ads? block|break (start|end)|station ?id(ent)?|legal ?id|liners?|sweepers?|jingles?$|promos?$|sponsor(ed)?|traffic( and| &) weather|news ?(break|update|headlines)|top of (the )?hour|toth|news|interview|talkback|phone-?in|podcast|weather (update|report)|sport(s)? (update|report))\b/i;

/** An ad-break or ident marker, not a song. Only titles that aren't
 *  "Artist - Song" are checked, so "Sting - …" still counts as music. */
export const isAdMarker = (title: string) => !title.includes(" - ") && AD_MARKER.test(title);

// Some stations put their slogan or an ad in the title slot rather than a song
function looksLikeSong(title: string, station: Station) {
  const t = title.toLowerCase();
  if (t.length < 3) return false;
  if (t === station.name.toLowerCase()) return false;
  if (/^(unknown|-+|\.+|\s*)$/.test(t)) return false;
  // Markers stations send around ad breaks and station idents, e.g.
  // "Spot Block End", "Commercial Break", "Station ID", "Liner"
  return !isAdMarker(t);
}

/**
 * What's playing on the current station, read from the stream's own title
 * data through the helper Worker every ~25 seconds while it plays. Each new
 * song goes into a "tracks heard" list kept on this device.
 */
export function useNowPlaying(station: Station | null, playing: boolean, opts: { watchAds?: boolean; saver?: boolean } = {}) {
  const [track, setTrack] = useState<Track | null>(null);
  // The station has flagged that an ad break is on (only some do)
  const [adBreak, setAdBreak] = useState(false);
  // Data saver checks titles less often (unless ad skip needs them)
  const pollMs = opts.watchAds ? AD_POLL_MS : opts.saver ? SAVER_POLL_MS : POLL_MS;
  const saverRef = useRef(!!opts.saver);
  saverRef.current = !!opts.saver;
  const [log, setLog] = useState<HeardTrack[]>(readLog);
  const lastTitle = useRef<string | null>(null);
  // Stations that turned out not to send titles: don't keep asking
  const silent = useRef(new Set<string>());
  // This station doesn't share song names (or we can't read them)
  const [noTitles, setNoTitles] = useState(false);

  useEffect(() => {
    setTrack(null);
    setAdBreak(false);
    lastTitle.current = null;
    setNoTitles(!!station && (!PROXY_URL || !!station.hls || silent.current.has(station.id)));
  }, [station?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // HLS streams don't carry the title data this reads
    if (!PROXY_URL || !station || !playing || station.hls || silent.current.has(station.id)) return;
    let cancelled = false;
    let misses = 0;
    // Checks in a row with a title that isn't "Artist - Song" (the station's
    // name, a slogan, a show name): after two, offer another way to find out
    let songless = 0;
    const check = async () => {
      try {
        const res = await fetch(`${PROXY_URL}/meta?url=${encodeURIComponent(station.url)}`);
        const data = (await res.json()) as Partial<Track> & { error?: string };
        if (cancelled) return;
        if (!res.ok || !data.title) {
          // Nothing at all: say so straight away (and stop asking after two)
          setNoTitles(true);
          if (++misses >= 2) {
            silent.current.add(station.id);
            setNoTitles(true);
            window.clearInterval(timer);
          }
          return;
        }
        misses = 0;
        const t = cleanTrack(data.title);
        // Data saver: no album art downloads
        if (saverRef.current) delete t.art;
        setTrack(t);
        if (looksLikeSong(t.title, station) && t.artist && t.song) {
          songless = 0;
          setNoTitles(false);
        } else if (++songless >= 2) setNoTitles(true);
        // "Spot Block Start" → ads on; "Spot Block End" or a song → ads over
        if (isAdMarker(t.title)) setAdBreak(!/\b(end|ends|ended|over|finish(ed)?)\b/i.test(t.title));
        else if (looksLikeSong(t.title, station)) setAdBreak(false);
        if (t.title !== lastTitle.current) {
          lastTitle.current = t.title;
          if (looksLikeSong(t.title, station)) {
            setLog((prev) => {
              const next = [{ ...t, stationId: station.id, stationName: station.name, at: Date.now() }, ...prev].slice(0, LOG_MAX);
              writeLog(next);
              return next;
            });
          }
        }
      } catch {
        /* network blip: try again next round */
      }
    };
    check();
    const timer = window.setInterval(check, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [station, playing, pollMs]);

  const clearLog = useCallback(() => {
    setLog([]);
    writeLog([]);
  }, []);

  /** Swap in a whole list (from your account on another device) */
  const replaceLog = useCallback((list: HeardTrack[]) => {
    const capped = list.slice(0, LOG_MAX);
    writeLog(capped);
    setLog(capped);
  }, []);

  return { track, log, clearLog, replaceLog, adBreak, noTitles, enabled: !!PROXY_URL };
}

export function searchLinks(t: Track) {
  const q = encodeURIComponent([t.artist, t.song].filter(Boolean).join(" ") || t.title);
  return {
    youtube: `https://www.youtube.com/results?search_query=${q}`,
    bandcamp: `https://bandcamp.com/search?q=${q}`,
  };
}
