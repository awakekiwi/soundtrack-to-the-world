import { Suspense, memo, useEffect, useMemo, useRef, useState } from "react";
import { dataUrl } from "@/lib/native";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { localTime, subsolarPoint } from "@/lib/geo";
import { levelForDistance, rankPopular, rankQuiet, revealLevels } from "@/lib/declutter";
import { DetailPatch, NIGHT_TILES, detailLevel } from "@/lib/detailTiles";
import PlaceLabels from "@/components/PlaceLabels";
import { FAMILY_BY_ID, placeLine, type Station } from "@/lib/stations";

// ---------------------------------------------------------------------------
// Geometry + sun (ported from Sun Chaser Live)
// ---------------------------------------------------------------------------

const EARTH_R = 2;
const DOT_R = 2.012;

export function latLongToVector3(lat: number, lon: number, radius: number) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

function getSunDirection(out: THREE.Vector3) {
  const { lat, lon } = subsolarPoint();
  return out.copy(latLongToVector3(lat, lon, 1)).normalize();
}

/** The sun's direction, worked out at most once a minute */
const sunCache = { at: 0, dir: new THREE.Vector3(1, 0, 0) };
function sunNow() {
  if (Date.now() - sunCache.at > 60e3) {
    getSunDirection(sunCache.dir);
    sunCache.at = Date.now();
  }
  return sunCache.dir;
}

// ---------------------------------------------------------------------------
// Earth: one shader does day, night and dusk. The day side shows the planet,
// the night side fades to city lights (where the late-night radio lives),
// and a warm band glows along the terminator as in Sun Chaser.
// ---------------------------------------------------------------------------

// Same day map as Sun Chaser: 4096px like the three.js one, but saved at
// much higher quality (~1.4 MB vs ~0.5 MB), so fine detail stays crisp
const DAY_TEX = "https://raw.githubusercontent.com/turban/webgl-earth/master/images/2_no_clouds_4k.jpg";
const NIGHT_TEX = "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_night_4096.jpg";

// Optional 8K maps, served from the site's own public/textures folder
// (download them once: see public/textures/README.md). They're only fetched
// when you zoom in close, on a computer that can hold them; if the files
// aren't there, the 4K maps simply stay.
const HD_DAY_TEX = `${import.meta.env.BASE_URL}textures/8k_earth_daymap.jpg`;
const HD_NIGHT_TEX = `${import.meta.env.BASE_URL}textures/8k_earth_nightmap.jpg`;
/** Camera distance below which the 8K maps are worth fetching */
const HD_ZOOM = 4.4;

function canTakeHd(gl: THREE.WebGLRenderer) {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (gl.capabilities.maxTextureSize < 8192) return false;
  if (nav.connection?.saveData) return false;
  // Each 8K map needs ~180 MB of graphics memory: skip phones and small devices
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return false;
  if (Math.min(window.screen.width, window.screen.height) < 600) return false;
  return true;
}

const earthVertex = `
  varying vec2 vUv;
  varying vec3 vNormal;
  void main() {
    vUv = uv;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const earthFragment = `
  uniform sampler2D dayMap;
  uniform sampler2D nightMap;
  uniform sampler2D detailMap;
  uniform vec4 detailRect;
  uniform float detailMix;
  uniform sampler2D nightDetailMap;
  uniform vec4 nightDetailRect;
  uniform float nightDetailMix;
  uniform vec3 sunDirection;
  // Visualiser ripples: rings of sound spreading over the earth from the
  // playing station
  uniform float uRipple;
  uniform vec3 uSrc;
  uniform float uTime;
  uniform sampler2D uLevels;
  uniform vec3 uRippleColor;
  varying vec2 vUv;
  varying vec3 vNormal;
  const float PI = 3.14159265;
  const float RIPPLE_SPEED = 0.6;   // radians of the globe per second
  const float RIPPLE_REACH = 2.2;   // how far they spread (about 80% of the way round)
  const float RIPPLE_K = 38.0;      // how close together the rings are
  vec2 dirUv(vec3 n) {
    return vec2(fract(atan(n.z, -n.x) / (2.0 * PI)), 1.0 - acos(clamp(n.y, -1.0, 1.0)) / PI);
  }
  void main() {
    vec3 nrm = normalize(vNormal);
    float d = dot(nrm, sunDirection);
    float dayMix = smoothstep(-0.12, 0.18, d);
    vec2 uv = vUv;
    float crest = 0.0;
    if (uRipple > 0.0) {
      float r = acos(clamp(dot(nrm, uSrc), -1.0, 1.0));
      if (r < RIPPLE_REACH && r > 0.002) {
        // Each ring carries the loudness from the moment it left the station
        float age = r / RIPPLE_SPEED;
        float L = texture2D(uLevels, vec2(age / (RIPPLE_REACH / RIPPLE_SPEED), 0.5)).r;
        float fade = (1.0 - smoothstep(RIPPLE_REACH * 0.45, RIPPLE_REACH, r)) * smoothstep(0.0, 0.06, r);
        float a = L * fade * uRipple;
        float w = sin(RIPPLE_K * (r - RIPPLE_SPEED * uTime));
        // Bend the view of the ground a touch, like ripples on water
        vec3 away = normalize(nrm * dot(nrm, uSrc) - uSrc);
        vec3 n2 = normalize(nrm + away * w * a * 0.006);
        vec2 duv = dirUv(n2) - dirUv(nrm);
        duv.x -= floor(duv.x + 0.5);
        uv = vUv + duv;
        crest = max(w, 0.0) * a;
      }
    }
    vec3 base = texture2D(dayMap, uv).rgb;
    // Sharper ground under the camera when zoomed in. NASA's imagery has
    // different colours (a near-black sea, darker land), so only its fine
    // detail is borrowed: each pixel's brightness compared with a blurred
    // copy of itself (light and shade of ridges, rivers, fields), applied to
    // our own map's colours, over land only. Feathered at the patch edges.
    if (detailMix > 0.0) {
      vec2 p = (vUv - detailRect.xy) / detailRect.zw;
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
        vec4 t = texture2D(detailMap, p);
        vec4 tb = texture2D(detailMap, p, 3.0);
        vec3 W = vec3(0.299, 0.587, 0.114);
        float ratio = clamp((dot(t.rgb, W) + 0.03) / (dot(tb.rgb, W) + 0.03), 0.6, 1.55);
        float land = 1.0 - smoothstep(0.06, 0.18, base.b - max(base.r, base.g));
        float e = min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y));
        float k = t.a * tb.a * land * detailMix * smoothstep(0.0, 0.1, e);
        base *= mix(1.0, ratio, k);
      }
    }
    vec3 day = base * (0.45 + 1.0 * max(d, 0.0)) + vec3(0.015, 0.035, 0.075);
    vec3 lights = texture2D(nightMap, uv).rgb;
    // Sharper city lights when zoomed in over the night side: NASA's lights,
    // minus their navy background, in grey (tinted warm below like ours)
    if (nightDetailMix > 0.0) {
      vec2 q = (vUv - nightDetailRect.xy) / nightDetailRect.zw;
      if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
        vec4 n = texture2D(nightDetailMap, q);
        float L = max(0.0, dot(n.rgb, vec3(0.299, 0.587, 0.114)) - 0.11) * 1.05;
        float e = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
        lights = mix(lights, vec3(L), n.a * nightDetailMix * smoothstep(0.0, 0.1, e));
      }
    }
    vec3 night = base * 0.12 + lights * vec3(1.0, 0.78, 0.45) * 1.25;
    vec3 col = mix(night, day, dayMix);
    // Dusk / dawn band
    float band = 1.0 - smoothstep(0.0, 0.22, abs(d));
    vec3 dusk = mix(vec3(0.98, 0.30, 0.55), vec3(1.0, 0.48, 0.08), smoothstep(-0.15, 0.15, d));
    col += dusk * band * 0.16;
    // A faint glow on each ripple's crest, in the station's colour
    col += uRippleColor * crest * mix(0.10, 0.06, dayMix);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** How many loudness readings the ripples remember (newest first) */
const LEVEL_SAMPLES = 64;
/** How long a ripple takes to spread out (RIPPLE_REACH / RIPPLE_SPEED) */
const RIPPLE_HISTORY_S = 2.2 / 0.6;

// Thin atmosphere halo: the inside of a slightly larger sphere, brightest
// right at the planet's edge and fading to nothing outward, tinted by the
// sun (blue on the day side, violet at night).
const ATMO_SCALE = 1.06;
const atmosphereVertex = `
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  void main() {
    vViewNormal = normalize(normalMatrix * normal);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const atmosphereFragment = `
  uniform vec3 sunDirection;
  uniform float edge;
  varying vec3 vViewNormal;
  varying vec3 vWorldNormal;
  void main() {
    // Back faces: z runs from -edge (touching the planet) to 0 (outer rim)
    float k = clamp(-vViewNormal.z / edge, 0.0, 1.0);
    float glow = pow(k, 2.2);
    float lit = smoothstep(-0.35, 0.35, dot(vWorldNormal, sunDirection));
    vec3 col = mix(vec3(0.32, 0.22, 0.7), vec3(0.38, 0.68, 1.0), lit);
    gl_FragColor = vec4(col, glow * mix(0.35, 0.8, lit));
  }
`;

function Earth({
  detail = true,
  onReady,
  ripples,
}: {
  detail?: boolean;
  onReady?: () => void;
  /** Visualiser mode: the playing station's sound rippling over the earth */
  ripples?: { station: Station; playing: boolean; getLevel?: () => number } | null;
}) {
  const [day, night] = useLoader(THREE.TextureLoader, [DAY_TEX, NIGHT_TEX]);
  const earthMat = useRef<THREE.ShaderMaterial>(null);
  const atmoMat = useRef<THREE.ShaderMaterial>(null);
  const { gl } = useThree();
  // Sharper ground when zoomed in (NASA tiles, fetched only for the patch below you)
  const patch = useMemo(() => new DetailPatch(Math.min(8, gl.capabilities.getMaxAnisotropy())), [gl]);
  // …and sharper city lights, only fetched when you're over the night side
  const nightPatch = useMemo(() => new DetailPatch(Math.min(8, gl.capabilities.getMaxAnisotropy()), NIGHT_TILES), [gl]);
  useEffect(
    () => () => {
      patch.dispose();
      nightPatch.dispose();
    },
    [patch, nightPatch]
  );
  // Visualiser: a short memory of the music's loudness, newest first, which
  // the ripples carry outward
  const levelData = useMemo(() => new Uint8Array(LEVEL_SAMPLES * 4), []);
  const levelTex = useMemo(() => {
    const t = new THREE.DataTexture(levelData, LEVEL_SAMPLES, 1, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, [levelData]);
  const uniforms = useMemo(
    () => ({
      dayMap: { value: day },
      nightMap: { value: night },
      detailMap: { value: patch.texture },
      detailRect: { value: patch.rect },
      detailMix: { value: 0 },
      nightDetailMap: { value: nightPatch.texture },
      nightDetailRect: { value: nightPatch.rect },
      nightDetailMix: { value: 0 },
      sunDirection: { value: new THREE.Vector3(1, 0, 0) },
      uRipple: { value: 0 },
      uSrc: { value: new THREE.Vector3(1, 0, 0) },
      uTime: { value: 0 },
      uLevels: { value: levelTex },
      uRippleColor: { value: new THREE.Color(1, 1, 1) },
    }),
    [day, night, patch, nightPatch, levelTex]
  );
  const lastPatch = useRef(0);
  const lastSample = useRef(0);
  const ripplesRef = useRef(ripples);
  ripplesRef.current = ripples;
  // The textures are in (this only renders once they've loaded)
  useEffect(() => {
    onReady?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const atmoUniforms = useMemo(
    () => ({ sunDirection: { value: new THREE.Vector3(1, 0, 0) }, edge: { value: Math.sqrt(1 - 1 / (ATMO_SCALE * ATMO_SCALE)) } }),
    []
  );
  const frame = useRef(0);

  // Sharper when the globe is tilted away (edges and poles)
  useEffect(() => {
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    for (const t of [day, night]) {
      t.anisotropy = aniso;
      t.needsUpdate = true;
    }
  }, [day, night, gl]);

  // Swap in the 8K maps the first time you zoom in close
  const hd = useRef<"idle" | "loading" | "done">("idle");
  const loadHd = () => {
    hd.current = "loading";
    if (!canTakeHd(gl)) return;
    const loader = new THREE.TextureLoader();
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    // Each map upgrades on its own, so you can add just one of the 8K files
    // (e.g. only the night lights, keeping the relief-style day map)
    const upgrade = (url: string, slot: "dayMap" | "nightMap") =>
      loader
        .loadAsync(url)
        .then((t) => {
          t.anisotropy = aniso;
          const old = uniforms[slot].value;
          uniforms[slot].value = t;
          old.dispose();
        })
        .catch(() => {
          /* that 8K file isn't on this site: the 4K map stays */
        });
    Promise.all([upgrade(HD_DAY_TEX, "dayMap"), upgrade(HD_NIGHT_TEX, "nightMap")]).then(() => (hd.current = "done"));
  };

  useFrame(({ camera, clock }) => {
    const dist = camera.position.length();
    // Visualiser ripples
    const rp = ripplesRef.current;
    const wantRipple = rp && rp.playing ? 1 : 0;
    uniforms.uRipple.value += (wantRipple - uniforms.uRipple.value) * 0.05;
    if (uniforms.uRipple.value > 0.002 && rp) {
      uniforms.uTime.value = clock.elapsedTime;
      uniforms.uSrc.value.copy(latLongToVector3(rp.station.lat, rp.station.lon, 1)).normalize();
      uniforms.uRippleColor.value.set(FAMILY_BY_ID[rp.station.family].color);
      const step = RIPPLE_HISTORY_S / LEVEL_SAMPLES;
      if (clock.elapsedTime - lastSample.current >= step) {
        lastSample.current = clock.elapsedTime;
        const measured = rp.playing && rp.getLevel ? rp.getLevel() : -1;
        // Stations that won't share their sound get a gentle steady swell
        const lv = measured >= 0 ? Math.min(1, measured * 1.4) : 0.35 + 0.1 * Math.sin(clock.elapsedTime * 2.1);
        levelData.copyWithin(4, 0, (LEVEL_SAMPLES - 1) * 4);
        levelData[0] = levelData[1] = levelData[2] = levelData[3] = Math.round(lv * 255);
        levelTex.needsUpdate = true;
      }
    }
    if (hd.current === "idle" && dist < HD_ZOOM) loadHd();
    // Move the detail patch under the camera a few times a second
    const level = detail ? detailLevel(dist, EARTH_R) : -1;
    if (clock.elapsedTime - lastPatch.current > 0.25 || level < 0) {
      lastPatch.current = clock.elapsedTime;
      const p = camera.position;
      const lat = 90 - (Math.acos(THREE.MathUtils.clamp(p.y / dist, -1, 1)) * 180) / Math.PI;
      const lon = ((((Math.atan2(p.z, -p.x) * 180) / Math.PI - 180 + 540) % 360) - 180);
      patch.update(lat, lon, level);
      // Is the ground below in darkness (or dusk)?
      const dark = p.clone().normalize().dot(uniforms.sunDirection.value) < 0.3;
      nightPatch.update(lat, lon, dark ? level : -1);
    }
    patch.flush();
    nightPatch.flush();
    // Blend in as you come down; gone when you're far out
    const want = level >= 0 && patch.ready ? 1 - THREE.MathUtils.smoothstep(dist - EARTH_R, 1.3, 1.7) : 0;
    uniforms.detailMix.value += (want - uniforms.detailMix.value) * 0.12;
    const wantNight = level >= 0 && nightPatch.ready ? 1 - THREE.MathUtils.smoothstep(dist - EARTH_R, 1.3, 1.7) : 0;
    uniforms.nightDetailMix.value += (wantNight - uniforms.nightDetailMix.value) * 0.12;
    // The sun barely moves; once a second is plenty
    if (frame.current++ % 60 !== 0) return;
    getSunDirection(uniforms.sunDirection.value);
    atmoUniforms.sunDirection.value.copy(uniforms.sunDirection.value);
  });

  return (
    <group>
      <mesh>
        <sphereGeometry args={[EARTH_R, 64, 64]} />
        <shaderMaterial ref={earthMat} vertexShader={earthVertex} fragmentShader={earthFragment} uniforms={uniforms} />
      </mesh>
      <mesh scale={ATMO_SCALE}>
        <sphereGeometry args={[EARTH_R, 48, 48]} />
        <shaderMaterial
          ref={atmoMat}
          vertexShader={atmosphereVertex}
          fragmentShader={atmosphereFragment}
          uniforms={atmoUniforms}
          transparent
          side={THREE.BackSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Station dots: every station is one point in a single draw call, so tens of
// thousands stay smooth on integrated graphics. Dots fade near the globe's
// edge, matches glow, and non-matches sink back when a filter is on.
// ---------------------------------------------------------------------------

const dotsVertex = `
  attribute vec3 aColor;
  attribute float aMatch;
  attribute float aBorn;
  attribute float aFav;
  attribute float aLevel;
  attribute float aLevelAll;
  uniform float uScale;
  uniform float uDim;
  uniform float uTime;
  uniform float uLevel;
  uniform float uWave;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFav;
  varying float vSize;
  varying float vBoost;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
    float facing = dot(normalize(wp), normalize(cameraPosition - wp));
    float limb = smoothstep(0.02, 0.3, facing);
    // New dots fade in as their batch arrives
    float born = clamp((uTime - aBorn) / 1.2, 0.0, 1.0);
    // Even density: a dot fades in once the zoom reaches its reveal level
    // (matches are thinned among themselves, the rest among everyone)
    float lv = aMatch > 0.5 ? aLevel : aLevelAll;
    float reveal = max(clamp(uLevel - lv + 1.0, 0.0, 1.0), aFav);
    vAlpha = limb * born * reveal * mix(uDim, 1.0, aMatch);
    vColor = aColor;
    vFav = aFav;
    // Favourites stay bright even when filtered out, and draw bigger for their ring
    vAlpha = max(vAlpha, limb * born * aFav * 0.85);
    // "Switching on": a wave of light running out across the dots from the
    // middle of the view (uWave is seconds since it began; < 0 when off)
    float boost = 0.0;
    if (uWave >= 0.0 && uWave < 2.6) {
      float ang = acos(clamp(dot(normalize(position), normalize(cameraPosition)), -1.0, 1.0));
      float front = uWave * 1.15;
      boost = exp(-pow((ang - front) / 0.16, 2.0)) * (1.0 - smoothstep(1.5, 2.5, uWave));
    }
    vBoost = boost;
    // Even the dots still hidden at this zoom glint as the wave passes
    vAlpha = max(vAlpha, limb * born * boost * 0.75);
    // Dots grow as you zoom in, but more gently than the map does, so
    // close up they stay neat points rather than blobs
    float persp = 7.0 / -mv.z;
    float grow = persp < 1.4 ? persp : 1.4 * pow(persp / 1.4, 0.75);
    gl_PointSize = uScale * mix(0.65, 1.0, max(aMatch, aFav)) * mix(1.0, 2.1, aFav) * max(mix(0.4, 1.0, reveal), boost) * grow * (1.0 + boost * 0.8);
    vSize = gl_PointSize;
    gl_Position = projectionMatrix * mv;
  }
`;

const dotsFragment = `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFav;
  varying float vSize;
  varying float vBoost;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float r = length(c);
    if (r > 0.5) discard;
    // About one screen pixel, in the dot's own units: edges stay crisp at
    // any size (they used to soften as dots grew when zooming in)
    float px = 1.0 / max(vSize, 1.0);
    if (vFav > 0.5) {
      // Favourite: the usual dot in the middle, a thin gold ring around it
      float core = 1.0 - smoothstep(0.15 - px, 0.15 + px, r);
      float ring = 1.0 - smoothstep(max(0.03, px) - px, max(0.03, px) + px, abs(r - 0.36));
      vec3 gold = vec3(1.0, 0.82, 0.35);
      vec3 col = mix(vColor, gold, ring);
      gl_FragColor = vec4(mix(col * 1.1, vec3(1.0), vBoost * 0.35), vAlpha * max(core, ring * 0.95));
      return;
    }
    // A crisp dot with a faint halo around it
    float core = 1.0 - smoothstep(0.27 - px, 0.27 + px, r);
    float glow = 1.0 - smoothstep(0.27, 0.5, r);
    vec3 col = mix(vColor * (0.8 + 0.4 * core) * (1.0 + vBoost * 0.6), vec3(1.0), vBoost * 0.3);
    gl_FragColor = vec4(col, vAlpha * max(0.9 * core, mix(0.22, 0.55, vBoost) * glow));
  }
`;

function StationDots({
  stations,
  matchMask,
  filtering,
  favIds,
  levels,
  levelsAll,
  waveAt = 0,
}: {
  stations: Station[];
  matchMask: Uint8Array;
  filtering: boolean;
  favIds: Set<string>;
  levels: Float32Array;
  levelsAll: Float32Array;
  /** performance.now() when the "switching on" wave began (0: none) */
  waveAt?: number;
}) {
  const geomRef = useRef<THREE.BufferGeometry>(null);
  const born = useRef(new Map<string, number>());
  const { gl, clock } = useThree();
  const uniforms = useMemo(
    () => ({ uScale: { value: 1 }, uDim: { value: 1 }, uTime: { value: 0 }, uLevel: { value: 2 }, uWave: { value: -1 } }),
    []
  );

  // Positions, colours and fade-in times; rebuilt when the station list grows
  useEffect(() => {
    const g = geomRef.current;
    if (!g) return;
    const n = stations.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const bornAt = new Float32Array(n);
    const c = new THREE.Color();
    const now = clock.elapsedTime;
    stations.forEach((s, i) => {
      const v = latLongToVector3(s.lat, s.lon, DOT_R);
      pos.set([v.x, v.y, v.z], i * 3);
      c.set(FAMILY_BY_ID[s.family].color);
      col.set([c.r, c.g, c.b], i * 3);
      if (!born.current.has(s.id)) born.current.set(s.id, now + Math.random() * 0.8);
      bornAt[i] = born.current.get(s.id)!;
    });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aBorn", new THREE.BufferAttribute(bornAt, 1));
    g.setAttribute("aMatch", new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setAttribute("aFav", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aLevel", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("aLevelAll", new THREE.BufferAttribute(new Float32Array(n), 1));
    g.computeBoundingSphere();
  }, [stations, clock]);

  // Reveal levels (recomputed when the stations or the filter change)
  useEffect(() => {
    const g = geomRef.current;
    const a = g?.getAttribute("aLevel") as THREE.BufferAttribute | undefined;
    const b = g?.getAttribute("aLevelAll") as THREE.BufferAttribute | undefined;
    if (!a || !b || a.count !== levels.length || b.count !== levelsAll.length) return;
    (a.array as Float32Array).set(levels);
    (b.array as Float32Array).set(levelsAll);
    a.needsUpdate = b.needsUpdate = true;
  }, [levels, levelsAll, stations]);

  // Which dots are favourites
  useEffect(() => {
    const attr = geomRef.current?.getAttribute("aFav") as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== stations.length) return;
    stations.forEach((s, i) => (attr.array[i] = favIds.has(s.id) ? 1 : 0));
    attr.needsUpdate = true;
  }, [favIds, stations]);

  // Which dots match the current filter
  useEffect(() => {
    const g = geomRef.current;
    const attr = g?.getAttribute("aMatch") as THREE.BufferAttribute | undefined;
    if (!attr || attr.count !== matchMask.length) return;
    for (let i = 0; i < matchMask.length; i++) attr.array[i] = matchMask[i];
    attr.needsUpdate = true;
  }, [matchMask, stations]);

  useFrame(({ clock, camera }) => {
    uniforms.uTime.value = clock.elapsedTime;
    uniforms.uWave.value = waveAt ? (performance.now() - waveAt) / 1000 : -1;
    uniforms.uLevel.value = levelForDistance(camera.position.length());
    uniforms.uScale.value = 3.2 * gl.getPixelRatio();
    // Ease the dimming in and out rather than snapping
    const target = filtering ? 0.1 : 1;
    uniforms.uDim.value += (target - uniforms.uDim.value) * 0.12;
  });

  return (
    <points renderOrder={2}>
      <bufferGeometry ref={geomRef} />
      <shaderMaterial
        vertexShader={dotsVertex}
        fragmentShader={dotsFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
      />
    </points>
  );
}

// ---------------------------------------------------------------------------
// Now-playing marker: a sonar ping in the station's colour (Sun Chaser's
// highlight rings), always turned to face the viewer.
// ---------------------------------------------------------------------------

const RINGS = 5;

/**
 * The playing station's dot, doubling as a sound meter. When the station's
 * audio can be measured, the centre swells with the sound and each ring is
 * sent out carrying the loudness of its moment, so the rings read as a
 * history of the sound: steady for music, ragged and bursty for talk. When
 * it can't be measured, it falls back to an even, gentle pulse.
 */
function NowPlayingMarker({ station, playing, getLevel }: { station: Station; playing: boolean; getLevel?: () => number }) {
  const group = useRef<THREE.Group>(null);
  const pos = useMemo(() => latLongToVector3(station.lat, station.lon, DOT_R + 0.004), [station]);
  const color = FAMILY_BY_ID[station.family].color;
  // Each ring's age (0 → 1) and the loudness it was born with
  const rings = useRef(Array.from({ length: RINGS }, (_, i) => ({ age: i / RINGS, level: 0.4 })));

  useFrame(({ camera }, delta) => {
    const g = group.current;
    if (!g) return;
    g.quaternion.copy(camera.quaternion);
    const dist = camera.position.distanceTo(pos);
    g.scale.setScalar(dist / 8);

    const measured = playing && getLevel ? getLevel() : -1;
    const live = measured >= 0;
    const lv = live ? measured : 0;

    // Centre dot: breathes with the sound (or sits still)
    g.children[0].scale.setScalar(live ? 0.85 + lv * 1.1 : 1);

    const speed = !playing ? 0.18 : live ? 0.55 + lv * 0.6 : 0.5;
    rings.current.forEach((r, i) => {
      r.age += delta * speed;
      if (r.age >= 1) {
        r.age -= 1;
        r.level = live ? lv : 0.45;
      }
      const ring = g.children[i + 1] as THREE.Mesh;
      const reach = live ? 1.2 + r.level * 3.2 : 2.2;
      ring.scale.setScalar(1 + r.age * reach);
      const strength = live ? Math.min(1, 0.15 + r.level * 1.6) : playing ? 0.7 : 0.35;
      (ring.material as THREE.MeshBasicMaterial).opacity = strength * (1 - r.age) * (1 - r.age);
    });
  });

  return (
    <group ref={group} position={pos} renderOrder={5}>
      <mesh renderOrder={5}>
        <circleGeometry args={[0.1, 24]} />
        <meshBasicMaterial color={color} toneMapped={false} depthTest={false} transparent />
      </mesh>
      {Array.from({ length: RINGS }, (_, i) => (
        <mesh key={i} renderOrder={5}>
          <ringGeometry args={[0.13, 0.15, 48]} />
          <meshBasicMaterial color={color} transparent toneMapped={false} depthTest={false} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------------------
// Hover label
// ---------------------------------------------------------------------------

function StationLabel({ station }: { station: Station }) {
  const pos = useMemo(() => latLongToVector3(station.lat, station.lon, DOT_R), [station]);
  const fam = FAMILY_BY_ID[station.family];
  const time = localTime(station.lat, station.lon);
  const tags = station.tags.slice(0, 3).join(" · ");
  return (
    <group position={pos}>
      <Html style={{ pointerEvents: "none" }} zIndexRange={[20, 0]}>
        <div style={{ transform: "translate(-50%, calc(-100% - 18px))" }}>
          <div
            key={station.id}
            className="animate-in fade-in zoom-in-95 duration-150 bg-popover/75 backdrop-blur-sm text-popover-foreground px-3 py-2 rounded-lg shadow-xl border border-ink/10 w-max max-w-[230px]"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: fam.color, boxShadow: `0 0 8px ${fam.color}` }} />
              <span className="font-semibold text-sm leading-tight break-words">{station.name}</span>
            </div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {placeLine(station)} · {time}
            </div>
            {tags && <div className="text-[11px] text-muted-foreground/80 italic truncate">{tags}</div>}
          </div>
        </div>
      </Html>
    </group>
  );
}

// ---------------------------------------------------------------------------
// Proximity picking (Sun Chaser's approach): find the nearest visible dot to
// the pointer within a comfy radius, so nobody has to hit a 3-pixel target.
// Taps are told apart from drags by how far the pointer moved.
// ---------------------------------------------------------------------------

const RADIUS_MOUSE_PX = 18;
const RADIUS_TOUCH_PX = 30;
const TAP_MAX_MOVE_PX = 8;

function Picker({
  stations,
  matchMask,
  levels,
  onHover,
  onSelect,
}: {
  stations: Station[];
  matchMask: Uint8Array;
  levels: Float32Array;
  onHover: (s: Station | null) => void;
  onSelect: (s: Station) => void;
}) {
  const { camera, gl } = useThree();
  const pointer = useRef<{ x: number; y: number; touch: boolean } | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const hovered = useRef<Station | null>(null);
  const clearTimer = useRef<number | undefined>();
  const frame = useRef(0);
  const positions = useMemo(() => stations.map((s) => latLongToVector3(s.lat, s.lon, DOT_R)), [stations]);
  const live = useRef({ stations, matchMask, levels, positions, onHover, onSelect });
  live.current = { stations, matchMask, levels, positions, onHover, onSelect };

  const tmp = useMemo(() => new THREE.Vector3(), []);
  const camDir = useMemo(() => new THREE.Vector3(), []);

  const findNearest = (): Station | null => {
    const p = pointer.current;
    if (!p) return null;
    const { stations, matchMask, levels, positions } = live.current;
    // Only dots you can actually see (mostly faded in at this zoom)
    const shown = levelForDistance(camera.position.length()) + 0.5;
    const rect = gl.domElement.getBoundingClientRect();
    const radius = p.touch ? RADIUS_TOUCH_PX : RADIUS_MOUSE_PX;
    camDir.copy(camera.position).normalize();
    let best = -1;
    let bestD = radius;
    for (let i = 0; i < positions.length; i++) {
      if (!matchMask[i] || levels[i] > shown) continue;
      const w = positions[i];
      // Skip the far side of the globe (cheap check before projecting)
      if ((w.x * camDir.x + w.y * camDir.y + w.z * camDir.z) / DOT_R < 0.2) continue;
      tmp.copy(w).project(camera);
      const sx = ((tmp.x + 1) / 2) * rect.width;
      const sy = ((1 - tmp.y) / 2) * rect.height;
      const d = Math.hypot(sx - p.x, sy - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best >= 0 ? stations[best] : null;
  };

  const setHovered = (s: Station | null) => {
    if (s?.id === hovered.current?.id) return;
    hovered.current = s;
    live.current.onHover(s);
    gl.domElement.style.cursor = s ? "pointer" : "";
  };

  useEffect(() => {
    const el = gl.domElement;
    const local = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, touch: e.pointerType !== "mouse" };
    };
    const onMove = (e: PointerEvent) => {
      window.clearTimeout(clearTimer.current);
      pointer.current = local(e);
    };
    const onDown = (e: PointerEvent) => {
      window.clearTimeout(clearTimer.current);
      pointer.current = local(e);
      down.current = { x: e.clientX, y: e.clientY };
      setHovered(findNearest());
    };
    const onUp = (e: PointerEvent) => {
      const start = down.current;
      down.current = null;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) < TAP_MAX_MOVE_PX) {
        pointer.current = local(e);
        const s = findNearest();
        if (s) live.current.onSelect(s);
      }
      if (e.pointerType !== "mouse") {
        // Fingers have no hover, so let the label linger a moment
        clearTimer.current = window.setTimeout(() => {
          pointer.current = null;
          setHovered(null);
        }, 1500);
      }
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pointer.current = null;
      setHovered(null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
      window.clearTimeout(clearTimer.current);
    };
  }, [gl, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-check every few frames so the label tracks the globe as it moves
  useFrame(() => {
    if (frame.current++ % 4 !== 0 || !pointer.current) return;
    setHovered(findNearest());
  });

  return null;
}

// ---------------------------------------------------------------------------
// Camera: orbit controls plus Sun Chaser's arc-shaped fly-to (it travels
// around the globe rather than cutting through it).
// ---------------------------------------------------------------------------

export interface FlyTarget {
  lat: number;
  lon: number;
  id: number;
  /** Camera distance to end at (default: "plane height", see below) */
  distance?: number;
  /** Override the trip's length (default: longer for longer trips) */
  durationMs?: number;
  /** Drift: the same journey, more leisurely */
  slow?: boolean;
}



// ---------------------------------------------------------------------------
// Friends on the globe: a soft ring and their name where each friend is
// listening. Tap the name to tune in with them.
// ---------------------------------------------------------------------------

export interface FriendMark {
  id: string;
  name: string;
  lat: number;
  lon: number;
  color: string;
}

function FriendMarker({ f, onJoin }: { f: FriendMark; onJoin?: (id: string) => void }) {
  const ring = useRef<THREE.Mesh>(null);
  const label = useRef<HTMLButtonElement>(null);
  const pos = useMemo(() => latLongToVector3(f.lat, f.lon, EARTH_R * 1.004), [f.lat, f.lon]);
  const quat = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pos.clone().normalize()), [pos]);
  const { camera } = useThree();
  useFrame(({ clock }) => {
    // A slow pulse, offset per friend so several don't beat in step
    const t = (clock.elapsedTime * 0.6 + (f.id.charCodeAt(0) % 10) / 10) % 1;
    if (ring.current) {
      ring.current.scale.setScalar(0.6 + t * 1.6);
      (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t);
    }
    // Hide the name when they're round the back of the planet
    if (label.current) {
      const facing = pos.clone().normalize().dot(camera.position.clone().normalize());
      label.current.style.opacity = String(Math.max(0, Math.min(1, (facing - 0.12) * 5)));
      label.current.style.pointerEvents = facing > 0.2 ? "auto" : "none";
    }
  });
  return (
    <group position={pos}>
      <mesh ref={ring} quaternion={quat}>
        <ringGeometry args={[0.022, 0.03, 40]} />
        <meshBasicMaterial color={f.color} transparent depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <Html zIndexRange={[19, 0]}>
        <button
          ref={label}
          onClick={() => onJoin?.(f.id)}
          className="-translate-x-1/2 translate-y-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-popover/80 backdrop-blur-sm ring-1 text-[11px] whitespace-nowrap shadow-lg transition-opacity"
          style={{ ["--tw-ring-color" as string]: `${f.color}88` }}
          title={`Tune in with ${f.name}`}
        >
          <span className="w-4 h-4 -ml-1 rounded-full grid place-items-center text-[9px] font-semibold text-black" style={{ background: f.color }}>
            {f.name.slice(0, 1).toUpperCase()}
          </span>
          {f.name}
        </button>
      </Html>
    </group>
  );
}

// ---------------------------------------------------------------------------
// The signal sweep: when the idle glide reaches the top and the whole planet
// is in view, one soft wave leaves the playing station and rolls right
// round the world, closing in on the far side (its signal reaching everyone)
// ---------------------------------------------------------------------------

const SWEEP_MS = 9000;

const sweepVertex = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const sweepFragment = `
  uniform vec3 uSrc;
  uniform vec3 uColor;
  uniform float uT;      // 0 → 1 across the trip
  varying vec3 vDir;
  void main() {
    // How far round the world this point is from the station (0 → π)
    float ang = acos(clamp(dot(vDir, uSrc), -1.0, 1.0));
    // The wave's front travels from the station to the far side, eased
    float e = 0.5 - 0.5 * cos(3.14159265 * uT);
    float front = e * 3.14159265;
    // A soft band, a little wider on the open ocean than at the start
    float w = 0.05 + 0.1 * sin(3.14159265 * e);
    float band = exp(-pow((ang - front) / w, 2.0));
    // A faint wash left behind, so you can tell it has passed
    float wake = 0.12 * smoothstep(front - 0.6, front, ang) * step(ang, front);
    float fade = sin(3.14159265 * uT);
    float a = (band * 0.75 + wake) * fade;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function SignalSweep({ station, startRef }: { station: Station; startRef: React.MutableRefObject<number> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({ uSrc: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() }, uT: { value: 0 } }),
    []
  );
  useEffect(() => {
    uniforms.uSrc.value.copy(latLongToVector3(station.lat, station.lon, 1).normalize());
    uniforms.uColor.value.set(FAMILY_BY_ID[station.family].color);
  }, [station, uniforms]);
  useFrame(() => {
    const t = (performance.now() - startRef.current) / SWEEP_MS;
    const on = startRef.current > 0 && t >= 0 && t <= 1;
    if (mesh.current) mesh.current.visible = on;
    if (on) uniforms.uT.value = t;
  });
  return (
    <mesh ref={mesh} visible={false} renderOrder={4}>
      <sphereGeometry args={[EARTH_R * 1.004, 96, 64]} />
      <shaderMaterial
        vertexShader={sweepVertex}
        fragmentShader={sweepFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Pulse rings (a visualiser style): every beat of the music sends one of the
// signal-sweep rings out from the station across the whole planet. The beat
// is found from the bass: a kick louder than the last moment's average.
// ---------------------------------------------------------------------------

const PULSE_RINGS = 10;
const PULSE_MS = 3200; // station to the far side of the world

const pulseFragment = `
  uniform vec3 uSrc;
  uniform vec3 uColor;
  uniform float uAge[${PULSE_RINGS}];   // seconds since each ring left (< 0: none)
  uniform float uPower[${PULSE_RINGS}]; // how hard that beat hit
  varying vec3 vDir;
  void main() {
    float ang = acos(clamp(dot(vDir, uSrc), -1.0, 1.0));
    float a = 0.0;
    for (int i = 0; i < ${PULSE_RINGS}; i++) {
      float t = uAge[i] / ${(PULSE_MS / 1000).toFixed(2)};
      if (t < 0.0 || t > 1.0) continue;
      // Quick off the mark, easing as it rolls round the world
      float front = (1.0 - pow(1.0 - t, 1.6)) * 3.14159265;
      float w = 0.03 + 0.07 * t;
      float band = exp(-pow((ang - front) / w, 2.0));
      // Brightest as it leaves, fading as it spreads, and gone at the far side
      a += band * uPower[i] * (1.0 - t) * (1.0 - t) * 0.9;
    }
    a = min(a, 1.0);
    gl_FragColor = vec4(uColor * a, a);
  }
`;

function PulseRings({ station, getBass }: { station: Station; getBass: () => number }) {
  const uniforms = useMemo(
    () => ({
      uSrc: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color() },
      uAge: { value: new Array(PULSE_RINGS).fill(-1) },
      uPower: { value: new Array(PULSE_RINGS).fill(0) },
    }),
    []
  );
  const rings = useRef<{ at: number; power: number }[]>([]);
  const avg = useRef(0);
  const last = useRef(0);
  useEffect(() => {
    uniforms.uSrc.value.copy(latLongToVector3(station.lat, station.lon, 1).normalize());
    uniforms.uColor.value.set(FAMILY_BY_ID[station.family].color);
    rings.current = [];
  }, [station, uniforms]);
  useFrame(() => {
    const now = performance.now();
    const e = getBass();
    if (e >= 0) {
      // A beat: clearly above the recent average, and not too soon after the last
      const a = avg.current;
      if (e > 0.2 && e > a * 1.3 + 0.04 && now - last.current > 260) {
        last.current = now;
        const power = Math.min(1, 0.45 + (e - a) * 2.2);
        rings.current.push({ at: now, power });
        if (rings.current.length > PULSE_RINGS) rings.current.shift();
      }
      avg.current = a + (e - a) * 0.06;
    }
    rings.current = rings.current.filter((r) => now - r.at < PULSE_MS);
    for (let i = 0; i < PULSE_RINGS; i++) {
      const r = rings.current[i];
      uniforms.uAge.value[i] = r ? (now - r.at) / 1000 : -1;
      uniforms.uPower.value[i] = r ? r.power : 0;
    }
  });
  return (
    <mesh renderOrder={4}>
      <sphereGeometry args={[EARTH_R * 1.0045, 128, 96]} />
      <shaderMaterial
        vertexShader={sweepVertex}
        fragmentShader={pulseFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

/**
 * Where a flight ends: about the view from a plane, a region rather than
 * streets. A bit higher on narrow phone screens so the surroundings fit.
 */
// Landing a little below the cloud layer, so each journey ends with a
// gentle descent through the clouds onto the ground
const PLANE_HEIGHT = 2.6;
const PLANE_HEIGHT_PHONE = 3.3;
/** The highest a flight climbs (a trip to the far side of the world) */
const CRUISE_MAX = 10;

// Gentle at both ends: starts from rest and settles to rest
const easeInOutSine = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x);

// The idle glide: while a station plays and nobody's touched anything for a
// while, the camera slowly rises until the whole planet is in view (the
// little station sending its signal out to the world), lingers, then sinks
// back down close to it, and after a while does it again. Any touch, drag,
// scroll or key stops it on the spot.
const GLIDE_IDLE_MS = 20_000;
const GLIDE_UP_MS = 24_000;
const GLIDE_TOP_MS = 12_000;
const GLIDE_DOWN_MS = 28_000;
const GLIDE_LOW_MS = 50_000;
const GLIDE_LOW = 2.45;

function CameraRig({
  flyTarget,
  drifting,
  glideTo,
  sweepRef,
}: {
  flyTarget: FlyTarget | null;
  drifting: boolean;
  /** The playing station (glide only while something's playing) */
  glideTo?: { lat: number; lon: number } | null;
  /** Set to the time the signal sweep should start */
  sweepRef?: React.MutableRefObject<number>;
}) {
  const controls = useRef<any>(null); // eslint-disable-line @typescript-eslint/no-explicit-any
  const { camera, gl } = useThree();
  const lastInput = useRef(performance.now());
  const glide = useRef<{ phase: "up" | "top" | "down" | "low"; until: number } | null>(null);
  const [gliding, setGliding] = useState(false);
  const stopGlide = () => {
    lastInput.current = performance.now();
    if (glide.current) {
      glide.current = null;
      setGliding(false);
    }
  };

  // Anything you do counts as not idle
  useEffect(() => {
    const el = gl.domElement;
    const poke = () => {
      const wasGliding = !!glide.current;
      stopGlide();
      if (wasGliding && anim.current) {
        anim.current = null;
        if (controls.current) controls.current.enabled = true;
      }
    };
    el.addEventListener("pointerdown", poke);
    el.addEventListener("wheel", poke, { passive: true });
    window.addEventListener("keydown", poke);
    return () => {
      el.removeEventListener("pointerdown", poke);
      el.removeEventListener("wheel", poke);
      window.removeEventListener("keydown", poke);
    };
  }, [gl]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new station, a flight or Drift: start counting again
  useEffect(() => {
    stopGlide();
  }, [flyTarget, drifting, glideTo?.lat, glideTo?.lon]); // eslint-disable-line react-hooks/exhaustive-deps

  // Touching, dragging or scrolling mid-flight stops it right there and
  // hands the globe back to you
  useEffect(() => {
    const el = gl.domElement;
    const grab = () => {
      if (!anim.current) return;
      anim.current = null;
      if (controls.current) controls.current.enabled = true;
    };
    el.addEventListener("pointerdown", grab);
    el.addEventListener("wheel", grab, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", grab);
      el.removeEventListener("wheel", grab);
    };
  }, [gl]);
  const anim = useRef<{
    start: number;
    startDir: THREE.Vector3;
    rot: THREE.Quaternion;
    startDist: number;
    endDist: number;
    /** Extra height at the top of the arc */
    climb: number;
    ms: number;
  } | null>(null);

  /** One slow leg of the glide: turn towards the station and change height */
  const leg = (dist: number, ms: number) => {
    if (!glideTo) return;
    const startDir = camera.position.clone().normalize();
    const target = latLongToVector3(glideTo.lat, glideTo.lon, 1).normalize();
    anim.current = {
      start: performance.now(),
      startDir,
      rot: new THREE.Quaternion().setFromUnitVectors(startDir, target),
      startDist: camera.position.length(),
      endDist: dist,
      climb: 0,
      ms,
    };
    if (controls.current) controls.current.enabled = false;
  };
  const topDist = () => (window.innerWidth / window.innerHeight < 0.7 ? 10.5 : 7.4);

  useEffect(() => {
    if (!flyTarget) return;
    const target = latLongToVector3(flyTarget.lat, flyTarget.lon, 1).normalize();
    const startDir = camera.position.clone().normalize();
    const cur = camera.position.length();
    const plane = window.innerWidth / window.innerHeight < 0.7 ? PLANE_HEIGHT_PHONE : PLANE_HEIGHT;
    // Land at plane height, unless you're already zoomed in closer than
    // that: then stay at your own zoom
    const endDist = flyTarget.distance ?? Math.min(cur, plane);
    // How far round the globe this trip goes, in radians (0 to π)
    const angle = startDir.angleTo(target);
    const span = angle / Math.PI;
    // Climb only as high as the trip needs: roughly the height at which the
    // view is wide enough to keep the destination in sight. A short hop
    // never leaves your zoom level; from far out there's nothing to climb.
    const needed = Math.min(CRUISE_MAX, 2 + 1.9 * angle);
    const climb = Math.max(0, needed - Math.max(cur, endDist));
    anim.current = {
      start: performance.now(),
      startDir,
      rot: new THREE.Quaternion().setFromUnitVectors(startDir, target),
      startDist: cur,
      endDist,
      climb,
      ms: flyTarget.durationMs ?? (1100 + span * 2000) * (flyTarget.slow ? 2.2 : 1),
    };
    if (controls.current) controls.current.enabled = false;
  }, [flyTarget, camera]);

  useFrame(() => {
    const now = performance.now();
    if (!glideTo) {
      if (glide.current) stopGlide();
    } else if (!glide.current) {
      // (flyTarget stays set after landing, so finished flights are told
      // apart by anim, which clears when the camera arrives)
      if (!anim.current && !drifting && now - lastInput.current > GLIDE_IDLE_MS) {
        glide.current = { phase: "up", until: 0 };
        setGliding(true);
        leg(topDist(), GLIDE_UP_MS);
      }
    } else if (!anim.current) {
      // The current leg has finished: on to the next
      const g = glide.current;
      if (g.phase === "up") {
        glide.current = { phase: "top", until: now + GLIDE_TOP_MS };
        if (sweepRef) sweepRef.current = now + 1200;
      } else if (g.phase === "top" && now > g.until) {
        glide.current = { phase: "down", until: 0 };
        leg(GLIDE_LOW, GLIDE_DOWN_MS);
      } else if (g.phase === "down") {
        glide.current = { phase: "low", until: now + GLIDE_LOW_MS };
        if (controls.current) controls.current.enabled = true;
      } else if (g.phase === "low" && now > g.until) {
        glide.current = { phase: "up", until: 0 };
        leg(topDist(), GLIDE_UP_MS);
      }
    }

    const a = anim.current;
    if (a) {
      const t = Math.min((performance.now() - a.start) / a.ms, 1);
      // One continuous curve: the spin, the climb and the descent all
      // share a single timeline, each easing in and out, so the camera
      // traces a smooth arc rather than separate steps
      const e = easeInOutSine(t);
      const turn = e;
      const base = a.startDist + (a.endDist - a.startDist) * e;
      // Height bump: zero at both ends with no sudden lift-off or landing
      const arc = Math.sin(Math.PI * t) ** 2;
      const q = new THREE.Quaternion().slerp(a.rot, turn);
      camera.position.copy(a.startDir).applyQuaternion(q).multiplyScalar(base + a.climb * arc);
      controls.current?.update();
      if (t >= 1) {
        anim.current = null;
        if (controls.current) controls.current.enabled = true;
      }
    } else if (controls.current) {
      // Slower, finer rotation when zoomed in close
      const d = camera.position.length();
      controls.current.rotateSpeed = 0.04 + ((d - 2.12) / (11 - 2.12)) * 0.94;
      // The idle spin slows as you come in, so close up the land drifts
      // past gently instead of sliding by (almost still at the closest)
      const near = Math.min(1, Math.max(0, (d - 2.12) / 2.9));
      controls.current.autoRotateSpeed = 0.25 * (0.04 + 0.96 * near * near);
    }
  });

  return (
    <OrbitControls
      ref={controls}
      enablePan={false}
      minDistance={2.12}
      maxDistance={11}
      enableDamping
      dampingFactor={0.08}
      autoRotate={!drifting && !flyTarget && !gliding}
      autoRotateSpeed={0.25}
      touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }}
    />
  );
}

// ---------------------------------------------------------------------------

function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export interface GlobeProps {
  /** Friends listening right now, shown as rings with their names */
  friends?: FriendMark[];
  onJoinFriend?: (id: string) => void;
  /** performance.now() when the "switching on" wave over the dots began */
  waveAt?: number;
  /** Visualiser style: ripples in the ground, pulse rings on the beat, or both */
  visualStyle?: "ripples" | "pulse" | "both";
  getBass?: () => number;
  stations: Station[];
  matchMask: Uint8Array;
  filtering: boolean;
  favIds: Set<string>;
  current: Station | null;
  playing: boolean;
  flyTarget: FlyTarget | null;
  drifting: boolean;
  onSelect: (s: Station) => void;
  /** Current loudness 0–1, or -1 when it can't be measured */
  getLevel?: () => number;
  /** Hidden-gems mode: quiet stations win their patch of the globe */
  preferQuiet?: boolean;
  /** Bumped to show the playing station's details again (tapped while on) */
  peekKey?: number;
  /** Cloud layer, and the dive through it when you zoom in */
  clouds?: boolean;
  /** The dive's mist (off for people who've asked their device for less motion) */
  cloudDive?: boolean;
  /** Sharper NASA imagery when zoomed in (off in Data saver) */
  detailTiles?: boolean;
  /** Time of today's real cloud map, if there is one */
  liveClouds?: string;
  /** Called once the earth itself has loaded and is showing */
  onReady?: () => void;
  /** Soft city and town names when zoomed in close */
  placeNames?: boolean;
  /** Called when this device is struggling to draw smoothly */
  onStruggle?: () => void;
  /** Visualiser mode: sound ripples spreading over the earth */
  visualiser?: boolean;
}

function Globe({ stations, matchMask, filtering, favIds, current, playing, flyTarget, drifting, onSelect, getLevel, preferQuiet = false, peekKey = 0, clouds = true, cloudDive = true, detailTiles = true, liveClouds, onReady, placeNames = true, onStruggle, visualiser = false, waveAt = 0, friends = [], onJoinFriend, visualStyle = "ripples", getBass }: GlobeProps) {
  // Even-density thinning: once for everyone, and again among the matches
  // when a search or filter is on
  const rank = preferQuiet ? rankQuiet : rankPopular;
  const levelsAll = useMemo(() => revealLevels(stations, null, rank), [stations, preferQuiet]); // eslint-disable-line react-hooks/exhaustive-deps
  const levels = useMemo(
    () => (filtering ? revealLevels(stations, matchMask, rank) : levelsAll),
    [filtering, matchMask, levelsAll] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [hover, setHover] = useState<Station | null>(null);
  // The playing station's label shows when you point at it, plus a short
  // peek when a new station starts (so you can see where you've landed)
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    if (!current) return;
    setPeek(true);
    // A little longer when asked for, so there's time to read it
    const t = window.setTimeout(() => setPeek(false), peekKey ? 6000 : 4000);
    return () => window.clearTimeout(t);
  }, [current?.id, peekKey]);
  const [ok] = useState(webglOk);
  // When the idle glide's signal sweep starts (0: not yet)
  const sweepStart = useRef(0);

  if (!ok) {
    return (
      <div className="h-full w-full flex items-center justify-center text-muted-foreground text-sm p-8 text-center">
        This device can't draw the 3D globe (WebGL is off). Search still works from the panel.
      </div>
    );
  }

  return (
    <Canvas
      // Further back on narrow phone screens so the whole planet fits
      camera={{ position: [0, 1.2, typeof window !== "undefined" && window.innerWidth / window.innerHeight < 0.7 ? 10.5 : 7.2], fov: 45 }}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={["#070914"]} />
      <Stars />
      <Suspense fallback={null}>
        <Earth
          detail={detailTiles}
          onReady={onReady}
          ripples={visualiser && visualStyle !== "pulse" && current ? { station: current, playing, getLevel } : null}
        />
      </Suspense>
      {clouds && (
        <Suspense fallback={null}>
          <Clouds live={liveClouds} />
        </Suspense>
      )}
      <StationDots stations={stations} matchMask={matchMask} filtering={filtering} favIds={favIds} levels={levels} levelsAll={levelsAll} waveAt={waveAt} />
      {current && <NowPlayingMarker station={current} playing={playing} getLevel={getLevel} />}
      {hover && hover.id !== current?.id && <StationLabel station={hover} />}
      {current && ((hover && hover.id === current.id) || (peek && !hover)) && <StationLabel station={current} />}
      <Picker stations={stations} matchMask={matchMask} levels={levels} onHover={setHover} onSelect={onSelect} />
      <CameraRig flyTarget={flyTarget} drifting={drifting} glideTo={playing && current ? current : null} sweepRef={sweepStart} />
      {current && playing && <SignalSweep station={current} startRef={sweepStart} />}
      {visualiser && visualStyle !== "ripples" && current && playing && getBass && <PulseRings station={current} getBass={getBass} />}
      {friends.map((f) => (
        <FriendMarker key={f.id} f={f} onJoin={onJoinFriend} />
      ))}
      {clouds && cloudDive && <CloudDive />}
      {placeNames && (
        <PlaceLabels
          earthRadius={EARTH_R}
          toVec={latLongToVector3}
          avoid={current ? latLongToVector3(current.lat, current.lon, DOT_R) : null}
          sun={sunNow}
        />
      )}
      {onStruggle && <QualityGuard onStruggle={onStruggle} />}
    </Canvas>
  );
}

// ---------------------------------------------------------------------------
// Clouds: a thin, slowly drifting layer just above the surface. Zoom in past
// it and you dive through a brief mist, then the clouds sit above you and
// fade away, leaving the land clear.

const CLOUD_TEX = `${import.meta.env.BASE_URL}textures/clouds.jpg`;
/** Today's real clouds, when the build made them (scripts/build-clouds.mjs) */
export const LIVE_CLOUD_TEX = dataUrl("textures/clouds-live.jpg");
const CLOUD_R = EARTH_R * 1.012;
/** Camera distance where the dive happens (just inside plane height) */
const DIVE_AT = 2.75;
const DIVE_BAND = 0.3;

const cloudVertex = `
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const cloudFragment = `
  uniform sampler2D map;
  uniform vec3 sunDirection;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uLive;
  varying vec2 vUv;
  varying vec3 vWorldNormal;
  void main() {
    float c;
    if (uLive > 0.5) {
      // Today's real clouds stay exactly where they are
      c = texture2D(map, vUv).r;
    } else {
      // Static clouds: two copies drifting at slightly different speeds, so
      // they slowly change shape instead of just sliding along
      float a = texture2D(map, vec2(vUv.x + uTime * 0.0006, vUv.y)).r;
      float b = texture2D(map, vec2(vUv.x - uTime * 0.0003 + 0.37, vUv.y)).r;
      c = max(a, b * 0.55);
    }
    // Thin out over the last stretch to each pole, where a flat map pinches
    // into a swirl
    float lat = abs(vUv.y - 0.5) * 180.0;
    c *= 1.0 - smoothstep(70.0, 84.0, lat);
    float lit = smoothstep(-0.25, 0.3, dot(vWorldNormal, sunDirection));
    // Dusk clouds catch a little warm light
    float dusk = smoothstep(0.0, 0.35, lit) * (1.0 - smoothstep(0.35, 0.9, lit));
    vec3 col = mix(vec3(0.07, 0.08, 0.14), vec3(1.0), lit) + vec3(0.35, 0.12, 0.0) * dusk;
    // Faint on the night side so they never hide the city lights
    gl_FragColor = vec4(col, c * uOpacity * mix(0.15, 0.7, lit));
  }
`;

function Clouds({ live }: { live?: string }) {
  const tex = useLoader(THREE.TextureLoader, live ? `${LIVE_CLOUD_TEX}?t=${encodeURIComponent(live)}` : CLOUD_TEX);
  const uniforms = useMemo(
    () => ({ map: { value: tex }, sunDirection: { value: new THREE.Vector3(1, 0, 0) }, uTime: { value: 0 }, uOpacity: { value: 1 }, uLive: { value: live ? 1 : 0 } }),
    [tex, live]
  );
  const frame = useRef(0);
  useFrame(({ camera, clock }) => {
    uniforms.uTime.value = clock.elapsedTime;
    // Fully there from space; gone once you're below them
    const d = camera.position.length();
    uniforms.uOpacity.value = THREE.MathUtils.smoothstep(d, DIVE_AT - DIVE_BAND * 0.6, DIVE_AT + DIVE_BAND);
    if (frame.current++ % 60 === 0) getSunDirection(uniforms.sunDirection.value);
  });
  return (
    // Drawn before the station dots, so the dots stay crisp on top
    <mesh renderOrder={-1}>
      <sphereGeometry args={[CLOUD_R, 64, 48]} />
      <shaderMaterial vertexShader={cloudVertex} fragmentShader={cloudFragment} uniforms={uniforms} transparent depthWrite={false} />
    </mesh>
  );
}

const mistVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const mistFragment = `
  uniform float uMist;
  uniform float uFlow;
  uniform float uAspect;
  uniform vec3 uColor;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
  void main() {
    vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
    float r = length(c);
    float ang = atan(c.y, c.x);
    // Wisps streaming out from the middle of the screen as you dive
    vec2 q = vec2(ang * 2.2, log(r + 0.05) * 2.5 - uFlow);
    float n = fbm(q * 1.6) * 0.7 + fbm(q * 3.7 + 7.3) * 0.3;
    float wisps = smoothstep(0.35, 0.85, n);
    // Thickest at the edges, thinner in the middle where you're looking
    float edge = mix(0.55, 1.0, smoothstep(0.05, 0.75, r));
    gl_FragColor = vec4(uColor, wisps * edge * uMist);
  }
`;

/** The brief mist you pass through when diving below the clouds */
function CloudDive() {
  const { size } = useThree();
  const uniforms = useMemo(
    () => ({ uMist: { value: 0 }, uFlow: { value: 0 }, uAspect: { value: 1 }, uColor: { value: new THREE.Color(1, 1, 1) } }),
    []
  );
  const last = useRef<number | null>(null);
  const speed = useRef(0);
  const sun = useMemo(() => new THREE.Vector3(), []);
  const mesh = useRef<THREE.Mesh>(null);
  useFrame(({ camera }, dt) => {
    const d = camera.position.length();
    const prev = last.current ?? d;
    last.current = d;
    // How fast you're moving up or down (smoothed)
    const v = dt > 0 ? (d - prev) / dt : 0;
    speed.current += (v - speed.current) * Math.min(1, dt * 8);
    // Strongest right at the cloud layer, and only while you're moving
    const inBand = 1 - THREE.MathUtils.smoothstep(Math.abs(d - DIVE_AT), 0, DIVE_BAND);
    const moving = THREE.MathUtils.clamp(Math.abs(speed.current) / 1.2, 0, 1);
    const target = inBand * moving * 0.6;
    uniforms.uMist.value += (target - uniforms.uMist.value) * Math.min(1, dt * 10);
    // Wisps rush outward diving in, inward climbing out
    uniforms.uFlow.value += -speed.current * dt * 2.2 + dt * 0.08;
    uniforms.uAspect.value = size.width / Math.max(1, size.height);
    // Mist takes the light of where you are: white by day, dusky blue at night
    getSunDirection(sun);
    const lit = THREE.MathUtils.smoothstep(camera.position.clone().normalize().dot(sun), -0.25, 0.3);
    uniforms.uColor.value.setRGB(0.12 + 0.86 * lit, 0.13 + 0.85 * lit, 0.2 + 0.78 * lit);
    if (mesh.current) mesh.current.visible = uniforms.uMist.value > 0.003;
  });
  return (
    <mesh ref={mesh} frustumCulled={false} renderOrder={10} visible={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial vertexShader={mistVertex} fragmentShader={mistFragment} uniforms={uniforms} transparent depthTest={false} depthWrite={false} />
    </mesh>
  );
}

/**
 * Smoothness guard: if this device is struggling to draw the globe smoothly,
 * ask for the extras to be dropped one at a time (place names, then the
 * cloud dive, the clouds, the close-up imagery). Only ever steps down, and
 * waits a while between steps.
 */
function QualityGuard({ onStruggle }: { onStruggle: () => void }) {
  const t = useRef({ armedAt: 0, frames: 0, time: 0, cooldownUntil: 0 });
  useFrame(({ clock }, dt) => {
    const s = t.current;
    const now = clock.elapsedTime;
    if (!s.armedAt) s.armedAt = now + 8; // let loading settle first
    if (now < s.armedAt || now < s.cooldownUntil || document.hidden || dt > 0.5) return;
    s.frames++;
    s.time += dt;
    if (s.time < 4) return;
    const fps = s.frames / s.time;
    s.frames = 0;
    s.time = 0;
    if (fps < 24) {
      s.cooldownUntil = now + 10;
      onStruggle();
    }
  });
  return null;
}

// A faint, static starfield far behind the globe
function Stars() {
  const geom = useMemo(() => {
    const n = 1500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(60 + Math.random() * 40);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  return (
    <points geometry={geom}>
      <pointsMaterial size={0.18} color="#9aa3d6" transparent opacity={0.55} sizeAttenuation depthWrite={false} />
    </points>
  );
}

export default memo(Globe);
