import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Station } from "./stations";
import { SITE } from "./native";

/**
 * Friends: see what your friends are listening to, and tune in with them.
 * Radio is already live, so tuning in where a friend is means hearing the
 * same song at (nearly) the same moment.
 *
 * Friends are added by invite link only (soundtracktotheworld.com/?friend=
 * code): there's no search or directory. What you're playing is shared only
 * when you switch it on, and only with friends. The rules live in the
 * database (supabase/friends.sql), so the app can't see more than it should.
 */

export interface Friend {
  id: string;
  name: string;
  /** What they're playing, if they share it and are listening now */
  station: Partial<Station> & { id: string; name: string; lat: number; lon: number };
  updatedAt?: string;
}
type FriendRow = { user_id: string; display_name: string; station: Friend["station"] | null; updated_at: string | null };

interface Profile {
  name: string;
  code: string;
  share: boolean;
}

const PENDING = "stw.pendingFriend";
const POLL_MS = 20_000;
const BEAT_MS = 3 * 60_000;

/** The station details a friend needs to tune in, kept small */
function slim(s: Station) {
  return {
    id: s.id,
    name: s.name,
    lat: s.lat,
    lon: s.lon,
    family: s.family,
    country: s.country,
    state: s.state,
    url: s.url,
    hls: s.hls,
    codec: s.codec,
    favicon: s.favicon,
  };
}

// An invite link opened: remember it until you're signed in
(() => {
  try {
    const u = new URL(location.href);
    const code = u.searchParams.get("friend");
    if (!code) return;
    localStorage.setItem(PENDING, code);
    u.searchParams.delete("friend");
    history.replaceState(null, "", u);
  } catch {
    /* fine */
  }
})();

export const hasPendingInvite = () => {
  try {
    return !!localStorage.getItem(PENDING);
  } catch {
    return false;
  }
};

export function useFriends({
  client,
  user,
  playing,
}: {
  client: SupabaseClient | null;
  user: User | null;
  /** The station playing right now (null when stopped) */
  playing: Station | null;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const signedIn = !!client && !!user;

  // "Sam just tuned in": a friend who wasn't listening at the last look
  // (not on the very first look, or everyone would "just" tune in)
  const [tunedIn, setTunedIn] = useState<Friend | null>(null);
  const seen = useRef<Map<string, string | null> | null>(null);
  const load = useCallback(async () => {
    if (!client) return;
    const { data, error } = await client.rpc("my_friends");
    if (error || !Array.isArray(data)) return;
    const rows = data as FriendRow[];
    const before = seen.current;
    const now = new Map(rows.map((r) => [r.user_id, r.station?.id ?? null]));
    if (before) {
      const fresh = rows.find((r) => r.station && !before.get(r.user_id));
      if (fresh?.station) setTunedIn({ id: fresh.user_id, name: fresh.display_name, station: fresh.station });
    }
    seen.current = now;
    setFriends(rows);
  }, [client]);

  // Signed in: make sure there's a profile, then accept any waiting invite
  useEffect(() => {
    if (!client || !user) {
      setProfile(null);
      setFriends([]);
      setReady(false);
      return;
    }
    let live = true;
    (async () => {
      const meta = user.user_metadata || {};
      const guess = (meta.full_name || meta.name || user.email?.split("@")[0] || "Listener") as string;
      const { data, error } = await client.rpc("ensure_profile", { p_name: guess.split(" ")[0] });
      if (!live) return;
      if (error || !data) {
        setReady(false); // friends.sql not run yet: the feature stays hidden
        return;
      }
      const p = data as { display_name: string; invite_code: string; share_playing: boolean };
      setProfile({ name: p.display_name, code: p.invite_code, share: p.share_playing });
      setReady(true);
      let pending: string | null = null;
      try {
        pending = localStorage.getItem(PENDING);
      } catch {
        /* fine */
      }
      if (pending) {
        const r = await client.rpc("add_friend", { p_code: pending });
        try {
          localStorage.removeItem(PENDING);
        } catch {
          /* fine */
        }
        if (!live) return;
        if (r.error) setNotice(r.error.message.includes("own invite") ? "That's your own invite link" : "That invite link isn't valid any more");
        else setNotice(`You and ${r.data} are now friends`);
      }
      load();
    })();
    return () => {
      live = false;
    };
  }, [client, user, load]);

  // Keep the list fresh while the app's on screen
  useEffect(() => {
    if (!ready) return;
    const tick = () => document.visibilityState === "visible" && load();
    const id = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ready, load]);

  // Tell friends what's playing (only when sharing is on)
  const share = !!profile?.share;
  const playingId = playing?.id ?? null;
  const last = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!client || !user || !ready || !share) return;
    const send = () => {
      void client
        .from("now_playing")
        .upsert({ user_id: user.id, station: playing ? slim(playing) : null, updated_at: new Date().toISOString() });
      last.current = playingId;
    };
    if (last.current !== playingId) send();
    if (!playing) return;
    const id = window.setInterval(send, BEAT_MS);
    return () => window.clearInterval(id);
  }, [client, user, ready, share, playingId]); // eslint-disable-line react-hooks/exhaustive-deps

  const setShare = useCallback(
    async (on: boolean) => {
      if (!client || !user || !profile) return;
      setProfile({ ...profile, share: on });
      last.current = undefined;
      await client.from("profiles").update({ share_playing: on }).eq("user_id", user.id);
      if (!on) await client.from("now_playing").upsert({ user_id: user.id, station: null, updated_at: new Date().toISOString() });
    },
    [client, user, profile]
  );

  const setName = useCallback(
    async (name: string) => {
      const clean = name.trim().slice(0, 40);
      if (!client || !user || !profile || !clean) return;
      setProfile({ ...profile, name: clean });
      await client.from("profiles").update({ display_name: clean }).eq("user_id", user.id);
    },
    [client, user, profile]
  );

  const removeFriend = useCallback(
    async (id: string) => {
      if (!client || !user) return;
      const [a, b] = [user.id, id].sort();
      setFriends((f) => f.filter((x) => x.user_id !== id));
      await client.from("friendships").delete().eq("a", a).eq("b", b);
    },
    [client, user]
  );

  const newLink = useCallback(async () => {
    if (!client || !profile) return;
    const { data } = await client.rpc("new_invite_code");
    if (typeof data === "string") setProfile({ ...profile, code: data });
  }, [client, profile]);

  const inviteLink = profile ? `${SITE}/?friend=${profile.code}` : null;

  const invite = useCallback(async () => {
    if (!inviteLink || !profile) return;
    const text = `Come listen to the world's radio with me on Soundtrack to the World`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Soundtrack to the World", text, url: inviteLink });
        return;
      }
    } catch {
      return; // closed the share sheet
    }
    try {
      await navigator.clipboard.writeText(`${text}: ${inviteLink}`);
      setNotice("Invite link copied: paste it to a friend");
    } catch {
      setNotice(inviteLink);
    }
  }, [inviteLink, profile]);

  const list: (Friend | { id: string; name: string; station: null })[] = friends.map((f) =>
    f.station ? { id: f.user_id, name: f.display_name, station: f.station, updatedAt: f.updated_at ?? undefined } : { id: f.user_id, name: f.display_name, station: null }
  );
  const listening = list.filter((f): f is Friend => !!f.station);

  return {
    signedIn,
    ready,
    profile,
    friends: list,
    listening,
    notice,
    tunedIn,
    clearTunedIn: () => setTunedIn(null),
    clearNotice: () => setNotice(null),
    setShare,
    setName,
    removeFriend,
    invite,
    newLink,
    refresh: load,
  };
}
