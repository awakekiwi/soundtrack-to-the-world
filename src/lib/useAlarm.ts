import { useCallback, useEffect, useRef, useState } from "react";
import { IS_NATIVE } from "./native";
import type { Station } from "./stations";

/**
 * Wake up to a station somewhere in the world.
 *
 * In the app, the alarm is a notification the phone rings at the set time
 * (it works with the app closed); tapping it opens the app and fades the
 * station in. On the website, browsers can't wake a closed page, so the
 * alarm works while the tab stays open.
 */
export interface Alarm {
  on: boolean;
  /** "07:30" */
  time: string;
  /** Days it repeats, 0 = Sunday … 6 = Saturday. Empty: just once */
  days: number[];
  /** The station to wake up to (kept whole, so it plays before the list loads) */
  station?: Station;
  /** When a one-off alarm was set, to tell later whether it has rung */
  armedAt?: number;
}

const KEY = "stw.alarm.v1";
const NOTE_BASE = 7100; // notification ids 7100 (once) and 7101–7107 (each weekday)
export const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

function readAlarm(): Alarm {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || "null");
    if (a && typeof a.time === "string") {
      const alarm: Alarm = { on: !!a.on, time: a.time, days: Array.isArray(a.days) ? a.days : [], station: a.station, armedAt: a.armedAt };
      // A one-off alarm whose time has come and gone has done its job
      if (alarm.on && !alarm.days.length && alarm.armedAt) {
        const due = nextRing(alarm, new Date(alarm.armedAt));
        if (due && due.getTime() < Date.now() - 10 * 60_000) alarm.on = false;
      }
      return alarm;
    }
  } catch {
    /* fall through */
  }
  return { on: false, time: "07:00", days: [] };
}

const hm = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return { h: h || 0, m: m || 0 };
};

/** When the alarm next goes off, after `from` */
export function nextRing(a: Alarm, from = new Date()): Date | null {
  if (!a.on) return null;
  const { h, m } = hm(a.time);
  for (let add = 0; add < 8; add++) {
    const d = new Date(from);
    d.setDate(d.getDate() + add);
    d.setHours(h, m, 0, 0);
    if (d <= from) continue;
    if (!a.days.length || a.days.includes(d.getDay())) return d;
  }
  return null;
}

/** "in 7 h 20 min" */
export function untilText(when: Date) {
  const mins = Math.round((when.getTime() - Date.now()) / 60000);
  if (mins >= 20 * 60) return when.toLocaleDateString(undefined, { weekday: "short" }) + " " + when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (mins < 60) return `in ${Math.max(1, mins)} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `in ${h} h${m ? ` ${m} min` : ""}`;
}

type LN = typeof import("@capacitor/local-notifications").LocalNotifications;
let notes: Promise<LN> | null = null;
const getNotes = () => (notes ??= import("@capacitor/local-notifications").then((m) => m.LocalNotifications));

async function scheduleNative(a: Alarm) {
  const LN = await getNotes();
  const ids = Array.from({ length: 8 }, (_, i) => ({ id: NOTE_BASE + i }));
  await LN.cancel({ notifications: ids }).catch(() => {});
  if (!a.on) return;
  const perm = await LN.requestPermissions();
  if (perm.display !== "granted") throw new Error("notifications");
  await LN.createChannel({
    id: "alarm",
    name: "Alarm",
    description: "Your wake-up station",
    importance: 5,
    visibility: 1,
    vibration: true,
    sound: "stw_chime.wav",
  }).catch(() => {});
  const { h, m } = hm(a.time);
  const base = {
    title: "Good morning",
    body: a.station ? `Tap to wake up to ${a.station.name}` : "Tap to wake up to the radio",
    channelId: "alarm",
    smallIcon: "ic_stat_stw",
    extra: { stw: "alarm" },
  };
  if (!a.days.length) {
    const at = nextRing(a);
    if (at) await LN.schedule({ notifications: [{ ...base, id: NOTE_BASE, schedule: { at, allowWhileIdle: true } }] });
  } else {
    await LN.schedule({
      notifications: a.days.map((d) => ({
        ...base,
        id: NOTE_BASE + 1 + d,
        schedule: { on: { weekday: d + 1, hour: h, minute: m }, allowWhileIdle: true },
      })),
    });
  }
}

export function useAlarm(onWake: (station?: Station) => void) {
  const [alarm, setAlarmState] = useState<Alarm>(readAlarm);
  const [problem, setProblem] = useState<null | "notifications" | "exact">(null);
  const wakeRef = useRef(onWake);
  wakeRef.current = onWake;
  const lastRing = useRef(0);

  const ring = () => {
    // The notification and the in-app clock can both fire: once is enough
    if (Date.now() - lastRing.current < 3 * 60_000) return;
    lastRing.current = Date.now();
    const a = readAlarm();
    wakeRef.current(a.station);
    // A one-off alarm switches itself off once it has rung
    if (a.on && !a.days.length) setAlarmRef.current({ ...a, on: false });
  };

  const setAlarm = useCallback((value: Alarm) => {
    const next = { ...value, armedAt: value.on ? Date.now() : undefined };
    setAlarmState(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* fine */
    }
    if (!IS_NATIVE) return;
    setProblem(null);
    scheduleNative(next)
      .then(async () => {
        if (!next.on) return;
        // Android may hold alarms back by a few minutes unless the app is
        // allowed exact ones; offer the switch if it's off
        const LN = await getNotes();
        const s = await LN.checkExactNotificationSetting().catch(() => null);
        if (s && s.exact_alarm !== "granted") setProblem("exact");
      })
      .catch(() => setProblem("notifications"));
  }, []);

  const setAlarmRef = useRef(setAlarm);
  setAlarmRef.current = setAlarm;

  const allowExact = useCallback(async () => {
    const LN = await getNotes();
    const s = await LN.changeExactNotificationSetting().catch(() => null);
    if (s?.exact_alarm === "granted") {
      setProblem(null);
      scheduleNative(readAlarm()).catch(() => {});
    }
  }, []);

  // Tapping the alarm notification (or it arriving while the app's open)
  useEffect(() => {
    if (!IS_NATIVE) return;
    let live = true;
    const subs: { remove: () => void }[] = [];
    getNotes().then(async (LN) => {
      const a = await LN.addListener("localNotificationActionPerformed", (e) => {
        if (e.notification.extra?.stw === "alarm") ring();
      });
      const b = await LN.addListener("localNotificationReceived", (n) => {
        if (n.extra?.stw === "alarm") ring();
      });
      if (live) subs.push(a, b);
      else [a, b].forEach((s) => s.remove());
    });
    return () => {
      live = false;
      subs.forEach((s) => s.remove());
    };
  }, []);

  // The in-app clock: rings while the page (or app) is open
  useEffect(() => {
    if (!alarm.on) return;
    let due = nextRing(alarm);
    const id = window.setInterval(() => {
      if (!due || Date.now() < due.getTime()) return;
      // More than 10 minutes late (the computer was asleep): skip this one
      if (Date.now() - due.getTime() < 10 * 60_000) ring();
      else if (!alarm.days.length) setAlarm({ ...alarm, on: false });
      due = nextRing(alarm);
    }, 5000);
    return () => window.clearInterval(id);
  }, [alarm]); // eslint-disable-line react-hooks/exhaustive-deps

  return { alarm, setAlarm, problem, allowExact, next: nextRing(alarm) };
}
