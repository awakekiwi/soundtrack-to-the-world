import Marquee from "./Marquee";
import { AlarmClock, AudioWaveform, Check, Circle, ExternalLink, Heart, Share2, ListMusic, Loader2, Moon, Music2, Square, Pause, Play, Shuffle, SkipBack, Star, SkipForward, Sun, Volume2, VolumeX, Waves, Radio } from "lucide-react";
import { FAMILY_BY_ID, placeLine, type Station } from "@/lib/stations";
import type { RadioStatus } from "@/lib/useRadio";
import { isNightAt, localTime } from "@/lib/geo";
import { isShow, searchLinks, type Track } from "@/lib/useNowPlaying";
import type { Recording } from "@/lib/useRecorder";
import { useState } from "react";
import { shareStation } from "@/lib/share";

// Three little bars that dance while a station is playing (from Sun Chaser)
const Equalizer = ({ active, color }: { active: boolean; color: string }) => (
  <span className="flex items-end gap-[2px] h-3.5 w-3.5 shrink-0" aria-hidden>
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className={`w-[3px] rounded-sm ${active ? "animate-pulse" : ""}`}
        style={{
          background: color,
          height: active ? `${[60, 100, 40][i]}%` : "30%",
          animationDelay: `${i * 0.18}s`,
          animationDuration: "0.9s",
        }}
      />
    ))}
  </span>
);

export const DRIFT_CHOICES = [2, 5, 10, 20];

interface Props {
  station: Station | null;
  status: RadioStatus;
  volume: number;
  setVolume: (v: number) => void;
  staticOn: boolean;
  setStaticOn: (v: boolean) => void;
  onToggle: () => void;
  onBack: () => void;
  canGoBack: boolean;
  onNext: () => void;
  onSurprise: () => void;
  drift: boolean;
  setDrift: (v: boolean) => void;
  /** Visualiser mode: sound ripples across the earth */
  visualiser: boolean;
  setVisualiser: (v: boolean) => void;
  driftMinutes: number;
  setDriftMinutes: (m: number) => void;
  driftProgress: number;
  track: Track | null;
  recording: Recording | null;
  onRecord: () => void;
  tracksOpen: boolean;
  onToggleTracks: () => void;
  trackCount: number;
  isFav: boolean;
  onToggleFav: () => void;
  /** Is the song playing now in your loved list? */
  trackLoved: boolean;
  onLoveTrack: () => void;
  /** Sleep timer and alarm */
  timersOpen: boolean;
  onToggleTimers: () => void;
  sleepMinutes: number;
  alarmOn: boolean;
}

function ShareButton({ station, round }: { station: Station; round?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={async () => {
        const r = await shareStation(station);
        if (r === "copied") {
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        }
      }}
      className={`tap shrink-0 transition active:scale-90 ${round ? "p-2 rounded-full ring-1 ring-white/10" : ""} ${
        copied ? "text-emerald-300" : round ? "text-foreground/80" : "text-muted-foreground hover:text-foreground"
      }`}
      title={copied ? "Link copied" : "Share this station"}
      aria-label="Share this station"
    >
      {copied ? <Check className={round ? "w-4 h-4" : "w-3.5 h-3.5"} /> : <Share2 className={round ? "w-4 h-4" : "w-3.5 h-3.5"} />}
    </button>
  );
}

function statusLine(status: RadioStatus, station: Station | null) {
  if (!station) return "Tap a dot, search, or let it drift";
  if (status === "tuning") return "Tuning in…";
  if (status === "error") return "Couldn't catch a signal. Try another";
  if (status === "paused") return "Paused";
  return null;
}

export default function PlayerBar(p: Props) {
  const s = p.station;
  const fam = s ? FAMILY_BY_ID[s.family] : null;
  const color = fam?.color ?? "hsl(var(--primary))";
  const playing = p.status === "playing";
  const tuning = p.status === "tuning";
  const line = statusLine(p.status, s);
  const night = s ? isNightAt(s.lat, s.lon) : false;
  // Generous tap targets (44px+), still quiet to look at
  const iconBtn =
    "p-2.5 rounded-full text-foreground/85 hover:text-foreground hover:bg-white/10 active:scale-95 active:bg-white/15 transition disabled:opacity-35 disabled:pointer-events-none";

  // Station name, above the song. On bigger screens its star, share and
  // website buttons sit beside it; on phones they move (star onto the logo,
  // share to the bottom row) so the name has the room
  const nameRow = (
    <div className="flex items-center gap-2 md:gap-1.5">
              {s && (
                <span className="shrink-0">
                  <Equalizer active={playing} color={color} />
                </span>
              )}
              <Marquee className="font-display text-[16px] sm:text-[17px] leading-snug text-foreground" title={s?.name}>
                {s?.name ?? "Soundtrack to the World"}
              </Marquee>
              {s && (
                <span className="hidden md:flex items-center gap-1.5 shrink-0">
                <button
                  onClick={p.onToggleFav}
                  className={`tap shrink-0 transition active:scale-90 ${p.isFav ? "text-amber-300" : "text-muted-foreground hover:text-amber-200"}`}
                  title={p.isFav ? "Remove from favourites (F)" : "Add to favourites (F)"}
                  aria-label={p.isFav ? "Remove from favourites" : "Add to favourites"}
                >
                  <Star className={`w-4 h-4 ${p.isFav ? "fill-current" : ""}`} />
                </button>
              <ShareButton station={s} />
              {s.homepage && (
                <a
                  href={s.homepage}
                  target="_blank"
                  rel="noreferrer"
                  className="tap text-muted-foreground hover:text-foreground shrink-0"
                  title="Station website"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
                </span>
              )}
            </div>
  );

  return (
    <div className="pointer-events-auto w-full max-w-5xl mx-auto rounded-2xl bg-popover/70 backdrop-blur-xl ring-1 ring-white/10 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.7)] overflow-hidden">
      {/* Drift countdown: a hairline that fills until the next hop */}
      <div className="h-[2px] bg-white/5">
        {p.drift && (
          <div className="h-full transition-[width] duration-1000 ease-linear" style={{ width: `${p.driftProgress * 100}%`, background: color }} />
        )}
      </div>

      <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
        {/* Station */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="relative shrink-0">
          <div
            className="w-11 h-11 shrink-0 rounded-xl overflow-hidden flex items-center justify-center bg-white/5 ring-1"
            style={{ boxShadow: playing ? `0 0 18px -4px ${color}` : undefined, borderColor: color, ["--tw-ring-color" as string]: `${color}55` }}
          >
            {p.track?.art || s?.favicon ? (
              <img
                key={p.track?.art || s?.favicon}
                src={p.track?.art || s?.favicon}
                alt=""
                className="w-full h-full object-cover"
                onError={(e) => ((e.target as HTMLImageElement).style.display = "none")}
              />
            ) : (
              <Radio className="w-5 h-5" style={{ color }} />
            )}
          </div>
          {/* Phones: the favourite star sits on the logo's corner */}
          {s && (
            <button
              onClick={p.onToggleFav}
              className={`tap md:hidden absolute -top-1.5 -right-1.5 w-[22px] h-[22px] grid place-items-center rounded-full bg-popover ring-1 ring-white/15 shadow transition active:scale-90 ${
                p.isFav ? "text-amber-300" : "text-muted-foreground"
              }`}
              aria-label={p.isFav ? "Remove from favourites" : "Add to favourites"}
            >
              <Star className={`w-3 h-3 ${p.isFav ? "fill-current" : ""}`} />
            </button>
          )}
          </div>
          <div className="min-w-0 flex-1">
            {nameRow}
            {/* Long names and titles glide across, car-radio style, rather
                than shrinking or getting cut off */}
            <div className="mt-0.5 text-[13px] sm:text-[13.5px] leading-snug text-foreground/75 flex items-center gap-1.5">
              {line ??
                (p.track ? (
                  <>
                    <Music2 className="w-3.5 h-3.5 shrink-0" style={{ color }} />
                    <a
                      href={searchLinks(p.track).youtube}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 text-foreground hover:underline underline-offset-2"
                      title={`${p.track.title}: look it up`}
                    >
                      <Marquee>
                        {p.track.artist ? (
                          <>
                            {p.track.song} <span className="text-foreground/60">· {p.track.artist}</span>
                          </>
                        ) : (
                          p.track.title
                        )}
                      </Marquee>
                    </a>
                    {!isShow(p.track) && <button
                      onClick={p.onLoveTrack}
                      className={`tap shrink-0 p-0.5 -m-0.5 ml-1 sm:ml-0 transition active:scale-90 ${p.trackLoved ? "text-rose-400" : "text-muted-foreground hover:text-rose-300"}`}
                      title={p.trackLoved ? "Remove from your loved songs" : "Love this song"}
                      aria-label={p.trackLoved ? "Remove from loved songs" : "Love this song"}
                    >
                      <Heart className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${p.trackLoved ? "fill-current" : ""}`} />
                    </button>}
                  </>
                ) : (
                <>
                  {night ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0" />}
                  <Marquee className="flex-1">
                    {placeLine(s!)} · {localTime(s!.lat, s!.lon)}
                    {s!.tags.length > 0 && <span className="italic opacity-80"> · {s!.tags.slice(0, 3).join(", ")}</span>}
                  </Marquee>
                </>
                ))}
            </div>
          </div>
        </div>

        {/* Transport */}
        <div className="flex items-center shrink-0">
          <button onClick={p.onBack} className={`${iconBtn} hidden sm:block`} disabled={!p.canGoBack} aria-label="Previous station" title="Back to the last station">
            <SkipBack className="w-5 h-5" />
          </button>
          <button
            onClick={p.onToggle}
            className="mx-1 w-12 h-12 rounded-full flex items-center justify-center text-primary-foreground shadow-lg active:scale-95 transition"
            style={{ background: color }}
            aria-label={playing || tuning ? "Pause" : "Play"}
          >
            {tuning ? <Loader2 className="w-6 h-6 animate-spin" /> : playing ? <Pause className="w-6 h-6" /> : <Play className="w-6 h-6 ml-0.5" />}
          </button>
          <button onClick={p.onNext} className={iconBtn} aria-label="Next station along the dial" title="Next: the nearest station you haven't heard">
            <SkipForward className="w-5 h-5" />
          </button>
          <button onClick={p.onSurprise} className={iconBtn} aria-label="Surprise me" title="Surprise me: somewhere small and unexpected">
            <Shuffle className="w-5 h-5" />
          </button>
        </div>

        {/* Drift + sound */}
        <div className="hidden md:flex items-center gap-1 shrink-0 pl-1 border-l border-white/10">
          <RecordButton {...p} />
          <TracksButton {...p} compact />
          <TimersButton {...p} />
          <VisualiserButton {...p} compact />
          <button
            onClick={() => p.setDrift(!p.drift)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs transition ${
              p.drift ? "bg-primary/20 text-primary ring-1 ring-primary/50" : "hover:bg-white/10 text-muted-foreground hover:text-foreground"
            }`}
            title="Drift: wander on its own to a new station every few minutes"
          >
            <Waves className="w-4 h-4" />
            Drift
          </button>
          {p.drift && (
            <select
              value={p.driftMinutes}
              onChange={(e) => p.setDriftMinutes(Number(e.target.value))}
              className="bg-transparent text-xs text-muted-foreground outline-none cursor-pointer"
              aria-label="Minutes per station"
            >
              {DRIFT_CHOICES.map((m) => (
                <option key={m} value={m} className="bg-popover">
                  {m} min
                </option>
              ))}
            </select>
          )}
          <button
            onClick={() => p.setStaticOn(!p.staticOn)}
            className={`px-2 py-1.5 rounded-full text-[11px] tracking-wide transition ${
              p.staticOn ? "text-foreground/80 hover:bg-white/10" : "text-muted-foreground/50 line-through hover:bg-white/10"
            }`}
            title="Dial static between stations"
          >
            static
          </button>
          <label className="flex items-center gap-1 pl-1" title="Volume">
            <button onClick={() => p.setVolume(p.volume > 0 ? 0 : 0.75)} aria-label="Mute" className="text-muted-foreground hover:text-foreground">
              {p.volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={p.volume}
              onChange={(e) => p.setVolume(Number(e.target.value))}
              className="w-20"
              style={{ accentColor: color }}
              aria-label="Volume"
            />
          </label>
        </div>
      </div>

      {/* Phones: drift gets its own slim row */}
      <div className="md:hidden flex items-center justify-between gap-1 px-2.5 pb-2.5 text-xs border-t border-white/5 pt-2">
        <button
          onClick={() => p.setDrift(!p.drift)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full ring-1 whitespace-nowrap transition active:scale-95 ${
            p.drift ? "bg-primary/20 text-primary ring-primary/50" : "ring-white/10 text-foreground/80"
          }`}
        >
          <Waves className="w-3.5 h-3.5" /> Drift
        </button>
        {p.drift && (
          <button
            onClick={() => p.setDriftMinutes(DRIFT_CHOICES[(DRIFT_CHOICES.indexOf(p.driftMinutes) + 1) % DRIFT_CHOICES.length])}
            className="px-2.5 py-1.5 rounded-full ring-1 ring-primary/40 text-primary tabular-nums whitespace-nowrap active:scale-95"
            aria-label={`Drift every ${p.driftMinutes} minutes. Tap to change`}
          >
            {p.driftMinutes}m
          </button>
        )}
        <div className="flex items-center gap-1 ml-auto">
          {s && <ShareButton station={s} round />}
          <VisualiserButton {...p} compact />
          <TimersButton {...p} />
          <RecordButton {...p} compact />
          <TracksButton {...p} compact />
          <button
            onClick={() => p.setStaticOn(!p.staticOn)}
            className={`px-1.5 py-1.5 ${p.staticOn ? "text-foreground/70" : "text-muted-foreground/50 line-through"}`}
          >
            static
          </button>
        </div>
      </div>
    </div>
  );
}

function TimersButton(p: Props) {
  const busy = p.sleepMinutes > 0;
  return (
    <button
      onClick={p.onToggleTimers}
      className={`tap relative flex items-center gap-1 rounded-full text-xs ring-1 transition active:scale-95 ${busy ? "px-2.5 py-2" : "p-2"} ${
        p.timersOpen || busy ? "bg-primary/20 text-primary ring-primary/50" : "ring-white/10 text-foreground/80 hover:text-foreground hover:bg-white/10"
      }`}
      title={busy ? `Sleep timer: ${p.sleepMinutes} min left` : "Sleep timer and wake-up alarm"}
      aria-label="Sleep timer and alarm"
    >
      <AlarmClock className="w-4 h-4" />
      {busy && <span className="tabular-nums">{p.sleepMinutes}m</span>}
      {p.alarmOn && <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-primary" aria-hidden />}
    </button>
  );
}

function VisualiserButton(p: Props & { compact?: boolean }) {
  const on = p.visualiser;
  return (
    <button
      onClick={() => p.setVisualiser(!on)}
      className={`tap flex items-center gap-1.5 rounded-full text-xs ring-1 transition active:scale-95 ${p.compact ? "p-2" : "px-3 py-1.5"} ${
        on ? "bg-primary/20 text-primary ring-primary/50" : "ring-white/10 text-foreground/80 hover:text-foreground hover:bg-white/10"
      }`}
      title={on ? "Visualiser on: sound ripples across the earth (V)" : "Visualiser: let the sound ripple across the earth (V)"}
      aria-label="Visualiser"
      aria-pressed={on}
    >
      <AudioWaveform className="w-4 h-4" />
      {!p.compact && "Visualiser"}
    </button>
  );
}

function RecordButton(p: Props & { compact?: boolean }) {
  const on = !!p.recording;
  return (
    <button
      onClick={p.onRecord}
      disabled={!p.station && !on}
      className={`flex items-center gap-1.5 ${p.compact && !on ? "p-2.5" : "px-3 py-1.5"} rounded-full text-xs ring-1 transition active:scale-95 disabled:opacity-35 ${
        on ? "bg-red-500/20 text-red-200 ring-red-400/60 animate-pulse" : "ring-white/10 text-foreground/80 hover:text-foreground hover:bg-white/10"
      }`}
      title={on ? "Stop and save the recording" : "Record this station"}
      aria-label={on ? "Stop recording" : "Record"}
    >
      {on ? <Square className="w-3 h-3 fill-current" /> : <Circle className="w-3.5 h-3.5 fill-red-500 text-red-500" />}
      {(!p.compact || on) && <span>{on ? "Stop" : "Rec"}</span>}
    </button>
  );
}

function TracksButton(p: Props & { compact?: boolean }) {
  return (
    <button
      onClick={p.onToggleTracks}
      className={`relative flex items-center gap-1.5 ${p.compact ? "p-2" : "px-3 py-1.5"} rounded-full text-xs ring-1 transition active:scale-95 ${
        p.tracksOpen ? "bg-white/15 text-foreground ring-white/30" : "ring-white/10 text-foreground/80 hover:text-foreground hover:bg-white/10"
      }`}
      title="Tracks heard"
      aria-label="Tracks heard"
    >
      <ListMusic className="w-4 h-4" />
      {!p.compact && <span>Tracks</span>}
      {p.trackCount > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-primary text-primary-foreground text-[9px] leading-[14px] text-center">
          {p.trackCount > 99 ? "99" : p.trackCount}
        </span>
      )}
    </button>
  );
}
