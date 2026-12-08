import { useEffect, useRef, type RefObject } from "react";

export const AUTO_HIDE_MS = 5000;

/**
 * Tuck a panel away after a few seconds of nobody doing anything, so the
 * globe gets the screen back (and the idle glide has room to breathe).
 * Any touch, click, scroll, key or mouse movement anywhere starts the count
 * again; it never hides while the pointer is over the panel or while you're
 * typing in it.
 */
export function useAutoHide(ref: RefObject<HTMLElement>, open: boolean, hide: () => void, ms = AUTO_HIDE_MS) {
  const hideRef = useRef(hide);
  hideRef.current = hide;
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    let over = false;
    const busy = () => {
      const el = ref.current;
      const f = document.activeElement;
      return over || (!!el && !!f && el.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName));
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(function check() {
        if (busy()) timer = window.setTimeout(check, ms);
        else hideRef.current();
      }, ms);
    };
    const el = ref.current;
    const enter = () => (over = true);
    const leave = () => {
      over = false;
      arm();
    };
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    events.forEach((e) => window.addEventListener(e, arm, { passive: true }));
    el?.addEventListener("pointerenter", enter);
    el?.addEventListener("pointerleave", leave);
    arm();
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, arm));
      el?.removeEventListener("pointerenter", enter);
      el?.removeEventListener("pointerleave", leave);
    };
  }, [open, ref, ms]);
}
