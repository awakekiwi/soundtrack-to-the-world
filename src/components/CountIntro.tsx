import { useEffect, useRef, useState } from "react";

/**
 * The "we're live" moment, once per visit: when the globe is ready, the
 * station count appears large in the middle, ticks up as the stations
 * switch on, then shrinks and glides up into its place under the title.
 * As it lands, a wave of light runs across the station dots (onLand).
 */
const COUNT_MS = 1200;
const HOLD_MS = 450;
const FLY_MS = 950;
const KEY = "stw.countIntro.v1";

export function introDone() {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export default function CountIntro({
  count,
  start,
  target,
  onLand,
  onDone,
}: {
  count: number;
  /** Go: the globe's ready and the loading line has gone */
  start: boolean;
  /** Where it lands: the count under the title */
  target: React.RefObject<HTMLElement>;
  onLand: () => void;
  onDone: () => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(0);
  const [phase, setPhase] = useState<"wait" | "count" | "fly">("wait");
  const live = useRef({ onLand, onDone });
  live.current = { onLand, onDone };

  useEffect(() => {
    if (!start || phase !== "wait") return;
    try {
      sessionStorage.setItem(KEY, "1");
    } catch {
      /* fine */
    }
    setPhase("count");
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / COUNT_MS);
      // Fast at first, settling onto the real number
      setShown(Math.round(count * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
      else window.setTimeout(() => setPhase("fly"), HOLD_MS);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  // The glide home: from the middle of the screen, big, to the count's own
  // spot and size, so the hand-over is seamless
  useEffect(() => {
    if (phase !== "fly") return;
    const node = el.current;
    const dest = target.current?.getBoundingClientRect();
    if (!node || !dest) {
      live.current.onLand();
      live.current.onDone();
      return;
    }
    const scale = Math.min(3.4, (window.innerWidth * 0.8) / Math.max(dest.width, 1));
    const fromX = window.innerWidth / 2 - (dest.left + (dest.width * scale) / 2);
    const fromY = window.innerHeight * 0.44 - (dest.top + (dest.height * scale) / 2);
    node.style.left = `${dest.left}px`;
    node.style.top = `${dest.top}px`;
    const anim = node.animate(
      [
        { transform: `translate(${fromX}px, ${fromY}px) scale(${scale})`, letterSpacing: "0.02em" },
        { transform: "translate(0, 0) scale(1)", letterSpacing: "0em" },
      ],
      { duration: FLY_MS, easing: "cubic-bezier(.6,.02,.25,1)", fill: "forwards" }
    );
    const land = window.setTimeout(() => live.current.onLand(), FLY_MS * 0.82);
    anim.onfinish = () => live.current.onDone();
    return () => {
      window.clearTimeout(land);
      anim.cancel();
    };
  }, [phase, target]);

  if (phase === "wait") return null;

  // Before the glide it sits centred (worked out from the landing spot, so
  // it's the same element all the way and nothing jumps)
  const dest = target.current?.getBoundingClientRect();
  const scale = dest ? Math.min(3.4, (window.innerWidth * 0.8) / Math.max(dest.width, 1)) : 3;
  const centred =
    phase === "count" && dest
      ? {
          left: dest.left,
          top: dest.top,
          transform: `translate(${window.innerWidth / 2 - (dest.left + (dest.width * scale) / 2)}px, ${
            window.innerHeight * 0.44 - (dest.top + (dest.height * scale) / 2)
          }px) scale(${scale})`,
          letterSpacing: "0.02em",
        }
      : {};

  return (
    <div
      ref={el}
      aria-hidden
      className="on-globe fixed z-[45] pointer-events-none origin-top-left whitespace-nowrap text-[12px] text-foreground/90 flex items-center gap-1.5 animate-in fade-in duration-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
      style={centred}
    >
      <OnAirLamp lit={phase === "fly"} />
      <span className="tabular-nums">{(phase === "fly" ? count : shown).toLocaleString()}</span> stations on air
    </div>
  );
}

/** A tiny "on air" light, as in a studio: it glows while the radio's live */
export function OnAirLamp({ lit = true }: { lit?: boolean }) {
  return (
    <span
      className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 transition-all duration-700 ${
        lit ? "bg-[#ff4d4d] shadow-[0_0_6px_1px_rgba(255,77,77,0.75)] onair-breathe" : "bg-[#ff4d4d]/30"
      }`}
    />
  );
}
