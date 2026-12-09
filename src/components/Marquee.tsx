import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * One line of text that, when it's too long to fit, glides slowly across
 * and back like a car-radio display: pausing at the start, easing over to
 * show the end, pausing, then easing home. Short text just sits still.
 * With "reduce motion" on (many phones turn it on with battery saver), long
 * text stays on one line and ends in "…" instead of moving.
 */
const SPEED = 28; // pixels per second
const PAUSE_MS = 2400;

const reduceMotion = (() => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
})();

export default function Marquee({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [over, setOver] = useState(0);

  // How much doesn't fit (re-measured when the text or the space changes)
  useLayoutEffect(() => {
    const b = box.current;
    const i = inner.current;
    if (!b || !i) return;
    const measure = () => setOver(Math.max(0, Math.ceil(i.scrollWidth - b.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(i);
    return () => ro.disconnect();
  }, [children]);

  useEffect(() => {
    const i = inner.current;
    if (!i || over < 4 || reduceMotion) return;
    const dist = over + 18; // past the fade, so the last letters are clear
    const travel = (dist / SPEED) * 1000;
    const total = PAUSE_MS * 2 + travel * 2;
    const at = (ms: number) => ms / total;
    const anim = i.animate(
      [
        { transform: "translateX(0)", offset: 0 },
        { transform: "translateX(0)", offset: at(PAUSE_MS), easing: "ease-in-out" },
        { transform: `translateX(${-dist}px)`, offset: at(PAUSE_MS + travel) },
        { transform: `translateX(${-dist}px)`, offset: at(PAUSE_MS * 2 + travel), easing: "ease-in-out" },
        { transform: "translateX(0)", offset: 1 },
      ],
      { duration: total, iterations: Infinity }
    );
    return () => anim.cancel();
  }, [over, children]);

  const moving = over >= 4 && !reduceMotion;
  return (
    <span
      ref={box}
      title={title}
      className={`block min-w-0 overflow-hidden whitespace-nowrap ${reduceMotion ? "text-ellipsis" : ""} ${className}`}
      style={
        moving
          ? {
              // A soft fade on the right edge, so the cut-off reads as "more
              // to come" rather than a word chopped in half
              maskImage: "linear-gradient(90deg, #000 calc(100% - 18px), transparent 100%)",
              WebkitMaskImage: "linear-gradient(90deg, #000 calc(100% - 18px), transparent 100%)",
            }
          : undefined
      }
    >
      {/* No padding here: the measured width must be the text alone, or it
          can mistake its own padding for "doesn't fit" and never stop */}
      <span ref={inner} className={reduceMotion ? "" : "inline-block"}>
        {children}
      </span>
    </span>
  );
}
