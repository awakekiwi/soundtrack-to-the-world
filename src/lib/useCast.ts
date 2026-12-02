import { useCallback, useEffect, useRef, useState } from "react";
import { registerPlugin } from "@capacitor/core";
import { PROXY_URL } from "./config";
import { IS_NATIVE, SITE } from "./native";
import type { Station } from "./stations";

/**
 * Play the radio on a Chromecast, Google/Nest speaker or Google TV.
 *
 * Website: Chrome's built-in Cast support (the Cast sender library, loaded
 * only when it's needed). App: a small native plugin of our own
 * (android/app/src/main/java/.../StwCastPlugin.java).
 *
 * Both use Google's standard media receiver, so there's nothing to register
 * or host: the speaker/TV fetches the stream itself.
 */

export type CastState = "unavailable" | "idle" | "connecting" | "connected";

interface NativeCast {
  show(): Promise<void>;
  load(o: { url: string; contentType: string; title: string; subtitle: string; image?: string }): Promise<void>;
  stop(): Promise<void>;
  status(): Promise<{ state: CastState; device?: string }>;
  addListener(event: "castState", fn: (e: { state: CastState; device?: string }) => void): Promise<{ remove: () => void }>;
}
const Native = IS_NATIVE ? registerPlugin<NativeCast>("StwCast") : null;

/** The address the speaker should play. It can't use our page's audio
 *  element, so it needs a stream it can open itself: secure addresses as
 *  they are, plain http ones through the helper Worker. */
export function castSource(s: Station): { url: string; contentType: string } {
  const secure = s.url.startsWith("https://");
  if (s.hls) {
    return {
      url: secure || !PROXY_URL ? s.url : `${PROXY_URL}/hls?url=${encodeURIComponent(s.url)}`,
      contentType: "application/x-mpegURL",
    };
  }
  const codec = (s.codec || "").toUpperCase();
  const contentType = codec.includes("AAC") ? "audio/aac" : codec.includes("OGG") || codec.includes("OPUS") ? "audio/ogg" : "audio/mpeg";
  return { url: secure || !PROXY_URL ? s.url : `${PROXY_URL}/stream?url=${encodeURIComponent(s.url)}`, contentType };
}

const place = (s: Station) => [s.state, s.country].filter(Boolean).join(", ");
const icon = () => `${IS_NATIVE ? SITE : location.origin + import.meta.env.BASE_URL.replace(/\/$/, "")}/icon-512.png`;

// --- Website: Chrome's Cast sender ------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    __onGCastApiAvailable?: (ok: boolean) => void;
    cast?: any;
    chrome?: any;
  }
}

let sender: Promise<boolean> | null = null;
function loadSender(): Promise<boolean> {
  // Only Chrome-family browsers can cast from a web page
  if (!/Chrome|CriOS|Edg/.test(navigator.userAgent) || /Firefox|SamsungBrowser/.test(navigator.userAgent)) return Promise.resolve(false);
  return (sender ??= new Promise((resolve) => {
    window.__onGCastApiAvailable = (ok) => {
      if (ok && window.cast?.framework) {
        window.cast.framework.CastContext.getInstance().setOptions({
          receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
        });
      }
      resolve(ok);
    };
    const s = document.createElement("script");
    s.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    s.async = true;
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
    window.setTimeout(() => resolve(false), 15000);
  }));
}

function webState(): { state: CastState; device?: string } {
  const f = window.cast?.framework;
  if (!f) return { state: "unavailable" };
  const ctx = f.CastContext.getInstance();
  const s = ctx.getCastState();
  if (s === f.CastState.NO_DEVICES_AVAILABLE) return { state: "unavailable" };
  if (s === f.CastState.CONNECTING) return { state: "connecting" };
  if (s === f.CastState.CONNECTED) return { state: "connected", device: ctx.getCurrentSession()?.getCastDevice()?.friendlyName };
  return { state: "idle" };
}

async function webLoad(st: Station, track?: string) {
  const session = window.cast?.framework?.CastContext.getInstance().getCurrentSession();
  if (!session) return;
  const c = window.chrome.cast.media;
  const src = castSource(st);
  const info = new c.MediaInfo(src.url, src.contentType);
  info.streamType = c.StreamType.LIVE;
  const meta = new c.MusicTrackMediaMetadata();
  meta.title = track || st.name;
  meta.artist = track ? st.name : place(st);
  meta.albumName = "Soundtrack to the World";
  meta.images = [new window.chrome.cast.Image(st.favicon || icon())];
  info.metadata = meta;
  const req = new c.LoadRequest(info);
  req.autoplay = true;
  await session.loadMedia(req);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// --- The hook -----------------------------------------------------------------

export function useCast(enabled: boolean) {
  const [state, setState] = useState<CastState>(IS_NATIVE ? "idle" : "unavailable");
  const [device, setDevice] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const update = (e: { state: CastState; device?: string }) => {
    setState(e.state);
    setDevice(e.device);
  };

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let off: (() => void) | undefined;
    if (Native) {
      Native.status().then((s) => live && update(s)).catch(() => {});
      Native.addListener("castState", (e) => live && update(e)).then((h) => {
        if (live) off = () => h.remove();
        else h.remove();
      });
    } else {
      loadSender().then((ok) => {
        if (!ok || !live) return;
        const f = window.cast.framework;
        const ctx = f.CastContext.getInstance();
        const onChange = () => update(webState());
        ctx.addEventListener(f.CastContextEventType.CAST_STATE_CHANGED, onChange);
        onChange();
        off = () => ctx.removeEventListener(f.CastContextEventType.CAST_STATE_CHANGED, onChange);
      });
    }
    return () => {
      live = false;
      off?.();
    };
  }, [enabled]);

  /** Pick a speaker or TV */
  const start = useCallback(async () => {
    setError(null);
    try {
      if (Native) await Native.show();
      else await window.cast?.framework.CastContext.getInstance().requestSession();
    } catch (e) {
      // Closing the picker without choosing is not an error worth showing
      const msg = String((e as { code?: string })?.code ?? e);
      if (!/cancel/i.test(msg)) setError("Couldn't connect to that speaker");
    }
  }, []);

  const stop = useCallback(async () => {
    if (Native) await Native.stop().catch(() => {});
    else window.cast?.framework.CastContext.getInstance().endCurrentSession(true);
  }, []);

  const last = useRef("");
  /** Send a station (and the song playing) to the speaker */
  const load = useCallback(async (st: Station, track?: string) => {
    const key = `${st.id}|${track ?? ""}`;
    if (key === last.current) return;
    const sameStation = last.current.split("|")[0] === st.id;
    last.current = key;
    // A new song on the same station: the Default receiver can't update the
    // title without restarting the stream, so leave it playing
    if (sameStation) return;
    try {
      if (Native) {
        const src = castSource(st);
        await Native.load({ ...src, title: st.name, subtitle: place(st), image: st.favicon || icon() });
      } else await webLoad(st, track);
      setError(null);
    } catch {
      setError(`${st.name} wouldn't play on the speaker`);
    }
  }, []);

  useEffect(() => {
    if (state !== "connected") last.current = "";
  }, [state]);

  return { state, device, error, clearError: () => setError(null), start, stop, load, on: state === "connected" };
}
