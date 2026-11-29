#!/usr/bin/env node
/**
 * Builds public/data/stations.json: the whole Radio Browser directory,
 * trimmed to what the app uses, so the globe can show every station from
 * one compact, cacheable file instead of asking the directory page by page.
 *
 * Runs in the GitHub deploy workflow once a day (and on every push). You can
 * also run it locally:  node scripts/build-snapshot.mjs
 *
 * No dependencies: plain Node 18+.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, "../public/data/stations.json");

// RB_MIRRORS can override the servers (used for testing)
const MIRRORS = (process.env.RB_MIRRORS ||
  "https://de1.api.radio-browser.info,https://fi1.api.radio-browser.info,https://nl1.api.radio-browser.info,https://de2.api.radio-browser.info"
).split(",");
const PAGE = 10000;
const UA = "SoundtrackToTheWorld/1.0 (+https://github.com/awakekiwi/soundtrack-to-the-world)";

async function getPage(offset) {
  const qs = new URLSearchParams({
    hidebroken: "true",
    order: "clickcount",
    reverse: "true",
    limit: String(PAGE),
    offset: String(offset),
  });
  let lastErr;
  for (const base of MIRRORS) {
    try {
      const res = await fetch(`${base}/json/stations/search?${qs}`, { headers: { "User-Agent": UA } });
      if (res.ok) return await res.json();
      lastErr = new Error(`${base} answered ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const clip = (s, n) => (s || "").trim().slice(0, n);
const round = (n) => Math.round(n * 10000) / 10000;

function keep(s) {
  const url = s.url_resolved || "";
  if (!/^https?:\/\//.test(url) || s.lastcheckok === 0 || !(s.name || "").trim()) return false;
  const geo = s.geo_lat != null && s.geo_long != null && !(s.geo_lat === 0 && s.geo_long === 0);
  return geo || /^[A-Z]{2}$/i.test(s.countrycode || "");
}

// One row per station, as an array (no repeated field names), in this order.
// Kept lean so it downloads quickly: a station's logo and website are fetched
// only when you play it, the country name comes from its code, and "site" is
// just the memorable part of its web address (used to merge duplicates).
export const FIELDS = [
  "stationuuid", "name", "url_resolved", "site", "countrycode", "state",
  "geo_lat", "geo_long", "tags", "language", "codec", "bitrate", "votes", "hls",
];

// Hosting and social sites shared by many unrelated stations (keep in step
// with src/lib/dedupe.ts)
const SHARED_HOSTS = [
  "facebook", "fb", "instagram", "twitter", "youtube", "tiktok", "google", "linktr", "bit",
  "radio-browser", "tunein", "streema", "onlineradiobox", "mytuner-radio", "radio", "radiogarden",
  "zeno", "shoutcast", "icecast", "live365", "radioking", "streamtheworld", "streamguys1", "streamguys",
  "wixsite", "wordpress", "blogspot", "weebly", "github", "laut", "radionomy", "securenetsystems",
  "listen2myradio", "caster", "fastcast4u", "myradiostream", "radiojar", "airtime", "mixlr",
];

/** The memorable part of a web address: ice.bassdrive.net → "bassdrive" */
function siteName(url) {
  if (!url) return "";
  try {
    const parts = new URL(url).hostname.toLowerCase().replace(/^www\./, "").split(".");
    if (parts.length < 2) return "";
    const i = parts.length >= 3 && parts[parts.length - 2].length <= 3 ? parts.length - 3 : parts.length - 2;
    return SHARED_HOSTS.includes(parts[i]) ? "" : parts[i];
  } catch {
    return "";
  }
}

function toRow(s) {
  const geo = s.geo_lat != null && s.geo_long != null && !(s.geo_lat === 0 && s.geo_long === 0);
  return [
    s.stationuuid,
    clip(s.name, 120),
    s.url_resolved,
    siteName(s.homepage) || siteName(s.url_resolved),
    (s.countrycode || "").toUpperCase(),
    clip(s.state, 60),
    geo ? round(s.geo_lat) : null,
    geo ? round(s.geo_long) : null,
    (s.tags || "").split(",").map((t) => t.trim()).filter(Boolean).slice(0, 10).join(","),
    clip(s.language, 80),
    clip(s.codec, 12),
    s.bitrate || 0,
    s.votes || 0,
    s.hls ? 1 : 0,
  ];
}

async function main() {
  const started = Date.now();
  const rows = [];
  const seenUrl = new Set();
  let seen = 0;
  for (let offset = 0; ; offset += PAGE) {
    const page = await getPage(offset);
    seen += page.length;
    for (const s of page) {
      if (!keep(s) || seenUrl.has(s.url_resolved)) continue; // drop duplicate streams
      seenUrl.add(s.url_resolved);
      rows.push(toRow(s));
    }
    console.log(`  fetched ${seen} so far, keeping ${rows.length}`);
    if (page.length < PAGE) break;
    await new Promise((r) => setTimeout(r, 500)); // be gentle with a volunteer service
  }
  if (rows.length < 1000) throw new Error(`Only ${rows.length} stations: something's wrong, not overwriting`);

  const at = new Date().toISOString();
  const json = JSON.stringify({ v: 2, at, fields: FIELDS, rows });
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, json);
  // A tiny note beside it: lets the app show real download progress, and
  // tell whether the copy it saved last visit is still current
  await writeFile(resolve(dirname(OUT), "stations.meta.json"), JSON.stringify({ at, bytes: Buffer.byteLength(json), count: rows.length }));
  console.log(
    `Wrote ${rows.length} stations (from ${seen}) to public/data/stations.json: ` +
      `${(json.length / 1024 / 1024).toFixed(1)} MB raw, in ${((Date.now() - started) / 1000).toFixed(0)}s`
  );
}

main()
  .catch((e) => {
    // Never fail the deploy over this: the app falls back to loading the
    // directory directly when the snapshot isn't there
    console.warn("Snapshot not built:", e.message || e);
    process.exitCode = 0;
  })
  // Today's real clouds, from the satellite map (also never fails the build)
  .then(() => import("./build-clouds.mjs"));
