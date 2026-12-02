/**
 * Website checkout for Pro, through Paddle (they're the merchant of record,
 * so they handle payment, receipts and sales tax/GST worldwide).
 *
 * Switched on by setting these in Cloudflare Pages (and the GitHub
 * variables, for the app build):
 *   VITE_PADDLE_CLIENT_TOKEN   client-side token from Paddle (public)
 *   VITE_PADDLE_PRICE_ID       the Pro price (pri_…)
 *   VITE_PADDLE_ENV            "sandbox" while testing, leave out when live
 * Until then the Get Pro button says "coming very soon".
 *
 * When a payment completes, Paddle tells our Supabase function (webhook),
 * which marks the account Pro. The page never decides that itself.
 */
import { IS_NATIVE } from "./native";

const TOKEN = import.meta.env.VITE_PADDLE_CLIENT_TOKEN as string | undefined;
const PRICE = import.meta.env.VITE_PADDLE_PRICE_ID as string | undefined;
const ENV = import.meta.env.VITE_PADDLE_ENV as string | undefined;

/** Web checkout is ready (the Android app will use Google Play instead) */
export const CHECKOUT_ON = !!TOKEN && !!PRICE && !IS_NATIVE;

/* eslint-disable @typescript-eslint/no-explicit-any */
let paddle: Promise<any> | null = null;
function loadPaddle(onDone: () => void) {
  return (paddle ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    s.onload = () => {
      const P = (window as any).Paddle;
      if (ENV === "sandbox") P.Environment.set("sandbox");
      P.Initialize({
        token: TOKEN,
        eventCallback: (e: any) => {
          if (e?.name === "checkout.completed") onDone();
        },
      });
      resolve(P);
    };
    s.onerror = () => {
      paddle = null;
      reject(new Error("Couldn't reach the checkout"));
    };
    document.head.appendChild(s);
  }));
}

export async function openCheckout(user: { id: string; email?: string }, onDone: () => void) {
  if (!CHECKOUT_ON) throw new Error("Checkout isn't switched on yet");
  const P = await loadPaddle(onDone);
  P.Checkout.open({
    items: [{ priceId: PRICE, quantity: 1 }],
    customer: user.email ? { email: user.email } : undefined,
    // Ties the payment to this account, so the webhook knows who to upgrade
    customData: { user_id: user.id },
    settings: { theme: "dark", displayMode: "overlay", successUrl: `${location.origin}/?pro=thanks` },
  });
}
/* eslint-enable @typescript-eslint/no-explicit-any */
