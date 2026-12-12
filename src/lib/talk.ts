/**
 * Talk or music? Listens to the stream ten times a second and judges the
 * last few seconds. Speech has two give-aways that music rarely has:
 *  - little or nothing in the deep bass (below ~90 Hz), where kick drums and
 *    bass lines live, and
 *  - short gaps between words and phrases, so loudness keeps dipping, where
 *    music flows on (even heavily compressed radio speech keeps some dips).
 * Neither is certain on its own, so both must agree, for several seconds.
 * Music with sung vocals has its bass and flow, so it counts as music.
 */

const FRAMES = 60; // 6 s of history at 10 a second
const EVERY = 10; // judge once a second
const ON_AFTER = 3; // talk this many judgements running: it's talk
const OFF_AFTER = 2; // music this many running: music's back

const lin = (db: number) => Math.pow(10, db / 10);

export class TalkDetector {
  private loud: number[] = [];
  private bassy: number[] = [];
  private n = 0;
  private run = 0;
  private talking = false;
  /** Last judgement's numbers, for testing */
  last = { dips: 0, bass: 0 };

  reset() {
    this.loud = [];
    this.bassy = [];
    this.n = 0;
    this.run = 0;
    this.talking = false;
  }

  /** One frame of frequency data (dB per band); true while it's talk */
  step(freq: Float32Array | number[], sampleRate: number): boolean {
    const hz = sampleRate / (freq.length * 2);
    const band = (lo: number, hi: number) => {
      let e = 0;
      for (let k = Math.max(1, Math.round(lo / hz)); k <= Math.min(freq.length - 1, Math.round(hi / hz)); k++) e += lin(freq[k]);
      return e;
    };
    const sub = band(35, 90);
    const voice = band(250, 3500);
    const total = sub + voice + band(3500, 9000);
    // Silence tells us nothing: skip it
    if (total < 1e-9) return this.talking;
    this.loud.push(10 * Math.log10(total));
    this.bassy.push(10 * Math.log10(sub + 1e-12) - 10 * Math.log10(voice + 1e-12));
    if (this.loud.length > FRAMES) {
      this.loud.shift();
      this.bassy.shift();
    }
    if (++this.n % EVERY || this.loud.length < FRAMES) return this.talking;

    const sorted = [...this.loud].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    // Dips: frames well below the usual loudness (gaps between words)
    const dips = this.loud.filter((v) => v < median - 8).length / this.loud.length;
    // Deep bass against the voice band, in the typical (median) frame
    const bass = [...this.bassy].sort((a, b) => a - b)[this.bassy.length >> 1];
    this.last = { dips, bass };
    const talky = dips >= 0.15 && bass < -10;

    if (talky !== this.talking) {
      if (++this.run >= (talky ? ON_AFTER : OFF_AFTER)) {
        this.talking = talky;
        this.run = 0;
      }
    } else this.run = 0;
    return this.talking;
  }
}
