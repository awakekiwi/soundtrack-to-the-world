import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Check, Contrast, Cloud, CloudOff, FlaskConical, Gauge, MapPin, Crown, Loader2, LogOut, Mail, RefreshCw, UserRound, X } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import type { SyncStatus } from "@/lib/useAccount";
import { SmallPrint } from "./ProPanel";
import type { ThemeMode } from "@/lib/useTheme";

interface Props {
  user: User | null;
  isPro: boolean;
  googleOn: boolean;
  status: SyncStatus;
  lastSync: number | null;
  onEmail: (email: string) => Promise<string | null>;
  onGoogle: () => Promise<string | null>;
  onSignOut: () => void;
  /** Deletes the account; resolves to an error message, or null when done */
  onDeleteAccount?: () => Promise<string | null>;
  onSyncNow: () => void;
  dataSaver: boolean;
  onDataSaver: (on: boolean) => void;
  adSkip: "off" | "quiet" | "hop";
  onAdSkip: (v: "off" | "quiet" | "hop") => void;
  clouds: boolean;
  onClouds: (on: boolean) => void;
  placeNames: boolean;
  onPlaceNames: (on: boolean) => void;
  visualiser: boolean;
  onVisualiser: (on: boolean) => void;
  visualStyle: "ripples" | "pulse" | "both";
  onVisualStyle: (v: "ripples" | "pulse" | "both") => void;
  beatSense: "calm" | "normal" | "lively";
  onBeatSense: (v: "calm" | "normal" | "lively") => void;
  /** Some effects were switched off because this device was struggling */
  reduced: boolean;
  onRestoreEffects: () => void;
  /** Open the Pro panel */
  onPro: () => void;
  theme: ThemeMode;
  onTheme: (m: ThemeMode) => void;
  /** Changes whenever something asks for the menu to open (e.g. "sign in to get Pro") */
  openSignal?: number;
}

function ago(t: number | null) {
  if (!t) return "";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.2.8 3.9 1.5l2.7-2.6C16.9 3 14.7 2 12 2 6.5 2 2 6.5 2 12s4.5 10 10 10c5.8 0 9.6-4.1 9.6-9.8 0-.7-.1-1.2-.2-1.7H12z" />
    </svg>
  );
}

/** Top-right account button: sign in to sync favourites, stations and tracks */
export default function AccountMenu(p: Props) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (p.openSignal) setOpen(true);
  }, [p.openSignal]);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Close when tapping elsewhere
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);

  const sendLink = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email)) return setMsg({ ok: false, text: "That doesn't look like an email address." });
    setBusy(true);
    const err = await p.onEmail(email);
    setBusy(false);
    setMsg(err ? { ok: false, text: err } : { ok: true, text: "Check your email for a sign-in link. It works on any device." });
  };

  const dot =
    p.status === "error" ? "bg-red-400" : p.status === "syncing" ? "bg-amber-300 animate-pulse" : p.user ? "bg-emerald-400" : "";

  return (
    <div ref={box} className="relative pointer-events-auto">
      <button
        onClick={() => setOpen(!open)}
        className={`relative w-10 h-10 rounded-full flex items-center justify-center ring-1 backdrop-blur-xl transition active:scale-95 ${
          p.user ? "bg-primary/20 ring-primary/50 text-primary" : "bg-popover/70 ring-ink/15 text-foreground/80 hover:text-foreground"
        }`}
        aria-label={p.user ? "Your account" : "Sign in"}
        title={p.user ? "Your account" : "Sign in to sync across devices"}
      >
        {p.user ? <span className="font-semibold text-sm">{(p.user.email ?? "?")[0].toUpperCase()}</span> : <UserRound className="w-5 h-5" />}
        {dot && <span className={`absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-background ${dot}`} />}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[min(320px,calc(100vw-24px))] max-h-[calc(100dvh-5.5rem)] overflow-y-auto overscroll-contain scroll-thin rounded-2xl bg-popover/95 backdrop-blur-xl ring-1 ring-ink/10 shadow-2xl p-4 animate-in fade-in zoom-in-95 duration-150 origin-top-right">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div className="font-display italic text-lg leading-tight">{p.user ? "Your account" : "Sign in"}</div>
            <button onClick={() => setOpen(false)} className="tap p-1 -m-1 rounded-full hover:bg-ink/10 text-muted-foreground" aria-label="Close">
              <X className="w-4 h-4" />
            </button>
          </div>

          {p.user ? (
            <div className="space-y-3 text-sm">
              <div className="text-muted-foreground break-all">{p.user.email}</div>
              <div className="flex items-center gap-2 text-[13px]">
                {p.status === "syncing" && (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Syncing…
                  </>
                )}
                {p.status === "synced" && (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" /> Synced {ago(p.lastSync)}
                  </>
                )}
                {p.status === "error" && (
                  <>
                    <CloudOff className="w-4 h-4 text-red-300" /> Couldn't sync. Your changes are kept here.
                  </>
                )}
                <button onClick={p.onSyncNow} className="ml-auto p-1.5 rounded-full hover:bg-ink/10 text-muted-foreground" aria-label="Sync now" title="Sync now">
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-[12px] text-muted-foreground">Favourites, stations you've added and tracks heard follow you to any device you sign in on.</p>
              <button
                onClick={() => {
                  p.onSignOut();
                  setOpen(false);
                }}
                className="flex items-center gap-2 text-[13px] text-muted-foreground hover:text-foreground"
              >
                <LogOut className="w-4 h-4" /> Sign out (your stations stay on this device)
              </button>
              {p.onDeleteAccount && <DeleteAccount onDelete={p.onDeleteAccount} onDone={() => setOpen(false)} />}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[13px] text-muted-foreground">
                Keep your favourites, added stations and tracks heard on all your devices. No password: we email you a link.
              </p>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setMsg(null);
                  }}
                  onKeyDown={(e) => e.key === "Enter" && sendLink()}
                  placeholder="you@example.com"
                  className="flex-1 min-w-0 bg-ink/5 ring-1 ring-ink/10 focus:ring-ink/30 rounded-lg px-3 py-2 text-sm outline-none"
                  autoComplete="email"
                />
                <button
                  onClick={sendLink}
                  disabled={busy}
                  className="shrink-0 flex items-center gap-1.5 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium disabled:opacity-50"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                  Send
                </button>
              </div>
              {msg && <p className={`text-[12px] ${msg.ok ? "text-emerald-300" : "text-amber-300"}`}>{msg.text}</p>}
              {p.googleOn && (
                <>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="h-px flex-1 bg-ink/10" /> or <span className="h-px flex-1 bg-ink/10" />
                  </div>
                  <button
                    onClick={async () => {
                      const err = await p.onGoogle();
                      if (err) setMsg({ ok: false, text: err });
                    }}
                    className="w-full flex items-center justify-center gap-2 rounded-lg ring-1 ring-ink/15 hover:ring-ink/30 py-2 text-sm"
                  >
                    <GoogleMark /> Continue with Google
                  </button>
                </>
              )}
            </div>
          )}
          <button
            onClick={() => {
              setOpen(false);
              p.onPro();
            }}
            className={`mt-3 w-full flex items-center gap-2 rounded-xl ring-1 px-3 py-2.5 text-[13px] text-left transition ${
              p.isPro ? "ring-amber-300/30 bg-amber-300/5" : "ring-primary/30 bg-primary/5 hover:bg-primary/10"
            }`}
          >
            <Crown className={`w-4 h-4 shrink-0 ${p.isPro ? "text-amber-300" : "text-primary"}`} />
            <span className="flex-1">{p.isPro ? "Pro: thank you!" : "Get Pro"}</span>
            {!p.isPro && <span className="text-[11px] text-muted-foreground">pay once, keep forever</span>}
          </button>
          {/* Settings that apply signed in or not */}
          <div className="mt-4 pt-3 border-t border-ink/10">
            <button
              role="switch"
              aria-checked={p.dataSaver}
              onClick={() => p.onDataSaver(!p.dataSaver)}
              className="w-full flex items-start gap-3 text-left"
            >
              <Gauge className={`w-4 h-4 mt-0.5 shrink-0 ${p.dataSaver ? "text-primary" : "text-muted-foreground"}`} />
              <span className="flex-1 min-w-0">
                <span className="block text-sm">Data saver</span>
                <span className="block text-[12px] text-muted-foreground leading-snug">
                  Plays the lightest version of each station, where it has one. Handy on mobile data or a slow connection.
                </span>
              </span>
              <span className={`mt-0.5 w-9 h-5 rounded-full shrink-0 relative transition ${p.dataSaver ? "bg-primary" : "bg-ink/15"}`}>
                <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${p.dataSaver ? "left-[18px]" : "left-0.5"}`} />
              </span>
            </button>
          </div>
          <div className="mt-3">
            <Switch
              on={p.clouds}
              onChange={p.onClouds}
              icon={<Cloud className={`w-4 h-4 mt-0.5 shrink-0 ${p.clouds ? "text-primary" : "text-muted-foreground"}`} />}
              title="Clouds"
              note={p.dataSaver ? "Off while Data saver is on." : "A drifting cloud layer, and a quick dive through it as you zoom in close."}
            />
          </div>
          <div className="mt-3">
            <Switch
              on={p.placeNames}
              onChange={p.onPlaceNames}
              icon={<MapPin className={`w-4 h-4 mt-0.5 shrink-0 ${p.placeNames ? "text-primary" : "text-muted-foreground"}`} />}
              title="Place names"
              note="Soft city and town names when you zoom in close."
            />
          </div>
          <div className="mt-3">
            <Switch
              on={p.visualiser}
              onChange={p.onVisualiser}
              icon={<AudioWaveform className={`w-4 h-4 mt-0.5 shrink-0 ${p.visualiser ? "text-primary" : "text-muted-foreground"}`} />}
              title="Visualiser"
              note="The music ripples out across the earth from the station playing. Shortcut: V"
            />
            {p.visualiser && (
              <div className="mt-2 ml-7 inline-flex rounded-full ring-1 ring-ink/15 p-0.5 text-[12px]" role="radiogroup" aria-label="Visualiser style">
                {(
                  [
                    ["ripples", "Ripples"],
                    ["pulse", "Pulse rings"],
                    ["both", "Both"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={p.visualStyle === v}
                    onClick={() => p.onVisualStyle(v)}
                    className={`px-3 py-1 rounded-full transition ${p.visualStyle === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {p.visualiser && p.visualStyle !== "ripples" && (
              <div className="mt-2 ml-7 flex items-center gap-2 text-[12px]">
                <span className="text-muted-foreground">Beat</span>
                <span className="inline-flex rounded-full ring-1 ring-ink/15 p-0.5" role="radiogroup" aria-label="Pulse sensitivity">
                  {(
                    [
                      ["calm", "Calm"],
                      ["normal", "Normal"],
                      ["lively", "Lively"],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      role="radio"
                      aria-checked={p.beatSense === v}
                      onClick={() => p.onBeatSense(v)}
                      className={`px-2.5 py-1 rounded-full transition ${p.beatSense === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {label}
                    </button>
                  ))}
                </span>
              </div>
            )}
          </div>
          <div className="mt-3 flex items-start gap-3">
            <Contrast className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
            <div className="flex-1 min-w-0">
              <div className="text-sm">Appearance</div>
              <div className="text-[12px] text-muted-foreground leading-snug">Light or dark panels. Auto follows your device.</div>
              <div className="mt-2 inline-flex rounded-full ring-1 ring-ink/15 p-0.5 text-[12px]">
                {(["auto", "light", "dark"] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => p.onTheme(v)}
                    className={`px-3 py-1 rounded-full transition ${p.theme === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    {v === "auto" ? "Auto" : v === "light" ? "Light" : "Dark"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          {p.reduced && (
            <div className="mt-3 rounded-xl bg-ink/5 px-3 py-2 text-[12px] text-muted-foreground leading-snug">
              Some effects are paused to keep the globe smooth on this device.{" "}
              <button onClick={p.onRestoreEffects} className="text-primary hover:underline underline-offset-2">
                Turn them back on
              </button>
            </div>
          )}
          {/* Experiments: newer ideas that may not always get it right */}
          <div className="mt-3 pt-3 border-t border-ink/10">
            <div className="flex items-start gap-3">
              <FlaskConical className={`w-4 h-4 mt-0.5 shrink-0 ${p.adSkip !== "off" ? "text-primary" : "text-muted-foreground"}`} />
              <div className="flex-1 min-w-0">
                <div className="text-sm">
                  Music only <span className="ml-1 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-ink/10 text-muted-foreground">Experiment</span>
                </div>
                <div className="text-[12px] text-muted-foreground leading-snug">
                  When the DJ talks or the ads start, quiet it till the music's back, or hop to another station. It listens for speech and for the ad breaks some
                  stations flag, so it won't catch everything.
                </div>
                <div className="mt-2 inline-flex rounded-full ring-1 ring-ink/15 p-0.5 text-[12px]">
                  {(["off", "quiet", "hop"] as const).map((v) => (
                    <button
                      key={v}
                      onClick={() => p.onAdSkip(v)}
                      className={`px-3 py-1 rounded-full transition ${p.adSkip === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {v === "off" ? "Off" : v === "quiet" ? "Quiet" : "Hop"}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <SmallPrint className="block mt-4 pt-3 border-t border-ink/10 text-[11px] text-muted-foreground/70 text-center" />
        </div>
      )}
    </div>
  );
}

function Switch({ on, onChange, icon, title, note }: { on: boolean; onChange: (on: boolean) => void; icon: React.ReactNode; title: string; note: string }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full flex items-start gap-3 text-left">
      {icon}
      <span className="flex-1 min-w-0">
        <span className="block text-sm">{title}</span>
        <span className="block text-[12px] text-muted-foreground leading-snug">{note}</span>
      </span>
      <span className={`mt-0.5 w-9 h-5 rounded-full shrink-0 relative transition ${on ? "bg-primary" : "bg-ink/15"}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
    </button>
  );
}

/** Delete my account: a quiet link, then a clear confirm step */
function DeleteAccount({ onDelete, onDone }: { onDelete: () => Promise<string | null>; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!asking)
    return (
      <button onClick={() => setAsking(true)} className="block text-[12px] text-muted-foreground/70 hover:text-red-300 underline-offset-2 hover:underline">
        Delete my account
      </button>
    );
  return (
    <div className="rounded-xl ring-1 ring-red-400/40 bg-red-500/5 p-3 space-y-2">
      <div className="text-[13px] font-medium">Delete your account?</div>
      <p className="text-[12px] text-muted-foreground leading-snug">
        This removes your account, your synced favourites and history, and your friends. It can't be undone. Anything saved on this device stays here.
      </p>
      {err && <p className="text-[12px] text-red-300">Couldn't delete it: {err}</p>}
      <div className="flex justify-end gap-2">
        <button onClick={() => setAsking(false)} disabled={busy} className="px-2.5 py-1 rounded-lg text-[12px] text-muted-foreground hover:text-foreground">
          Keep it
        </button>
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            const e = await onDelete();
            setBusy(false);
            if (e) setErr(e);
            else onDone();
          }}
          className="px-3 py-1 rounded-lg text-[12px] font-medium bg-red-500/80 text-white hover:bg-red-500 disabled:opacity-60"
        >
          {busy ? "Deleting…" : "Delete for good"}
        </button>
      </div>
    </div>
  );
}
