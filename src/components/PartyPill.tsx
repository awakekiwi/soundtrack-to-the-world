import { LogOut, PartyPopper, Share2 } from "lucide-react";
import { REACTIONS, type Floating, type Reaction } from "@/lib/useParty";

/** The listening party, above the player: who's in, reactions, share, leave */
export function PartyPill({
  title,
  host,
  members,
  away,
  onReact,
  onShare,
  onLeave,
  onRejoin,
}: {
  title: string;
  host: boolean;
  members: { id: string; name: string; host: boolean }[];
  /** You've wandered off the party's station */
  away: boolean;
  onReact: (e: Reaction) => void;
  onShare: () => void;
  onLeave: () => void;
  onRejoin: () => void;
}) {
  const names = members.map((m) => m.name);
  return (
    <div className="pointer-events-auto w-full sm:w-[420px] ml-auto rounded-2xl bg-popover/85 backdrop-blur-xl ring-1 ring-fuchsia-400/30 shadow-2xl px-3 py-2.5 animate-in fade-in slide-in-from-bottom-2">
      <div className="flex items-center gap-2">
        <PartyPopper className="w-4 h-4 text-fuchsia-300 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium truncate">{title}</div>
          <div className="text-[11px] text-muted-foreground truncate" title={names.join(", ")}>
            {members.length <= 1 ? (host ? "Waiting for friends to join…" : "Joining…") : `${members.length} listening · ${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`}
            {host && " · you're hosting"}
          </div>
        </div>
        <button onClick={onShare} className="tap p-1.5 rounded-full text-muted-foreground hover:text-foreground" title="Invite to the party" aria-label="Invite to the party">
          <Share2 className="w-4 h-4" />
        </button>
        <button onClick={onLeave} className="tap p-1.5 rounded-full text-muted-foreground hover:text-foreground" title={host ? "End the party" : "Leave the party"} aria-label="Leave the party">
          <LogOut className="w-4 h-4" />
        </button>
      </div>
      <div className="mt-2 flex items-center gap-1">
        {REACTIONS.map((e) => (
          <button key={e} onClick={() => onReact(e)} className="tap flex-1 py-1 rounded-lg text-lg hover:bg-ink/10 active:scale-90 transition" aria-label={`React ${e}`}>
            {e}
          </button>
        ))}
      </div>
      {away && !host && (
        <button onClick={onRejoin} className="mt-1.5 w-full text-[12px] text-fuchsia-200 hover:underline underline-offset-2">
          You've wandered off. Back to the party's station
        </button>
      )}
    </div>
  );
}

/** Reactions floating up the right side of the screen */
export function ReactionLayer({ items }: { items: Floating[] }) {
  return (
    <div className="pointer-events-none fixed inset-y-0 right-0 w-40 z-40 overflow-hidden" aria-hidden>
      {items.map((f) => (
        <div key={f.key} className="absolute bottom-40 flex flex-col items-center reaction-float" style={{ left: `${f.x}%` }}>
          <span className="text-3xl drop-shadow-lg">{f.emoji}</span>
          <span className="text-[10px] text-foreground/80 drop-shadow">{f.from}</span>
        </div>
      ))}
    </div>
  );
}
