import { Cast, Users, X } from "lucide-react";
import type { CastState } from "@/lib/useCast";

/** Cast icon at the top of the screen, next to the account button */
export function CastButton({ state, device, onStart, onStop }: { state: CastState; device?: string; onStart: () => void; onStop: () => void }) {
  if (state === "unavailable") return null;
  const on = state === "connected";
  return (
    <button
      onClick={on ? onStop : onStart}
      className={`tap w-10 h-10 grid place-items-center rounded-full backdrop-blur-xl ring-1 shadow-lg transition active:scale-95 ${
        on ? "bg-primary/25 text-primary ring-primary/50" : "bg-popover/70 ring-white/10 text-foreground/80 hover:text-foreground"
      } ${state === "connecting" ? "animate-pulse" : ""}`}
      title={on ? `Casting to ${device ?? "your speaker"}. Tap to stop` : "Play on a speaker or TV"}
      aria-label={on ? "Stop casting" : "Cast to a speaker or TV"}
    >
      <Cast className="w-[18px] h-[18px]" />
    </button>
  );
}

/** "Playing on Living Room TV" pill above the player */
export function CastPill({ device, station, onStop }: { device?: string; station?: string; onStop: () => void }) {
  return (
    <div className="pointer-events-auto self-end flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-primary/40 shadow-xl text-xs max-w-full animate-in fade-in slide-in-from-bottom-1">
      <Cast className="w-3.5 h-3.5 text-primary shrink-0" />
      <span className="truncate">
        {station ? `${station} on ` : "Connected to "}
        <strong className="font-medium">{device ?? "your speaker"}</strong>
      </span>
      <button onClick={onStop} className="tap p-1 rounded-full hover:bg-white/10 text-muted-foreground shrink-0" aria-label="Stop casting" title="Stop casting">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Friends button, beside the cast button: shows how many friends are listening */
export function FriendsButton({ open, listening, onClick }: { open: boolean; listening: number; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`tap relative w-10 h-10 grid place-items-center rounded-full backdrop-blur-xl ring-1 shadow-lg transition active:scale-95 ${
        open ? "bg-primary/25 text-primary ring-primary/50" : "bg-popover/70 ring-white/10 text-foreground/80 hover:text-foreground"
      }`}
      title={listening ? `${listening} friend${listening === 1 ? "" : "s"} listening now` : "Friends"}
      aria-label="Friends"
    >
      <Users className="w-[18px] h-[18px]" />
      {listening > 0 && (
        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#ff4d4d] text-[10px] font-semibold text-white grid place-items-center">
          {listening}
        </span>
      )}
    </button>
  );
}
