/* orbit-scene.js — decorative WebGL solar system behind login.html, plus the
   post-authentication cinematic (stones -> ring -> asteroid -> Sun).

   Loaded lazily by login.html with a dynamic import() after the sign-in form
   is already usable; if anything here fails, login.html keeps its CSS
   backdrop and falls back to a plain fade. This module never receives PIN
   digits: playSuccess() is given the stone DOM elements only so it can read
   their on-screen position and size.

   All textures are generated procedurally at runtime (no downloaded or
   licensed image assets). Planet sizes and orbit radii are compressed for
   legibility; orbital *periods* are the real values in Earth years, and
   angular speed is derived from them monotonically (Mercury fastest,
   Neptune slowest). */
import * as THREE from "./vendor/three/three.module.min.js";

const TAU = Math.PI * 2;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const span = (t, a, b) => clamp01((t - a) / (b - a));
const lerp = (a, b, t) => a + (b - a) * t;
// Yield to the event loop between heavy build steps so typing stays responsive.
// MessageChannel avoids the setTimeout clamping/throttling of nested timers.
const yieldChannel = new MessageChannel();
const yieldQueue = [];
yieldChannel.port1.onmessage = () => yieldQueue.shift()?.();
const yieldTask = () => new Promise((r) => { yieldQueue.push(r); yieldChannel.port2.postMessage(0); });

// Real sidereal periods (Earth years). Radii/orbits are artistic, not to scale.
export const PLANETS = [
  { name: "mercury", period: 0.241, orbit: 10.5, radius: 0.55, tilt: 0.03, spin: 0.3, phase: 3.5, color: 0xb7b3aa },
  { name: "venus", period: 0.615, orbit: 14, radius: 0.95, tilt: 3.09, spin: -0.12, phase: 2.1, color: 0xe6d2a4 },
  { name: "earth", period: 1.0, orbit: 18, radius: 1.0, tilt: 0.41, spin: 1.0, phase: 5.75, color: 0x3d7ec4 },
  { name: "mars", period: 1.881, orbit: 22, radius: 0.72, tilt: 0.44, spin: 0.95, phase: 0.25, color: 0xc2653a },
  { name: "jupiter", period: 11.86, orbit: 33, radius: 2.9, tilt: 0.05, spin: 2.2, phase: 2.45, color: 0xd7b48a },
  { name: "saturn", period: 29.46, orbit: 42, radius: 2.4, tilt: 0.47, spin: 2.0, phase: 1.15, color: 0xe6d7b0, ring: true },
  { name: "uranus", period: 84.01, orbit: 50, radius: 1.6, tilt: 1.71, spin: -1.4, phase: 0.45, color: 0xb7e0e4 },
  { name: "neptune", period: 164.8, orbit: 57, radius: 1.55, tilt: 0.49, spin: 1.5, phase: 0.8, color: 0x3a5ec8 },
];
const BELT = { inner: 25.2, outer: 29.6, period: 4.6 };
const EARTH_LAP_SECONDS = 48;
export const angularSpeed = (period) => (TAU / EARTH_LAP_SECONDS) / Math.sqrt(period);
const SUN_RADIUS = 6;

/* ---------- deterministic 3D value noise ---------- */
function makeNoise(seed) {
  let s = (seed >>> 0) || 1;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rnd() * 2 - 1;
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  function noise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const u = fade(x - xi), v = fade(y - yi), w = fade(z - zi);
    const A = p[X] + Y, B = p[X + 1] + Y;
    const AA = p[A] + Z, AB = p[A + 1] + Z, BA = p[B] + Z, BB = p[B + 1] + Z;
    const x1 = lerp(vals[p[AA]], vals[p[BA]], u), x2 = lerp(vals[p[AB]], vals[p[BB]], u);
    const x3 = lerp(vals[p[AA + 1]], vals[p[BA + 1]], u), x4 = lerp(vals[p[AB + 1]], vals[p[BB + 1]], u);
    return lerp(lerp(x1, x2, v), lerp(x3, x4, v), w);
  }
  function fbm(x, y, z, oct = 5) {
    let a = 0.5, f = 1, sum = 0, norm = 0;
    for (let i = 0; i < oct; i++) { sum += a * noise3(x * f, y * f, z * f); norm += a; a *= 0.5; f *= 2.03; }
    return sum / norm;
  }
  return { noise3, fbm, rnd };
}

function craterField(rnd, count, minR, maxR) {
  const list = [];
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, a = rnd() * TAU, s = Math.sqrt(1 - u * u);
    const r = minR + Math.pow(rnd(), 2.2) * (maxR - minR);
    list.push({ x: s * Math.cos(a), y: u, z: s * Math.sin(a), r, cosOuter: Math.cos(r * 1.45), depth: 0.4 + rnd() * 0.6 });
  }
  return list;
}
// Negative inside a crater bowl, positive on its raised rim.
function craterRelief(list, x, y, z) {
  let h = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const dot = x * c.x + y * c.y + z * c.z;
    if (dot < c.cosOuter) continue;
    const t = Math.acos(Math.min(1, dot)) / c.r;
    if (t < 1) h -= c.depth * (1 - t * t);
    else { const k = 1 - (t - 1) / 0.45; h += c.depth * 0.35 * k * k; }
  }
  return h;
}

/* ---------- procedural equirectangular painters ---------- */
// Painted in ~12ms slices so the sign-in form never sees a long main-thread task.
async function paintSphere(w, h, fn) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(w, h);
  const d = img.data, out = [0, 0, 0, 255];
  let sliceStart = performance.now();
  for (let y = 0; y < h; y++) {
    if (performance.now() - sliceStart > 12) { await yieldTask(); sliceStart = performance.now(); }
    const lat = (0.5 - (y + 0.5) / h) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < w; x++) {
      const lon = ((x + 0.5) / w) * TAU;
      out[3] = 255;
      fn(cl * Math.cos(lon), sl, cl * Math.sin(lon), lat, lon, out);
      const i = (y * w + x) * 4;
      d[i] = out[0]; d[i + 1] = out[1]; d[i + 2] = out[2]; d[i + 3] = out[3];
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
const mixc = (a, b, t, out) => {
  t = clamp01(t);
  out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
};
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function planetPainters(N) {
  const merc = craterField(N.rnd, 140, 0.03, 0.22);
  const marsCr = craterField(N.rnd, 40, 0.02, 0.09);
  return {
    mercury: (x, y, z, lat, lon, o) => {
      const n = N.fbm(x * 4, y * 4, z * 4, 5), cr = craterRelief(merc, x, y, z);
      const v = 128 + n * 70 + cr * 40;
      o[0] = v * 1.03; o[1] = v * 0.98; o[2] = v * 0.92;
    },
    venus: (x, y, z, lat, lon, o) => {
      const w = N.fbm(x * 2, y * 2, z * 2, 4);
      const n = N.fbm(x * 1.5 + w * 1.6, y * 5, z * 1.5 + w, 5);
      mixc([238, 218, 172], [194, 148, 90], 0.5 + n * 1.3, o);
    },
    earth: (x, y, z, lat, lon, o) => {
      const n = N.fbm(x * 1.6, y * 1.6, z * 1.6, 6) + 0.12 * N.fbm(x * 6, y * 6, z * 6, 3);
      const alat = Math.abs(lat);
      if (n > 0.06) {
        const dry = clamp01(1 - Math.abs(alat - 0.42) * 3.2) * clamp01(0.5 + N.fbm(x * 3 + 9, y * 3, z * 3, 3) * 2.2);
        mixc([56, 102, 50], [176, 150, 98], dry, o);
        const hgt = clamp01((n - 0.06) * 3.5);
        mixc(o, [96, 84, 70], hgt * 0.5, o);
      } else {
        mixc([36, 104, 162], [10, 36, 92], clamp01((0.06 - n) * 3.5), o);
      }
      const ice = clamp01((alat - 1.17 + N.fbm(x * 5, y * 5, z * 5, 3) * 0.3) * 7);
      if (ice > 0) mixc(o, [238, 244, 250], ice, o);
    },
    earthClouds: (x, y, z, lat, lon, o) => {
      const n = N.fbm(x * 3.2 + 20, y * 5.2, z * 3.2, 5);
      o[0] = o[1] = o[2] = 255;
      o[3] = clamp01((n - 0.03) * 3.4) * 230;
    },
    mars: (x, y, z, lat, lon, o) => {
      const n = N.fbm(x * 2.2, y * 2.2, z * 2.2, 6);
      const dark = clamp01((N.fbm(x * 1.2 + 5, y * 1.2, z * 1.2, 4) + 0.05) * 3);
      mixc([204, 110, 62], [112, 54, 34], dark * 0.75 + n * 0.6, o);
      const cr = craterRelief(marsCr, x, y, z);
      o[0] += cr * 22; o[1] += cr * 12; o[2] += cr * 8;
      const cap = clamp01((Math.abs(lat) - 1.3 + n * 0.2) * 9);
      if (cap > 0) mixc(o, [242, 236, 230], cap, o);
    },
    jupiter: (x, y, z, lat, lon, o) => {
      const warp = N.fbm(x * 2.5, y * 2.5, z * 2.5, 4);
      const t = y + warp * 0.07 + N.fbm(x * 8, y * 8, z * 8, 3) * 0.015;
      const b = 0.5 + 0.5 * Math.sin(t * 19 + Math.sin(t * 7) * 1.6);
      const b2 = 0.5 + 0.5 * Math.sin(t * 41 + 1.3);
      mixc([238, 226, 204], [174, 124, 82], b * 0.85, o);
      mixc(o, [198, 122, 76], b2 * 0.25 * (1 - Math.abs(y)), o);
      mixc(o, [120, 110, 100], clamp01((Math.abs(y) - 0.75) * 3) * 0.6, o);
      const dLat = (lat + 0.39) / 0.085, dLon = wrapAngle(lon - 3.6) / 0.21;
      const e = dLat * dLat + dLon * dLon;
      if (e < 1.6) mixc(o, [198, 96, 62], smooth(1 - e / 1.6) * 0.85, o);
    },
    saturn: (x, y, z, lat, lon, o) => {
      const t = y + N.fbm(x * 3, y * 3, z * 3, 3) * 0.03;
      const b = 0.5 + 0.5 * Math.sin(t * 16 + Math.sin(t * 5));
      mixc([236, 216, 170], [194, 160, 108], b * 0.6, o);
      mixc(o, [170, 160, 130], clamp01((Math.abs(y) - 0.8) * 4) * 0.5, o);
    },
    uranus: (x, y, z, lat, lon, o) => {
      const t = 0.5 + 0.5 * Math.sin(y * 9 + N.fbm(x * 2, y * 2, z * 2, 3) * 0.6);
      mixc([182, 230, 234], [146, 204, 220], t * 0.5, o);
    },
    neptune: (x, y, z, lat, lon, o) => {
      const warp = N.fbm(x * 2, y * 2, z * 2, 4);
      const b = 0.5 + 0.5 * Math.sin(y * 11 + warp * 2);
      mixc([66, 108, 212], [34, 62, 168], b * 0.7, o);
      const streak = clamp01((N.fbm(x * 6, y * 16, z * 6, 4) - 0.28) * 5);
      mixc(o, [224, 234, 255], streak * 0.55, o);
      const dLat = (lat + 0.35) / 0.08, dLon = wrapAngle(lon - 1.2) / 0.16;
      const e = dLat * dLat + dLon * dLon;
      if (e < 1) mixc(o, [22, 34, 96], smooth(1 - e) * 0.8, o);
    },
    sun: (x, y, z, lat, lon, o) => {
      const g = N.fbm(x * 9, y * 9, z * 9, 4), big = N.fbm(x * 2.5, y * 2.5, z * 2.5, 3);
      mixc([255, 150, 40], [255, 242, 190], 0.72 + g * 0.7 + big * 0.35, o);
    },
    sky: (x, y, z, lat, lon, o) => {
      const n = N.fbm(x * 2.2, y * 2.2, z * 2.2, 5), m = N.fbm(x * 4 + 11, y * 4, z * 4, 4);
      const k = x * 0.35 + y * 0.8 - z * 0.48;
      const band = Math.exp(-(k * k) / 0.05);
      const dust = clamp01(n * 1.6 + 0.3) * (0.3 + band * 0.9);
      o[0] = 5 + dust * 62 * clamp01(0.5 + m) + band * 16;
      o[1] = 5 + dust * 26 + band * 14;
      o[2] = 12 + dust * 70 + band * 24;
    },
  };
}

function canvasTex(canvas, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function radialTex(stops, size = 256) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d"), grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => grd.addColorStop(o, col));
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  return canvasTex(c);
}
function ringTex(N) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 4;
  const g = c.getContext("2d"), img = g.createImageData(512, 4);
  for (let x = 0; x < 512; x++) {
    const t = x / 511;
    let a = 0.55 + 0.25 * Math.sin(t * 90) + 0.25 * N.noise3(t * 40, 0.5, 0.5);
    if (t < 0.18) a *= 0.3;
    if (t > 0.56 && t < 0.62) a *= 0.06;
    a *= smooth(t / 0.04) * smooth((1 - t) / 0.05);
    const col = mixc([226, 204, 164], [170, 150, 122], 0.5 + 0.5 * Math.sin(t * 23), [0, 0, 0]);
    for (let y = 0; y < 4; y++) {
      const i = (y * 512 + x) * 4;
      img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = clamp01(a) * 235;
    }
  }
  g.putImageData(img, 0, 0);
  return canvasTex(c);
}

/* ---------- geometry builders ---------- */
function averageSeamNormals(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, groups = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
    const g = groups.get(key);
    if (g) g.push(i); else groups.set(key, [i]);
  }
  const n = new THREE.Vector3();
  groups.forEach((idx) => {
    if (idx.length < 2) return;
    n.set(0, 0, 0);
    idx.forEach((i) => { n.x += nor.getX(i); n.y += nor.getY(i); n.z += nor.getZ(i); });
    n.normalize();
    idx.forEach((i) => nor.setXYZ(i, n.x, n.y, n.z));
  });
  nor.needsUpdate = true;
}

async function buildAsteroidGeometry(N, low) {
  const geo = new THREE.SphereGeometry(1, low ? 96 : 192, low ? 72 : 144);
  const pos = geo.attributes.position, colors = new Float32Array(pos.count * 3);
  const craters = craterField(N.rnd, low ? 34 : 52, 0.07, 0.42);
  const v = new THREE.Vector3();
  let sliceStart = performance.now();
  for (let i = 0; i < pos.count; i++) {
    if ((i & 255) === 0 && performance.now() - sliceStart > 12) { await yieldTask(); sliceStart = performance.now(); }
    v.fromBufferAttribute(pos, i).normalize();
    const { x, y, z } = v;
    let h = 0.17 * N.fbm(x * 1.1 + 3, y * 1.1, z * 1.1, 4);
    h += 0.05 * N.fbm(x * 4.2, y * 4.2, z * 4.2, 5);
    h += 0.012 * N.fbm(x * 14, y * 14, z * 14, 3);
    const ridge = 1 - Math.abs(N.noise3(x * 2.6 + 7, y * 2.6, z * 2.6));
    const crack = Math.pow(ridge, 10);
    h += 0.03 * ridge * ridge - 0.035 * crack;
    const cr = craterRelief(craters, x, y, z);
    h += cr * 0.09;
    const r = 1 + h;
    pos.setXYZ(i, x * r * 1.32, y * r * 0.9, z * r * 1.04);
    const tone = 0.5 + N.fbm(x * 6 + 2, y * 6, z * 6, 4) * 0.9;
    let k = lerp(0.3, 0.5, clamp01(tone)) * (1 + Math.min(0, cr) * 0.35 + Math.max(0, cr) * 0.4) * (1 - crack * 0.5);
    k *= 0.92 + 0.16 * N.noise3(x * 40, y * 40, z * 40);
    colors[i * 3] = k * 1.08; colors[i * 3 + 1] = k * 0.98; colors[i * 3 + 2] = k * 0.86;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  averageSeamNormals(geo);
  return geo;
}

function buildCrystalGeometry(N, seed) {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.2 * N.noise3(v.x * 1.4 + seed * 7.1, v.y * 1.4, v.z * 1.4 + seed);
    pos.setXYZ(i, v.x * k, v.y * k * 1.08, v.z * k * 0.8);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildFragmentGeometry(N, seed) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  const sx = 0.7 + (seed % 3) * 0.22, sy = 0.55 + ((seed * 2) % 4) * 0.12, sz = 0.75 + (seed % 5) * 0.1;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.42 * N.noise3(v.x * 1.8 + seed * 3.1, v.y * 1.8, v.z * 1.8 + seed);
    pos.setXYZ(i, v.x * k * sx, v.y * k * sy, v.z * k * sz);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildRockGeometry(N) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + 0.38 * N.noise3(v.x * 1.7 + 4, v.y * 1.7, v.z * 1.7));
    pos.setXYZ(i, v.x, v.y * 0.8, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

/* ---------- scene ---------- */
export async function createOrbitScene({ canvas, getLayout, lowPower = false, reducedMotion = false }) {
  const t0 = performance.now();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: !lowPower, alpha: false,
      powerPreference: lowPower ? "low-power" : "high-performance",
      failIfMajorPerformanceCaveat: true,
    });
  } catch (e) {
    throw new Error("webgl-unavailable");
  }
  const metrics = {
    tier: lowPower ? "low" : "high", buildMs: 0, firstFrameMs: 0, avgFrameMs: 0,
    degraded: false, frames: 0, planetsOnFirstFrame: 0, orbitsOnFirstFrame: 0,
    beltOnFirstFrame: 0, textured: false, plays: 0, cinematicError: null,
  };
  const maxDpr = lowPower ? 1.25 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  let alive = true, disposed = false, raf = 0, reduce = reducedMotion;
  const N = makeNoise(20261026);
  const paint = planetPainters(N);
  const texW = lowPower ? 256 : 512, texH = texW / 2;
  const seg = lowPower ? 32 : 64;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020309);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 3000);
  scene.add(camera);

  scene.add(new THREE.AmbientLight(0x56607e, 0.32));
  const sunLight = new THREE.PointLight(0xfff0d8, 3.0, 0, 0);
  scene.add(sunLight);
  // Cinematic lights exist from the start (warm light at zero intensity) so
  // ramping them later doesn't force shader recompilation mid-animation.
  const FILL_IDLE = 0.3;
  const fillLight = new THREE.DirectionalLight(0xfff4e6, FILL_IDLE);
  fillLight.position.set(-6, 5, 4);
  const fillTarget = new THREE.Object3D();
  fillTarget.position.set(0, 0, -10);
  camera.add(fillLight, fillTarget);
  fillLight.target = fillTarget;
  const warmLight = new THREE.PointLight(0xffb86a, 0, 40, 2);
  scene.add(warmLight);

  const glowTex = radialTex([[0, "rgba(255,248,226,1)"], [0.18, "rgba(255,206,120,.75)"], [0.45, "rgba(255,140,40,.18)"], [1, "rgba(255,120,30,0)"]]);
  const softTex = radialTex([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,.5)"], [1, "rgba(255,255,255,0)"]], 64);
  const additive = (opts) => ({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, ...opts });

  // Sky + stars. The sky starts as a flat deep colour so the first frame is not
  // waiting on a texture; the painted milky way replaces that colour later.
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x03040c, side: THREE.BackSide, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), skyMat);
  scene.add(sky);
  const dpr = renderer.getPixelRatio();
  [[lowPower ? 700 : 1800, 1.2], [lowPower ? 220 : 600, 1.9], [lowPower ? 50 : 140, 2.8]].forEach(([count, size]) => {
    const p = new Float32Array(count * 3), col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = N.rnd() * 2 - 1, a = N.rnd() * TAU, s = Math.sqrt(1 - u * u), r = 700 + N.rnd() * 500;
      p.set([s * Math.cos(a) * r, u * r, s * Math.sin(a) * r], i * 3);
      const tint = N.rnd();
      col.set(tint < 0.2 ? [0.75, 0.82, 1] : tint > 0.88 ? [1, 0.86, 0.7] : [1, 1, 1], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: size * dpr, sizeAttenuation: false, map: softTex, vertexColors: true, transparent: true, depthWrite: false })));
  });

  // Sun — solid colour on the first frame; the painted surface arrives with the other textures.
  const sunMat = new THREE.MeshBasicMaterial({ color: 0xffb14a, toneMapped: false });
  const sun = new THREE.Mesh(new THREE.SphereGeometry(SUN_RADIUS, seg, seg / 2), sunMat);
  scene.add(sun);
  const corona = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTex, color: 0xffd9a0, opacity: 0.95 })));
  corona.scale.setScalar(SUN_RADIUS * 4.4);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTex, color: 0xff9a40, opacity: 0.38 })));
  halo.scale.setScalar(SUN_RADIUS * 11);
  scene.add(corona, halo);

  // Planets + orbit lines
  const orbitMat = new THREE.LineBasicMaterial({ color: 0xc8d0ff, transparent: true, opacity: 0.11, depthWrite: false });
  const bodies = [];
  for (const def of PLANETS) {
    const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: def.name === "earth" ? 0.75 : 0.92, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(def.radius, seg, seg / 2), mat);
    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.z = def.tilt;
    tiltGroup.add(mesh);
    const holder = new THREE.Group();
    holder.add(tiltGroup);
    scene.add(holder);
    let clouds = null;
    if (def.name === "earth") {
      clouds = new THREE.Mesh(
        new THREE.SphereGeometry(def.radius * 1.025, seg, seg / 2),
        new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, roughness: 1 })
      );
      tiltGroup.add(clouds);
      const atmo = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: softTex, color: 0x5aa0ff, opacity: 0.35 })));
      atmo.scale.setScalar(def.radius * 3.1);
      holder.add(atmo);
    }
    if (def.ring) {
      const inner = def.radius * 1.25, outer = def.radius * 2.35;
      const rg = new THREE.RingGeometry(inner, outer, lowPower ? 64 : 128, 1);
      const rp = rg.attributes.position, uv = rg.attributes.uv, v = new THREE.Vector3();
      for (let i = 0; i < rp.count; i++) { v.fromBufferAttribute(rp, i); uv.setXY(i, (v.length() - inner) / (outer - inner), 0.5); }
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: ringTex(N), side: THREE.DoubleSide, transparent: true, depthWrite: false, color: 0xdedede }));
      ring.rotation.x = -Math.PI / 2;
      tiltGroup.add(ring);
    }
    if (def.name === "uranus") {
      const rg = new THREE.RingGeometry(def.radius * 1.6, def.radius * 1.68, 64, 1);
      const ring = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0x9fb8c4, side: THREE.DoubleSide, transparent: true, opacity: 0.35, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      tiltGroup.add(ring);
    }
    const pts = [];
    for (let i = 0; i <= 160; i++) { const a = (i / 160) * TAU; pts.push(new THREE.Vector3(Math.cos(a) * def.orbit, 0, -Math.sin(a) * def.orbit)); }
    scene.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), orbitMat));
    bodies.push({ def, holder, mesh, clouds, angle: def.phase, omega: angularSpeed(def.period) });
  }

  // Asteroid belt (Mars–Jupiter)
  const beltCount = lowPower ? 260 : 1100;
  const belt = new THREE.InstancedMesh(buildRockGeometry(N), new THREE.MeshStandardMaterial({ color: 0xa89886, roughness: 1, flatShading: true }), beltCount);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < beltCount; i++) {
      const g = (N.rnd() + N.rnd() + N.rnd()) / 3;
      const r = lerp(BELT.inner, BELT.outer, g), a = N.rnd() * TAU;
      p.set(Math.cos(a) * r, (N.rnd() - 0.5) * 1.1, -Math.sin(a) * r);
      e.set(N.rnd() * TAU, N.rnd() * TAU, N.rnd() * TAU);
      s.setScalar(0.04 + Math.pow(N.rnd(), 4) * 0.2);
      belt.setMatrixAt(i, m.compose(p, q.setFromEuler(e), s));
    }
    belt.instanceMatrix.needsUpdate = true;
  }
  scene.add(belt);
  const beltOmega = angularSpeed(BELT.period);

  // Cinematic actors, prebuilt and hidden. The detailed asteroid replaces the
  // fast fragment after the first frame, so it never delays the solar system.
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xf6f3ff, emissive: 0xffb45c, emissiveIntensity: 0.55, roughness: 0.14, metalness: 0.05,
    clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.84, flatShading: true, depthWrite: false,
  });
  const stones3d = Array.from({ length: 6 }, (_, i) => {
    const mesh = new THREE.Mesh(buildCrystalGeometry(N, i + 1), crystalMat.clone());
    const rock = new THREE.Mesh(buildFragmentGeometry(N, i + 1), new THREE.MeshStandardMaterial({
      color: new THREE.Color().setHSL(0.07, 0.12, 0.32 + (i % 3) * 0.06), roughness: 0.96, metalness: 0,
      flatShading: true, transparent: true, opacity: 0, depthWrite: false,
    }));
    const group = new THREE.Group();
    group.add(mesh, rock);
    const core = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTex, color: 0xffc678, opacity: 0, depthTest: false })));
    core.renderOrder = 3;
    group.visible = core.visible = false;
    scene.add(group, core);
    return {
      group, mesh, rock, core, from: new THREE.Vector3(), ctrl: new THREE.Vector3(),
      spin: new THREE.Vector3(N.rnd() - 0.5, 0.6 + N.rnd(), N.rnd() - 0.5).normalize(), base: 1,
    };
  });
  const flash = new THREE.Sprite(new THREE.SpriteMaterial(additive({ map: glowTex, color: 0xffe2b0, opacity: 0 })));
  flash.visible = false;
  scene.add(flash);
  const asteroid = new THREE.Mesh(
    buildFragmentGeometry(N, 11),
    new THREE.MeshStandardMaterial({ color: 0x8a7d70, roughness: 0.96, metalness: 0, flatShading: true, emissive: 0xff7a24, emissiveIntensity: 0 })
  );
  asteroid.visible = false;
  scene.add(asteroid);
  const trailN = lowPower ? 40 : 90;
  const trailPos = new Float32Array(trailN * 3), trailCol = new Float32Array(trailN * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute("color", new THREE.BufferAttribute(trailCol, 3));
  const trail = new THREE.Points(trailGeo, new THREE.PointsMaterial(additive({ map: glowTex, size: 0.9, vertexColors: true })));
  trail.frustumCulled = false;
  trail.visible = false;
  scene.add(trail);

  /* ---------- layout / camera ---------- */
  const size = { w: 1, h: 1 };
  const cam = { dist: 100, elev: 0.42, fov: 36, offX: 0, offY: 0, px: 0, py: 0, tx: 0, ty: 0 };
  const look = new THREE.Vector3();
  function layout() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    size.w = w; size.h = h;
    renderer.setSize(w, h, false);
    const L = getLayout();
    const portrait = w / h < 0.9;
    cam.fov = portrait ? 52 : 36;
    cam.dist = portrait ? 128 : 100;
    cam.offX = w / 2 - L.sunX;
    cam.offY = h / 2 - L.sunY;
    camera.aspect = w / h;
    camera.fov = cam.fov;
    if (!seq) placeIdleCamera();
    if (reduce || !running) renderOnce();
  }
  function placeIdleCamera() {
    camera.position.set(cam.px, Math.sin(cam.elev) * cam.dist + cam.py, Math.cos(cam.elev) * cam.dist);
    look.set(0, 0, 0);
    camera.lookAt(look);
    camera.setViewOffset(size.w, size.h, cam.offX, cam.offY, size.w, size.h);
    camera.updateProjectionMatrix();
  }

  /* ---------- world update ---------- */
  function advanceWorld(dt) {
    for (const b of bodies) {
      b.angle += b.omega * dt;
      b.holder.position.set(Math.cos(b.angle) * b.def.orbit, 0, -Math.sin(b.angle) * b.def.orbit);
      b.mesh.rotation.y += b.def.spin * 0.25 * dt;
      if (b.clouds) b.clouds.rotation.y += 0.32 * dt;
    }
    belt.rotation.y += beltOmega * dt;
    sun.rotation.y += 0.02 * dt;
  }
  advanceWorld(0);

  /* ---------- success cinematic ---------- */
  let seq = null;
  const _v = new THREE.Vector3(), _dir = new THREE.Vector3(), _fwd = new THREE.Vector3();
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  function screenToWorld(x, y, depth, out) {
    _v.set((x / size.w) * 2 - 1, -(y / size.h) * 2 + 1, 0.5).unproject(camera);
    _dir.copy(_v).sub(camera.position).normalize();
    camera.getWorldDirection(_fwd);
    return out.copy(camera.position).addScaledVector(_dir, depth / _dir.dot(_fwd));
  }
  const worldPerPx = (depth) => (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / size.h;
  function projectToScreen(p) {
    _v.copy(p).project(camera);
    return { x: (_v.x * 0.5 + 0.5) * size.w, y: (-_v.y * 0.5 + 0.5) * size.h };
  }

  const FORM = [
    { phase: 0.15, speed: 0.72, rx: 2.6, ry: 1.35, rz: 1.15, tilt: 0.7, bend: 1.3 },
    { phase: 1.25, speed: 1.05, rx: 2.15, ry: 1.9, rz: -0.95, tilt: -0.45, bend: 0.35 },
    { phase: 2.4, speed: 0.86, rx: 1.65, ry: 2.25, rz: 0.75, tilt: 1.05, bend: -0.9 },
    { phase: 3.45, speed: 1.24, rx: 2.5, ry: 1.1, rz: -1.3, tilt: 0.2, bend: 1.6 },
    { phase: 4.55, speed: 0.94, rx: 1.9, ry: 1.75, rz: 1.45, tilt: -0.95, bend: -1.4 },
    { phase: 5.6, speed: 1.16, rx: 2.35, ry: 1.45, rz: -0.5, tilt: 0.55, bend: 0.65 },
  ];
  // Whole arrival is about 3.3s: glow, curved flight, 3D collapse, one rock, then the Sun.
  const T = { detach: 0.12, arrive: 0.85, rock: 1.35, mergeStart: 1.45, mergeEnd: 1.95, flight: 1.9, flightEnd: 2.95, done: 3.25 };
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _target = new THREE.Vector3(), _sunPos = new THREE.Vector3();
  function quad(a, b, c, t, out) {
    const u = 1 - t;
    return out.copy(a).multiplyScalar(u * u).addScaledVector(b, 2 * u * t).addScaledVector(c, t * t);
  }
  function formationPoint(i, spin, tight, out) {
    const f = FORM[i];
    const k = lerp(1, 0.18, tight);
    const a = f.phase + spin * f.speed;
    const x = Math.cos(a) * f.rx * k * seq.scale;
    const y = Math.sin(a) * f.ry * k * seq.scale;
    const z = Math.sin(a * 1.6 + f.phase) * f.rz * seq.scale * lerp(1, 0.3, tight);
    const cy = y * Math.cos(f.tilt) - z * Math.sin(f.tilt);
    const cz = y * Math.sin(f.tilt) + z * Math.cos(f.tilt);
    return out.copy(seq.center).addScaledVector(seq.axisR, x).addScaledVector(seq.axisU, cy).addScaledVector(seq.axisF, cz);
  }

  function startSequence(opts) {
    const L = getLayout();
    camera.updateMatrixWorld();
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    seq.axisR = right.clone();
    seq.axisU = up.clone();
    seq.axisF = new THREE.Vector3();
    camera.getWorldDirection(seq.axisF);
    const rects = opts.stones.map((el) => el.getBoundingClientRect());
    const midX = rects.reduce((s, r) => s + r.left + r.width / 2, 0) / Math.max(1, rects.length);
    const focusX = L.mobile ? size.w / 2 : lerp(midX, L.sunX, 0.62);
    const focusY = L.mobile ? size.h * 0.36 : size.h * 0.34;
    const depth = L.mobile ? 16 : 22;
    seq.center = screenToWorld(focusX, focusY, depth, new THREE.Vector3());
    seq.scale = L.mobile ? 0.62 : 1;
    seq.astScale = (L.mobile ? 1.35 : 2.05) * seq.scale;
    seq.entry = seq.center.clone().normalize().multiplyScalar(SUN_RADIUS * 0.92);
    seq.camStart = camera.position.clone();
    seq.lookStart = look.clone();
    seq.fovStart = camera.fov;
    seq.offStart = { x: cam.offX, y: cam.offY };
    stones3d.forEach((s, i) => {
      const r = rects[i] || rects[0];
      const d0 = 10;
      screenToWorld(r.left + r.width / 2, r.top + r.height / 2, d0, s.from);
      s.base = (r.width / 2) * worldPerPx(d0) * 0.9;
      formationPoint(i, 0, 0, _a);
      s.ctrl.copy(s.from).lerp(_a, 0.4);
      s.ctrl.addScaledVector(up, (1.5 + Math.abs(FORM[i].bend)) * seq.scale);
      s.ctrl.addScaledVector(seq.axisF, FORM[i].bend * 2.6 * seq.scale);
      s.ctrl.addScaledVector(right, FORM[i].bend * seq.scale);
      s.group.position.copy(s.from);
      s.group.scale.setScalar(s.base);
      s.group.quaternion.copy(camera.quaternion);
      s.mesh.material.emissiveIntensity = 0.85;
      s.mesh.material.opacity = 0.9;
      s.rock.material.opacity = 0;
      s.core.material.opacity = 0.9;
      s.core.position.copy(s.from);
      s.core.scale.setScalar(s.base * 1.8);
      s.group.visible = s.core.visible = true;
    });
    warmLight.position.copy(seq.center);
    asteroid.scale.setScalar(0.001);
    asteroid.position.copy(seq.center);
    asteroid.visible = false;
    for (let i = 0; i < trailN; i++) trailPos.set([seq.center.x, seq.center.y, seq.center.z], i * 3);
    trailCol.fill(0);
  }

  function updateSequence(dt) {
    const t = (seq.t += dt);
    if (!seq.spawned) {
      if (t < T.detach) return;
      seq.spawned = true;
      startSequence(seq.opts);
      seq.detachPending = true;
    }
    const tight = smooth(span(t, T.arrive * 0.65, T.mergeStart));
    const spin = t * (0.85 + tight * 3.4);
    const merge = smooth(span(t, T.mergeStart, T.mergeEnd));
    const rockMix = smooth(span(t, T.arrive - 0.08, T.rock));
    stones3d.forEach((s, i) => {
      if (t >= T.mergeEnd) { s.group.visible = s.core.visible = false; return; }
      const g = easeInOut(span(t, T.detach + i * 0.028, T.arrive - (5 - i) * 0.018));
      formationPoint(i, spin, tight, _a);
      quad(s.from, s.ctrl, _a, g, _c);
      s.group.position.copy(_c);
      s.group.rotateOnAxis(s.spin, dt * (0.7 + tight * 2.8 + rockMix));
      const sc = Math.max(0.001, lerp(s.base, 0.5 * seq.scale, g) * (1 - merge));
      s.group.scale.setScalar(sc);
      s.mesh.material.opacity = 0.9 * (1 - rockMix) * (1 - merge);
      s.mesh.material.roughness = lerp(0.12, 0.95, rockMix);
      s.mesh.material.emissiveIntensity = lerp(0.9, 0.04, rockMix);
      s.rock.material.opacity = rockMix * (1 - merge);
      s.core.position.copy(s.group.position);
      s.core.scale.setScalar(sc * (1.7 + rockMix));
      s.core.material.opacity = 0.8 * (1 - merge);
    });
    warmLight.intensity = 18 * span(t, T.detach, 0.45) * (1 - span(t, T.flight, T.flight + 0.5));
    const fl = span(t, T.mergeStart, T.mergeEnd + 0.12);
    flash.visible = fl > 0 && fl < 1;
    flash.position.copy(seq.center);
    flash.material.opacity = Math.sin(Math.PI * Math.min(1, fl)) * 0.45;
    flash.scale.setScalar(seq.astScale * (0.8 + fl * 1.4));

    if (t >= T.mergeStart) {
      asteroid.visible = true;
      const formed = smooth(span(t, T.mergeStart, T.mergeEnd));
      const flight = span(t, T.flight, T.flightEnd);
      const u = Math.pow(flight, 1.7);
      _b.copy(seq.center).lerp(seq.entry, 0.55).addScaledVector(seq.axisU, 1.1 * seq.scale);
      quad(seq.center, _b, seq.entry, u, _c);
      asteroid.position.copy(flight > 0 ? _c : seq.center);
      asteroid.scale.setScalar(Math.max(0.001, seq.astScale * lerp(0.26, 1, formed)));
      asteroid.rotateOnAxis(_a.set(0.22, 1, 0.12).normalize(), dt * (1.05 + flight * 0.6));
      const gap = asteroid.position.length();
      asteroid.material.emissiveIntensity = 1.3 * smooth(1 - (gap - SUN_RADIUS) / 26) * span(t, T.flight, T.flight + 0.35);
      if (flight > 0.05) {
        trail.visible = true;
        trailPos.copyWithin(3, 0, (trailN - 1) * 3);
        trailPos[0] = asteroid.position.x;
        trailPos[1] = asteroid.position.y;
        trailPos[2] = asteroid.position.z;
        const heat = flight * 0.55;
        for (let i = 0; i < trailN; i++) {
          const k = (1 - i / trailN) * heat;
          trailCol[i * 3] = k; trailCol[i * 3 + 1] = k * 0.55; trailCol[i * 3 + 2] = k * 0.22;
        }
        trailGeo.attributes.position.needsUpdate = true;
        trailGeo.attributes.color.needsUpdate = true;
        trail.material.size = seq.astScale * 0.28;
      }
    }

    const follow = smooth(span(t, T.flight - 0.04, T.flight + 0.5));
    const focus = smooth(span(t, T.detach, T.arrive));
    if (follow > 0) {
      const away = _a.copy(asteroid.position).sub(seq.entry);
      const len = away.length() || 1;
      away.multiplyScalar(1 / len);
      const back = lerp(seq.astScale * 8.2, seq.astScale * 6.2, span(t, T.flight, T.flightEnd));
      _target.copy(asteroid.position)
        .addScaledVector(away, back)
        .addScaledVector(seq.axisU, seq.astScale * 1.7)
        .addScaledVector(seq.axisR, seq.astScale * (2.4 + Math.sin(t * 0.55) * 0.2));
      _b.copy(asteroid.position).lerp(seq.entry, 0.22);
    } else {
      _target.copy(seq.camStart).addScaledVector(seq.axisR, Math.sin(t * 0.8) * 1.4).addScaledVector(seq.axisU, 0.5);
      _b.copy(seq.center);
    }
    const weight = Math.max(focus * 0.28, follow);
    camera.position.copy(seq.camStart).lerp(_target, weight);
    look.copy(seq.lookStart).lerp(_b, weight);
    camera.lookAt(look);
    camera.fov = lerp(seq.fovStart, seq.fovStart + 5, follow * 0.45);
    camera.setViewOffset(size.w, size.h, seq.offStart.x * (1 - follow), seq.offStart.y * (1 - follow), size.w, size.h);
    camera.updateProjectionMatrix();

    const boost = smooth(span(t, T.flight + 0.35, T.done));
    corona.scale.setScalar(SUN_RADIUS * 4.4 * (1 + boost * 1.35));
    halo.material.opacity = 0.38 + boost * 0.4;
    sunLight.intensity = 3 + boost * 3.5;
    if (t > T.flight) {
      const gap = asteroid.position.distanceTo(seq.entry);
      const amount = smooth(1 - (gap - seq.astScale * 0.4) / (seq.astScale * 5.5));
      if (amount > 0.02) {
        const p = projectToScreen(asteroid.position);
        seq.opts.onBloom?.({ x: p.x, y: p.y, amount });
      }
    }
    if (!seq.finished && t >= T.done) {
      seq.finished = true;
      const p = projectToScreen(asteroid.position);
      seq.opts.onBloom?.({ x: p.x, y: p.y, amount: 1 });
      seq.resolve();
    }
  }

  /* ---------- loop ---------- */
  let running = false, last = 0, frameAcc = 0, frameCount = 0;
  const pointer = { x: 0, y: 0 };
  function onPointer(e) {
    pointer.x = (e.clientX / size.w - 0.5) * 2;
    pointer.y = (e.clientY / size.h - 0.5) * 2;
  }
  function renderOnce() {
    if (!alive) return;
    renderer.render(scene, camera);
  }
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    advanceWorld(dt);
    if (seq) {
      try { updateSequence(dt); }
      catch (err) {
        metrics.cinematicError = String((err && err.message) || err);
        if (!seq.finished) { seq.finished = true; seq.reject(err); }
      }
    } else {
      cam.px = lerp(cam.px, pointer.x * 2.2, 0.03);
      cam.py = lerp(cam.py, -pointer.y * 1.4, 0.03);
      corona.scale.setScalar(SUN_RADIUS * 4.4 * (1 + Math.sin(now / 900) * 0.025));
      placeIdleCamera();
    }
    renderer.render(scene, camera);
    if (seq && seq.detachPending) { seq.detachPending = false; seq.opts.onDetach?.(); }
    // Adaptive quality: sample the first ~2s after start and degrade once if slow.
    if (frameCount < 120 && dt > 0) {
      frameAcc += dt; frameCount++;
      if (frameCount === 120) {
        metrics.avgFrameMs = Math.round((frameAcc / 120) * 1000 * 10) / 10;
        if (metrics.avgFrameMs > 30 && !metrics.degraded) {
          metrics.degraded = true;
          renderer.setPixelRatio(1);
          belt.count = Math.floor(beltCount * 0.35);
          layout();
        }
      }
    }
    metrics.frames++;
  }
  function start() {
    if (running || !alive || reduce || document.hidden) return;
    running = true; last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() { running = false; cancelAnimationFrame(raf); }
  function onVisibility() { if (document.hidden) stop(); else if (!reduce || seq) start(); }
  let resizeRaf = 0;
  function onResize() { cancelAnimationFrame(resizeRaf); resizeRaf = requestAnimationFrame(layout); }
  function onContextLost(e) {
    e.preventDefault();
    alive = false; stop();
    if (seq && !seq.finished) { seq.finished = true; seq.reject(new Error("context-lost")); }
    canvas.dispatchEvent(new CustomEvent("orbit:lost"));
  }

  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onPointer, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onContextLost);

  layout();
  renderOnce();
  metrics.firstFrameMs = Math.round(performance.now() - t0);
  metrics.planetsOnFirstFrame = bodies.length;
  metrics.orbitsOnFirstFrame = bodies.length;
  metrics.beltOnFirstFrame = belt.count;
  metrics.buildMs = metrics.firstFrameMs;
  start();
  void upgradeSurfaces();

  async function upgradeSurfaces() {
    const hidden = [...stones3d.flatMap((s) => [s.group, s.core]), flash, asteroid, trail];
    const parked = hidden.map((o) => ({ o, y: o.position.y, v: o.visible }));
    try {
      // Park the actors far below the frame so their shaders compile without
      // flashing crystals or the asteroid over the solar system.
      if (!seq) parked.forEach(({ o }) => { o.visible = true; o.position.y -= 4000; });
      await renderer.compileAsync(scene, camera);
      if (!seq) parked.forEach(({ o, y, v }) => { o.position.y = y; o.visible = v; });
      if (!alive) return;
      skyMat.map = canvasTex(await paintSphere(lowPower ? 256 : 512, lowPower ? 128 : 256, paint.sky));
      skyMat.color.set(0xffffff);
      skyMat.needsUpdate = true;
      if (!alive) return;
      sunMat.map = canvasTex(await paintSphere(texW, texH, paint.sun));
      sunMat.color.set(0xffffff);
      sunMat.needsUpdate = true;
      for (const b of bodies) {
        if (!alive) return;
        const big = b.def.radius >= 1;
        const map = canvasTex(await paintSphere(big ? texW : texW / 2, big ? texH : texH / 2, paint[b.def.name]));
        b.mesh.material.map = map;
        b.mesh.material.color.set(0xffffff);
        b.mesh.material.needsUpdate = true;
        if (b.def.name === "mercury" || b.def.name === "mars") { b.mesh.material.bumpMap = map; b.mesh.material.bumpScale = 1.2; }
        if (b.clouds) {
          b.clouds.material.map = canvasTex(await paintSphere(texW / 2, texH / 2, paint.earthClouds));
          b.clouds.material.opacity = 0.85;
          b.clouds.material.needsUpdate = true;
        }
      }
      const detailed = await buildAsteroidGeometry(N, lowPower);
      if (!alive || asteroid.visible) { detailed.dispose(); return; }
      const prev = asteroid.geometry;
      asteroid.geometry = detailed;
      prev.dispose();
      asteroid.material.vertexColors = true;
      asteroid.material.flatShading = false;
      asteroid.material.color.set(0xffffff);
      asteroid.material.needsUpdate = true;
      metrics.textured = true;
    } catch (err) {
      if (!seq) parked.forEach(({ o, y, v }) => { o.position.y = y; o.visible = v; });
      metrics.textureError = String((err && err.message) || err);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true; alive = false; stop();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onPointer);
    document.removeEventListener("visibilitychange", onVisibility);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    scene.traverse((o) => {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      mats.forEach((m) => { Object.values(m).forEach((v) => v?.isTexture && v.dispose()); m.dispose(); });
    });
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return {
    metrics,
    get alive() { return alive; },
    /* stones: the six DOM stone elements (position/size only).
       onDetach(): called right after the 3D stones first render, so the DOM
       stones can be hidden in the same frame. onBloom({x,y,amount}): growing
       light at the asteroid, 0 to 1, as it enters the Sun.
       Resolves when the cinematic has finished. */
    playSuccess(opts) {
      if (!alive) return Promise.reject(new Error("scene-unavailable"));
      if (seq) return seq.promise;
      metrics.plays += 1;
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      seq = { t: 0, opts, resolve, reject, promise, spawned: false, finished: false };
      reduce = false;
      start();
      return promise;
    },
    skip() {
      if (!seq || seq.finished) return;
      const p = projectToScreen(asteroid.position.lengthSq() > 1 ? asteroid.position : _sunPos.set(0, 0, 0));
      seq.opts.onBloom?.({ x: p.x, y: p.y, amount: 1 });
      seq.finished = true;
      seq.resolve();
    },
    setReducedMotion(v) {
      reduce = !!v;
      if (reduce && !seq) { stop(); cam.px = cam.py = 0; placeIdleCamera(); renderOnce(); } else start();
    },
    dispose,
  };
}
