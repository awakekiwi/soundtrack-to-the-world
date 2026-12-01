import { useCallback, useEffect, useRef, useState } from "react";
import type { RadioStatus } from "./useRadio";

export const SLEEP_CHOICES = [15, 30, 45, 60, 90];
/** The last stretch fades gently down to nothing */
const FADE_MS = 60_000;

/**
 * Sleep timer: plays on for a while, fades out over the last minute, then
 * pauses and puts the volume back where it was for next time. Runs on a
 * one-second timer (not animation frames) so it still works with the
 * screen off.
 */
export function useSleep({
  status,
  volume,
  setVolume,
  pause,
}: {
  status: RadioStatus;
  volume: number;
  setVolume: (v: number) => void;
  pause: () => void;
}) {
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  // The volume before the fade began, so it can be put back
  const base = useRef<number | null>(null);
  const live = useRef({ volume, setVolume, pause });
  live.current = { volume, setVolume, pause };

  const restore = () => {
    if (base.current != null) live.current.setVolume(base.current);
    base.current = null;
  };

  const start = useCallback((minutes: number) => {
    restore();
    setEndsAt(Date.now() + minutes * 60_000);
    setNow(Date.now());
  }, []);

  const cancel = useCallback(() => {
    restore();
    setEndsAt(null);
  }, []);

  useEffect(() => {
    if (endsAt == null) return;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      const left = endsAt - t;
      if (left <= 0) {
        live.current.pause();
        restore();
        setEndsAt(null);
        return;
      }
      if (left < FADE_MS) {
        if (base.current == null) base.current = live.current.volume;
        const k = left / FADE_MS;
        live.current.setVolume(base.current * k * k);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [endsAt]);

  // Paused by hand: nothing left to send to sleep
  useEffect(() => {
    if (endsAt != null && (status === "paused" || status === "idle" || status === "error")) cancel();
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const minutesLeft = endsAt == null ? 0 : Math.max(1, Math.ceil((endsAt - now) / 60_000));
  return { active: endsAt != null, minutesLeft, fading: endsAt != null && endsAt - now < FADE_MS, start, cancel };
}
