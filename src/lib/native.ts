import { Capacitor } from "@capacitor/core";

/** Running inside the Android (or later iOS) app rather than a browser */
export const IS_NATIVE = Capacitor.isNativePlatform();

/** The live site: the app fetches fresh station lists and clouds from here */
export const SITE = "https://soundtracktotheworld.com";

/** App id, also used as the link scheme that brings sign-ins back to the app */
export const APP_ID = "com.soundtracktotheworld.app";
export const AUTH_RETURN = `${APP_ID}://auth`;

/**
 * Where data files (station list, clouds) come from. The website reads its
 * own; the app reads the website's, which are refreshed every few hours,
 * and falls back to the copy packed inside the app when offline.
 */
export const dataUrl = (path: string) => (IS_NATIVE ? `${SITE}/${path}` : `${import.meta.env.BASE_URL}${path}`);
export const bundledUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`;
