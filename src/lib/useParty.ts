import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel, SupabaseClient, User } from "@supabase/supabase-js";
import type { Station } from "./stations";
import { SITE } from "./native";

/**
 * Listening parties: one person hosts ("Friday night in Lagos"), shares a
 * link, and everyone who joins follows the host's station: when the host
 * changes station, everyone moves with them. Because radio is live, you're
 * all hearing the same song at nearly the same moment. Guests can send
 * emoji reactions that float up on everyone's screen.
 *
 * It runs on Supabase Realtime (broadcast + presence) over a channel named
 * after the party's random code: nothing is stored, and the party ends when
 * everyone leaves. Hosting is Pro; joining is free.
 */

export const REACTIONS = ["🔥", "❤️", "🙌", "😂", "🕺", "🌍"] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface PartyStation {
  id: string;
  name: string;
  lat: number;
  lon: number;
  url: string;
  hls?: boolean;
  codec?: string;
  family?: string;
  country?: string;
  state?: string;
  favicon?: string;
}

export interface Floating {
  key: number;
  emoji: string;
  from: string;
  x: number;
}

const PENDING = "stw.pendingParty";
const code = () =>
  Array.from({ length: 8 }, () => "abcdefghjkmnpqrstuvwxyz23456789"[Math.floor(Math.random() * 31)]).join("");

// A party link opened: remember it until signed in
(() => {
  try {
    const u = new URL(location.href);
    const c = u.searchParams.get("party");
    if (!c) return;
    localStorage.setItem(PENDING, c);
    u.searchParams.delete("party");
    history.replaceState(null, "", u);
  } catch {
    /* fine */
  }
})();

export const hasPendingParty = () => {
  try {
    return !!localStorage.getItem(PENDING);
  } catch {
    return false;
  }
};

const slim = (s: Station): PartyStation => ({
  id: s.id,
  name: s.name,
  lat: s.lat,
  lon: s.lon,
  url: s.url,
  hls: s.hls,
  codec: s.codec,
  family: s.family,
  country: s.country,
  state: s.state,
  favicon: s.favicon,
});

export function useParty({
  client,
  user,
  name,
  current,
  onFollow,
}: {
  client: SupabaseClient | null;
  user: User | null;
  /** Your display name */
  name?: string;
  /** What you're playing now (the host's choice is broadcast) */
  current: Station | null;
  /** The host changed station: tune in */
  onFollow: (s: PartyStation) => void;
}) {
  const [party, setParty] = useState<{ code: string; title: string; host: boolean } | null>(null);
  const [members, setMembers] = useState<{ id: string; name: string; host: boolean }[]>([]);
  const [hostStation, setHostStation] = useState<PartyStation | null>(null);
  const [floating, setFloating] = useState<Floating[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const chan = useRef<RealtimeChannel | null>(null);
  const follow = useRef(onFollow);
  follow.current = onFollow;
  const live = useRef({ current, party });
  live.current = { current, party };

  const float = (emoji: string, from: string) => {
    const key = Math.random();
    setFloating((f) => [...f.slice(-20), { key, emoji, from, x: 15 + Math.random() * 70 }]);
    window.setTimeout(() => setFloating((f) => f.filter((x) => x.key !== key)), 3200);
  };

  const leave = useCallback(() => {
    void chan.current?.unsubscribe();
    chan.current = null;
    setParty(null);
    setMembers([]);
    setHostStation(null);
  }, []);

  const join = useCallback(
    (c: string, title: string, host: boolean) => {
      if (!client || !user) return;
      void chan.current?.unsubscribe();
      const ch = client.channel(`party:${c}`, { config: { broadcast: { self: false }, presence: { key: user.id } } });
      const sendStation = () => {
        const s = live.current.current;
        if (s && live.current.party?.host) ch.send({ type: "broadcast", event: "station", payload: { station: slim(s), title } });
      };
      ch.on("broadcast", { event: "station" }, ({ payload }) => {
        const p = payload as { station: PartyStation; title: string };
        setHostStation(p.station);
        if (!host) {
          setParty((x) => (x ? { ...x, title: p.title } : x));
          if (live.current.current?.id !== p.station.id) follow.current(p.station);
        }
      })
        .on("broadcast", { event: "react" }, ({ payload }) => {
          const p = payload as { emoji: string; from: string };
          if (REACTIONS.includes(p.emoji as Reaction)) float(p.emoji, p.from);
        })
        .on("presence", { event: "sync" }, () => {
          const state = ch.presenceState() as Record<string, { name: string; host: boolean }[]>;
          const list = Object.entries(state).map(([id, metas]) => ({ id, name: metas[0]?.name ?? "Listener", host: !!metas[0]?.host }));
          setMembers(list);
          // Somebody new: the host tells them where the party is
          if (host) sendStation();
          else if (list.length && !list.some((m) => m.host)) setNote("The host has left. You can keep listening.");
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            ch.track({ name: name || "Listener", host });
            if (host) sendStation();
          }
        });
      chan.current = ch;
      setParty({ code: c, title, host });
      setNote(null);
    },
    [client, user, name]
  );

  /** Start a party (Pro): returns its link */
  const host = useCallback(
    (title: string) => {
      const c = code();
      join(c, title.trim() || "Listening party", true);
      return `${SITE}/?party=${c}`;
    },
    [join]
  );

  // Signed in with a party link waiting: join it
  useEffect(() => {
    if (!client || !user || party) return;
    let c: string | null = null;
    try {
      c = localStorage.getItem(PENDING);
      if (c) localStorage.removeItem(PENDING);
    } catch {
      /* fine */
    }
    if (c) join(c, "Listening party", false);
  }, [client, user]); // eslint-disable-line react-hooks/exhaustive-deps

  // The host changes station: everyone follows
  useEffect(() => {
    if (!party?.host || !current || !chan.current) return;
    chan.current.send({ type: "broadcast", event: "station", payload: { station: slim(current), title: party.title } });
    setHostStation(slim(current));
  }, [current?.id, party?.host]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      void chan.current?.unsubscribe();
    },
    []
  );

  const react = useCallback(
    (emoji: Reaction) => {
      float(emoji, "You");
      chan.current?.send({ type: "broadcast", event: "react", payload: { emoji, from: name || "Listener" } });
    },
    [name]
  );

  const link = party ? `${SITE}/?party=${party.code}` : null;
  const shareLink = useCallback(async () => {
    if (!link || !party) return;
    const text = `Join my listening party "${party.title}" on Soundtrack to the World`;
    try {
      if (navigator.share) return void (await navigator.share({ title: party.title, text, url: link }));
    } catch {
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text}: ${link}`);
      setNote("Party link copied: paste it to your friends");
    } catch {
      setNote(link);
    }
  }, [link, party]);

  return {
    party,
    members,
    hostStation,
    floating,
    note,
    clearNote: () => setNote(null),
    host,
    leave,
    react,
    shareLink,
    /** Back to the host's station after wandering off */
    rejoin: () => hostStation && follow.current(hostStation),
  };
}
