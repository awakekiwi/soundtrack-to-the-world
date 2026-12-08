import { useRef } from "react";
import { AlarmClock, BellRing, Moon } from "lucide-react";
import { useAutoHide } from "@/lib/useAutoHide";
import HideButton from "./HideButton";
import type { Station } from "@/lib/stations";
import { DAY_LETTERS, untilText, type Alarm } from "@/lib/useAlarm";
import { SLEEP_CHOICES } from "@/lib/useSleep";
import { IS_NATIVE } from "@/lib/native";

interface Props {
  onClose: () => void;
  sleep: { active: boolean; minutesLeft: number; fading: boolean; start: (m: number) => void; cancel: () => void };
  alarm: Alarm;
  setAlarm: (a: Alarm) => void;
  next: Date | null;
  problem: null | "notifications" | "exact";
  allowExact: () => void;
  current: Station | null;
  favs: Station[];
}

const chip = (on: boolean) =>
  `tap px-3 py-1.5 rounded-full text-xs ring-1 transition active:scale-95 ${
    on ? "bg-primary/20 text-primary ring-primary/50" : "ring-white/10 text-foreground/80 hover:bg-white/10"
  }`;

/** Sleep timer and wake-up alarm, in one small panel above the player */
export default function TimersPanel(p: Props) {
  const a = p.alarm;
  // Stations to wake up to: the one playing now, then your favourites
  const choices: Station[] = [];
  const seen = new Set<string>();
  for (const s of [a.station, p.current, ...p.favs]) if (s && !seen.has(s.id) && seen.add(s.id)) choices.push(s);
  const wakeTo = a.station ?? p.current ?? p.favs[0];
  const set = (patch: Partial<Alarm>) => p.setAlarm({ ...a, station: wakeTo, ...patch });
  const root = useRef<HTMLDivElement>(null);
  useAutoHide(root, true, p.onClose);
  const toggleDay = (d: number) => set({ days: a.days.includes(d) ? a.days.filter((x) => x !== d) : [...a.days, d].sort() });

  return (
    <div ref={root} className="pointer-events-auto w-full sm:w-[360px] ml-auto rounded-2xl bg-popover/85 backdrop-blur-xl ring-1 ring-white/10 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="text-sm font-display">Sleep &amp; wake</span>
        <HideButton onClick={p.onClose} />
      </div>

      {/* Sleep timer */}
      <section className="px-4 py-3 border-b border-white/10">
        <div className="flex items-center gap-2 text-[13px] mb-2">
          <Moon className="w-4 h-4 text-primary" />
          {p.sleep.active ? (
            <span>
              {p.sleep.fading ? "Fading out…" : `Stops in ${p.sleep.minutesLeft} min`}
              <button onClick={p.sleep.cancel} className="ml-2 text-primary hover:underline underline-offset-2">
                Cancel
              </button>
            </span>
          ) : (
            <span className="text-muted-foreground">Fade out and stop after…</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SLEEP_CHOICES.map((m) => (
            <button key={m} onClick={() => p.sleep.start(m)} className={chip(false)}>
              {m < 60 ? `${m} min` : `${m / 60 === 1 ? "1 hour" : `${m / 60} h`}`}
            </button>
          ))}
        </div>
      </section>

      {/* Alarm */}
      <section className="px-4 py-3">
        <button role="switch" aria-checked={a.on} onClick={() => set({ on: !a.on })} className="w-full flex items-center gap-2 text-left">
          <AlarmClock className="w-4 h-4 text-primary" />
          <span className="flex-1 text-[13px]">
            Wake-up alarm
            {a.on && p.next && <span className="text-muted-foreground"> · {untilText(p.next)}</span>}
          </span>
          <span className={`w-9 h-5 rounded-full shrink-0 relative transition ${a.on ? "bg-primary" : "bg-white/15"}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${a.on ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </button>

        <div className={`mt-3 space-y-3 transition ${a.on ? "" : "opacity-50"}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <input
              type="time"
              value={a.time}
              onChange={(e) => e.target.value && set({ time: e.target.value, on: true })}
              className="bg-white/5 ring-1 ring-white/10 rounded-lg px-2.5 py-1.5 text-lg tabular-nums outline-none focus:ring-primary/60 [color-scheme:dark]"
              aria-label="Alarm time"
            />
            <div className="flex gap-1" aria-label="Repeat on">
              {DAY_LETTERS.map((l, d) => (
                <button
                  key={d}
                  onClick={() => toggleDay(d)}
                  className={`tap w-7 h-7 rounded-full text-[11px] transition ${a.days.includes(d) ? "bg-primary/25 text-primary ring-1 ring-primary/50" : "text-muted-foreground hover:bg-white/10"}`}
                  aria-pressed={a.days.includes(d)}
                  title={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][d]}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[11px] text-muted-foreground -mt-1.5">{a.days.length ? (a.days.length === 7 ? "Every day" : "Repeats on the days lit up") : "Once (tap days to repeat)"}</div>

          <label className="block">
            <span className="block text-[12px] text-muted-foreground mb-1">Wake up to</span>
            {choices.length ? (
              <select
                value={wakeTo?.id}
                onChange={(e) => set({ station: choices.find((s) => s.id === e.target.value) })}
                className="w-full bg-white/5 ring-1 ring-white/10 rounded-lg px-2.5 py-2 text-sm outline-none focus:ring-primary/60"
              >
                {choices.map((s) => (
                  <option key={s.id} value={s.id} className="bg-popover">
                    {s.name}
                    {s.country ? ` · ${s.country}` : ""}
                  </option>
                ))}
              </select>
            ) : (
              <span className="block text-sm text-muted-foreground">Play a station first, or star a few favourites.</span>
            )}
          </label>

          {p.problem === "notifications" && (
            <p className="text-[12px] text-amber-200/90 leading-snug">
              <BellRing className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
              The alarm needs notifications. Allow them for Soundtrack to the World in your phone's settings.
            </p>
          )}
          {p.problem === "exact" && (
            <p className="text-[12px] text-amber-200/90 leading-snug">
              Your phone may ring a few minutes late.{" "}
              <button onClick={p.allowExact} className="text-primary underline underline-offset-2">
                Allow exact alarms
              </button>
            </p>
          )}
          <p className="text-[11px] text-muted-foreground/80 leading-snug">
            {IS_NATIVE
              ? "Your phone chimes at the set time. Tap the notification and the station fades in."
              : "Keep this tab open: browsers can't wake a closed page. The Android app can."}
          </p>
        </div>
      </section>
    </div>
  );
}
