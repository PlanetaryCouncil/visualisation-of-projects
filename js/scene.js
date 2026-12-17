// The 3D map. Multiverse mode draws a frame only when something changed
// (orbit, zoom, hover, edit). Wow mode keeps drawing: cubes turn, lights
// travel the lines, and the camera drifts after a still moment.
//
// Lines come from the source data:
//   part_of     -> single line (parent -> child)
//   connects_to -> double line (siblings)
//   standalone  -> drawn as a triangular pyramid instead of a cube
// Positions and sizes saved in data/layout.json win; any project missing
// there is placed by a small force simulation (lines, cluster, shared tags).
//
// T toggles rotation. It starts off.
// Editing (press E):
//   drag a project                move it (in the plane facing you)
//   scroll over a project         make it bigger / smaller (thicker border)
//   The editor tools:
//     parent  -> drag from the parent to the child (single line)
//     sibling -> drag from one project to the other (double line)
//     shape   -> click a project: cube <-> pyramid (standalone)
//   Click a line to select it, then Backspace / Delete removes it.
//   text    -> all relations as plain text, one block per project
// The box holds the whole arrangement as JSON to paste back into the data.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createPicker } from './hover.js?v=51';

const NEON = 0x39ff88;
const BORDER_PX = 1.3;                       // border width at size 1
const SIZE_MIN = 0.4, SIZE_MAX = 4;
const DRAFT_KEY = 'projects-multiverse:draft-v3';

const readDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || null; } catch { return null; } };
const round = (v) => Math.round(v * 10) / 10;

function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

function layout(model, saved) {
  const N = model.nodes;
  const core = N.find((n) => n.isCore) || N[0];
  const rest = N.filter((n) => n !== core);
  const radius = 36;
  const flat = new Map();
  if (core) flat.set(core, new THREE.Vector3());
  rest.forEach((n, i) => {
    const a = -Math.PI / 2 + (i / Math.max(rest.length, 1)) * Math.PI * 2;
    flat.set(n, new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  });
  for (const n of N) {
    const s = saved[n.name]?.pos;
    const ok = Array.isArray(s) && s.length === 3;
    n.fixed = true;
    n.p = ok ? new THREE.Vector3(...s) : flat.get(n);
    n.v = new THREE.Vector3();
  }
  if (N.some((n) => !n.fixed)) {
    const springs = [];
    for (const l of model.links) springs.push({ a: l.a, b: l.b, rest: l.kind === 'parent' ? 7 : 9, k: l.kind === 'parent' ? 0.07 : 0.05 });
    for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
      const shared = N[i].tags.filter((t) => N[j].tags.includes(t)).length;
      if (N[i].cluster && N[i].cluster === N[j].cluster) springs.push({ a: N[i], b: N[j], rest: 9, k: 0.03 });
      else if (shared) springs.push({ a: N[i], b: N[j], rest: 12, k: 0.006 * shared });
    }
    const d = new THREE.Vector3();
    for (let it = 0; it < 600; it++) {
      const cool = 1 - it / 600;
      for (let i = 0; i < N.length; i++) for (let j = i + 1; j < N.length; j++) {
        d.subVectors(N[i].p, N[j].p);
        const dist2 = Math.max(d.lengthSq(), 0.5);
        d.multiplyScalar(90 / dist2 / Math.sqrt(dist2));
        N[i].v.add(d); N[j].v.sub(d);
      }
      for (const s of springs) {
        d.subVectors(s.b.p, s.a.p);
        const len = d.length() || 0.01;
        d.multiplyScalar(((len - s.rest) * s.k) / len);
        s.a.v.add(d); s.b.v.sub(d);
      }
      for (const n of N) {
        if (n.fixed) { n.v.set(0, 0, 0); continue; }
        n.v.addScaledVector(n.p, -0.009);
        n.v.y -= n.p.y * 0.006;
        n.v.multiplyScalar(0.82);
        n.p.addScaledVector(n.v, 0.6 + cool);
      }
    }
  }
  for (const n of N) { n.start = n.p; delete n.p; delete n.v; }
}

// Where a line meets a surface: a small static burst (bright core, soft glow,
// a few short rays) so the line ends in a touch of energy, not a cut.
function splashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,.85)');
  grd.addColorStop(0.35, 'rgba(255,255,255,.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  g.translate(32, 32);
  for (let i = 0; i < 8; i++) {
    g.rotate(Math.PI / 4);
    const len = i % 2 ? 17 : 26;
    const ray = g.createLinearGradient(0, 0, len, 0);
    ray.addColorStop(0, 'rgba(255,255,255,.7)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.fillRect(0, -0.6, len, 1.2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.2, 'rgba(255,255,255,.5)');
  grd.addColorStop(0.55, 'rgba(255,255,255,.1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function startScene(model, { neighbours, shortName, statusLabel, layoutUrl, wow, cancelled, view, rotateOn }) {
  let saved = {};
  try {
    const r = await fetch(layoutUrl, { cache: 'no-cache' });
    if (r.ok) saved = await r.json();
  } catch { /* nothing saved: everything is auto-placed */ }
  if (cancelled?.()) return () => {};
  const ac = new AbortController();
  const signal = ac.signal;
  const trash = [];
  const on = (target, type, fn, opts) => target.addEventListener(type, fn, { signal, ...(opts || {}) });
  let raf = 0;
  let running = true;
  const byName = new Map(model.nodes.map((n) => [n.name, n]));
  const draft = readDraft();
  if (draft?.layout) saved = { ...saved, ...draft.layout };
  model.links = [];

  if (Array.isArray(draft?.standalone)) {
    const set = new Set(draft.standalone);
    for (const n of model.nodes) n.standalone = set.has(n.name);
  }

  document.getElementById('stage').hidden = false;
  const host = document.getElementById('gl');
  const labelsEl = document.getElementById('labels');
  layout(model, saved);

  const radii = model.nodes.map((n) => n.start.length()).sort((a, b) => a - b);
  const R = radii[Math.floor(radii.length * 0.85)] + 4;
  const centre = model.nodes.reduce((acc, n) => acc.add(n.start), new THREE.Vector3()).divideScalar(model.nodes.length);
  const HOME = { pos: centre.clone().add(new THREE.Vector3(0, R * 0.5, R * 1.75)), target: centre.clone() };
  if (view?.nodes) {
    for (const n of model.nodes) {
      const p = view.nodes[n.name];
      if (Array.isArray(p) && p.length === 3) n.start = new THREE.Vector3(p[0], p[1], p[2]);
    }
  }

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  host.append(renderer.domElement);
  let W = innerWidth, H = innerHeight;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020805);
  scene.fog = new THREE.FogExp2(0x020805, 0.005);
  const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 1500);
  camera.position.copy(HOME.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 6;
  controls.maxDistance = R * 5;
  controls.maxPolarAngle = Math.PI * 0.85;
  controls.autoRotateSpeed = 0.35;
  if (view?.pos && view?.target) {
    camera.position.fromArray(view.pos);
    controls.target.fromArray(view.target);
    const handed = camera.position.distanceTo(controls.target);
    controls.minDistance = Math.min(controls.minDistance, handed);
    controls.maxDistance = Math.max(controls.maxDistance, handed);
  }
  controls.update();

  // Fat-line materials need the canvas size in pixels.
  const fatMaterials = new Set();
  const fat = (opts) => {
    const m = new LineMaterial({ transparent: true, ...opts });
    m.resolution.set(W, H);
    fatMaterials.add(m);
    return m;
  };

  const glow = glowTexture();
  const splash = splashTexture();

  /* ---------- stars (static) ---------- */
  {
    const n = 1200, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 180 + Math.random() * 380, th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
      pos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph) * 0.7 + 30, r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x7dffb0, size: 0.9, transparent: true, opacity: 0.45, fog: false })));
  }

  /* ---------- nodes: one colour; size = attention; cube or pyramid ---------- */
  const pickables = [];
  const PYR_R = 0.85, PYR_H = 1.35;    // pyramid: base circumradius and height, × size
  const bodyGeometry = (n) => n.standalone
    ? new THREE.ConeGeometry(n.size * PYR_R, n.size * PYR_H, 3, 1)      // triangular pyramid
    : new THREE.BoxGeometry(n.size, n.size, n.size);
  // Is a world point inside a project's body (at its resting size, ignoring hover)?
  const local = new THREE.Vector3(), invQ = new THREE.Quaternion();
  const EDGE_DIRS = [Math.PI / 3, Math.PI, (5 * Math.PI) / 3].map((a) => [Math.sin(a), Math.cos(a)]);
  function inside(n, p) {
    local.subVectors(p, n.pos).applyQuaternion(invQ.copy(n.obj.quaternion).invert()).divideScalar(n.k);
    if (!n.standalone) {
      const h = n.size / 2;
      return Math.abs(local.x) <= h && Math.abs(local.y) <= h && Math.abs(local.z) <= h;
    }
    const ph = n.size * PYR_H;
    if (local.y < -ph / 2 || local.y > ph / 2) return false;
    const rho = n.size * PYR_R * (0.5 - local.y / ph);      // cross-section circumradius at this height
    return EDGE_DIRS.every(([dx, dz]) => local.x * dx + local.z * dz <= rho / 2);
  }
  function buildBody(n) {
    if (n.body) {
      n.obj.remove(n.body);
      pickables.splice(pickables.indexOf(n.face), 1);
      fatMaterials.delete(n.borderMat);
      n.body.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    const body = new THREE.Group();
    const geo = bodyGeometry(n);
    const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: NEON, transparent: true, opacity: 0.08, depthWrite: false }));
    face.userData.node = n;
    pickables.push(face);
    const borderMat = fat({ color: NEON, linewidth: BORDER_PX * n.k, opacity: 1 });
    const border = new LineSegments2(new LineSegmentsGeometry().fromEdgesGeometry(new THREE.EdgesGeometry(geo)), borderMat);
    body.add(face, border);
    n.obj.add(body);
    Object.assign(n, { body, face, borderMat });
    n.mats = [{ m: face.material, base: 0.08 }, { m: borderMat, base: 1 }, n.haloMat];
  }
  for (const n of model.nodes) {
    n.size = 2.6;
    n.k = 1;
    const g = new THREE.Group();
    g.position.copy(n.start);
    g.rotation.set(0.15, (n.rank * 0.7) % Math.PI, 0);
    n.spin = (seeded(n.name)() - 0.5) * 0.45;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: NEON, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.setScalar(n.size * 2);
    g.add(halo);
    n.obj = g;
    n.haloMat = { m: halo.material, base: 0.25 };
    buildBody(n);
    n.pos = g.position;              // one vector: moving the group moves the project
    scene.add(g);
  }
  const applySize = (n, focus) => {
    n.obj.scale.setScalar(n.k * (n === focus ? 1.12 : 1));
    n.borderMat.linewidth = BORDER_PX * n.k * (n === focus ? 1.3 : 1);
  };

  /* ---------- lines: single = parent -> child, double = siblings ---------- */
  const LINE_PX = 1.3;
  const LINE_BASE = 0.7;
  const SIB_PX = 1.0;                // each strand of a sibling line is a little thinner
const GAP_PX = 1.0;                // half the distance between the two strands' centres
  let pickedLine = null;             // the line clicked last (white, thicker)
  const incident = new Map(model.nodes.map((n) => [n, []]));
  // The curve from A's centre to B's centre, trimmed so it starts and ends
  // where it crosses each project's surface.
  const cp = new THREE.Vector3();
  const curvePts = (a, b) => {
    const A = a.pos, B = b.pos;
    const ctrl = A.clone().lerp(B, 0.5).add(new THREE.Vector3(0, A.distanceTo(B) * 0.2, 0));
    const c = new THREE.QuadraticBezierCurve3(A, ctrl, B);
    const edge = (n, lo, hi) => {          // lo is inside n, hi is outside
      if (!inside(n, c.getPoint(lo, cp)) || inside(n, c.getPoint(hi, cp))) return lo;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        if (inside(n, c.getPoint(mid, cp))) lo = mid; else hi = mid;
      }
      return hi;
    };
    const t0 = edge(a, 0, 0.5);
    const t1 = edge(b, 1, 0.5);
    if (t1 <= t0) return [c.getPoint(0.5), c.getPoint(0.5)];   // overlapping bodies
    return Array.from({ length: 25 }, (_, i) => c.getPoint(t0 + ((t1 - t0) * i) / 24));
  };
  const flat = (pts) => pts.flatMap((p) => [p.x, p.y, p.z]);
  // A sibling line is two strands, offset sideways as seen from the camera,
  // so it reads as a double line from any angle (recomputed when the view moves).
  const pxToWorld = (p) => camera.position.distanceTo(p) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2 / H;
  const tA = new THREE.Vector3(), vA = new THREE.Vector3(), nA = new THREE.Vector3();
  function redrawLink(l) {
    const pts = curvePts(l.a, l.b);
    l.pts = pts;
    l.splashes[0].position.copy(pts[0]);
    l.splashes[1].position.copy(pts[pts.length - 1]);
    if (l.kind === 'parent') { l.lines[0].geometry.setPositions(flat(pts)); return; }
    const left = [], right = [];
    pts.forEach((p, i) => {
      tA.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]);
      vA.subVectors(camera.position, p);
      nA.crossVectors(tA, vA).normalize().multiplyScalar(GAP_PX * pxToWorld(p));
      left.push(p.x + nA.x, p.y + nA.y, p.z + nA.z);
      right.push(p.x - nA.x, p.y - nA.y, p.z - nA.z);
    });
    l.lines[0].geometry.setPositions(left);
    l.lines[1].geometry.setPositions(right);
  }
  function drawLink(l) {
    l.base = LINE_BASE;
    l.lines = Array.from({ length: l.kind === 'parent' ? 1 : 2 }, () =>
      new Line2(new LineGeometry(), fat({ color: NEON, opacity: LINE_BASE, linewidth: l.kind === 'parent' ? LINE_PX : SIB_PX })));
    l.splashes = [0, 1].map(() => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: splash, color: NEON, transparent: true, opacity: LINE_BASE, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.scale.setScalar(1.3);
      return sp;
    });
    redrawLink(l);
    for (const ln of [...l.lines, ...l.splashes]) scene.add(ln);
    incident.get(l.a).push(l);
    incident.get(l.b).push(l);
  }
  function eraseLink(l) {
    if (l === pickedLine) pickedLine = null;
    for (const sp of l.splashes) { scene.remove(sp); sp.material.dispose(); }
    for (const ln of l.lines) {
      scene.remove(ln);
      ln.geometry.dispose();
      fatMaterials.delete(ln.material);
      ln.material.dispose();
    }
    for (const n of [l.a, l.b]) incident.set(n, incident.get(n).filter((x) => x !== l));
    model.links.splice(model.links.indexOf(l), 1);
  }
  const siblingLines = () => model.links.filter((l) => l.kind === 'sibling');
  model.links.forEach(drawLink);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wowMotion = !!wow && !reduced;
  let spinOn = !!rotateOn;
  const agents = [];
  const agentAt = new THREE.Vector3();
  if (wowMotion && model.links.length) {
    const agentMat = new THREE.SpriteMaterial({ map: glow, color: 0xeafff2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const edge of model.links) {
      const s = new THREE.Sprite(agentMat);
      s.scale.setScalar(0.7);
      scene.add(s);
      agents.push({ s, edge, dir: Math.random() < 0.5 ? 1 : -1, t: Math.random(), speed: 0.06 + Math.random() * 0.08 });
    }
  }
  const along = (l, t, out) => {
    const pts = l.pts;
    if (!pts || pts.length < 2) return out.copy(l.a.pos);
    const f = Math.min(Math.max(t, 0), 1) * (pts.length - 1);
    const i = Math.min(pts.length - 2, f | 0);
    return out.copy(pts[i]).lerp(pts[i + 1], f - i);
  };

  /* ---------- labels: always on, pinned to one corner of the body ---------- */
  // Pyramids use their apex. Cubes use the top corner furthest right in the
  // opening view, so the name runs away from the body; it stays the same
  // corner as you orbit, so the name moves with its project.
  const homeRight = new THREE.Vector3().crossVectors(HOME.target.clone().sub(HOME.pos), new THREE.Vector3(0, 1, 0)).normalize();
  const cw = new THREE.Vector3();
  function pickCorner(n) {
    if (n.standalone) { n.corner = new THREE.Vector3(0, (n.size * PYR_H) / 2, 0); return; }
    const h = n.size / 2;
    n.obj.updateMatrixWorld();
    let best = -Infinity;
    for (const x of [-h, h]) for (const z of [-h, h]) {
      const score = cw.set(x, h, z).applyMatrix4(n.obj.matrixWorld).dot(homeRight);
      if (score > best) { best = score; n.corner = new THREE.Vector3(x, h, z); }
    }
  }
  model.nodes.forEach(pickCorner);
  const labelFor = new Map();
  for (const n of model.nodes) {
    const el = document.createElement('div');
    el.className = 'label show' + (n.isCore ? ' core' : '');
    el.textContent = shortName(n.name);
    labelsEl.append(el);
    trash.push(el);
    labelFor.set(n, el);
  }

  /* ---------- render on demand ---------- */
  let dirty = true;
  const invalidate = () => { dirty = true; };
  controls.addEventListener('change', invalidate);

  /* ---------- focus ---------- */
  let hovered = null, selected = null;
  function refreshFocus() {
    const focus = hovered || selected;
    const lit = new Set(focus ? [focus, ...incident.get(focus).flatMap((e) => [e.a, e.b])] : []);
    for (const n of model.nodes) {
      n.lit = lit.has(n);
      const v = !focus || n.lit ? 1 : 0.15;
      for (const { m, base } of n.mats) m.opacity = base * v;
      applySize(n, focus);
      labelFor.get(n).classList.toggle('hot', n === focus);
      labelFor.get(n).classList.toggle('dim', !!focus && !n.lit);
    }
    for (const l of model.links) {
      const o = !focus ? l.base : (l.a === focus || l.b === focus) ? 1 : l.base * 0.15;
      const on = l === pickedLine;
      for (const ln of [...l.lines, ...l.splashes]) ln.material.opacity = on ? 1 : o;
      for (const ln of l.lines) ln.material.linewidth = (l.kind === 'parent' ? LINE_PX : SIB_PX) * (on ? 2 : 1);
    }
    invalidate();
  }
  function setHover(n) {
    if (hovered === n) return;
    hovered = n;
    host.classList.toggle('pointing', !!n);
    refreshFocus();
  }

  /* ---------- camera: one short, simple move ---------- */
  let flight = null;
  const flyTo = (pos, target) => {
    flight = {
      p0: camera.position.clone(), t0: controls.target.clone(),
      p1: pos.clone(), t1: target.clone(),
      start: performance.now(), dur: 450,
    };
    invalidate();
  };
  function flyToNode(n) {
    const dir = camera.position.clone().sub(controls.target).normalize();
    dir.y = THREE.MathUtils.clamp(dir.y, 0.12, 0.55);
    dir.normalize();
    const dist = n.isCore ? 30 : 18 + n.size * n.k * 2.5;
    const right = new THREE.Vector3().crossVectors(dir, camera.up).normalize();
    const target = n.pos.clone().add(right.multiplyScalar(dist * 0.2));
    flyTo(target.clone().add(dir.multiplyScalar(dist)), target);
  }

  /* ---------- panel ---------- */
  const panel = document.getElementById('panel');
  function select(n) {
    selected = n;
    panel.hidden = false;
    panel.querySelector('.panel-status').textContent = n.isCore ? 'global governance' : statusLabel(n.status);
    panel.querySelector('.panel-name').textContent = n.name;
    panel.querySelector('.panel-tagline').textContent = n.tagline || '';
    panel.querySelector('.panel-links').replaceChildren(...neighbours(model, n).map((o) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: shortName(o.name) });
      b.addEventListener('click', () => select(o));
      return b;
    }));
    const visit = panel.querySelector('.panel-visit');
    visit.hidden = !n.href;
    if (n.href) visit.href = n.href;
    flyToNode(n);
    history.replaceState({ view: 'work' }, '', `${location.pathname}${location.search}#${n.id}`);
    refreshFocus();
  }
  function deselect(home) {
    selected = null;
    panel.hidden = true;
    history.replaceState({ view: 'work' }, '', location.pathname + location.search);
    if (home) flyTo(HOME.pos, HOME.target);
    refreshFocus();
  }
  const step = (d) => {
    const N = model.nodes.length;
    select(model.nodes[((selected ? selected.rank : -1) + d + N) % N]);
  };
  on(panel.querySelector('.panel-close'), 'click', () => deselect(true));

  /* ---------- picking ---------- */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const aim = (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  const pickNode = createPicker({
    renderer, camera, scene, pickables, nodes: model.nodes, labelFor,
  });
  const pick = (ev) => pickNode(ev.clientX, ev.clientY);
  const nodeUnder = (ev) => pick(ev);

  /* ---------- picking a line (click it, then Backspace removes it) ---------- */
  const sA = new THREE.Vector2(), sB = new THREE.Vector2(), sP = new THREE.Vector2();
  const toScreen = (v, out) => { tmp.copy(v).project(camera); return out.set((tmp.x * 0.5 + 0.5) * W, (-tmp.y * 0.5 + 0.5) * H); };
  function lineUnder(ev, maxPx = 7) {
    const r = renderer.domElement.getBoundingClientRect();
    sP.set(ev.clientX - r.left, ev.clientY - r.top);
    let best = null, bestD = maxPx;
    for (const l of model.links) {
      toScreen(l.pts[0], sA);
      for (let i = 1; i < l.pts.length; i++) {
        toScreen(l.pts[i], sB);
        const ab = sB.clone().sub(sA), len2 = ab.lengthSq();
        const t = len2 ? THREE.MathUtils.clamp(sP.clone().sub(sA).dot(ab) / len2, 0, 1) : 0;
        const d = sA.clone().addScaledVector(ab, t).distanceTo(sP);
        if (d < bestD) { bestD = d; best = l; }
        sA.copy(sB);
      }
    }
    return best;
  }
  function pickLine(l) {
    if (pickedLine === l) return;
    if (pickedLine) for (const ln of pickedLine.lines) ln.material.color.set(NEON);
    pickedLine = l;
    if (l) for (const ln of l.lines) ln.material.color.set(0xffffff);
    refreshFocus();
  }

  /* ---------- editing ---------- */
  const editor = document.getElementById('editor');
  const editorText = editor.querySelector('.ed-json');
  let tool = 'move';
  let drag = null;           // { n, mode: 'move' | 'parent' | 'sibling', offset }
  let justEdited = false;
  const plane = new THREE.Plane();
  const hitPoint = new THREE.Vector3();
  const preview = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 }));
  preview.visible = false;
  preview.frustumCulled = false;
  scene.add(preview);
  const setPreviewEnd = (i, v) => {
    preview.geometry.attributes.position.setXYZ(i, v.x, v.y, v.z);
    preview.geometry.attributes.position.needsUpdate = true;
  };

  const onPlane = (ev) => { aim(ev); return ray.ray.intersectPlane(plane, hitPoint); };

  // Returns true when the pointer-down started an edit (so orbit/select stay out of it).
  function beginEdit(n, ev) {
    if (ev.shiftKey || editor.hidden || ev.button !== 0) return false;
    const mode = tool === 'text' ? 'move' : tool;
    ev.preventDefault();
    if (mode === 'shape') {
      remember();
      n.standalone = !n.standalone;
      buildBody(n);
      pickCorner(n);
      for (const l of incident.get(n)) redrawLink(l);
      justEdited = true;
      setTimeout(() => { justEdited = false; }, 0);
      saveDraft();
      refreshFocus();
      return true;
    }
    controls.enabled = false;
    if (mode === 'move') remember();
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), n.pos);
    const hit = onPlane(ev);
    drag = { n, mode, offset: hit ? n.pos.clone().sub(hit) : new THREE.Vector3() };
    if (mode !== 'move') {
      setPreviewEnd(0, n.pos);
      setPreviewEnd(1, n.pos);
      preview.visible = true;
    }
    setHover(n);
    return true;
  }
  on(window, 'pointermove', (ev) => {
    if (!drag || !onPlane(ev)) return;
    if (drag.mode === 'move') {
      drag.n.pos.copy(hitPoint).add(drag.offset);
      for (const l of incident.get(drag.n)) redrawLink(l);
    } else {
      const over = nodeUnder(ev);
      setPreviewEnd(1, over && over !== drag.n ? over.pos : hitPoint);
    }
    invalidate();
  });
  on(window, 'pointerup', (ev) => {
    if (!drag) return;
    const { n, mode } = drag;
    drag = null;
    controls.enabled = true;
    preview.visible = false;
    if (mode !== 'move') {
      const target = nodeUnder(ev);
      if (target && target !== n) { remember(); toggleLine(n, target, mode); }
    }
    justEdited = true;
    setTimeout(() => { justEdited = false; }, 0);
    saveDraft();
    refreshFocus();
  });

  function toggleLine(A, B, kind) {
    const had = model.links.find((l) => (l.a === A && l.b === B) || (l.a === B && l.b === A));
    if (had && had.kind === kind && (kind === 'sibling' || had.a === A)) return;   // already there
    if (had) eraseLink(had);              // re-drawn as the other kind / direction
    const l = { a: A, b: B, kind };       // parent line: a = parent, b = child
    model.links.push(l);
    drawLink(l);
  }

  let wheelTarget = null, wheelAt = 0;
  function onWheel(ev, n) {
    if (editor.hidden) return false;
    // Keep resizing the same project while the wheel keeps turning, even after
    // it has grown out from under the pointer.
    const burst = performance.now() - wheelAt < 400 && wheelTarget;
    if (burst) n = wheelTarget;
    n = n || pick(ev);
    if (!n) return false;         // over empty space: zoom the camera
    if (!burst) remember();
    wheelTarget = n;
    wheelAt = performance.now();
    ev.preventDefault();
    ev.stopPropagation();
    n.k = THREE.MathUtils.clamp(n.k * (ev.deltaY < 0 ? 1.1 : 1 / 1.1), SIZE_MIN, SIZE_MAX);
    for (const l of incident.get(n)) redrawLink(l);
    refreshFocus();
    clearTimeout(onWheel.t);
    onWheel.t = setTimeout(saveDraft, 250);
    return true;
  }
  // A flick used to dump the whole distance in one go, so the view sat at the
  // near stop or the far stop. Drain the scroll a little each frame instead.
  const zoomOff = new THREE.Vector3();
  let wantDist = camera.position.distanceTo(controls.target);
  let pendingZoom = 0;
  function queueZoom(ev) {
    if (pendingZoom === 0) wantDist = camera.position.distanceTo(controls.target);
    let dy = ev.deltaY;
    if (ev.deltaMode === 1) dy *= 16;
    else if (ev.deltaMode === 2) dy *= innerHeight;
    pendingZoom = THREE.MathUtils.clamp(pendingZoom + dy * 0.0011, -1.1, 1.1);
  }
  function easeZoom() {
    if (pendingZoom !== 0) {
      const step = THREE.MathUtils.clamp(pendingZoom, -0.075, 0.075);
      pendingZoom -= step;
      if (Math.abs(pendingZoom) < 1e-4) pendingZoom = 0;
      wantDist = THREE.MathUtils.clamp(wantDist * Math.exp(step), controls.minDistance, controls.maxDistance);
    }
    const dist = camera.position.distanceTo(controls.target);
    if (Math.abs(wantDist - dist) < 0.04 && pendingZoom === 0) { wantDist = dist; return false; }
    const k = reduced ? 1 : 0.35;
    let next = dist + (wantDist - dist) * k;
    if (Math.abs(wantDist - next) < 0.04) next = wantDist;
    zoomOff.copy(camera.position).sub(controls.target);
    const len = zoomOff.length();
    if (len < 1e-4) return false;
    camera.position.copy(controls.target).addScaledVector(zoomOff, next / len);
    return true;
  }
  // Capture on the stage, so a label (which sits above the canvas) cannot
  // swallow the scroll. Resize wins while the editor is open.
  on(document.getElementById('stage'), 'wheel', (ev) => {
    if (onWheel(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    queueZoom(ev);
    lastInteraction = performance.now();
    dirty = true;
  }, { passive: false, capture: true });

  const snapshot = () => ({
    layout: Object.fromEntries(model.nodes.map((n) => [n.name, { pos: n.pos.toArray().map(round), size: round(n.k) }])),
    lines: model.links.map((l) => [l.a.name, l.b.name, l.kind]),
    standalone: model.nodes.filter((n) => n.standalone).map((n) => n.name),
  });
  function exportText() {
    const s = snapshot();
    const part_of = {}, connects_to = {};
    for (const [a, b, kind] of s.lines) {
      if (kind === 'parent') (part_of[b] ||= []).push(a);
      else (connects_to[a] ||= []).push(b);
    }
    const rows = (o) => Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
    return `{\n  "layout": {\n${rows(s.layout)}\n  },\n  "part_of": {\n${rows(part_of)}\n  },\n  "connects_to": {\n${rows(connects_to)}\n  },\n  "standalone": ${JSON.stringify(s.standalone)}\n}`;
  }
  function showEditor() {
    editor.hidden = false;
    editorText.value = exportText();
  }
  function saveDraft() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot())); } catch { /* private mode */ }
    showEditor();
    if (tool === 'text' && document.activeElement !== relText) writeRelations();
  }
  const undoStack = [];
  const remember = () => {
    undoStack.push(JSON.stringify(snapshot()));
    if (undoStack.length > 80) undoStack.shift();
  };
  function undo() {
    const raw = undoStack.pop();
    if (!raw) return;
    drag = null;
    controls.enabled = true;
    preview.visible = false;
    const snap = JSON.parse(raw);
    for (const n of model.nodes) {
      const row = snap.layout?.[n.name];
      if (row && Array.isArray(row.pos)) n.pos.set(row.pos[0], row.pos[1], row.pos[2]);
      if (row && typeof row.size === 'number') n.k = row.size;
      const stand = Array.isArray(snap.standalone) && snap.standalone.includes(n.name);
      if (!!n.standalone !== stand) {
        n.standalone = stand;
        buildBody(n);
        pickCorner(n);
      }
    }
    for (const l of [...model.links]) eraseLink(l);
    for (const row of snap.lines || []) {
      const A = byName.get(row[0]);
      const B = byName.get(row[1]);
      if (!A || !B) continue;
      const l = { a: A, b: B, kind: row[2] };
      model.links.push(l);
      drawLink(l);
    }
    saveDraft();
    refreshFocus();
  }

  /* ---------- relations as plain text ----------
     Planetary Council
       parent:
       child: Independent Tribunal, BaseX.com
       sibling: Mars Robertson
       standalone: no
     Every line is written on both projects' blocks. Adding it on either side
     adds it; deleting it from either side removes it. */
  const relText = editor.querySelector('.ed-rel');
  const relStatus = editor.querySelector('.ed-status');
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const keyOf = (kind, A, B) => kind === 'parent' ? `parent|${A.name}|${B.name}` : `sibling|${[A.name, B.name].sort().join('|')}`;
  function findProject(raw) {
    const q = norm(raw);
    if (!q) return null;
    const names = model.nodes.map((n) => [n, norm(n.name), norm(shortName(n.name))]);
    const exact = names.find(([, a, b]) => a === q || b === q);
    if (exact) return exact[0];
    for (const test of [(a, b) => a.startsWith(q) || b.startsWith(q), (a) => a.includes(q)]) {
      const hits = names.filter(([, a, b]) => test(a, b));
      if (hits.length === 1) return hits[0][0];
    }
    return null;
  }
  const FIELD = /^\s*(parents?|part of|child(?:ren)?|siblings?|standalone)\s*:?\s*(.*)$/i;
  function parseRelations(text) {
    const mentions = new Map();          // edge key -> { kind, a, b, count }
    const standalone = new Map();        // node -> bool
    const unknown = new Set();
    let cur = null;
    for (const line of text.split('\n')) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const f = line.match(FIELD);
      if (!f || !cur) {
        if (f) continue;
        cur = findProject(line.replace(/:\s*$/, ''));
        if (!cur) unknown.add(line.trim());
        continue;
      }
      const field = f[1].toLowerCase(), rest = f[2].trim();
      if (field === 'standalone') { standalone.set(cur, !rest || /^(y|yes|true|x|1|✓)/i.test(rest)); continue; }
      for (const part of rest.split(/[,;]/)) {
        if (!part.trim()) continue;
        const o = findProject(part);
        if (!o) { unknown.add(part.trim()); continue; }
        if (o === cur) continue;
        const [kind, A, B] = field.startsWith('sibling') ? ['sibling', cur, o]
          : field.startsWith('child') ? ['parent', cur, o] : ['parent', o, cur];
        const k = keyOf(kind, A, B);
        const m = mentions.get(k) || mentions.set(k, { kind, a: A, b: B, count: 0 }).get(k);
        m.count++;
      }
    }
    return { mentions, standalone, unknown };
  }
  function relationsText() {
    const list = (n, pick) => model.links.filter(pick).map((l) => shortName((l.a === n ? l.b : l.a).name)).join(', ');
    return '# One block per project. Short names are fine.\n'
      + '# child = part of this project (single line) · sibling = related (double line)\n'
      + '# standalone: yes = self-sufficient (pyramid)\n\n'
      + model.nodes.map((n) => [
        shortName(n.name),
        `  parent: ${list(n, (l) => l.kind === 'parent' && l.b === n)}`,
        `  child: ${list(n, (l) => l.kind === 'parent' && l.a === n)}`,
        `  sibling: ${list(n, (l) => l.kind === 'sibling' && (l.a === n || l.b === n))}`,
        `  standalone: ${n.standalone ? 'yes' : 'no'}`,
      ].join('\n')).join('\n\n') + '\n';
  }
  let relPrev = new Map(), relOff = new Set();
  function writeRelations() {
    relText.value = relationsText();
    relPrev = new Map([...parseRelations(relText.value).mentions].map(([k, m]) => [k, m.count]));
    relOff = new Set();
    relStatus.hidden = true;
  }
  function applyRelations() {
    const { mentions, standalone, unknown } = parseRelations(relText.value);
    const want = [];
    for (const k of new Set([...mentions.keys(), ...relPrev.keys()])) {
      const m = mentions.get(k), c = m?.count || 0, pc = relPrev.get(k) || 0;
      if (!c) { relOff.delete(k); continue; }
      if (c < pc) relOff.add(k);               // one side was deleted: the line goes
      else if (c > pc) relOff.delete(k);
      if (!relOff.has(k)) want.push(m);
    }
    relPrev = new Map([...mentions].map(([k, m]) => [k, m.count]));
    // One line per pair; a parent line wins over a sibling line.
    const pair = new Map();
    for (const m of want) {
      const pk = [m.a.name, m.b.name].sort().join('|');
      const had = pair.get(pk);
      if (!had || (had.kind === 'sibling' && m.kind === 'parent')) pair.set(pk, m);
    }
    const wanted = new Map([...pair.values()].map((m) => [keyOf(m.kind, m.a, m.b), m]));
    for (const l of [...model.links]) if (!wanted.delete(keyOf(l.kind, l.a, l.b))) eraseLink(l);
    for (const m of wanted.values()) { const l = { a: m.a, b: m.b, kind: m.kind }; model.links.push(l); drawLink(l); }
    for (const [n, on] of standalone) {
      if (!!n.standalone === on) continue;
      n.standalone = on;
      buildBody(n);
      pickCorner(n);
      for (const l of incident.get(n)) redrawLink(l);
    }
    relStatus.hidden = !unknown.size;
    relStatus.textContent = unknown.size ? `Not recognised (ignored): ${[...unknown].join(' · ')}` : '';
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot())); } catch { /* private mode */ }
    editorText.value = exportText();
    refreshFocus();
  }
  on(relText, 'input', () => { clearTimeout(applyRelations.t); applyRelations.t = setTimeout(applyRelations, 350); });
  const tidy = () => { clearTimeout(applyRelations.t); applyRelations(); if (relStatus.hidden) writeRelations(); };
  on(relText, 'blur', tidy);
  on(relText, 'keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const at = relText.selectionStart, before = relText.value.slice(0, at).split('\n').length;
      tidy();
      const lines = relText.value.split('\n');           // keep the caret on the same line number
      const pos = lines.slice(0, before).join('\n').length;
      relText.setSelectionRange(pos, pos);
    }
  });
  const toolButtons = [...editor.querySelectorAll('[data-tool]')];
  const setTool = (t) => {
    const was = tool;
    tool = t;
    for (const b of toolButtons) b.classList.toggle('on', b.dataset.tool === t);
    const text = t === 'text';
    relText.hidden = !text;
    editor.querySelector('.ed-text-help').hidden = !text;
    editor.querySelector('.ed-map-help').hidden = text;
    editorText.hidden = text;
    if (text && was !== 'text') writeRelations();
    if (!text) relStatus.hidden = true;
  };
  for (const b of toolButtons) on(b, 'click', () => setTool(b.dataset.tool));
  setTool('move');
  on(editor.querySelector('.ed-copy'), 'click', async () => {
    const box = tool === 'text' ? relText : editorText;      // copy what you see
    box.select();
    try { await navigator.clipboard.writeText(box.value); } catch { document.execCommand('copy'); }
    const b = editor.querySelector('.ed-copy');
    b.textContent = 'copied';
    setTimeout(() => { b.textContent = 'copy'; }, 1200);
  });
  on(editor.querySelector('.ed-discard'), 'click', () => {
    if (!confirm('Throw away your unsaved arrangement?')) return;
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    location.reload();
  });
  on(editor.querySelector('.ed-close'), 'click', () => { editor.hidden = true; });
  if (draft) showEditor();

  on(window, 'keydown', (e) => {
    if (e.target.closest?.('textarea, input')) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if ((e.key === 'Backspace' || e.key === 'Delete') && pickedLine) {
      e.preventDefault();
      remember();
      eraseLink(pickedLine);
      saveDraft();
      refreshFocus();
    }
    else if (e.key === 'Escape') { if (pickedLine) pickLine(null); else deselect(true); }
    else if (e.key === 'e' || e.key === 'E') { if (editor.hidden) showEditor(); else editor.hidden = true; }
    else if (e.key === 'Alt') e.preventDefault();   // keep Firefox's menu bar from grabbing focus
  });

  /* ---------- pointer on the canvas ---------- */
  let down = null, pointer = null;
  const el = renderer.domElement;
  const refreshHover = () => {
    if (!pointer || down || drag) return false;
    const next = pickNode(pointer.x, pointer.y);
    if (next === hovered) return false;
    setHover(next);
    return true;
  };
  on(el, 'pointermove', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    if (!down && !drag) refreshHover();
  });
  on(el, 'pointerdown', (ev) => {
    flight = null;
    pointer = { x: ev.clientX, y: ev.clientY };
    const n = editor.hidden ? null : pick(ev);
    if (n && beginEdit(n, ev)) { ev.stopPropagation(); return; }
    down = { x: ev.clientX, y: ev.clientY };
  }, { capture: true });
  on(el, 'pointerup', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    if (justEdited) { down = null; return; }
    const click = down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5;
    down = null;
    if (!click) {
      refreshHover();
      return;
    }
    const n = pick(ev);
    if (n) { pickLine(null); select(n); }
    else {
      const l = lineUnder(ev);
      pickLine(l);
      if (!l && selected) deselect(false);
    }
    refreshHover();
  });
  on(el, 'pointerleave', () => { pointer = null; if (!drag) setHover(null); });

  on(window, 'resize', () => {
    W = innerWidth; H = innerHeight;
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    renderer.setSize(W, H);
    for (const m of fatMaterials) m.resolution.set(W, H);
    siblingLines().forEach(redrawLink);
    invalidate();
  });

  /* ---------- loop ---------- */
  const tmp = new THREE.Vector3();
  const up = new THREE.Vector3();
  function layoutLabels() {
    for (const n of model.nodes) {
      const el = labelFor.get(n);
      up.copy(n.pos);
      up.y += n.size * 0.5 * (n.standalone ? PYR_H : 1) * n.obj.scale.y;
      tmp.copy(up).project(camera);
      if (tmp.z > 1 || tmp.z < -1) { el.style.visibility = 'hidden'; continue; }
      const ax = (tmp.x * 0.5 + 0.5) * W;
      const ay = (-tmp.y * 0.5 + 0.5) * H;
      el.style.visibility = '';
      el.style.zIndex = String(1000 - Math.round(camera.position.distanceTo(n.obj.position)));
      el.style.transform = `translate3d(${ax.toFixed(1)}px, ${ay.toFixed(1)}px, 0) translate(-50%, calc(-100% - 2px))`;
    }
  }

  const lastCam = new THREE.Vector3(Infinity, 0, 0);
  let lastT = performance.now();
  let lastInteraction = lastT;
  const poke = () => { lastInteraction = performance.now(); };
  on(el, 'pointerdown', poke);
  on(el, 'wheel', poke, { passive: true });
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (wowMotion && spinOn && !drag && !document.hidden) {
      for (const n of model.nodes) if (n.body) n.body.rotation.y += n.spin * dt;
      for (const a of agents) {
        if (!model.links.includes(a.edge)) {
          a.edge = model.links[(Math.random() * model.links.length) | 0];
          if (!a.edge) continue;
        }
        a.t += a.dir * a.speed * dt;
        if (a.t > 1 || a.t < 0) {
          const at = a.t > 1 ? a.edge.b : a.edge.a;
          const options = incident.get(at);
          const next = options && options.length ? options[(Math.random() * options.length) | 0] : a.edge;
          a.edge = next;
          a.dir = next.a === at ? 1 : -1;
          a.t = a.dir === 1 ? 0 : 1;
        }
        along(a.edge, a.t, a.s.position);
      }
      controls.autoRotate = !selected && !hovered && !flight && now - lastInteraction > 7000;
      dirty = true;
    } else if (wowMotion) controls.autoRotate = false;
    if (flight) {
      const p = Math.min(1, (performance.now() - flight.start) / flight.dur);
      const e = 1 - Math.pow(1 - p, 3);
      camera.position.lerpVectors(flight.p0, flight.p1, e);
      controls.target.lerpVectors(flight.t0, flight.t1, e);
      if (p >= 1) flight = null;
      pendingZoom = 0;
      wantDist = camera.position.distanceTo(controls.target);
      dirty = true;
    } else if (easeZoom()) dirty = true;
    controls.update();               // fires 'change' (and so dirty) only while moving
    if (!dirty) return;
    dirty = false;
    scene.updateMatrixWorld();
    if (!camera.position.equals(lastCam)) { lastCam.copy(camera.position); siblingLines().forEach(redrawLink); }

    layoutLabels();
    if (refreshHover()) {
      dirty = false;
      scene.updateMatrixWorld();
      layoutLabels();
    }
    renderer.render(scene, camera);
  }

  refreshFocus();
  raf = requestAnimationFrame(frame);
  const fromHash = model.nodes.find((n) => `#${n.id}` === location.hash);
  if (fromHash) select(fromHash);
  const shot = () => ({
    pos: camera.position.toArray(),
    target: controls.target.toArray(),
    up: camera.up.toArray(),
    nodes: Object.fromEntries(model.nodes.map((n) => [n.name, n.pos.toArray()])),
  });
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
    ac.abort();
    controls.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      for (const m of [].concat(o.material || [])) m.dispose?.();
    });
    for (const m of fatMaterials) m.dispose?.();
    renderer.dispose();
    renderer.domElement.remove();
    document.getElementById('panel').hidden = true;
    document.getElementById('editor').hidden = true;
    for (const el of trash) el.remove();
  };
  stop.shot = shot;
  stop.pause = () => {
    running = false;
    cancelAnimationFrame(raf);
    renderer.domElement.style.pointerEvents = 'none';
  };
  stop.reset = () => deselect(true);
  stop.setRotate = (on) => {
    spinOn = !!on;
    if (!spinOn) controls.autoRotate = false;
  };
  return stop;
}
