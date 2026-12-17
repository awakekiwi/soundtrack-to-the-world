import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRadar } from "@/lib/useRadar";
import { hasPendingParty, useParty } from "@/lib/useParty";
import { PartyPill, ReactionLayer } from "@/components/PartyPill";
import { loadTrending } from "@/lib/trending";
import type { BeatSensitivity } from "@/lib/beat";
import { Loader2, RotateCw } from "lucide-react";
import {
  EMPTY_FILTERS,
  FAMILIES,
  GEM_MAX_CLICKS,
  filtersActive,
  haversineKm,
  loadStations,
  stationDetails,
  FAMILY_BY_ID,
  matches,
  searchDirectory,
  topLanguages,
  type FamilyId,
  type Filters,
  type Station,
  type StationSource,
} from "@/lib/stations";
import { useRadio } from "@/lib/useRadio";
import { useNowPlaying } from "@/lib/useNowPlaying";
import { useRecorder } from "@/lib/useRecorder";
import { useFavorites } from "@/lib/useFavorites";
import { useMyStations } from "@/lib/useMyStations";
import AddStationDialog from "@/components/AddStationDialog";
import AccountMenu from "@/components/AccountMenu";
import { useAccount, useCloudSync } from "@/lib/useAccount";
import { GOOGLE_AUTH_ON } from "@/lib/config";
import TracksPanel from "@/components/TracksPanel";
import LoadingQuote from "@/components/LoadingQuote";
import { useLoved } from "@/lib/useLoved";
import { useSleep } from "@/lib/useSleep";
import { useAlarm } from "@/lib/useAlarm";
import { useTheme } from "@/lib/useTheme";
import { IS_NATIVE, SITE, dataUrl } from "@/lib/native";
import { MediaSession } from "@capgo/capacitor-media-session";
import TimersPanel from "@/components/TimersPanel";
import { CastButton, CastPill } from "@/components/CastButton";
import { useCast } from "@/lib/useCast";
import { hasPendingInvite, useFriends, type Friend } from "@/lib/useFriends";
import FriendsPanel from "@/components/FriendsPanel";
import { FriendsButton } from "@/components/CastButton";
import { usePro } from "@/lib/pro";
import ProPanel, { SmallPrint } from "@/components/ProPanel";
import CountIntro, { OnAirLamp, introDone } from "@/components/CountIntro";
import { mergedInto } from "@/lib/dedupe";
import { clearSharedParam, sharedStationId } from "@/lib/share";
import { Notice, RecordingConsent, RecordingPill, REC_OK_KEY } from "@/components/RecordingPill";
import PlayerBar from "@/components/PlayerBar";
import TunePanel from "@/components/TunePanel";
import type { FlyTarget } from "@/components/Globe";

// three.js is big; let the panels and player paint first
const Globe = lazy(() => import("@/components/Globe"));

const random = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

export default function App() {
  const theme = useTheme();
  const [loaded, setLoaded] = useState<Station[]>([]);
  const favorites = useFavorites();
  const myStations = useMyStations();
  const [adding, setAdding] = useState(false);
  // Bumped when the globe is touched, so the panel can fold away on phones
  const [globeTouch, setGlobeTouch] = useState(0);
  // Your own stations and favourites always sit on the globe, even ones
  // that aren't in the usual list
  const stations = useMemo(() => {
    const have = new Set(loaded.map((s) => s.id));
    const extra = [...myStations.mine, ...favorites.favs].filter((s) => !have.has(s.id) && (have.add(s.id), true));
    return extra.length ? [...loaded, ...extra] : loaded;
  }, [loaded, favorites.favs, myStations.mine]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  // How much of the station list has downloaded (0–1), on a first visit
  const [progress, setProgress] = useState(0);
  // "snapshot": the whole directory is already loaded, so no Dig deeper
  const [source, setSource] = useState<StationSource>("directory");
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const f = useDeferredValue(filters);
  const filtering = filtersActive(f);

  const [fly, setFly] = useState<FlyTarget | null>(null);
  const flyId = useRef(0);
  const history = useRef<Station[]>([]);
  const played = useRef(new Set<string>());
  const [canGoBack, setCanGoBack] = useState(false);

  const [drift, setDrift] = useState(false);
  const [driftMinutes, setDriftMinutes] = useState(5);
  const [driftStart, setDriftStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());

  const [deepSearching, setDeepSearching] = useState(false);
  const [deepNote, setDeepNote] = useState<string | null>(null);

  // ---- loading -----------------------------------------------------------
  const load = useCallback(() => {
    setLoadState("loading");
    setProgress(0);
    loadStations(
      (list, done, from) => {
        setLoaded(list);
        setSource(from);
        if (done) setLoadState("ready");
      },
      (p) => setProgress(p)
    ).catch(() => setLoadState("error"));
  }, []);
  useEffect(load, [load]);

  // Trending: fetched the first time it's switched on (then hourly)
  const [trend, setTrend] = useState<Map<string, number> | undefined>();
  useEffect(() => {
    if (!f.trending || trend) return;
    loadTrending().then(setTrend);
  }, [f.trending, trend]);

  // ---- filtering ---------------------------------------------------------
  const { matchMask, matched } = useMemo(() => {
    const mask = new Uint8Array(stations.length);
    const list: Station[] = [];
    stations.forEach((s, i) => {
      if (matches(s, f, favorites.ids, trend)) {
        mask[i] = 1;
        list.push(s);
      }
    });
    // Trending lists the fastest-rising first
    if (f.trending && trend) list.sort((a, b) => (trend.get(a.id) ?? 1e9) - (trend.get(b.id) ?? 1e9));
    return { matchMask: mask, matched: list };
  }, [stations, f, favorites.ids, trend]);

  // Family chip counts reflect the other filters (so "Jazz 312" means 312
  // jazz stations in the chosen language, say)
  const familyCounts = useMemo(() => {
    const counts = Object.fromEntries(FAMILIES.map((x) => [x.id, 0])) as Record<FamilyId, number>;
    const others = { ...f, families: [] };
    for (const s of stations) if (matches(s, others, favorites.ids, trend)) counts[s.family]++;
    return counts;
  }, [stations, f, favorites.ids, trend]);

  const languages = useMemo(() => topLanguages(stations), [stations]);

  // ---- picking the next station -----------------------------------------
  const pool = () => (filtersActive(filtersRef.current) ? matchedRef.current : stationsRef.current);
  const stationsRef = useRef(stations);
  stationsRef.current = stations;
  const matchedRef = useRef(matched);
  matchedRef.current = matched;
  const filtersRef = useRef(f);
  filtersRef.current = f;

  const unplayed = (list: Station[], extra?: string) => {
    const fresh = list.filter((s) => !played.current.has(s.id) && s.id !== extra);
    if (fresh.length) return fresh;
    // Heard everything in the pool: start the round again
    played.current.clear();
    return list.filter((s) => s.id !== extra);
  };

  /** Along the dial: the nearest station you haven't heard yet */
  const pickNear = (from: Station | null): Station | undefined => {
    const list = unplayed(pool(), from?.id);
    if (!list.length) return undefined;
    if (!from) return random(list);
    let best = list[0];
    let bestD = Infinity;
    for (const s of list) {
      const d = haversineKm(from.lat, from.lon, s.lat, s.lon);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  };

  /** Drift: a journey. Hop a few hundred to a few thousand km. */
  const pickDrift = (from: Station | null): Station | undefined => {
    const list = unplayed(pool(), from?.id);
    if (!list.length) return undefined;
    if (!from) return random(list);
    const hops = list.filter((s) => {
      const d = haversineKm(from.lat, from.lon, s.lat, s.lon);
      return d > 250 && d < 4500;
    });
    return random(hops.length ? hops : list);
  };

  /** Surprise: somewhere small and unexpected */
  const pickSurprise = (from: Station | null): Station | undefined => {
    const list = unplayed(pool(), from?.id);
    if (!list.length) return undefined;
    const gems = list.filter((s) => s.clicks <= GEM_MAX_CLICKS);
    return random(gems.length ? gems : list);
  };

  // ---- playing -----------------------------------------------------------
  const playRef = useRef<(s: Station, opts?: { user?: boolean; record?: boolean }) => void>(() => {});

  // Data saver: lightest stream per station (remembered on this device)
  const [dataSaver, setDataSaverState] = useState(() => {
    try {
      const saved = localStorage.getItem("stw.datasaver");
      if (saved !== null) return saved === "1";
      // Never set here: follow the phone's own data-saving mode, if it has one on
      return !!(navigator as NavigatorWithConnection).connection?.saveData;
    } catch {
      return false;
    }
  });
  // A very slow connection (2G-like) on first look: suggest Data saver
  const [netHint, setNetHint] = useState(() => {
    try {
      if (localStorage.getItem("stw.datasaver") !== null) return false;
      return /^(slow-2g|2g)$/.test((navigator as NavigatorWithConnection).connection?.effectiveType || "");
    } catch {
      return false;
    }
  });

  // Clouds (and the dive through them), remembered on this device. Data
  // saver leaves them out; "reduce motion" keeps the clouds but skips the dive.
  const [clouds, setCloudsState] = useState(() => {
    try {
      return localStorage.getItem("stw.clouds") !== "0";
    } catch {
      return true;
    }
  });
  const setClouds = (on: boolean) => {
    setCloudsState(on);
    try {
      localStorage.setItem("stw.clouds", on ? "1" : "0");
    } catch {
      /* fine */
    }
  };
  // Place names on the globe when zoomed in (remembered on this device)
  const [placeNames, setPlaceNamesState] = useState(() => {
    try {
      return localStorage.getItem("stw.places") !== "0";
    } catch {
      return true;
    }
  });
  const setPlaceNames = (on: boolean) => {
    setPlaceNamesState(on);
    try {
      localStorage.setItem("stw.places", on ? "1" : "0");
    } catch {
      /* fine */
    }
  };
  // Visualiser mode: the station's sound rippling across the earth (off by
  // default; remembered on this device)
  const [visualiser, setVisualiserState] = useState(() => {
    try {
      return localStorage.getItem("stw.visualiser") === "1";
    } catch {
      return false;
    }
  });
  // Visualiser style: ripples in the ground, pulse rings on the beat, or both
  const [visualStyle, setVisualStyleState] = useState<"ripples" | "pulse" | "both">(() => {
    try {
      const v = localStorage.getItem("stw.visualStyle");
      return v === "pulse" || v === "both" ? v : "ripples";
    } catch {
      return "ripples";
    }
  });
  const setVisualStyle = (v: "ripples" | "pulse" | "both") => {
    setVisualStyleState(v);
    try {
      localStorage.setItem("stw.visualStyle", v);
    } catch {
      /* fine */
    }
  };
  // How readily the pulse rings fire
  const [beatSense, setBeatSenseState] = useState<BeatSensitivity>(() => {
    try {
      const v = localStorage.getItem("stw.beatSense");
      return v === "calm" || v === "lively" ? v : "normal";
    } catch {
      return "normal";
    }
  });
  const setBeatSense = (v: BeatSensitivity) => {
    setBeatSenseState(v);
    try {
      localStorage.setItem("stw.beatSense", v);
    } catch {
      /* fine */
    }
  };
  const setVisualiser = (on: boolean) => {
    setVisualiserState(on);
    try {
      localStorage.setItem("stw.visualiser", on ? "1" : "0");
    } catch {
      /* fine */
    }
  };
  // Smoothness: 0 = everything; each step drops one extra when this device
  // struggles (place names, cloud dive, clouds, close-up imagery)
  const [quality, setQuality] = useState(0);

  const reduceMotion = useMemo(() => {
    try {
      return matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }, []);

  // Radio trivia in the middle while the globe and stations load
  const [globeReady, setGlobeReady] = useState(false);

  // Today's real clouds (made at build time from EUMETSAT's satellite map)
  const [liveClouds, setLiveClouds] = useState<string | undefined>();
  useEffect(() => {
    fetch(dataUrl("data/clouds.json"), { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.time && setLiveClouds(j.time))
      .catch(() => {});
  }, []);

  const radio = useRadio({
    dataSaver,
    // A dead stream: quietly slide along to the nearest neighbour
    onFail: (s) => {
      const next = pickNear(s);
      if (next) playRef.current(next, { record: false });
    },
  });

  const setDataSaver = (on: boolean) => {
    setDataSaverState(on);
    try {
      localStorage.setItem("stw.datasaver", on ? "1" : "0");
    } catch {
      /* fine */
    }
    // Switch the station playing now over to its other version straight away
    if (radio.station && (radio.station.alts?.length || radio.station.hls) && (radio.status === "playing" || radio.status === "tuning")) {
      setTimeout(() => radio.station && radio.tune(radio.station), 0);
    }
  };

  // Favourites saved under a duplicate entry that's now merged into another:
  // point them at the station that stayed (see dedupe.ts)
  useEffect(() => {
    if (!stations.length || !favorites.favs.some((s) => mergedInto.has(s.id))) return;
    const byId = new Map(stations.map((s) => [s.id, s]));
    const seen = new Set<string>();
    const fixed: Station[] = [];
    for (const s of favorites.favs) {
      const found = mergedInto.has(s.id) ? byId.get(mergedInto.get(s.id)!) : undefined;
      // Keep your folder and note on the station that stayed
      const lead = found ? { ...found, folder: s.folder, note: s.note } : s;
      if (seen.has(lead.id)) continue;
      seen.add(lead.id);
      fixed.push(lead);
    }
    favorites.replaceAll(fixed);
  }, [stations]); // eslint-disable-line react-hooks/exhaustive-deps

  // Experimental ad skip: on stations that flag their ad breaks in the
  // title data, quiet the break or hop to another station
  type AdSkip = "off" | "quiet" | "hop";
  const [adSkip, setAdSkipState] = useState<AdSkip>(() => {
    try {
      return (localStorage.getItem("stw.adskip") as AdSkip) || "off";
    } catch {
      return "off";
    }
  });
  const setAdSkip = (v: AdSkip) => {
    setAdSkipState(v);
    try {
      localStorage.setItem("stw.adskip", v);
    } catch {
      /* fine */
    }
  };
  // The Pro panel (also opens from a link: ?pro, or ?pro=thanks after paying)
  const [proOpen, setProOpen] = useState(() => new URLSearchParams(location.search).has("pro"));
  const [proThanks, setProThanks] = useState(() => new URLSearchParams(location.search).get("pro") === "thanks");
  const [signInSignal, setSignInSignal] = useState(0);
  useEffect(() => {
    if (!new URLSearchParams(location.search).has("pro")) return;
    const u = new URL(location.href);
    u.searchParams.delete("pro");
    window.history.replaceState(null, "", u);
  }, []);
  // After paying: Paddle tells our server, which switches Pro on; look a few times
  const onBought = () => {
    setProThanks(true);
    [2000, 6000, 15000, 40000].forEach((ms) => window.setTimeout(account.refreshPro, ms));
  };

  // Casting to a speaker or TV (Pro)
  const pro = usePro();
  const cast = useCast(pro.has("cast"));
  const nowPlaying = useNowPlaying(radio.station, radio.status === "playing" || cast.on, { watchAds: adSkip !== "off", saver: dataSaver });
  // "Listen anyway" for the break that's on now
  const [hearThisBreak, setHearThisBreak] = useState(false);
  // Music only (Pro): besides breaks the station flags, listen for talk
  const listenForTalk = adSkip !== "off" && pro.has("musicOnly") && radio.status === "playing" && !cast.on;
  const [talking, setTalking] = useState(false);
  useEffect(() => {
    setTalking(false);
    if (!listenForTalk) return;
    const t = window.setInterval(() => setTalking(radio.talk() === true), 100);
    return () => window.clearInterval(t);
  }, [listenForTalk, radio.station?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const breakOn = nowPlaying.adBreak || talking;
  const breakWhy = nowPlaying.adBreak ? "Ad break" : "Talk";
  useEffect(() => {
    if (!breakOn) setHearThisBreak(false);
  }, [breakOn]);
  // Hopping again and again on a run of chatty stations isn't fun: rest between hops
  const lastHop = useRef(0);
  const quietNow = adSkip === "quiet" && breakOn && !hearThisBreak && radio.status === "playing";
  useEffect(() => {
    radio.duck(quietNow);
    if (!quietNow) return;
    // Never stay quiet for long: a station may flag the start but not the end
    const t = window.setTimeout(() => setHearThisBreak(true), 4 * 60 * 1000);
    return () => window.clearTimeout(t);
  }, [quietNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (adSkip !== "hop" || !breakOn || hearThisBreak || radio.status !== "playing") return;
    if (Date.now() - lastHop.current < 20000) return;
    lastHop.current = Date.now();
    const next = pickNear(radio.station);
    if (next) playRef.current(next, { record: false });
  }, [breakOn]); // eslint-disable-line react-hooks/exhaustive-deps
  const loved = useLoved();
  // Song radar (Pro): artists you love, spotted on your favourite stations
  const radar = useRadar({ on: pro.has("radar"), favs: favorites.favs, currentId: radio.station?.id, saver: dataSaver });
  useEffect(() => {
    if (!radar.hit) return;
    const t = window.setTimeout(radar.clearHit, 30000);
    return () => window.clearTimeout(t);
  }, [radar.hit]); // eslint-disable-line react-hooks/exhaustive-deps

  // Accounts: favourites, added stations and tracks heard on every device
  const account = useAccount();
  const sync = useCloudSync({
    client: account.client,
    user: account.user,
    favs: favorites.favs,
    mine: myStations.mine,
    heard: nowPlaying.log,
    loved: loved.loved,
    setFavs: favorites.replaceAll,
    setMine: myStations.replaceAll,
    setHeard: nowPlaying.replaceLog,
    setLoved: loved.replaceAll,
  });
  const recorder = useRecorder();
  const [tracksOpen, setTracksOpen] = useState(false);
  const [timersOpen, setTimersOpen] = useState(false);
  const [friendsOpen, setFriendsOpen] = useState(false);
  const sleep = useSleep({ status: radio.status, volume: radio.volume, setVolume: radio.setVolume, pause: radio.pause });
  // While casting, the speaker plays and the phone/computer stays quiet:
  // whatever you tune to goes to the speaker instead
  useEffect(() => {
    if (!cast.on || !radio.station) return;
    cast.load(radio.station, nowPlaying.track?.title);
    if (radio.status === "playing" || radio.status === "tuning") radio.pause();
  }, [cast.on, radio.station?.id, radio.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wake-up alarm: tune in quietly and fade up over a minute
  const wakeRamp = useRef<number | undefined>();
  const alarm = useAlarm((st) => {
    const s = st ?? favorites.favs[0] ?? radio.station;
    if (!s) return;
    window.clearInterval(wakeRamp.current);
    const goal = radio.volume > 0.05 ? radio.volume : 0.75;
    const started = Date.now();
    radio.setVolume(goal * 0.08);
    playRef.current(s, { user: true });
    wakeRamp.current = window.setInterval(() => {
      const k = Math.min(1, (Date.now() - started) / 60_000);
      radio.setVolume(goal * (0.08 + 0.92 * k));
      if (k >= 1) window.clearInterval(wakeRamp.current);
    }, 1000);
  });
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!recorder.rec) return;
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [recorder.rec]);
  // The first recording asks you to agree it's for personal listening only
  const [recAsk, setRecAsk] = useState(false);
  const recOk = () => {
    try {
      return localStorage.getItem(REC_OK_KEY) === "1";
    } catch {
      return false;
    }
  };
  const onRecord = () => {
    if (recorder.rec) recorder.stop();
    else if (radio.station) {
      if (recOk()) recorder.start(radio.station);
      else setRecAsk(true);
    }
  };
  const agreeRecord = () => {
    try {
      localStorage.setItem(REC_OK_KEY, "1");
    } catch {
      /* asks again next time */
    }
    setRecAsk(false);
    if (radio.station) recorder.start(radio.station);
  };

  const play = (s: Station, { user = false, record = true } = {}) => {
    const cur = radio.station;
    if (record && cur && cur.id !== s.id) {
      history.current.push(cur);
      if (history.current.length > 50) history.current.shift();
      setCanGoBack(true);
    }
    played.current.add(s.id);
    if (user) radio.resetFails();
    // A station you picked yourself gets longer to start on a slow connection
    radio.tune(s, 0, { patient: user && !drift });
    setFly({ lat: s.lat, lon: s.lon, id: ++flyId.current, slow: drift });
    setDriftStart(Date.now());
  };
  playRef.current = play;

  // Opened from a shared station link (?s=…): fly there and tune in. If the
  // browser wants a tap before sound starts, the station waits, ready, in
  // the player.
  const sharedDone = useRef(false);
  useEffect(() => {
    if (sharedDone.current || !stations.length) return;
    const id = sharedStationId();
    if (!id) {
      sharedDone.current = true;
      return;
    }
    const s = stations.find((x) => x.id === id) ?? stations.find((x) => x.id === mergedInto.get(id));
    // The full list may still be arriving: try again on the next batch
    if (!s && loadState !== "ready") return;
    sharedDone.current = true;
    clearSharedParam();
    if (s) play(s, { user: true });
  }, [stations, loadState]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tapping the station that's already on shows its details instead of
  // tuning in again (and starts it if it was paused)
  const [peekKey, setPeekKey] = useState(0);
  const onSelect = (s: Station) => {
    if (s.id === radio.station?.id && radio.status !== "error") {
      setPeekKey((k) => k + 1);
      if (radio.status === "paused" || radio.status === "idle") radio.toggle();
      return;
    }
    play(s, { user: true });
  };
  const onNext = () => {
    const s = pickNear(radio.station);
    if (s) play(s, { user: true });
  };
  const onSurprise = () => {
    const s = pickSurprise(radio.station);
    if (s) play(s, { user: true });
  };
  const onBack = () => {
    const prev = history.current.pop();
    setCanGoBack(history.current.length > 0);
    if (prev) play(prev, { user: true, record: false });
  };
  const onToggle = () => {
    if (!radio.station) onSurprise();
    else radio.toggle();
  };

  // ---- drift -------------------------------------------------------------
  useEffect(() => {
    if (!drift) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [drift]);

  // Turning drift on with nothing playing starts the journey straight away
  useEffect(() => {
    if (drift && !radio.station && stations.length) {
      const s = pickDrift(null);
      if (s) play(s, { user: true });
    }
    if (drift) setDriftStart(Date.now());
  }, [drift]); // eslint-disable-line react-hooks/exhaustive-deps

  const driftMs = driftMinutes * 60000;
  const driftProgress = drift ? Math.min((now - driftStart) / driftMs, 1) : 0;
  useEffect(() => {
    if (!drift || radio.status === "paused" || radio.status === "tuning") return;
    if (now - driftStart >= driftMs) {
      const s = pickDrift(radio.station);
      if (s) play(s);
    }
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- deep search -------------------------------------------------------
  const onDeepSearch = async () => {
    const q = filters.query.trim();
    if (!q) return;
    setDeepSearching(true);
    setDeepNote(null);
    try {
      const [byName, byTag] = await Promise.all([
        searchDirectory({ name: q }).catch(() => [] as Station[]),
        searchDirectory({ tag: q.toLowerCase() }).catch(() => [] as Station[]),
      ]);
      const have = new Set(stationsRef.current.map((s) => s.id));
      const fresh = [...byName, ...byTag].filter((s) => !have.has(s.id) && (have.add(s.id), true));
      if (fresh.length) setLoaded((prev) => [...prev, ...fresh]);
      setDeepNote(fresh.length ? `Found ${fresh.length} more, now on the globe.` : "Nothing new turned up beyond what's already on the globe.");
    } finally {
      setDeepSearching(false);
    }
  };

  // ---- keyboard + phone lock-screen controls -----------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (adding) return;
      const el = e.target as HTMLElement;
      if (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        onToggle();
      } else if (e.key === "n" || e.key === "ArrowRight") onNext();
      else if (e.key === "b" || e.key === "ArrowLeft") onBack();
      else if (e.key === "s") onSurprise();
      else if (e.key === "d") setDrift((d) => !d);
      else if (e.key === "r") onRecord();
      else if (e.key === "f" && radio.station) favorites.toggle(radio.station);
      else if (e.key === "v") setVisualiser(!visualiser);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The playing station's logo and website (the station list leaves them out
  // to stay small; they're fetched when you play a station)
  const [details, setDetails] = useState<{ id: string; favicon?: string; homepage?: string } | null>(null);
  useEffect(() => {
    const s = radio.station;
    if (!s || s.favicon || s.homepage) return;
    let live = true;
    stationDetails(s.id).then((d) => live && d && setDetails({ id: s.id, ...d }));
    return () => {
      live = false;
    };
  }, [radio.station?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownStation = useMemo(
    () => (radio.station && details?.id === radio.station.id ? { ...radio.station, favicon: radio.station.favicon ?? details.favicon, homepage: radio.station.homepage ?? details.homepage } : radio.station),
    [radio.station, details]
  );

  // Lock screen, notification shade, headphones and car controls. In the app
  // this also keeps the radio playing with the screen off.
  const mediaActions = useRef({ next: onNext, back: onBack, pause: radio.pause, play: radio.toggle });
  mediaActions.current = { next: onNext, back: onBack, pause: radio.pause, play: () => radio.status !== "playing" && radio.toggle() };
  useEffect(() => {
    const handlers: [Parameters<typeof MediaSession.setActionHandler>[0]["action"], () => void][] = [
      ["play", () => mediaActions.current.play()],
      ["pause", () => mediaActions.current.pause()],
      ["stop", () => mediaActions.current.pause()],
      ["nexttrack", () => mediaActions.current.next()],
      ["previoustrack", () => mediaActions.current.back()],
    ];
    handlers.forEach(([action, fn]) => MediaSession.setActionHandler({ action }, fn).catch(() => {}));
  }, []);
  const mediaTitle = nowPlaying.track?.title;
  useEffect(() => {
    const s = shownStation;
    if (!s) return;
    const place = [s.state, s.country].filter(Boolean).join(", ");
    MediaSession.setMetadata({
      title: mediaTitle ?? s.name,
      artist: mediaTitle ? s.name : place,
      album: "Soundtrack to the World",
      artwork: [
        ...(s.favicon ? [{ src: s.favicon, sizes: "192x192" }] : []),
        { src: IS_NATIVE ? `${SITE}/icon-512.png` : `${location.origin}${import.meta.env.BASE_URL}icon-512.png`, sizes: "512x512", type: "image/png" },
      ],
    }).catch(() => {});
  }, [shownStation?.id, shownStation?.favicon, mediaTitle]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const st = radio.status === "playing" || radio.status === "tuning" ? "playing" : radio.station ? "paused" : "none";
    MediaSession.setPlaybackState({ playbackState: st }).catch(() => {});
  }, [radio.status, radio.station]);

  // Android back button: close an open panel, otherwise step out to the
  // home screen with the radio still playing (rather than quitting)
  const panelsOpen = useRef(false);
  panelsOpen.current = tracksOpen || timersOpen || friendsOpen;
  useEffect(() => {
    if (!IS_NATIVE) return;
    let sub: { remove: () => void } | undefined;
    let live = true;
    import("@capacitor/app").then(({ App: CapApp }) =>
      CapApp.addListener("backButton", () => {
        if (panelsOpen.current) {
          setTracksOpen(false);
          setTimersOpen(false);
          setFriendsOpen(false);
        } else CapApp.minimizeApp();
      }).then((h) => {
        if (live) sub = h;
        else h.remove();
      })
    );
    return () => {
      live = false;
      sub?.remove();
    };
  }, []);

  // Friends: what they're listening to, and tuning in with them
  const friends = useFriends({
    client: account.client,
    user: account.user,
    playing: radio.status === "playing" || radio.status === "tuning" ? radio.station : null,
  });
  // Tune to a station someone else told us about (a friend, the party host):
  // the full one from the list if we have it, or what they sent
  const playShared = (shared: Partial<Station> & { id: string }) => {
    const known = stations.find((s) => s.id === shared.id);
    const st: Station =
      known ??
      ({
        tags: [],
        languages: [],
        clicks: 0,
        votes: 0,
        family: "eclectic",
        url: "",
        ...shared,
      } as Station);
    if (!st.url) return;
    playRef.current(st, { user: true });
  };
  const joinFriend = (f: Friend) => {
    playShared(f.station);
    setFriendsOpen(false);
  };

  // Listening parties: hosting is Pro, joining is free
  const party = useParty({
    client: account.client,
    user: account.user,
    name: friends.profile?.name,
    current: radio.station,
    onFollow: (s) => playShared(s as Partial<Station> & { id: string }),
  });
  const hostParty = (title: string) => {
    const link = party.host(title);
    setFriendsOpen(false);
    const text = `Join my listening party "${title.trim() || "Listening party"}" on Soundtrack to the World`;
    if (navigator.share) navigator.share({ title: "Listening party", text, url: link }).catch(() => {});
    else navigator.clipboard?.writeText(`${text}: ${link}`).catch(() => {});
  };
  // "Sam just tuned in" goes away by itself after a while
  useEffect(() => {
    if (!friends.tunedIn) return;
    const t = window.setTimeout(friends.clearTunedIn, 15000);
    return () => window.clearTimeout(t);
  }, [friends.tunedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened a friend's invite link without being signed in: sign in first
  const inviteAsked = useRef(false);
  useEffect(() => {
    if (inviteAsked.current || !account.enabled || account.user || (!hasPendingInvite() && !hasPendingParty())) return;
    inviteAsked.current = true;
    const t = window.setTimeout(() => setSignInSignal((n) => n + 1), 1500);
    return () => window.clearTimeout(t);
  }, [account.enabled, account.user]);

  // The "we're live" moment: once per visit, the station count rises big in
  // the middle, then glides into place as a wave of light runs over the dots
  const countRef = useRef<HTMLSpanElement>(null);
  const [intro, setIntro] = useState<"pending" | "go" | "done">(() => (introDone() || reduceMotion ? "done" : "pending"));
  const [waveAt, setWaveAt] = useState(0);
  const [quoteGone, setQuoteGone] = useState(false);
  useEffect(() => {
    if (intro === "pending" && quoteGone && globeReady && loadState === "ready" && stations.length > 0) setIntro("go");
  }, [intro, quoteGone, globeReady, loadState, stations.length]);

  // ---- render ------------------------------------------------------------
  const subtitle =
    loadState === "error"
      ? null
      : loadState === "loading"
        ? `Gathering stations…${progress > 0.01 ? ` ${Math.round(progress * 100)}%` : ""}`
        : null;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#070914]">
      <div className="absolute inset-0" onPointerDown={() => setGlobeTouch((n) => n + 1)}>
        <Suspense fallback={null}>
          <Globe
            stations={stations}
            favIds={favorites.ids}
            matchMask={matchMask}
            filtering={filtering}
            current={radio.station}
            playing={radio.status === "playing"}
            flyTarget={fly}
            drifting={drift}
            onSelect={onSelect}
            peekKey={peekKey}
            clouds={clouds && !dataSaver && quality < 3}
            cloudDive={!reduceMotion && quality < 2}
            detailTiles={!dataSaver && quality < 4}
            placeNames={placeNames && quality < 1}
            visualiser={visualiser}
            visualStyle={visualStyle}
            getBeat={() => radio.beat(beatSense)}
            onStruggle={quality < 4 ? () => setQuality((q) => Math.min(4, q + 1)) : undefined}
            liveClouds={liveClouds}
            onReady={() => setGlobeReady(true)}
            waveAt={waveAt}
            friends={friends.listening.map((f) => ({
              id: f.id,
              name: f.name,
              lat: f.station.lat,
              lon: f.station.lon,
              color: FAMILY_BY_ID[(f.station.family ?? "eclectic") as FamilyId]?.color ?? "#ffb347",
            }))}
            onJoinFriend={(id) => {
              const f = friends.listening.find((x) => x.id === id);
              if (f) joinFriend(f);
            }}
            getLevel={radio.level}
            preferQuiet={f.gemsOnly}
          />
        </Suspense>
      </div>
      <ReactionLayer items={party.floating} />
      <LoadingQuote loading={!globeReady || loadState === "loading"} onGone={() => setQuoteGone(true)} />
      {intro === "go" && (
        <CountIntro
          count={stations.length}
          start
          target={countRef}
          onLand={() => setWaveAt(performance.now())}
          onDone={() => setIntro("done")}
        />
      )}

      {/* Top: title + tune panel (pointer-events only on the panels, so the
          globe underneath still drags) */}
      <div
        className="absolute z-30 inset-x-3 bottom-[124px] md:bottom-[96px] flex flex-col gap-3 pointer-events-none"
        style={{ top: "calc(0.75rem + var(--sat))" }}
      >
        {/* On phones the title takes two lines, leaving the top-right corner
            to the cast, friends and account buttons */}
        <header className={`on-globe px-1 sm:pr-1 ${account.enabled ? "pr-[9.5rem]" : "pr-14"}`}>
          <h1 className="font-display italic text-[26px] sm:text-3xl leading-[0.95] sm:leading-none tracking-tight text-foreground drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)]">
            Soundtrack <br className="sm:hidden" />
            <span className="not-italic text-primary">to the</span> World
          </h1>
          <div className="mt-1 text-[12px] text-muted-foreground flex items-center gap-2 pointer-events-auto">
            {loadState === "loading" && <Loader2 className="w-3 h-3 animate-spin" />}
            {subtitle}
            {loadState === "ready" && (
              <span
                ref={countRef}
                className={`flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-opacity duration-300 ${intro === "done" ? "opacity-100" : "opacity-0"}`}
                title="Stations with a working stream right now"
              >
                <OnAirLamp />
                {stations.length.toLocaleString()} stations on air
              </span>
            )}
            {/* Phones: the map credit lives here instead of the top corner */}
            <a
              href="https://www.solarsystemscope.com/textures/"
              target="_blank"
              rel="noreferrer"
              className="sm:hidden text-[9px] text-muted-foreground/45 truncate"
            >
              · maps: NASA, Solar System Scope (CC BY 4.0){liveClouds && clouds && !dataSaver ? `; clouds: EUMETSAT ${cloudsAgo(liveClouds)}` : ""}
            </a>
            {loadState === "error" && (
              <>
                <span>Couldn't reach the radio directory.</span>
                <button onClick={load} className="flex items-center gap-1 text-foreground underline underline-offset-2">
                  <RotateCw className="w-3 h-3" /> Try again
                </button>
              </>
            )}
          </div>
        </header>
        <div className="min-h-0 flex-1 flex items-start">
          <TunePanel
            filters={filters}
            setFilters={(nf) => {
              setFilters(nf);
              setDeepNote(null);
            }}
            matched={matched}
            familyCounts={familyCounts}
            languages={languages}
            currentId={radio.station?.id}
            onPick={onSelect}
            favIds={favorites.ids}
            onToggleFav={favorites.toggle}
            onAddStation={() => setAdding(true)}
            onDeepSearch={onDeepSearch}
            canDig={source !== "snapshot"}
            searching={filters !== f}
            collapseKey={globeTouch}
            trendLoading={!!f.trending && !trend}
            favMeta={favorites.meta}
            folders={favorites.folders}
            onEditFav={pro.has("smartFavs") ? favorites.update : undefined}
            deepSearching={deepSearching}
            deepNote={deepNote}
          />
        </div>
      </div>

      {/* Bottom: player */}
      <div
        className="absolute z-30 inset-x-3 bottom-3 pointer-events-none flex flex-col gap-2"
        style={{ paddingBottom: "var(--sab)" }}
      >
        <div className="w-full max-w-3xl mx-auto flex flex-col items-end gap-2">
          {friends.notice && <Notice text={friends.notice} onClose={friends.clearNotice} />}
          {party.note && <Notice text={party.note} onClose={party.clearNote} />}
          {radar.hit && radar.hit.station.id !== radio.station?.id && (
            <Notice
              text={`📡 ${radar.hit.artist}${radar.hit.song ? ` · ${radar.hit.song}` : ""} is on ${radar.hit.station.name}`}
              onClose={radar.clearHit}
              action={{
                label: "Tune in",
                run: () => {
                  playRef.current(radar.hit!.station, { user: true });
                  radar.clearHit();
                },
              }}
            />
          )}
          {friends.tunedIn && pro.has("tunedIn") && friends.tunedIn.station.id !== radio.station?.id && (
            <Notice
              text={`${friends.tunedIn.name} just tuned in to ${friends.tunedIn.station.name}`}
              onClose={friends.clearTunedIn}
              action={{
                label: "Tune in",
                run: () => {
                  joinFriend(friends.tunedIn!);
                  friends.clearTunedIn();
                },
              }}
            />
          )}
          {party.party && (
            <PartyPill
              title={party.party.title}
              host={party.party.host}
              members={party.members}
              away={!!party.hostStation && party.hostStation.id !== radio.station?.id}
              onReact={party.react}
              onShare={party.shareLink}
              onLeave={party.leave}
              onRejoin={party.rejoin}
            />
          )}
          {friendsOpen && (
            <FriendsPanel
              onClose={() => setFriendsOpen(false)}
              signedIn={friends.signedIn}
              ready={friends.ready}
              onSignIn={() => {
                setFriendsOpen(false);
                setSignInSignal((n) => n + 1);
              }}
              name={friends.profile?.name}
              share={!!friends.profile?.share}
              friends={friends.friends}
              playingId={radio.station?.id}
              onShare={friends.setShare}
              onName={friends.setName}
              onInvite={friends.invite}
              onNewLink={friends.newLink}
              onJoin={joinFriend}
              onRemove={friends.removeFriend}
              onHostParty={pro.has("party") && !party.party ? hostParty : undefined}
            />
          )}
          {timersOpen && (
            <TimersPanel
              onClose={() => setTimersOpen(false)}
              sleep={sleep}
              alarm={alarm.alarm}
              setAlarm={alarm.setAlarm}
              next={alarm.next}
              problem={alarm.problem}
              allowExact={alarm.allowExact}
              current={shownStation}
              favs={favorites.favs}
            />
          )}
          {tracksOpen && (
            <TracksPanel
              log={nowPlaying.log}
              enabled={nowPlaying.enabled}
              onClear={nowPlaying.clearLog}
              onClose={() => setTracksOpen(false)}
              loved={loved.loved}
              isLoved={loved.isLoved}
              onToggleLove={loved.toggle}
              onMove={loved.move}
              radar={pro.has("radar") ? radar : undefined}
              quietStation={nowPlaying.noTitles && radio.station ? radio.station.name : undefined}
              onTune={(s) => playRef.current(s, { user: true })}
            />
          )}
          {radio.slow && radio.status === "tuning" && (
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-ink/15 shadow-xl text-xs animate-in fade-in">
              <span>Slow connection, still trying…</span>
              <button onClick={() => onNext()} className="text-primary hover:underline underline-offset-2">
                Try next
              </button>
            </div>
          )}
          {(radio.slowLink || netHint) && !dataSaver && (
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-ink/15 shadow-xl text-xs animate-in fade-in">
              <span>Your connection seems slow.</span>
              <button
                onClick={() => {
                  setDataSaver(true);
                  radio.dismissSlowLink();
                  setNetHint(false);
                }}
                className="text-primary hover:underline underline-offset-2"
              >
                Turn on Data saver
              </button>
              <button
                onClick={() => {
                  radio.dismissSlowLink();
                  setNetHint(false);
                }}
                className="text-muted-foreground hover:text-foreground"
                aria-label="No thanks"
              >
                ×
              </button>
            </div>
          )}
          {radio.ducked && (
            <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-ink/15 shadow-xl text-xs animate-in fade-in">
              <span>{breakWhy}: quieted till the music's back</span>
              <button onClick={() => setHearThisBreak(true)} className="text-primary hover:underline underline-offset-2">
                Listen anyway
              </button>
            </div>
          )}
          {recorder.error && <Notice text={recorder.error} onClose={recorder.clearError} />}
          {cast.error && <Notice text={cast.error} onClose={cast.clearError} />}
          {cast.on && <CastPill device={cast.device} station={radio.station?.name} onStop={cast.stop} />}
          {recAsk && radio.station && !recorder.rec && (
            <RecordingConsent station={radio.station.name} onAgree={agreeRecord} onCancel={() => setRecAsk(false)} />
          )}
          {recorder.rec && <RecordingPill rec={recorder.rec} now={tick} onStop={recorder.stop} onDiscard={recorder.discard} />}
        </div>
        <PlayerBar
          track={nowPlaying.track}
          recording={recorder.rec}
          onRecord={onRecord}
          tracksOpen={tracksOpen}
          onToggleTracks={() => {
            setTracksOpen((o) => !o);
            setTimersOpen(false);
            setFriendsOpen(false);
          }}
          timersOpen={timersOpen}
          onToggleTimers={() => {
            setTimersOpen((o) => !o);
            setTracksOpen(false);
            setFriendsOpen(false);
          }}
          sleepMinutes={sleep.active ? sleep.minutesLeft : 0}
          alarmOn={alarm.alarm.on}
          trackCount={nowPlaying.log.length}
          isFav={!!radio.station && favorites.ids.has(radio.station.id)}
          onToggleFav={() => radio.station && favorites.toggle(radio.station)}
          trackLoved={!!nowPlaying.track && loved.isLoved(nowPlaying.track)}
          onLoveTrack={() => nowPlaying.track && loved.toggle({ ...nowPlaying.track, stationName: radio.station?.name })}
          station={shownStation}
          status={radio.status}
          volume={radio.volume}
          setVolume={radio.setVolume}
          staticOn={radio.staticOn}
          setStaticOn={radio.setStaticOn}
          onToggle={onToggle}
          onBack={onBack}
          canGoBack={canGoBack}
          onNext={onNext}
          onSurprise={onSurprise}
          drift={drift}
          setDrift={setDrift}
          visualiser={visualiser}
          setVisualiser={setVisualiser}
          driftMinutes={driftMinutes}
          setDriftMinutes={setDriftMinutes}
          driftProgress={driftProgress}
        />
      </div>
      {/* Account (top right) */}
      <div className={`absolute z-40 top-3 ${account.enabled ? "right-[3.75rem]" : "right-3"}`} style={{ marginTop: "var(--sat)" }}>
        <div className="flex items-center gap-2">
          <CastButton state={cast.state} device={cast.device} onStart={cast.start} onStop={cast.stop} />
          {account.enabled && (
            <FriendsButton
              open={friendsOpen}
              listening={friends.listening.length}
              onClick={() => {
                setFriendsOpen((o) => !o);
                setTracksOpen(false);
                setTimersOpen(false);
                if (!friendsOpen) friends.refresh();
              }}
            />
          )}
        </div>
      </div>
      {account.enabled && (
        <div className="absolute z-40 top-3 right-3" style={{ marginTop: "var(--sat)" }}>
          <AccountMenu
            user={account.user}
            isPro={account.isPro}
            googleOn={GOOGLE_AUTH_ON}
            status={sync.status}
            lastSync={sync.lastSync}
            onEmail={account.signInEmail}
            onGoogle={account.signInGoogle}
            onSignOut={account.signOut}
            onDeleteAccount={account.deleteAccount}
            onSyncNow={sync.syncNow}
            dataSaver={dataSaver}
            onDataSaver={setDataSaver}
            adSkip={adSkip}
            onAdSkip={setAdSkip}
            clouds={clouds}
            onClouds={setClouds}
            placeNames={placeNames}
            onPlaceNames={setPlaceNames}
            visualiser={visualiser}
            onVisualiser={setVisualiser}
            visualStyle={visualStyle}
            onVisualStyle={setVisualStyle}
            beatSense={beatSense}
            onBeatSense={setBeatSense}
            reduced={quality > 0}
            onRestoreEffects={() => setQuality(0)}
            onPro={() => setProOpen(true)}
            theme={theme.mode}
            onTheme={theme.setMode}
            openSignal={signInSignal}
          />
        </div>
      )}

      {proOpen && (
        <ProPanel
          onClose={() => setProOpen(false)}
          isPro={account.isPro}
          user={account.user ? { id: account.user.id, email: account.user.email ?? undefined } : null}
          onSignIn={() => {
            setProOpen(false);
            setSignInSignal((n) => n + 1);
          }}
          onBought={onBought}
          thanks={proThanks}
        />
      )}

      {/* Map credit (the 8K maps' licence asks for one), and the site's small print */}
      <div
        className={`on-globe hidden sm:block absolute z-20 right-3 text-[10px] text-right text-muted-foreground/50 ${account.enabled ? "top-[60px]" : "top-3"}`}
        style={{ marginTop: "var(--sat)" }}
      >
        <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer" className="hover:text-muted-foreground">
          Earth maps: NASA · Solar System Scope (CC BY 4.0)
          {liveClouds && clouds && !dataSaver && (
            <span className="block" title={`Satellite clouds from ${new Date(liveClouds).toUTCString()}`}>
              Clouds {cloudsAgo(liveClouds)}: contains modified EUMETSAT Meteosat data {new Date(liveClouds).getUTCFullYear()}
            </span>
          )}
        </a>
        <SmallPrint onPro={() => setProOpen(true)} className="block mt-0.5" />
      </div>

      {adding && (
        <AddStationDialog
          mine={myStations.mine}
          onUpdate={myStations.add}
          onSave={(st) => {
            myStations.add(st);
            if (!favorites.ids.has(st.id)) favorites.toggle(st);
            setAdding(false);
            play(st, { user: true });
          }}
          onRemove={(id) => {
            const st = myStations.mine.find((x) => x.id === id);
            if (st && favorites.ids.has(id)) favorites.toggle(st);
            myStations.remove(id);
          }}
          onPlay={(st) => {
            setAdding(false);
            play(st, { user: true });
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}

/** "4h ago": how old today's cloud map is */
function cloudsAgo(time: string) {
  const h = Math.max(0, Math.round((Date.now() - new Date(time).getTime()) / 3600e3));
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

/** The browser's network hints, where it offers them (Chrome on Android) */
type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean; effectiveType?: string } };
