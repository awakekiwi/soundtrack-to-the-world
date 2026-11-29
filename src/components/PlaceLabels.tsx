import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Soft place names (cities and towns) when you're zoomed in close. Big
 * places appear first, smaller towns only near the ground, never more than a
 * few dozen at once and never overlapping. They're plain text laid over the
 * globe, repositioned only while the view is moving, so they cost next to
 * nothing when it's still.
 *
 * Place list: Natural Earth populated places (public domain), packed into
 * public/geo/places.json, downloaded the first time you zoom in close.
 */

const PLACES_URL = `${import.meta.env.BASE_URL}geo/places.json`;
const MAX_LABELS = 32;
/** Only bother below this height above the ground (globe radius units) */
const SHOW_BELOW = 1.7;

interface Place {
  name: string;
  rank: number;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
}

let placesPromise: Promise<Place[]> | null = null;
function loadPlaces(radius: number, toVec: (lat: number, lon: number, r: number) => THREE.Vector3) {
  placesPromise ??= fetch(PLACES_URL)
    .then((r) => (r.ok ? r.json() : { rows: [] }))
    .then((d: { rows: [string, number, number, number][] }) =>
      d.rows.map(([name, lat, lon, rank]) => {
        const pos = toVec(lat, lon, radius * 1.002);
        return { name, rank, pos, dir: pos.clone().normalize() };
      })
    )
    .catch(() => {
      placesPromise = null;
      return [];
    });
  return placesPromise;
}

/** The least important rank shown at this height (0 = biggest cities) */
function maxRank(h: number) {
  if (h > SHOW_BELOW) return -1;
  if (h > 1.2) return 1;
  if (h > 0.9) return 2;
  if (h > 0.65) return 3;
  if (h > 0.45) return 4;
  if (h > 0.3) return 6;
  if (h > 0.2) return 7;
  if (h > 0.14) return 8;
  return 10;
}

export default function PlaceLabels({
  earthRadius,
  toVec,
  avoid,
  sun,
}: {
  earthRadius: number;
  toVec: (lat: number, lon: number, r: number) => THREE.Vector3;
  /** Keep clear of this point (the playing station and its label) */
  avoid?: THREE.Vector3 | null;
  /** Where the sun is, to dim names on the night side a little */
  sun: () => THREE.Vector3;
}) {
  const { camera, gl, size } = useThree();
  const places = useRef<Place[] | null>(null);
  const layer = useRef<HTMLDivElement | null>(null);
  const els = useRef(new Map<number, HTMLDivElement>());
  const last = useRef({ key: "", at: 0 });
  const tmp = useMemo(() => new THREE.Vector3(), []);
  const avoidRef = useRef(avoid);
  avoidRef.current = avoid;

  // A see-through layer over the canvas for the names
  useEffect(() => {
    const host = gl.domElement.parentElement;
    if (!host) return;
    const div = document.createElement("div");
    div.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1";
    host.appendChild(div);
    layer.current = div;
    const map = els.current;
    return () => {
      div.remove();
      map.clear();
    };
  }, [gl]);

  useFrame(({ clock }) => {
    const div = layer.current;
    if (!div) return;
    const d = camera.position.length();
    const h = d - earthRadius;
    const limit = maxRank(h);
    if (limit < 0) {
      if (els.current.size) hideAll();
      return;
    }
    if (!places.current) {
      void loadPlaces(earthRadius, toVec).then((p) => (places.current = p));
      return;
    }
    // Only redo the layout when the view has moved (or a few times a second)
    const p = camera.position;
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${size.width},${size.height}`;
    const now = clock.elapsedTime;
    if (key === last.current.key && now - last.current.at < 0.5) return;
    last.current = { key, at: now };

    const camDir = tmp.copy(p).normalize();
    // Comfortably this side of the horizon
    const horizon = earthRadius / d + 0.04;
    const sunDir = sun();
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    // Keep clear of the playing station
    const av = avoidRef.current;
    if (av && av.clone().normalize().dot(camDir) > horizon) {
      const s = av.clone().project(camera);
      const ax = (s.x * 0.5 + 0.5) * size.width;
      const ay = (-s.y * 0.5 + 0.5) * size.height;
      placed.push({ x0: ax - 70, y0: ay - 40, x1: ax + 70, y1: ay + 24 });
    }
    const shown = new Set<number>();
    const list = places.current;
    const v = new THREE.Vector3();
    for (let i = 0; i < list.length && shown.size < MAX_LABELS; i++) {
      const pl = list[i];
      if (pl.rank > limit) continue;
      const facing = pl.dir.dot(camDir);
      if (facing < horizon) continue;
      v.copy(pl.pos).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue;
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height;
      const big = pl.rank <= 2;
      const w = pl.name.length * (big ? 6.6 : 6) + 8;
      const box = { x0: x - w / 2, y0: y - 9, x1: x + w / 2, y1: y + 9 };
      if (placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) continue;
      placed.push(box);
      shown.add(i);
      let el = els.current.get(i);
      if (!el) {
        el = document.createElement("div");
        el.textContent = pl.name;
        el.style.cssText =
          "position:absolute;left:0;top:0;white-space:nowrap;font-family:inherit;letter-spacing:.02em;" +
          "color:rgb(226,231,245);text-shadow:0 0 3px rgba(0,0,0,.9),0 0 8px rgba(0,0,0,.5);" +
          `font-size:${big ? 12 : 11}px;opacity:0;transition:opacity .45s ease;will-change:transform`;
        div.appendChild(el);
        els.current.set(i, el);
      }
      // Softer towards the horizon and on the night side
      const edge = THREE.MathUtils.smoothstep(facing, horizon, horizon + 0.12);
      const lit = THREE.MathUtils.smoothstep(pl.dir.dot(sunDir), -0.2, 0.2);
      el.style.transform = `translate(${(x - w / 2 + 4).toFixed(1)}px, ${(y - 8).toFixed(1)}px)`;
      el.style.opacity = String((big ? 0.85 : 0.7) * edge * (0.65 + 0.35 * lit));
    }
    // Fade out names that no longer fit, then remove them
    for (const [i, el] of els.current) {
      if (shown.has(i)) continue;
      if (el.style.opacity !== "0") {
        el.style.opacity = "0";
        const ref = el;
        window.setTimeout(() => {
          if (ref.style.opacity === "0") {
            ref.remove();
            els.current.delete(i);
          }
        }, 500);
      }
    }
  });

  function hideAll() {
    for (const [i, el] of els.current) {
      if (el.style.opacity === "0") continue;
      el.style.opacity = "0";
      window.setTimeout(() => {
        if (el.style.opacity === "0") {
          el.remove();
          els.current.delete(i);
        }
      }, 500);
    }
  }

  return null;
}
