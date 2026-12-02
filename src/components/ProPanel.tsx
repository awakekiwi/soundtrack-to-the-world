import { useState } from "react";
import { AlarmClock, AudioWaveform, Cast, Check, Circle, Crown, FolderHeart, Loader2, Mic2, Sparkles, X } from "lucide-react";
import { CHECKOUT_ON, openCheckout } from "@/lib/checkout";
import { IS_NATIVE } from "@/lib/native";

export const PRICE_FULL = "US$4.99";
export const PRICE_FOUNDING = "US$2.99";

const FEATURES = [
  { icon: Cast, title: "Cast to speakers and TVs", text: "Chromecast, Google and Nest speakers, Google TV." },
  { icon: Circle, title: "Record", text: "Save a show to listen to later (for your own listening)." },
  { icon: AlarmClock, title: "Wake-up alarm", text: "Wake to a station anywhere in the world." },
  { icon: AudioWaveform, title: "Visualiser", text: "The globe ripples to the music." },
  { icon: FolderHeart, title: "Smart favourites", text: "Folders and notes for your stations.", soon: true },
  { icon: Mic2, title: "Music only", text: "Skips talk and ad breaks where it can.", soon: true },
];

interface Props {
  onClose: () => void;
  isPro: boolean;
  user: { id: string; email?: string } | null;
  /** Open the sign-in menu (Pro lives on your account) */
  onSignIn: () => void;
  /** Payment went through: check the account for Pro */
  onBought: () => void;
  thanks?: boolean;
}

/** What Pro is, what it costs, and the button to get it */
export default function ProPanel(p: Props) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const buy = async () => {
    if (!p.user) return p.onSignIn();
    setErr(null);
    setBusy(true);
    try {
      await openCheckout(p.user, p.onBought);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't open the checkout");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-3 bg-black/60 backdrop-blur-sm animate-in fade-in" onClick={p.onClose}>
      <div
        className="relative w-full max-w-[420px] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-3xl bg-popover/95 ring-1 ring-white/10 shadow-2xl p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Soundtrack to the World Pro"
      >
        <button onClick={p.onClose} className="tap absolute top-3 right-3 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-white/10" aria-label="Close">
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 text-primary">
          <Crown className="w-5 h-5" />
          <span className="text-xs tracking-[0.2em] uppercase">Pro</span>
        </div>
        <h2 className="font-display italic text-2xl mt-1 leading-tight">
          {p.isPro || p.thanks ? "Thank you for supporting the music" : "Pay once. Keep it forever."}
        </h2>
        <p className="text-[13px] text-muted-foreground mt-1.5 leading-snug">
          {p.isPro
            ? "Pro is on for your account, on the website and in the app. Every new Pro feature is yours too."
            : p.thanks
              ? "Your payment went through. Pro switches on in a moment; if it doesn't, sign out and back in."
              : "Listening stays free for everyone, with no ads and no subscription. Pro adds extras for keen listeners, and helps keep it that way."}
        </p>

        <ul className="mt-4 space-y-2.5">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex gap-3">
              <f.icon className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
              <span className="text-[13px] leading-snug">
                <span className="font-medium">{f.title}</span>
                {f.soon && <span className="ml-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">soon</span>}
                <span className="block text-muted-foreground">{f.text}</span>
              </span>
            </li>
          ))}
          <li className="flex gap-3">
            <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
            <span className="text-[13px] leading-snug">
              <span className="font-medium">Every future Pro feature</span>
              <span className="block text-muted-foreground">Included, at no extra cost.</span>
            </span>
          </li>
        </ul>

        {!p.isPro && !p.thanks && (
          <>
            <div className="mt-5 rounded-2xl ring-1 ring-primary/30 bg-primary/5 p-4">
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-display">{PRICE_FOUNDING}</span>
                <span className="text-sm text-muted-foreground line-through">{PRICE_FULL}</span>
                <span className="ml-auto text-[11px] text-primary">one-off</span>
              </div>
              <p className="text-[12px] text-muted-foreground mt-1 leading-snug">
                Founding listener price for our first 1,000 supporters, with a ★ on your account. Then {PRICE_FULL}.
              </p>
              {IS_NATIVE ? (
                <div className="mt-3 w-full rounded-xl py-2.5 text-center text-sm bg-white/5 text-muted-foreground">Coming soon to the app</div>
              ) : (
                <button
                  onClick={buy}
                  disabled={busy || !CHECKOUT_ON}
                  className="mt-3 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium bg-primary text-primary-foreground disabled:opacity-60 active:scale-[0.99] transition"
                >
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                  {!CHECKOUT_ON ? "Coming very soon" : p.user ? `Get Pro for ${PRICE_FOUNDING}` : "Sign in to get Pro"}
                </button>
              )}
              {err && <p className="text-[12px] text-amber-300 mt-2">{err}</p>}
              <ul className="mt-3 space-y-1 text-[11.5px] text-muted-foreground">
                <li className="flex gap-1.5"><Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" /> Not a subscription: nothing renews</li>
                <li className="flex gap-1.5"><Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" /> Works on the website and the Android app</li>
                <li className="flex gap-1.5"><Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" /> 30-day money-back, no questions</li>
              </ul>
            </div>
            {!p.user && <p className="text-[11.5px] text-muted-foreground mt-2.5 text-center">Pro lives on your account, so it follows you to every device.</p>}
          </>
        )}

        <p className="mt-4 text-[11px] text-muted-foreground/80 text-center">
          <a href="/terms.html" className="underline underline-offset-2 hover:text-foreground">Terms</a> ·{" "}
          <a href="/refunds.html" className="underline underline-offset-2 hover:text-foreground">Refunds</a> ·{" "}
          <a href="/privacy.html" className="underline underline-offset-2 hover:text-foreground">Privacy</a>
        </p>
      </div>
    </div>
  );
}

/** Pro · Terms · Privacy · Refunds · Contact: reachable from every page */
export function SmallPrint({ onPro, className = "" }: { onPro?: () => void; className?: string }) {
  const link = "hover:text-muted-foreground underline-offset-2 hover:underline";
  return (
    <span className={className}>
      {onPro && (
        <>
          <button onClick={onPro} className={link}>
            Pro
          </button>
          {" · "}
        </>
      )}
      <a href="/terms.html" className={link}>Terms</a>
      {" · "}
      <a href="/privacy.html" className={link}>Privacy</a>
      {" · "}
      <a href="/refunds.html" className={link}>Refunds</a>
      {" · "}
      <a href="mailto:hello@soundtracktotheworld.com" className={link}>Contact</a>
    </span>
  );
}
