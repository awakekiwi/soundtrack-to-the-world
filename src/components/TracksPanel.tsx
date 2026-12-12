import { useEffect, useRef, useState } from "react";
import { useAutoHide } from "@/lib/useAutoHide";
import HideButton from "./HideButton";
import { AudioLines, ChevronDown, ChevronUp, Copy, Download, Heart, Mic, Trash2, X, Send, Radar, Plus } from "lucide-react";
import { askShazam, canAskShazam } from "@/lib/shazam";
import type { RadarHit } from "@/lib/useRadar";
import type { Station } from "@/lib/stations";
import { isShow, type HeardTrack, type Track } from "@/lib/useNowPlaying";
import { asCsv, asText, download, musicLinks, type LovedTrack } from "@/lib/useLoved";

function when(at: number) {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return today ? time : `${d.toLocaleDateString([], { day: "numeric", month: "short" })} ${time}`;
}

const linkCls = "shrink-0 py-1 sm:py-0 hover:text-foreground underline-offset-2 hover:underline";

function Links({ t }: { t: Track }) {
  const l = musicLinks(t);
  return (
    <>
      <a href={l.spotify} target="_blank" rel="noreferrer" className={`ml-auto ${linkCls}`}>
        Spotify
      </a>
      <a href={l.ytmusic} target="_blank" rel="noreferrer" className={linkCls}>
        YT Music
      </a>
      <a href={l.bandcamp} target="_blank" rel="noreferrer" className={linkCls}>
        Bandcamp
      </a>
    </>
  );
}

function Art({ src }: { src?: string }) {
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      className="w-10 h-10 rounded-md object-cover shrink-0 mt-0.5"
      onError={(e) => ((e.target as HTMLImageElement).style.display = "none")}
    />
  );
}

function HeartBtn({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`tap shrink-0 self-center p-2 sm:p-1.5 -mr-1 rounded-full transition active:scale-90 ${on ? "text-rose-400" : "text-muted-foreground/70 hover:text-rose-300"}`}
      aria-label={on ? "Remove from loved songs" : "Love this song"}
      title={on ? "Remove from loved songs" : "Love this song"}
    >
      <Heart className={`w-4 h-4 ${on ? "fill-current" : ""}`} />
    </button>
  );
}

export default function TracksPanel({
  log,
  enabled,
  onClear,
  onClose,
  loved,
  isLoved,
  onToggleLove,
  onMove,
  radar,
  onTune,
  quietStation,
}: {
  log: HeardTrack[];
  enabled: boolean;
  onClear: () => void;
  onClose: () => void;
  loved: LovedTrack[];
  isLoved: (t: Track) => boolean;
  onToggleLove: (t: Track & { stationName?: string }) => void;
  onMove: (key: string, by: -1 | 1) => void;
  /** Song radar (Pro); undefined hides the tab */
  radar?: RadarApi;
  onTune?: (s: Station) => void;
  /** Name of the station playing now, when it doesn't share song names */
  quietStation?: string;
}) {
  const [tab, setTab] = useState<"heard" | "loved" | "radar">("heard");
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  // Clearing is two taps: the bin turns into "Clear all?" for a few seconds
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  // One tap: copy the list and open a transfer site, which makes the
  // playlist on Spotify, YouTube Music, Apple Music, Tidal or Deezer
  const [sent, setSent] = useState(false);
  const send = async () => {
    try {
      await navigator.clipboard.writeText(asText(loved));
    } catch {
      /* the site also takes a typed or uploaded list */
    }
    setSent(true);
    window.open("https://www.tunemymusic.com/transfer", "_blank", "noopener");
  };
  const [saved, setSaved] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(asText(loved));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked: the download still works */
    }
  };

  const root = useRef<HTMLDivElement>(null);
  useAutoHide(root, true, onClose);

  const tabCls = (on: boolean) =>
    `px-2.5 py-1 rounded-full text-[13px] transition ${on ? "bg-ink/15 text-foreground" : "text-muted-foreground hover:text-foreground"}`;

  return (
    <div ref={root} className="pointer-events-auto w-full sm:w-[380px] ml-auto rounded-2xl bg-popover/80 backdrop-blur-xl ring-1 ring-ink/10 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center justify-between px-2.5 py-2 border-b border-ink/10">
        <div className="flex items-center gap-1">
          <button className={tabCls(tab === "heard")} onClick={() => setTab("heard")}>
            Heard
          </button>
          <button className={`${tabCls(tab === "loved")} flex items-center gap-1`} onClick={() => setTab("loved")}>
            <Heart className={`w-3.5 h-3.5 ${tab === "loved" ? "text-rose-400 fill-current" : ""}`} />
            Loved{loved.length > 0 && <span className="text-muted-foreground">{loved.length}</span>}
          </button>
          {radar && (
            <button className={`${tabCls(tab === "radar")} flex items-center gap-1`} onClick={() => setTab("radar")} title="Song radar: hear when artists you like come on">
              <Radar className={`w-3.5 h-3.5 ${tab === "radar" ? "text-emerald-300" : ""}`} />
              Radar
            </button>
          )}
        </div>
        <div className="flex items-center gap-1">
          {tab === "heard" && log.length > 0 &&
            (confirmClear ? (
              <button
                onClick={() => {
                  onClear();
                  setConfirmClear(false);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[12px] bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/50 hover:bg-rose-500/30 animate-in fade-in duration-150"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear all {log.length}?
              </button>
            ) : (
              <button
                onClick={() => setConfirmClear(true)}
                className="p-1.5 rounded-full hover:bg-ink/10 text-muted-foreground"
                title="Clear the list"
                aria-label="Clear the list"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            ))}
          {tab === "loved" && loved.length > 0 && (
            <button
              onClick={() => setExportOpen((o) => !o)}
              className={`px-2.5 py-1 rounded-full text-[12px] ring-1 ring-ink/15 transition ${exportOpen ? "bg-ink/15" : "hover:bg-ink/10"}`}
            >
              Export
            </button>
          )}
          <HideButton onClick={onClose} />
        </div>
      </div>

      {tab === "loved" && exportOpen && loved.length > 0 && (
        <div className="px-3.5 py-3 border-b border-ink/10 bg-ink/[0.03] text-[13px] space-y-2.5">
          <button
            onClick={send}
            className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium bg-primary text-primary-foreground active:scale-[0.99] transition"
          >
            <Send className="w-4 h-4" /> Send to Spotify, YouTube Music…
          </button>
          <p className="text-muted-foreground leading-snug text-[12px]">
            {sent
              ? "Your list is copied. On the page that opened, choose \u201cFree text\u201d, paste, then pick your music app. It matches each song for you."
              : "Copies your loved songs and opens a free transfer site that builds the playlist in your music app."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={copy} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-ink/10 hover:bg-ink/15">
              <Copy className="w-3.5 h-3.5" />
              {copied ? "Copied!" : "Copy list"}
            </button>
            <button
              onClick={() => download("loved-songs.csv", asCsv(loved), "text/csv").then((m) => m && setSaved(m))}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-ink/10 hover:bg-ink/15"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
          {saved && <p className="text-[12px] text-emerald-300">{saved}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            <span className="text-muted-foreground">Or paste into:</span>
            <a href="https://www.tunemymusic.com/transfer" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
              TuneMyMusic
            </a>
            <a href="https://soundiiz.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
              Soundiiz
            </a>
          </div>
        </div>
      )}

      <div className="max-h-[40vh] overflow-y-auto scroll-thin">
        {tab === "heard" && (
          <>
            {quietStation && (
              <div className="mx-2.5 mt-2.5 mb-1 rounded-xl bg-ink/[0.04] ring-1 ring-ink/10 px-3 py-2.5 flex items-center gap-3">
                <AudioLines className="w-4 h-4 text-muted-foreground shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] leading-snug line-clamp-2 break-words">{quietStation} isn't sharing song names</div>
                  <div className="text-[11.5px] text-muted-foreground leading-snug">
                    {canAskShazam ? "Shazam can listen in. Keep the sound on the speaker." : "So songs from here won't appear in this list."}
                  </div>
                </div>
                {canAskShazam && (
                  <button
                    onClick={askShazam}
                    className="shrink-0 px-3 py-1.5 rounded-full text-[12px] ring-1 ring-sky-400/40 text-sky-300 hover:bg-sky-400/10 transition"
                  >
                    Ask Shazam
                  </button>
                )}
              </div>
            )}
            {!enabled && (
              <p className="px-3.5 py-3 text-sm text-muted-foreground">
                Song titles need the helper Worker. See the README to set it up (about five minutes, free).
              </p>
            )}
            {enabled && log.length === 0 && !quietStation && (
              <p className="px-3.5 py-3 text-sm text-muted-foreground">Songs show up here as you listen. Not every station sends titles.</p>
            )}
            {log.map((t, i) => (
              <div key={`${t.at}-${i}`} className="px-3.5 py-2 border-b border-ink/5 last:border-0 flex gap-2.5">
                <Art src={t.art} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-snug">{t.song ?? t.title}</div>
                  {t.artist && <div className="text-[12px] text-foreground/75">{t.artist}</div>}
                  <div className="mt-0.5 flex items-center gap-3 sm:gap-2 text-[12px] sm:text-[11px] text-muted-foreground">
                    <span className="truncate">
                      {t.stationName} · {when(t.at)}
                    </span>
                    <Links t={t} />
                  </div>
                </div>
                {isShow(t) ? (
                  <span className="shrink-0 self-center p-1.5 -mr-1 text-muted-foreground/60" title="A show or DJ set, not a single song">
                    <Mic className="w-4 h-4" />
                  </span>
                ) : (
                  <HeartBtn on={isLoved(t)} onClick={() => onToggleLove(t)} />
                )}
              </div>
            ))}
          </>
        )}

        {tab === "loved" && (
          <>
            {loved.length === 0 && (
              <p className="px-3.5 py-3 text-sm text-muted-foreground">
                Tap the heart on a song you like, here or in the player, and it lands in this list. Put them in any order, then take them to Spotify or YouTube Music.
              </p>
            )}
            {loved.map((t, i) => (
              <div key={t.key} className="pl-1.5 pr-3.5 py-2 border-b border-ink/5 last:border-0 flex gap-2">
                <div className="flex flex-col justify-center shrink-0 -my-1">
                  <button
                    onClick={() => onMove(t.key, -1)}
                    disabled={i === 0}
                    className="tap p-1.5 sm:p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-20"
                    aria-label="Move up"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onMove(t.key, 1)}
                    disabled={i === loved.length - 1}
                    className="tap p-1.5 sm:p-1 rounded text-muted-foreground hover:text-foreground disabled:opacity-20"
                    aria-label="Move down"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
                <Art src={t.art} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm leading-snug">{t.song ?? t.title}</div>
                  {t.artist && <div className="text-[12px] text-foreground/75">{t.artist}</div>}
                  <div className="mt-0.5 flex items-center gap-3 sm:gap-2 text-[12px] sm:text-[11px] text-muted-foreground">
                    {t.stationName && <span className="truncate">{t.stationName}</span>}
                    <Links t={t} />
                  </div>
                </div>
                <HeartBtn on onClick={() => onToggleLove(t)} />
              </div>
            ))}
          </>
        )}

        {tab === "radar" && radar && <RadarTab radar={radar} loved={loved} heard={log} onTune={onTune} />}
      </div>
    </div>
  );
}

export interface RadarApi {
  watched: string[];
  add: (artist: string) => void;
  remove: (artist: string) => void;
  hits: RadarHit[];
  active: boolean;
  possible: boolean;
}

/** Song radar: the artists you're watching for, suggestions, and recent finds */
function RadarTab({ radar, loved, heard, onTune }: { radar: RadarApi; loved: LovedTrack[]; heard: HeardTrack[]; onTune?: (s: Station) => void }) {
  const [text, setText] = useState("");
  // Suggest artists from your loved songs, then from what you've heard most
  const counts = new Map<string, number>();
  for (const t of loved) if (t.artist) counts.set(t.artist, (counts.get(t.artist) ?? 0) + 3);
  for (const t of heard) if (t.artist) counts.set(t.artist, (counts.get(t.artist) ?? 0) + 1);
  const have = new Set(radar.watched.map((w) => w.toLowerCase()));
  const ideas = [...counts.entries()]
    .filter(([a]) => !have.has(a.toLowerCase()) && a.length <= 40)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([a]) => a);
  return (
    <div className="px-3.5 py-3 space-y-2.5">
      <p className="text-[12px] text-muted-foreground leading-snug">
        Name artists you love. While the app is open, it keeps an ear on your favourite stations and tells you when one of them comes on.
      </p>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          radar.add(text);
          setText("");
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={60}
          placeholder="Artist, e.g. Fat Freddy's Drop"
          className="flex-1 min-w-0 bg-ink/5 ring-1 ring-ink/15 rounded-lg px-2.5 py-1.5 text-[13px] outline-none focus:ring-emerald-300/60"
        />
        <button className="shrink-0 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-emerald-400/80 text-black hover:bg-emerald-400">Watch</button>
      </form>
      {radar.watched.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {radar.watched.map((a) => (
            <span key={a} className="flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full bg-emerald-400/10 ring-1 ring-emerald-300/40 text-[12px]">
              {a}
              <button onClick={() => radar.remove(a)} className="p-0.5 rounded-full hover:bg-ink/15 text-muted-foreground" aria-label={`Stop watching ${a}`}>
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {ideas.length > 0 && (
        <div className="flex flex-wrap gap-1 items-center">
          <span className="text-[11px] text-muted-foreground mr-0.5">From your songs:</span>
          {ideas.map((a) => (
            <button key={a} onClick={() => radar.add(a)} className="flex items-center gap-0.5 px-2 py-0.5 rounded-full ring-1 ring-ink/10 text-[11px] text-muted-foreground hover:text-foreground">
              <Plus className="w-3 h-3" />
              {a}
            </button>
          ))}
        </div>
      )}
      {!radar.possible ? (
        <p className="text-[11px] text-muted-foreground">Radar needs song titles, which aren't available here.</p>
      ) : (
        radar.watched.length > 0 &&
        !radar.active && <p className="text-[11px] text-muted-foreground">Add some favourite stations (☆), and turn off Data saver, for the radar to look.</p>
      )}
      {radar.hits.length > 0 && (
        <div className="pt-1 border-t border-ink/10">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground py-1.5">Spotted</div>
          {radar.hits.map((h) => (
            <button
              key={`${h.station.id}${h.at}`}
              onClick={() => onTune?.(h.station)}
              className="w-full text-left flex items-baseline gap-2 py-1 hover:bg-ink/5 rounded-md px-1"
            >
              <span className="min-w-0 flex-1 truncate text-[13px]">
                {h.artist}
                {h.song && <span className="text-muted-foreground"> · {h.song}</span>}
                <span className="block text-[11px] text-muted-foreground truncate">on {h.station.name}</span>
              </span>
              <span className="text-[11px] text-muted-foreground shrink-0">{new Date(h.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
