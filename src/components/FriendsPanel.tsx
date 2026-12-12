import { useRef, useState } from "react";
import { useAutoHide } from "@/lib/useAutoHide";
import HideButton from "./HideButton";
import { Check, PartyPopper, Pencil, Radio, RefreshCw, UserPlus, Users, X } from "lucide-react";
import type { Friend } from "@/lib/useFriends";
import { FAMILY_BY_ID } from "@/lib/stations";

type Entry = Friend | { id: string; name: string; station: null };

interface Props {
  onClose: () => void;
  signedIn: boolean;
  ready: boolean;
  onSignIn: () => void;
  name?: string;
  share: boolean;
  friends: Entry[];
  playingId?: string;
  onShare: (on: boolean) => void;
  onName: (name: string) => void;
  onInvite: () => void;
  onNewLink: () => void;
  /** Start a listening party (Pro). Undefined while already in one */
  onHostParty?: (title: string) => void;
  onJoin: (f: Friend) => void;
  onRemove: (id: string) => void;
}

const ago = (iso?: string) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 2 ? "now" : `${m} min ago`;
};

/** Friends: who's listening where, tune in with them, invite more */
export default function FriendsPanel(p: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(p.name ?? "");
  const [confirm, setConfirm] = useState<string | null>(null);
  const [partyName, setPartyName] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useAutoHide(root, true, p.onClose);

  const shell = (body: React.ReactNode) => (
    <div ref={root} className="pointer-events-auto w-full sm:w-[380px] ml-auto rounded-2xl bg-popover/85 backdrop-blur-xl ring-1 ring-ink/10 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center justify-between px-4 pt-3">
        <span className="flex items-center gap-2 text-sm font-display">
          <Users className="w-4 h-4 text-primary" /> Friends
        </span>
        <HideButton onClick={p.onClose} />
      </div>
      {body}
    </div>
  );

  if (!p.signedIn || !p.ready) {
    return shell(
      <div className="px-4 pb-4 pt-2 text-[13px] leading-snug">
        <p className="text-muted-foreground">
          See what your friends are tuning in to around the world, and join them with one tap. Radio is live, so you&apos;ll hear the same
          song at the same moment.
        </p>
        {!p.signedIn ? (
          <button onClick={p.onSignIn} className="mt-3 w-full rounded-xl py-2.5 text-sm font-medium bg-primary text-primary-foreground">
            Sign in to add friends
          </button>
        ) : (
          <p className="mt-3 text-muted-foreground/80">Friends is waking up… try again in a moment.</p>
        )}
      </div>
    );
  }

  const listening = p.friends.filter((f): f is Friend => !!f.station);
  const quiet = p.friends.filter((f) => !f.station);

  return shell(
    <div className="pb-3">
      {/* You */}
      <div className="px-4 pt-2 pb-3 border-b border-ink/10 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px]">
          <span className="text-muted-foreground">You appear as</span>
          {editing ? (
            <form
              className="flex items-center gap-1 flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                p.onName(draft);
                setEditing(false);
              }}
            >
              <input
                autoFocus
                value={draft}
                maxLength={40}
                onChange={(e) => setDraft(e.target.value)}
                className="flex-1 min-w-0 bg-ink/5 ring-1 ring-ink/15 rounded-md px-2 py-0.5 outline-none focus:ring-primary/60"
              />
              <button className="tap p-1 text-primary" aria-label="Save name">
                <Check className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <button
              onClick={() => {
                setDraft(p.name ?? "");
                setEditing(true);
              }}
              className="flex items-center gap-1 font-medium hover:text-primary"
            >
              {p.name} <Pencil className="w-3 h-3 opacity-60" />
            </button>
          )}
        </div>
        <button role="switch" aria-checked={p.share} onClick={() => p.onShare(!p.share)} className="w-full flex items-center gap-2 text-left">
          <span className="flex-1 text-[13px]">
            Share what I&apos;m playing
            <span className="block text-[11.5px] text-muted-foreground">Only your friends see it. Off by default.</span>
          </span>
          <span className={`w-9 h-5 rounded-full shrink-0 relative transition ${p.share ? "bg-primary" : "bg-ink/15"}`}>
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${p.share ? "left-[18px]" : "left-0.5"}`} />
          </span>
        </button>
      </div>

      {/* Friends */}
      <div className="max-h-[42vh] overflow-y-auto px-2 pt-2">
        {p.friends.length === 0 && (
          <p className="px-2 py-3 text-[13px] text-muted-foreground leading-snug">
            No friends yet. Send someone your invite link: once they open it, you&apos;ll see each other here and on the globe.
          </p>
        )}
        {listening.map((f) => {
          const color = f.station.family ? FAMILY_BY_ID[f.station.family]?.color : undefined;
          const here = p.playingId === f.station.id;
          return (
            <div key={f.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/5">
              <Avatar name={f.name} color={color} live />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium truncate">{f.name}</div>
                <div className="text-[12px] text-muted-foreground truncate">
                  <Radio className="inline w-3 h-3 mr-1 -mt-0.5" style={{ color }} />
                  {f.station.name}
                  {f.station.country ? ` · ${f.station.country}` : ""}
                </div>
              </div>
              {here ? (
                <span className="text-[11px] text-primary shrink-0">Together ♪</span>
              ) : (
                <button onClick={() => p.onJoin(f)} className="tap shrink-0 px-3 py-1.5 rounded-full text-xs bg-primary/20 text-primary ring-1 ring-primary/40 hover:bg-primary/30">
                  Tune in
                </button>
              )}
            </div>
          );
        })}
        {quiet.map((f) => (
          <div key={f.id} className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/5">
            <Avatar name={f.name} />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] truncate text-foreground/80">{f.name}</div>
              <div className="text-[12px] text-muted-foreground/70">Not playing</div>
            </div>
            {confirm === f.id ? (
              <span className="flex items-center gap-1 text-[11px]">
                <button onClick={() => p.onRemove(f.id)} className="tap px-2 py-1 rounded-full bg-rose-500/20 text-rose-200">
                  Remove
                </button>
                <button onClick={() => setConfirm(null)} className="tap px-2 py-1 text-muted-foreground">
                  Keep
                </button>
              </span>
            ) : (
              <button
                onClick={() => setConfirm(f.id)}
                className="tap p-1 rounded-full text-muted-foreground/60 hover:text-foreground opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                aria-label={`Remove ${f.name}`}
                title="Remove friend"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Listening party */}
      {p.onHostParty && (
        <form
          className="mx-4 mt-2 mb-2 rounded-xl ring-1 ring-fuchsia-400/25 bg-fuchsia-400/5 p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            p.onHostParty?.(partyName);
          }}
        >
          <div className="flex items-center gap-1.5 text-[13px] font-medium">
            <PartyPopper className="w-4 h-4 text-fuchsia-300" /> Host a listening party
          </div>
          <p className="text-[11.5px] text-muted-foreground leading-snug mt-0.5">
            Everyone who joins follows your station as you change it, and can send reactions.
          </p>
          <div className="mt-2 flex gap-1.5">
            <input
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              maxLength={40}
              placeholder="Friday night in Lagos"
              className="flex-1 min-w-0 bg-ink/5 ring-1 ring-ink/15 rounded-lg px-2.5 py-1.5 text-[13px] outline-none focus:ring-fuchsia-400/60"
            />
            <button className="shrink-0 px-3 py-1.5 rounded-lg text-[13px] font-medium bg-fuchsia-500/80 text-white hover:bg-fuchsia-500">Start</button>
          </div>
        </form>
      )}

      {/* Invite */}
      <div className="px-4 pt-2">
        <button onClick={p.onInvite} className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium bg-primary text-primary-foreground active:scale-[0.99] transition">
          <UserPlus className="w-4 h-4" /> Invite a friend
        </button>
        <button onClick={p.onNewLink} className="mt-1.5 w-full flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground">
          <RefreshCw className="w-3 h-3" /> Make a new invite link (the old one stops working)
        </button>
      </div>
    </div>
  );
}

function Avatar({ name, color, live }: { name: string; color?: string; live?: boolean }) {
  return (
    <span
      className="relative w-8 h-8 shrink-0 rounded-full grid place-items-center text-[13px] font-medium bg-ink/10"
      style={live ? { boxShadow: `0 0 0 2px ${color ?? "hsl(var(--primary))"}` } : undefined}
    >
      {name.slice(0, 1).toUpperCase()}
      {live && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#ff4d4d] ring-2 ring-popover onair-breathe" />}
    </span>
  );
}
