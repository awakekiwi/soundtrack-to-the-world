import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The Android app: the same site, packed into an app with a few native
 * extras (lock-screen controls and playing with the screen off, the alarm,
 * Google sign-in through the system browser).
 *
 *   npm run build && npx cap sync android
 */
const config: CapacitorConfig = {
  appId: "com.soundtracktotheworld.app",
  appName: "Soundtrack to the World",
  webDir: "dist",
  backgroundColor: "#0a0d1a",
  android: {
    // Streams on plain http:// play through the helper Worker, as on the site
    allowMixedContent: false,
  },
  plugins: {
    LocalNotifications: {
      smallIcon: "ic_stat_stw",
      iconColor: "#7dd3fc",
    },
  },
};

export default config;
