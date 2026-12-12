import { registerPlugin } from "@capacitor/core";
import { IS_NATIVE } from "./native";

/**
 * "Ask Shazam": for stations that don't share song names. Opens the Shazam
 * app, which listens through the microphone while the radio plays out loud.
 * Android only: the app opens it directly, the website through Chrome.
 */

const PKG = "com.shazam.android";
const Apps = IS_NATIVE ? registerPlugin<{ open(o: { package: string }): Promise<{ opened: string }> }>("StwApps") : null;

export const canAskShazam = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

export async function askShazam() {
  if (Apps) {
    try {
      await Apps.open({ package: PKG });
      return;
    } catch {
      /* fall through to the link */
    }
  }
  const store = encodeURIComponent(`https://play.google.com/store/apps/details?id=${PKG}`);
  location.href = `intent://#Intent;package=${PKG};S.browser_fallback_url=${store};end`;
}
