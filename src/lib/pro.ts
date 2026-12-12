/**
 * Pro features. Until payments are wired up, everyone has them (the closed
 * test should try everything). When billing lands this becomes "is this
 * account Pro?", read from the account, and the locks switch on.
 */
export const PRO_FEATURES = ["cast", "alarm", "record", "visualiser", "export", "smartFavs", "musicOnly", "party", "tunedIn", "radar"] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];

export function usePro() {
  return { isPro: true, has: (_f: ProFeature) => true };
}
