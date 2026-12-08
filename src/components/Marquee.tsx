import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * One line of text that, when it's too long to fit, glides slowly across
 * and back like a car-radio display: pausing at the start, easing over to
 * show the end, pausing, then easing home. Short text just sits still.
 * With "reduce motion" on, long text wraps onto two lines instead.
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
    const travel = (over / SPEED) * 1000;
    const total = PAUSE_MS * 2 + travel * 2;
    const at = (ms: number) => ms / total;
    const anim = i.animate(
      [
        { transform: "translateX(0)", offset: 0 },
        { transform: "translateX(0)", offset: at(PAUSE_MS), easing: "ease-in-out" },
        { transform: `translateX(${-over}px)`, offset: at(PAUSE_MS + travel) },
        { transform: `translateX(${-over}px)`, offset: at(PAUSE_MS * 2 + travel), easing: "ease-in-out" },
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
      className={`block min-w-0 overflow-hidden ${reduceMotion ? "" : "whitespace-nowrap"} ${className}`}
      style={
        moving
          ? {
              // Soft edges so words fade in and out rather than being chopped
              maskImage: "linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%)",
              WebkitMaskImage: "linear-gradient(90deg, transparent 0, #000 10px, #000 calc(100% - 14px), transparent 100%)",
            }
          : undefined
      }
    >
      <span ref={inner} className={`inline-block ${moving ? "pl-[10px] pr-[14px] -ml-[10px]" : ""} ${reduceMotion ? "line-clamp-2" : ""}`}>
        {children}
      </span>
    </span>
  );
}
