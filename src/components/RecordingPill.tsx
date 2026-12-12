import { Circle, Square, X } from "lucide-react";
import type { Recording } from "@/lib/useRecorder";

function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

function size(bytes: number) {
  // Always one decimal in MB once past 1 MB, so the width stays steady
  return bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** "● REC 12:04 · 11.2 MB · Radio Active" with stop & save */
export function RecordingPill({ rec, now, onStop, onDiscard }: { rec: Recording; now: number; onStop: () => void; onDiscard: () => void }) {
  return (
    <div
      title="For your own personal listening only"
      className="pointer-events-auto flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-red-500/40 shadow-xl text-xs animate-in fade-in slide-in-from-bottom-1"
    >
      <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
      <span className="font-semibold tracking-wider text-red-300">REC</span>
      {/* Fixed-width slots, so the ticking numbers don't shuffle the pill */}
      <span className="tabular-nums inline-block min-w-[4.6em] text-right">{clock(now - rec.startedAt)}</span>
      <span className="text-muted-foreground tabular-nums inline-block min-w-[5.6em] text-right">· {size(rec.bytes)}</span>
      <span className="text-muted-foreground truncate max-w-[140px] sm:max-w-[220px]">· {rec.station.name}</span>
      <button onClick={onStop} className="flex items-center gap-1 ml-1 px-2 py-1 rounded-full bg-red-500/20 hover:bg-red-500/30 text-red-200" title="Stop and save">
        <Square className="w-3 h-3 fill-current" /> Save
      </button>
      <button onClick={onDiscard} className="p-1 rounded-full hover:bg-ink/10 text-muted-foreground" title="Throw it away" aria-label="Discard recording">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function Notice({ text, onClose, action }: { text: string; onClose: () => void; action?: { label: string; run: () => void } }) {
  return (
    <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-popover/80 backdrop-blur-xl ring-1 ring-ink/15 shadow-xl text-xs max-w-full animate-in fade-in">
      <span className="truncate">{text}</span>
      {action && (
        <button onClick={action.run} className="shrink-0 px-2 py-0.5 rounded-full bg-primary/20 text-primary hover:bg-primary/30">
          {action.label}
        </button>
      )}
      <button onClick={onClose} className="p-0.5 rounded-full hover:bg-ink/10 text-muted-foreground shrink-0" aria-label="Dismiss">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export const REC_OK_KEY = "stw.recordingOk.v1";

/** Shown the first time someone records: what recordings may be used for */
export function RecordingConsent({ station, onAgree, onCancel }: { station: string; onAgree: () => void; onCancel: () => void }) {
  return (
    <div className="pointer-events-auto w-full sm:w-[380px] ml-auto rounded-2xl bg-popover/90 backdrop-blur-xl ring-1 ring-ink/10 shadow-2xl p-4 animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center gap-2 text-sm font-display mb-2">
        <Circle className="w-3.5 h-3.5 fill-red-500 text-red-500" /> Before you record
      </div>
      <div className="space-y-2 text-[12.5px] leading-snug text-foreground/85">
        <p>
          Recordings are for <strong>your own personal listening only</strong>, like taping a show off the radio. Please don&apos;t share,
          upload, sell or broadcast them.
        </p>
        <p className="text-muted-foreground">
          What stations play is owned by them and by the artists. Whether you may record it depends on the laws where you live and
          the station&apos;s own terms; some stations don&apos;t allow it. Checking that is up to you: Soundtrack to the World only
          saves what your device is already receiving.
        </p>
      </div>
      <div className="flex justify-end gap-2 mt-3">
        <button onClick={onCancel} className="tap px-3 py-1.5 rounded-full text-xs text-muted-foreground hover:text-foreground hover:bg-ink/10">
          Cancel
        </button>
        <button onClick={onAgree} className="tap px-3 py-1.5 rounded-full text-xs bg-red-500/25 text-red-100 ring-1 ring-red-400/50 hover:bg-red-500/35" title={`Record ${station}`}>
          Understood, record
        </button>
      </div>
    </div>
  );
}
