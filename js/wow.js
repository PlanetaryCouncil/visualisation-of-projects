// Wow mode, inspired by the first commit: a floor, a heart in Planetary
// Council, bloom, and the side index. The workable map does not load this.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createPicker } from './hover.js?v=51';

// Status = colour. The editor's status tool cycles through STATUS_CYCLE.
const STATUS_COLOR = {
  active: 0x39ff88,          // green: alive, being worked on
  'back-burner': 0xffc857,   // yellow: paused, will come back
  discontinued: 0xff4d4d,    // red: stopped
  finished: 0xb67bff,        // purple: done, complete
  'awaiting-deployment': 0xffc857,
  done: 0xb67bff,
  'for-sale': 0xff5c8a,
};
const STATUS_CYCLE = ['active', 'back-burner', 'discontinued', 'finished'];
const DRAFT_KEY = 'projects-multiverse:draft-v3';
const SIZE_MIN = 0.4, SIZE_MAX = 4;
const BORDER_PX = 1.4;               // cube outline at size 1; bigger project, thicker outline
const NEON = 0x39ff88;
const LOVE = 0xff3b3b;
const FLOOR_Y = -18;
// Eye level with the map, the floor low in the frame (fitted to Mars's screenshot).
const HOME = { pos: new THREE.Vector3(-11.3, 2.1, 75.4), target: new THREE.Vector3(-3, 6.1, 0) };

const PLACED = {
  governance: { label: 'Governance', center: [0, 2, 0], radius: 18, tilt: [0.18, 0, 0] },
  art: { label: 'Art', center: [-38, 14, -14], radius: 15, tilt: [0.22, 0.45, 0.08] },
  mars: { label: 'Mars', center: [38, 14, -10], radius: 13, tilt: [-0.12, -0.4, 0] },
  rooms: { label: 'Rooms', center: [0, 28, -36], radius: 11, tilt: [0.35, 0, 0] },
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,.55)');
  grd.addColorStop(0.5, 'rgba(255,255,255,.12)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function heartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(25, 25);
  s.bezierCurveTo(25, 25, 20, 0, 0, 0);
  s.bezierCurveTo(-30, 0, -30, 35, -30, 35);
  s.bezierCurveTo(-30, 55, -10, 77, 25, 95);
  s.bezierCurveTo(60, 77, 80, 55, 80, 35);
  s.bezierCurveTo(80, 35, 80, 0, 50, 0);
  s.bezierCurveTo(35, 0, 25, 25, 25, 25);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 18, bevelEnabled: true, bevelSize: 6, bevelThickness: 6, bevelSegments: 3, curveSegments: 16,
  });
  geo.center();
  geo.rotateZ(Math.PI);
  geo.scale(0.034, 0.034, 0.034);
  return geo;
}

function clustersOf(model) {
  const ids = [];
  for (const n of model.nodes) {
    const id = n.cluster || 'rooms';
    if (!ids.includes(id)) ids.push(id);
  }
  ids.sort((a, b) => (a === 'governance' ? -1 : b === 'governance' ? 1 : a.localeCompare(b)));
  return ids.map((id) => {
    const known = PLACED[id] || {
      label: id, center: [0, 8, 20], radius: 12, tilt: [0, 0, 0],
    };
    return { id, ...known };
  });
}

function layOut(model, clusters) {
  const core = model.nodes.find((n) => n.isCore) || model.nodes[0];
  const rest = model.nodes.filter((n) => n !== core);
  const radius = 36;
  if (core) core.pos = new THREE.Vector3(0, 0, 0);
  rest.forEach((n, i) => {
    const a = -Math.PI / 2 + (i / Math.max(rest.length, 1)) * Math.PI * 2;
    n.pos = new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0);
  });
  for (const c of clusters) {
    const members = model.nodes.filter((n) => (n.cluster || 'rooms') === c.id && n.pos);
    const acc = new THREE.Vector3();
    if (!members.length) { c.vCenter = new THREE.Vector3(); continue; }
    for (const n of members) acc.add(n.pos);
    c.vCenter = acc.multiplyScalar(1 / members.length);
  }
}

export async function startWow(model, { neighbours, shortName, statusLabel, layoutUrl, view, bottomOn, rotateOn }) {
  let spinOn = !!rotateOn;
  document.getElementById('stage').hidden = false;
  document.body.classList.add('wow-on');
  const hereEl = document.getElementById('here');
  if (hereEl) hereEl.textContent = 'THE SOURCE';

  const ac = new AbortController();
  const signal = ac.signal;
  const on = (target, type, fn, opts) => target.addEventListener(type, fn, { signal, ...(opts || {}) });
  const trash = [];
  let raf = 0;
  let running = true;

  const host = document.getElementById('gl');
  const labelsEl = document.getElementById('labels');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(0x020805, 1);
  host.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x020805, 0.0046);
  scene.background = new THREE.Color(0x020805);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1400);
  camera.position.copy(HOME.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 8;
  controls.maxDistance = 240;
  controls.maxPolarAngle = Math.PI * 0.86;
  controls.autoRotateSpeed = 0.28;
  controls.target.copy(HOME.target);
  if (view?.pos && view?.target) {
    camera.position.fromArray(view.pos);
    controls.target.fromArray(view.target);
    const handed = camera.position.distanceTo(controls.target);
    controls.minDistance = Math.min(controls.minDistance, handed);
    controls.maxDistance = Math.max(controls.maxDistance, handed);
  }
  controls.update();

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.62, 0.42, 0.28);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const glow = glowTexture();

  const clusters = clustersOf(model);
  layOut(model, clusters);
  const core = model.nodes.find((n) => n.isCore) || model.nodes[0];
  const pin = (src) => {
    if (!src) return;
    for (const n of model.nodes) {
      const p = src[n.name]?.pos ?? src[n.name];
      const xyz = Array.isArray(p) ? p : p?.pos;
      if (Array.isArray(xyz) && xyz.length === 3) n.pos = new THREE.Vector3(xyz[0], xyz[1], 0);
    }
  };
  let saved = {}, draft = null;
  if (layoutUrl) {
    try {
      const r = await fetch(layoutUrl, { cache: 'no-cache' });
      if (r.ok) saved = await r.json();
    } catch { /* circle stays */ }
  }
  try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* private mode */ }
  if (view?.nodes) pin(view.nodes);
  else { pin(saved); pin(draft?.layout); }
  // Sizes, statuses and groups always come from the saved file + your draft.
  const sizeIn = (src, n) => Number(src?.[n.name]?.size);
  for (const n of model.nodes) {
    n.k = THREE.MathUtils.clamp(sizeIn(draft?.layout, n) || sizeIn(saved, n) || 1, SIZE_MIN, SIZE_MAX);
    n.status0 = n.status || 'active';
    n.status = draft?.status?.[n.name] || n.status0;
  }
  const groupsIn = Array.isArray(draft?.groups) ? draft.groups : Array.isArray(saved._groups) ? saved._groups : [];
  model.links = [];
  for (const c of clusters) {
    const members = model.nodes.filter((n) => (n.cluster || 'rooms') === c.id && n.pos);
    const acc = new THREE.Vector3();
    if (!members.length) { c.vCenter = new THREE.Vector3(); continue; }
    for (const n of members) acc.add(n.pos);
    c.vCenter = acc.multiplyScalar(1 / members.length);
  }

  {
    const N = 1600;
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = 180 + Math.random() * 420;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(Math.random() * 2 - 1);
      pos.set([
        r * Math.sin(ph) * Math.cos(th),
        r * Math.cos(ph) * 0.65 + 20,
        r * Math.sin(ph) * Math.sin(th),
      ], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({
      color: 0x7dffb0, size: 0.85, transparent: true, opacity: 0.4, fog: false,
    })));
  }

  const bottom = new THREE.Group();
  bottom.visible = !!bottomOn;
  scene.add(bottom);
  const floor = new THREE.PolarGridHelper(140, 24, 18, 96, 0x1a6b3d, 0x0f3d24);
  floor.position.set(core.pos.x, FLOOR_Y, core.pos.z);
  floor.material.transparent = true;
  floor.material.opacity = 0.28;
  const grid = new THREE.GridHelper(900, 120, 0x0b2a18, 0x0b2a18);
  grid.position.set(core.pos.x, FLOOR_Y - 0.05, core.pos.z);
  grid.material.transparent = true;
  grid.material.opacity = 0.34;
  bottom.add(floor, grid);

  const ripples = [];
  const ringPts = Array.from({ length: 128 }, (_, i) => {
    const a = (i / 128) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  });
  const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
  for (let i = 0; i < 8; i++) {
    const m = new THREE.LineLoop(
      ringGeo,
      new THREE.LineBasicMaterial({
        color: NEON, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    m.position.set(core.pos.x, FLOOR_Y + 0.08, core.pos.z);
    m.userData.phase = i / 8;
    bottom.add(m);
    ripples.push(m);
  }

  // Fat lines: the outline width is in pixels, so it can grow with the project.
  const fatMats = new Set();
  const fat = (opts) => {
    const m = new LineMaterial({ transparent: true, ...opts });
    m.resolution.set(innerWidth, innerHeight);
    fatMats.add(m);
    return m;
  };
  const colorOf = (n) => new THREE.Color(STATUS_COLOR[n.status] ?? NEON);
  const pickables = [];
  for (const n of model.nodes) {
    const color = colorOf(n);
    const size = 2.6;
    n.size = size;
    const g = new THREE.Group();
    g.position.copy(n.pos);
    n.pos = g.position;
    const geo = n.standalone
      ? new THREE.ConeGeometry(size / Math.sqrt(3), size, 3)
      : new THREE.BoxGeometry(size, size, size);
    const face = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    face.userData.node = n;
    pickables.push(face);
    const edges = new LineSegments2(
      new LineSegmentsGeometry().fromEdgesGeometry(new THREE.EdgesGeometry(geo)),
      fat({ color, opacity: 0.95, linewidth: BORDER_PX * n.k }),
    );
    n.tint = [face.material, edges.material];
    n.edgeMat = edges.material;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(size * 2.2);
    n.tint.push(halo.material);
    g.add(face, edges, halo);
    const mats = [
      { m: face.material, base: 0.07 },
      { m: edges.material, base: 0.95 },
      { m: halo.material, base: 0.28 },
    ];
    if (n.isCore) {
      const heart = new THREE.Mesh(heartGeometry(), new THREE.MeshBasicMaterial({ color: LOVE }));
      const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color: LOVE, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      heartGlow.scale.setScalar(7);
      g.add(heart, heartGlow);
      n.heart = heart;
      n.heartGlow = heartGlow;
    }
    n.obj = g;
    n.mats = mats;
    n.spin = 0.18;
    g.rotation.set(0, 0, 0);
    scene.add(g);
  }

  const edges = [];
  const agents = [];

  const labelFor = new Map();
  for (const n of model.nodes) {
    const el = document.createElement('div');
    el.className = 'label show' + (n.isCore ? ' core' : '');
    el.textContent = shortName(n.name);
    labelsEl.append(el);
    trash.push(el);
    labelFor.set(n, el);
  }
  const quiet = new Set(['governance', 'mars', 'rooms', 'art']);
  for (const c of clusters) {
    if (quiet.has(c.id)) { c.labelEl = null; continue; }
    const el = document.createElement('div');
    el.className = 'label cluster show';
    el.textContent = c.label;
    labelsEl.append(el);
    trash.push(el);
    c.labelEl = el;
  }

  const here = document.getElementById('here');
  const panel = document.getElementById('panel');
  const indexEl = document.getElementById('wow-index');
  const filtersEl = document.getElementById('wow-filters');
  const indexBtn = new Map();
  let activeTag = null;
  let hovered = null;
  let selected = null;
  let flight = null;
  let lastInteraction = performance.now();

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
  on(document.getElementById('stage'), 'wheel', (ev) => {
    if (ev.target.closest?.('#editor')) return;          // let the export box scroll
    ev.preventDefault();
    ev.stopPropagation();
    if (!editor.hidden && wheelEdit(ev)) return;
    queueZoom(ev);
    lastInteraction = performance.now();
  }, { passive: false, capture: true });

  const groups = [
    { label: 'HQ', nodes: [core] },
    ...clusters.map((c) => ({
      label: c.label,
      nodes: model.nodes.filter((n) => (n.cluster || 'rooms') === c.id && n !== core),
    })),
  ];
  let num = 1;
  for (const gr of groups) {
    if (!gr.nodes.length) continue;
    if (!['Governance', 'Mars', 'Art', 'Rooms', 'HQ'].includes(gr.label)) {
      const h = document.createElement('h3');
      h.textContent = gr.label;
      indexEl.append(h);
      trash.push(h);
    }
    for (const n of gr.nodes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span class="n"></span><span></span>';
      b.children[0].textContent = String(num++).padStart(2, '0');
      b.children[1].textContent = shortName(n.name);
      on(b, 'pointerenter', () => noteHover(n, 'index'));
      on(b, 'pointerleave', () => { if (hovered === n) noteHover(null); });
      on(b, 'click', () => select(n, 'index'));
      indexEl.append(b);
      trash.push(b);
      indexBtn.set(n, b);
    }
  }

  const tagCount = new Map();
  for (const n of model.nodes) for (const t of n.tags || []) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  const tags = [...tagCount.keys()].sort((a, b) => tagCount.get(b) - tagCount.get(a) || a.localeCompare(b));
  for (const t of [null, ...tags]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t ? `#${t}` : 'all';
    b.setAttribute('aria-pressed', String(t === null));
    on(b, 'click', () => {
      const turnOff = t != null && b.getAttribute('aria-pressed') === 'true';
      activeTag = turnOff ? null : t;
      for (const x of filtersEl.children) {
        const pressed = activeTag == null ? x.textContent === 'all' : x === b;
        x.setAttribute('aria-pressed', String(pressed));
      }
      paint();
    });
    filtersEl.append(b);
    trash.push(b);
  }

  const statusText = document.getElementById('status-text');
  const statusBar = document.getElementById('status-bar');
  if (statusText) statusText.textContent = `${model.nodes.length} PROJECTS`;
  if (statusBar) requestAnimationFrame(() => { statusBar.style.width = '100%'; });

  // A status change recolours the project, its label and its index entry.
  function applyStatus(n) {
    const c = colorOf(n);
    for (const m of n.tint) m.color.copy(c);
    const css = n.status === 'active' || !STATUS_COLOR[n.status] ? '' : `#${c.getHexString()}`;
    labelFor.get(n).style.color = css;
    const btn = indexBtn.get(n);
    if (btn) btn.style.color = css;
  }
  model.nodes.forEach(applyStatus);

  const matches = (n) => !activeTag || (n.tags || []).includes(activeTag);
  function paint() {
    const focus = hovered || selected;
    for (const n of model.nodes) {
      const on = matches(n) && (!focus || n === focus || model.links.some((l) => (l.a === n && l.b === focus) || (l.b === n && l.a === focus)));
      const v = on ? 1 : 0.12;
      for (const { m, base } of n.mats) m.opacity = base * v;
      n.obj.scale.setScalar(n.k * (n === focus ? 1.12 : 1));
      n.edgeMat.linewidth = BORDER_PX * n.k * (n === focus ? 1.25 : 1);
      const lab = labelFor.get(n);
      lab.classList.toggle('hot', n === focus);
      lab.classList.toggle('dim', !on);
      const btn = indexBtn.get(n);
      if (btn) {
        btn.classList.toggle('on', n === selected || n === hovered);
        btn.classList.toggle('dim', !matches(n));
      }
    }
  }
  function flyTo(pos, target, dur) {
    flight = {
      p0: camera.position.clone(), t0: controls.target.clone(),
      p1: pos.clone(), t1: target.clone(),
      start: performance.now(), dur,
    };
  }
  function flyHome(dur) {
    flyTo(HOME.pos, HOME.target, dur);
  }
  // The box fades in on a cube. After the pointer leaves the cube it stays
  // for 10s, long enough to reach it. On the box it holds. Leaving the box
  // fades it. Coming back during the fade returns it to full.
  const HOLD_MS = 150;     // the corridor covers the trip to the box, so leave promptly
  const FADE_MS = 400;
  let overPanel = false;
  let shown = null;
  let shownSource = 'node';
  let selectedSource = 'node';
  let holdTimer = 0;
  let hideTimer = 0;
  const tmp = new THREE.Vector3();
  const above = new THREE.Vector3();
  const camRight = new THREE.Vector3();
  const toScreen = (v) => {
    tmp.copy(v).project(camera);
    return {
      x: (tmp.x * 0.5 + 0.5) * innerWidth,
      y: (-tmp.y * 0.5 + 0.5) * innerHeight,
      ok: tmp.z > -1 && tmp.z < 1,
    };
  };
  function placePanel(n, source) {
    if (!n || panel.hidden) return;
    const pw = panel.offsetWidth || 320;
    const ph = panel.offsetHeight || 200;
    const pad = 16;
    const topSafe = 60;
    const bottomSafe = 24;
    let x = innerWidth - pw - 28;
    let y = (innerHeight - ph) / 2;
    let placed = false;
    if (source === 'index') {
      const btn = indexBtn.get(n);
      if (btn) {
        const br = btn.getBoundingClientRect();
        const ir = indexEl.getBoundingClientRect();
        if (br.width && br.height && br.bottom >= ir.top && br.top <= ir.bottom) {
          x = br.right + 16;
          if (x + pw > innerWidth - pad) x = Math.max(pad, br.left - pw - 16);
          y = br.top + br.height / 2 - ph / 2;
          placed = true;
        }
      }
    }
    if (!placed) {
      const pt = toScreen(n.pos);
      if (pt.ok) {
        camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        const edge = toScreen(above.copy(n.pos).addScaledVector(camRight, n.size * n.k * 0.65));
        const halfW = edge.ok ? Math.max(20, Math.abs(edge.x - pt.x)) : 26;
        const fr = !filtersEl.hidden && filtersEl.children.length ? filtersEl.getBoundingClientRect() : null;
        y = THREE.MathUtils.clamp(pt.y - ph / 2, topSafe, Math.max(topSafe, innerHeight - ph - bottomSafe));
        const maxRight = fr && y < fr.bottom && y + ph > fr.top ? fr.left - 14 : innerWidth - pad;
        const rightX = pt.x + halfW + 18;
        const leftX = pt.x - halfW - 18 - pw;
        x = rightX + pw <= maxRight ? rightX : leftX >= pad ? leftX : rightX;
      }
    }
    x = THREE.MathUtils.clamp(x, pad, Math.max(pad, innerWidth - pw - pad));
    y = THREE.MathUtils.clamp(y, topSafe, Math.max(topSafe, innerHeight - ph - bottomSafe));
    const lx = `${Math.round(x)}px`;
    const ty = `${Math.round(y)}px`;
    if (panel.style.left !== lx) panel.style.left = lx;
    if (panel.style.top !== ty) panel.style.top = ty;
  }
  function fillPanel(n) {
    shown = n;
    panel.querySelector('.panel-status').textContent = n.isCore ? 'global governance' : statusLabel(n.status);
    panel.querySelector('.panel-kicker').style.color = n.status === 'active' ? '' : `#${colorOf(n).getHexString()}`;
    panel.querySelector('.panel-name').textContent = n.name;
    panel.querySelector('.panel-tagline').textContent = n.tagline || '';
    const visit = panel.querySelector('.panel-visit');
    if (n.href) { visit.hidden = false; visit.href = n.href; }
    else visit.hidden = true;
    panel.querySelector('.panel-links').replaceChildren(...neighbours(model, n).map((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = shortName(o.name);
      on(b, 'click', () => select(o, 'node'));
      return b;
    }));
  }
  function reveal(n, source = 'node') {
    const live = shown === n && shownSource === source && !panel.hidden && panel.classList.contains('is-on');
    shownSource = source;
    fillPanel(n);
    clearTimeout(hideTimer);
    hideTimer = 0;
    const restart = panel.hidden || !panel.classList.contains('is-on');
    panel.hidden = false;
    panel.classList.remove('is-fading');
    placePanel(n, source);
    if (live) return;
    if (restart) {
      panel.classList.remove('is-on');
      if (!reduced) void panel.offsetWidth;
    }
    panel.classList.add('is-on');
  }
  function brighten() {
    if (panel.hidden) return;
    clearTimeout(holdTimer);
    holdTimer = 0;
    clearTimeout(hideTimer);
    hideTimer = 0;
    panel.classList.remove('is-fading');
    panel.classList.add('is-on');
  }
  function finishFade() {
    hideTimer = 0;
    if (selected || overPanel || hovered || panel.classList.contains('is-on')) return;
    panel.hidden = true;
    panel.classList.remove('is-fading', 'is-on');
  }
  function beginFade() {
    if (selected || overPanel || hovered || panel.hidden) return;
    clearTimeout(holdTimer);
    holdTimer = 0;
    panel.classList.remove('is-on');
    panel.classList.add('is-fading');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(finishFade, reduced ? 0 : FADE_MS + 80);
  }
  function armHold() {
    if (selected) return;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTimer = 0;
      if (!selected && !overPanel && !hovered) beginFade();
    }, HOLD_MS);
  }
  function noteHover(n, source = 'node') {
    if (hovered === n && (!n || shownSource === source)) return;
    hovered = n;
    host.classList.toggle('pointing', !!n);
    lastInteraction = performance.now();
    paint();
    if (n) {
      clearTimeout(holdTimer);
      holdTimer = 0;
      if (!document.getElementById('editor').hidden) return;   // editing: keep the view clear
      reveal(n, source);
      return;
    }
    if (selected && shown && shown !== selected) {
      // looked at another project, then went somewhere else: let go of the
      // clicked one too, rather than jumping back to it
      selected = null;
      if (here) here.textContent = 'THE SOURCE';
      paint();
    }
    if (selected) {
      clearTimeout(holdTimer);
      holdTimer = 0;
      reveal(selected, selectedSource);
      return;
    }
    if (!overPanel && !panel.hidden) armHold();
  }
  function select(n, source = 'node') {
    selected = n;
    selectedSource = source;
    clearTimeout(holdTimer);
    holdTimer = 0;
    clearTimeout(hideTimer);
    hideTimer = 0;
    reveal(n, source);
    if (here) here.textContent = shortName(n.name);
    paint();
    lastInteraction = performance.now();
  }
  function deselect() {
    selected = null;
    shown = null;
    overPanel = false;
    clearTimeout(holdTimer);
    holdTimer = 0;
    clearTimeout(hideTimer);
    hideTimer = 0;
    panel.classList.remove('is-on', 'is-fading');
    panel.hidden = true;
    panel.style.left = '';
    panel.style.top = '';
    panel.style.left = '';
    panel.style.top = '';
    if (here) here.textContent = 'THE SOURCE';
    paint();
  }
  on(panel, 'pointerenter', () => {
    overPanel = true;
    brighten();
  });
  on(panel, 'pointerleave', (ev) => {
    overPanel = false;
    if (hovered && !renderer.domElement.contains(ev.relatedTarget)) noteHover(null);
    requestAnimationFrame(() => {
      if (selected || overPanel || hovered) return;
      beginFade();
    });
  });

  on(panel.querySelector('.panel-close'), 'click', () => deselect());

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickNode = createPicker({
    renderer, camera, scene, pickables, nodes: model.nodes, labelFor,
  });
  const pick = (ev) => pickNode(ev.clientX, ev.clientY);

  /* ---------- rabbit holes: small portals next to Mars ---------- */
  // Each one opens a page on top of the map. Offsets are from Mars's cube.
  const marsNode = model.nodes.find((n) => n.name === 'Mars Robertson');
  const HOLES = [
    { href: 'rabbit-hole/', title: 'A rabbit hole to explore', date: '24 December 2026',
      hint: 'click to fall in', at: [4.6, 2.2], color: 0xb67bff, ring: NEON, rgb: '182, 123, 255' },
    { href: 'hiring/', title: 'Hiring: vibes wanted', date: 'Open call',
      hint: 'click to fall in', at: [-2.0, -5.1], color: 0xc8102e, ring: 0xffffff, rgb: '255, 74, 94',
      solid: true },   // its own daylight palette: opaque, not see-through
  ];
  const holes = marsNode ? HOLES.map((cfg) => {
    const group = new THREE.Group();
    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.9, 16, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    const rings = [
      new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.05, 8, 72), new THREE.MeshBasicMaterial({ color: cfg.color })),
      new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.03, 8, 72),
        new THREE.MeshBasicMaterial({ color: cfg.ring, transparent: true, opacity: 0.6 })),
    ];
    rings[1].rotation.x = 1.1;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color: cfg.color, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(5.5);
    group.add(new THREE.Mesh(new THREE.SphereGeometry(0.85, 32, 16), new THREE.MeshBasicMaterial({ color: 0x000000 })),
      ...rings, halo, hit);
    group.position.set(marsNode.pos.x + cfg.at[0], marsNode.pos.y + cfg.at[1], marsNode.pos.z);
    scene.add(group);
    return { cfg, hit, rings, halo };
  }) : [];
  const holeTip = document.createElement('a');
  holeTip.className = 'hole-tip';
  holeTip.hidden = true;
  document.body.append(holeTip);
  trash.push(holeTip);
  const holeRay = new THREE.Raycaster();
  const holeNdc = new THREE.Vector2();
  const overHole = (x, y) => {
    if (!holes.length || !editor.hidden) return null;
    const r = renderer.domElement.getBoundingClientRect();
    holeNdc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    holeRay.setFromCamera(holeNdc, camera);
    return holes.find((h) => holeRay.intersectObject(h.hit, false).length > 0) || null;
  };
  // Clicking falls into the hole: the page opens on top, see-through, growing
  // out of the portal in a circle. The map keeps running behind it.
  const holeBox = document.createElement('div');
  holeBox.className = 'hole-box';
  holeBox.hidden = true;
  holeBox.innerHTML = '<div class="hole-sheet"><button class="hole-close" type="button" aria-label="Close">×</button>'
    + '<iframe></iframe></div>';
  document.body.append(holeBox);
  trash.push(holeBox);
  const holeFrame = holeBox.querySelector('iframe');
  const closeHole = () => {
    if (holeBox.hidden || holeBox.classList.contains('is-closing')) return;
    holeBox.classList.remove('is-open');
    holeBox.classList.add('is-closing');
    setTimeout(() => { holeBox.hidden = true; holeBox.classList.remove('is-closing'); }, reduced ? 0 : 420);
  };
  let tipHole = null;
  const openHole = (h, x, y) => {
    showHole(null);
    holeBox.style.setProperty('--hx', `${x}px`);
    holeBox.style.setProperty('--hy', `${y}px`);
    holeBox.style.setProperty('--hc', h.cfg.rgb);
    holeBox.classList.toggle('is-solid', !!h.cfg.solid);
    const src = `${h.cfg.href}?embed`;
    if (holeFrame.getAttribute('src') !== src) holeFrame.src = src;
    holeFrame.title = h.cfg.title;
    holeBox.hidden = false;
    holeBox.classList.remove('is-closing');
    void holeBox.offsetWidth;
    holeBox.classList.add('is-open');
    holeBox.querySelector('.hole-close').focus({ preventScroll: true });
  };
  on(holeBox, 'click', (ev) => { if (ev.target === holeBox) closeHole(); });
  on(holeBox.querySelector('.hole-close'), 'click', closeHole);
  on(window, 'keydown', (ev) => { if (ev.key === 'Escape' && !holeBox.hidden) closeHole(); });
  on(window, 'message', (ev) => { if (ev.data === 'rabbit-hole:close') closeHole(); });
  on(holeTip, 'click', (ev) => { ev.preventDefault(); if (tipHole) openHole(tipHole, ev.clientX, ev.clientY); });
  const showHole = (h, x, y) => {
    if (h !== tipHole) {
      tipHole = h;
      holeTip.hidden = !h;
      renderer.domElement.style.cursor = h ? 'pointer' : '';
      if (h) {
        holeTip.href = h.cfg.href;
        holeTip.style.setProperty('--hc', h.cfg.rgb);
        holeTip.innerHTML = `<small>${h.cfg.date}</small><b>${h.cfg.title}</b><span>${h.cfg.hint}</span>`;
      }
    }
    if (h) {
      holeTip.style.left = `${Math.min(x + 18, innerWidth - 240)}px`;
      holeTip.style.top = `${Math.max(y - 70, 8)}px`;
    }
  };

  // Heading from a project to its info box can cross other projects. Inside the
  // corridor between the two (the hull of the project, its label and the box,
  // plus 10px) the box stays put, unless the pointer rests on another project.
  const CORRIDOR_PAD = 10;
  const CORRIDOR_REST = 450;   // ms resting on another project before it takes over
  let lastMove = 0;
  const hullOf = (pts) => {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
      hi.push(p);
    }
    return { h: lo.slice(0, -1).concat(hi.slice(0, -1)), cross };
  };
  const corners = (l, t, r, b, out) => {
    const d = CORRIDOR_PAD;
    out.push([l - d, t - d], [r + d, t - d], [r + d, b + d], [l - d, b + d]);
  };
  const onTheWayToPanel = (x, y, over) => {
    if (!shown || panel.hidden || shownSource !== 'node') return false;
    if (over && performance.now() - lastMove > CORRIDOR_REST) return false;
    const pts = [];
    const pr = panel.getBoundingClientRect();
    corners(pr.left, pr.top, pr.right, pr.bottom, pts);
    const pt = toScreen(shown.pos);
    if (pt.ok) {
      camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const edge = toScreen(above.copy(shown.pos).addScaledVector(camRight, shown.size * shown.k * 0.65));
      const r = edge.ok ? Math.max(20, Math.abs(edge.x - pt.x)) : 26;
      corners(pt.x - r, pt.y - r, pt.x + r, pt.y + r, pts);
    }
    const lab = labelFor.get(shown);
    if (lab && lab.offsetParent) {
      const lr = lab.getBoundingClientRect();
      corners(lr.left, lr.top, lr.right, lr.bottom, pts);
    }
    const { h, cross } = hullOf(pts);
    for (let i = 0; i < h.length; i++) if (cross(h[i], h[(i + 1) % h.length], [x, y]) < 0) return false;
    return true;
  };

  let down = null, pointer = null;
  const refreshHover = () => {
    if (!pointer || down || drag) return;
    if (!holeBox.hidden) {                       // the rabbit hole is open on top
      if (hovered) noteHover(null);
      showHole(null);
      return;
    }
    const n = pickNode(pointer.x, pointer.y);
    if (n !== shown && onTheWayToPanel(pointer.x, pointer.y, n)) return;   // heading for the box
    noteHover(n);
    showHole(n ? null : overHole(pointer.x, pointer.y), pointer.x, pointer.y);
  };
  on(renderer.domElement, 'pointerdown', (ev) => {
    flight = null;
    lastInteraction = performance.now();
    pointer = { x: ev.clientX, y: ev.clientY };
    const n = editor.hidden ? null : pick(ev);
    if (n ? beginEdit(n, ev) : beginShellEdit(ev)) { ev.stopPropagation(); down = null; return; }
    down = { x: ev.clientX, y: ev.clientY };
  }, { capture: true });
  on(renderer.domElement, 'pointerup', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    const click = down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5;
    down = null;
    if (click) {
      const n = pick(ev);
      if (n) select(n);
      else if (overHole(ev.clientX, ev.clientY)) { openHole(overHole(ev.clientX, ev.clientY), ev.clientX, ev.clientY); return; }
      else if (!editClick(ev)) deselect();
    }
    refreshHover();
  });
  on(renderer.domElement, 'pointermove', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    lastMove = performance.now();
    refreshHover();
  });
  on(renderer.domElement, 'pointerleave', (ev) => {
    pointer = null;
    // onto the info box: keep what it shows (with a project clicked, it used to
    // jump back to that one the moment the pointer reached the box)
    if (hovered && !panel.contains(ev.relatedTarget)) noteHover(null);
    showHole(null);
  });
  /* ---------- editor (E): move · size, status, sphere, cigar ----------
     Projects   drag to move; scroll over one to resize (outline thickens).
     status     click a project: active -> back burner -> discontinued -> finished.
     sphere /   press on the map and drag to draw one (sphere: drag out the radius;
     cigar      cigar: drag from one end to the other). A click makes a default one.
     Shapes     drag to move (the projects inside come along; Shift: the shape only).
                Click one to pick it, then over it: scroll = size, Alt+scroll =
                length, Shift+scroll or [ ] = rotate, Backspace = remove.
     A project belongs to a shape when its centre is inside it. */
  const editor = document.getElementById('editor');
  const editorText = editor.querySelector('.ed-json');
  const selInfo = editor.querySelector('.ed-wow-sel');
  let drag = null;
  let wtool = 'move';
  const plane = new THREE.Plane();
  const MAP = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);    // the map lies flat at z = 0
  const hitPoint = new THREE.Vector3();
  const round = (v) => Math.round(v * 1000) / 1000;
  const byName = new Map(model.nodes.map((n) => [n.name, n]));

  /* shells: the group shapes */
  const SHELL = 0x9fffc8;
  const shells = [];
  const shellPicks = [];
  let curShell = null;
  const Z_AXIS = new THREE.Vector3(0, 0, 1);
  const seg = new THREE.Vector3(), rel = new THREE.Vector3(), mid = new THREE.Vector3(), loc = new THREE.Vector3();
  const lengthOf = (s) => (s.shape === 'cigar' ? s.L : 0);
  const makeShell = (o) => ({
    shape: o.shape === 'cigar' ? 'cigar' : 'sphere',
    center: new THREE.Vector3().fromArray(o.center || [0, 0, 0]),
    R: Math.max(0.5, Number(o.radius) || 6),
    L: Math.max(0, Number(o.length ?? (o.shape === 'cigar' ? 12 : 0)) || 0),
    angle: Number(o.angle) || 0,
  });
  const distToSegment = (p, a, b) => {
    seg.subVectors(b, a);
    const len2 = seg.lengthSq();
    const t = len2 ? THREE.MathUtils.clamp(rel.subVectors(p, a).dot(seg) / len2, 0, 1) : 0;
    return mid.copy(a).addScaledVector(seg, t).distanceTo(p);
  };
  // Is a point inside the shape? Local frame: the cigar's axis is local y.
  function contains(s, p) {
    loc.subVectors(p, s.center).applyAxisAngle(Z_AXIS, -s.angle);
    const L = lengthOf(s);
    const y = THREE.MathUtils.clamp(loc.y, -L / 2, L / 2);
    return Math.hypot(loc.x, loc.y - y, loc.z) <= s.R;
  }
  const membersOf = (s) => model.nodes.filter((n) => contains(s, n.pos));
  // Drafts from the first version stored members only: wrap a shape around them once.
  function fromMembers(g) {
    const M = (g.members || []).map((nm) => byName.get(nm)).filter(Boolean);
    if (!M.length) return null;
    const reach = (n) => n.size * n.k * 0.9 + 1.4;
    let A = M[0].pos, B = M[0].pos, R = 0;
    if (g.shape === 'cigar' && M.length > 1) {
      let far = -1;
      for (let i = 0; i < M.length; i++) for (let j = i + 1; j < M.length; j++) {
        const d = M[i].pos.distanceToSquared(M[j].pos);
        if (d > far) { far = d; A = M[i].pos; B = M[j].pos; }
      }
      for (const n of M) R = Math.max(R, distToSegment(n.pos, A, B) + reach(n));
      return makeShell({ shape: 'cigar', center: A.clone().add(B).multiplyScalar(0.5).toArray(), radius: R,
        length: A.distanceTo(B), angle: Math.atan2(-(B.x - A.x), B.y - A.y) });
    }
    const c = new THREE.Box3().setFromPoints(M.map((n) => n.pos)).getCenter(new THREE.Vector3());
    for (const n of M) R = Math.max(R, n.pos.distanceTo(c) + reach(n));
    return makeShell({ shape: 'sphere', center: c.toArray(), radius: R });
  }
  // Rings around the axis and a few meridians: reads as a sphere / cigar
  // without the noise of a full wireframe.
  function outline(R, L) {
    const rho = (y) => (Math.abs(y) <= L / 2 ? R : Math.sqrt(Math.max(0, R * R - (Math.abs(y) - L / 2) ** 2)));
    const top = L / 2 + R;
    const v = [];
    for (let i = 1; i < 6; i++) {
      const y = -top + (2 * top * i) / 6, r = rho(y);
      for (let j = 0; j < 48; j++) {
        const a0 = (j / 48) * Math.PI * 2, a1 = ((j + 1) / 48) * Math.PI * 2;
        v.push(Math.cos(a0) * r, y, Math.sin(a0) * r, Math.cos(a1) * r, y, Math.sin(a1) * r);
      }
    }
    for (let m = 0; m < 6; m++) {
      const ph = (m / 6) * Math.PI;
      for (let i = 0; i < 40; i++) {
        const y0 = -top + (2 * top * i) / 40, y1 = -top + (2 * top * (i + 1)) / 40;
        for (const sg of [1, -1]) {
          v.push(sg * Math.cos(ph) * rho(y0), y0, sg * Math.sin(ph) * rho(y0),
            sg * Math.cos(ph) * rho(y1), y1, sg * Math.sin(ph) * rho(y1));
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    return g;
  }
  function dropShellObj(s) {
    if (!s.obj) return;
    scene.remove(s.obj);
    s.obj.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    shellPicks.splice(shellPicks.indexOf(s.fill), 1);
    s.obj = null;
  }
  function drawShell(s) {                       // rebuild: after a change of size or length
    dropShellObj(s);
    const L = lengthOf(s);
    const g = new THREE.Group();
    const fill = new THREE.Mesh(
      L > 1e-6 ? new THREE.CapsuleGeometry(s.R, L, 8, 32) : new THREE.SphereGeometry(s.R, 32, 16),
      new THREE.MeshBasicMaterial({ color: SHELL, transparent: true, opacity: 0.03, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    fill.userData.shell = s;
    const wire = new THREE.LineSegments(outline(s.R, L), new THREE.LineBasicMaterial({ color: SHELL, transparent: true, opacity: 0.2, depthWrite: false }));
    g.add(fill, wire);
    Object.assign(s, { obj: g, fill, wire });
    shellPicks.push(fill);
    scene.add(g);
    placeShell(s);
    lookShell(s);
  }
  function placeShell(s) {                      // cheap: after a move or a turn
    s.obj.position.copy(s.center);
    s.obj.rotation.set(0, 0, s.angle);
    s.obj.updateMatrixWorld();
  }
  function lookShell(s) {
    if (!s.obj) return;
    const on = s === curShell;
    s.fill.material.opacity = on ? 0.07 : 0.03;
    s.wire.material.opacity = on ? 0.6 : 0.2;
  }
  function showSel() {
    if (!selInfo) return;
    if (!curShell) { selInfo.hidden = true; return; }
    const inside = membersOf(curShell).map((n) => shortName(n.name));
    selInfo.hidden = false;
    selInfo.textContent = `${curShell.shape} · ${inside.length ? inside.join(' · ') : 'empty: drag projects into it'}`;
  }
  function setCur(s) {
    const was = curShell;
    curShell = s;
    if (was) lookShell(was);
    if (s) lookShell(s);
    showSel();
  }
  function removeShell(s) {
    dropShellObj(s);
    shells.splice(shells.indexOf(s), 1);
    if (curShell === s) setCur(null);
  }
  function loadShells(list) {
    for (const s of [...shells]) removeShell(s);
    for (const g of list || []) {
      const s = Array.isArray(g.center) ? makeShell(g) : fromMembers(g);
      if (!s) continue;
      shells.push(s);
      drawShell(s);
    }
  }
  loadShells(groupsIn);
  const aim = (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  // All shapes under the pointer; the innermost (smallest) one wins a click.
  const shellsUnder = (ev) => {
    aim(ev);
    return [...new Set(ray.intersectObjects(shellPicks, false).map((h) => h.object.userData.shell))];
  };
  const shellUnder = (ev) => shellsUnder(ev).sort((a, b) => a.R + lengthOf(a) - b.R - lengthOf(b))[0] || null;
  const onMap = (ev) => { aim(ev); return ray.ray.intersectPlane(MAP, hitPoint); };

  /* draft, export, undo */
  const snapshot = () => ({
    layout: Object.fromEntries(model.nodes.map((n) => [n.name, { pos: n.pos.toArray().map(round), size: Math.round(n.k * 100) / 100 }])),
    status: Object.fromEntries(model.nodes.filter((n) => n.status !== n.status0).map((n) => [n.name, n.status])),
    groups: shells.map((s) => ({
      shape: s.shape,
      center: s.center.toArray().map(round),
      radius: round(s.R),
      ...(s.shape === 'cigar' ? { length: round(s.L) } : {}),
      angle: round(s.angle),
      members: membersOf(s).map((n) => n.name),
    })),
  });
  const exportText = () => {
    const snap = snapshot();
    const rows = (o) => Object.entries(o).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
    return `{\n  "layout": {\n${rows(snap.layout)}\n  },\n  "status": {\n${rows(snap.status)}\n  },\n  "groups": [\n${snap.groups.map((g) => `    ${JSON.stringify(g)}`).join(',\n')}\n  ]\n}`;
  };
  const showEditor = () => {
    editor.hidden = false;
    if (!selected) { clearTimeout(holdTimer); holdTimer = 0; panel.hidden = true; panel.classList.remove('is-on', 'is-fading'); }
    editorText.hidden = false;
    editorText.value = exportText();
  };
  const saveDraft = () => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot())); } catch { /* private mode */ }
    if (!editor.hidden) editorText.value = exportText();
    showSel();
  };
  const history = [];
  const remember = () => {
    history.push(JSON.stringify(snapshot()));
    if (history.length > 80) history.shift();
  };
  function undo() {
    const raw = history.pop();
    if (!raw) return;
    drag = null;
    controls.enabled = true;
    const snap = JSON.parse(raw);
    for (const n of model.nodes) {
      const row = snap.layout?.[n.name];
      if (row && Array.isArray(row.pos)) n.pos.set(row.pos[0], row.pos[1], row.pos[2]);
      if (row?.size) n.k = row.size;
      n.status = snap.status?.[n.name] || n.status0;
      applyStatus(n);
    }
    loadShells(snap.groups);
    setCur(null);
    paint();
    saveDraft();
  }

  /* tools */
  const wtoolButtons = [...editor.querySelectorAll('[data-wtool]')];
  const setWtool = (t) => {
    wtool = t;
    for (const b of wtoolButtons) b.classList.toggle('on', b.dataset.wtool === t);
  };
  for (const b of wtoolButtons) on(b, 'click', () => { setWtool(b.dataset.wtool); setCur(null); });
  setWtool('move');

  // Draw a new shape: press, drag, release. A plain click makes a default one.
  function startCreate(ev) {
    if (!onMap(ev)) return false;
    remember();
    const s = makeShell({ shape: wtool, center: hitPoint.toArray(), radius: wtool === 'cigar' ? 4 : 6 });
    shells.push(s);
    drawShell(s);
    setCur(s);
    drag = { kind: 'create', s, start: hitPoint.clone(), x0: ev.clientX, y0: ev.clientY };
    controls.enabled = false;
    return true;
  }
  // Press on a project.
  function beginEdit(n, ev) {
    if (ev.shiftKey || editor.hidden || ev.button !== 0) return false;
    ev.preventDefault();
    if (wtool === 'sphere' || wtool === 'cigar') return startCreate(ev);
    remember();
    if (wtool === 'status') {
      n.status = STATUS_CYCLE[(STATUS_CYCLE.indexOf(n.status) + 1) % STATUS_CYCLE.length];
      applyStatus(n);
      if (shown === n) fillPanel(n);
      saveDraft();
      return true;
    }
    controls.enabled = false;
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), n.pos);
    aim(ev);
    const hit = ray.ray.intersectPlane(plane, hitPoint);
    drag = { kind: 'node', n, offset: hit ? n.pos.clone().sub(hit) : new THREE.Vector3() };
    return true;
  }
  // Press on empty space or on a shape (no project under the pointer).
  function beginShellEdit(ev) {
    if (editor.hidden || ev.button !== 0) return false;
    if (wtool === 'sphere' || wtool === 'cigar') { ev.preventDefault(); return startCreate(ev); }
    if (wtool !== 'move') return false;
    const s = shellUnder(ev);
    if (!s || !onMap(ev)) return false;
    ev.preventDefault();
    remember();
    setCur(s);
    const hit = hitPoint.clone();
    drag = {
      kind: 'shell', s, offset: s.center.clone().sub(hit),
      carry: ev.shiftKey ? [] : membersOf(s).map((n) => ({ n, offset: n.pos.clone().sub(hit) })),
    };
    controls.enabled = false;
    return true;
  }
  // Click (no drag) on empty space while editing: pick the shape there, or none.
  function editClick(ev) {
    if (editor.hidden) return false;
    setCur(shellUnder(ev));
    return !!curShell;
  }
  // Scroll while editing: over a project resizes it (sticky while the wheel
  // keeps turning); over the picked shape: size, Alt = length, Shift = rotate.
  let wheelTarget = null, wheelAt = 0, wheelSave = 0;
  function wheelEdit(ev) {
    const now = performance.now();
    const fresh = now - wheelAt >= 400;
    const d = ev.deltaY || ev.deltaX;
    if (!d) return false;
    let target = !fresh && wheelTarget;
    if (!target) {
      // Alt / Shift only mean something for shapes: with one picked, they
      // reach it even over a project inside it.
      const overCur = curShell && shellsUnder(ev).includes(curShell);
      target = overCur && (ev.altKey || ev.shiftKey) ? curShell : pick(ev) || (overCur ? curShell : null);
    }
    if (!target) return false;
    if (target !== wheelTarget || fresh) remember();
    wheelTarget = target;
    wheelAt = now;
    const f = d < 0 ? 1.07 : 1 / 1.07;
    if (target.shape) {
      const s = target;
      if (ev.shiftKey) { s.angle += d < 0 ? 0.07 : -0.07; placeShell(s); }
      else {
        if (ev.altKey && s.shape === 'cigar') s.L = THREE.MathUtils.clamp(s.L * f, 0.5, 600);
        else { s.R = THREE.MathUtils.clamp(s.R * f, 0.8, 300); s.L *= f; }
        drawShell(s);
      }
    } else {
      target.k = THREE.MathUtils.clamp(target.k * f, SIZE_MIN, SIZE_MAX);
      paint();
    }
    clearTimeout(wheelSave);
    wheelSave = setTimeout(saveDraft, 250);
    return true;
  }

  on(window, 'pointermove', (ev) => {
    if (!drag) return;
    if (drag.kind === 'node') {
      aim(ev);
      if (!ray.ray.intersectPlane(plane, hitPoint)) return;
      drag.n.pos.copy(hitPoint).add(drag.offset);
      return;
    }
    if (!onMap(ev)) return;
    if (drag.kind === 'shell') {
      drag.s.center.copy(hitPoint).add(drag.offset);
      placeShell(drag.s);
      for (const c of drag.carry) c.n.pos.copy(hitPoint).add(c.offset);
      return;
    }
    // drawing a new shape
    const { s, start } = drag;
    if (Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 6) return;
    const len = start.distanceTo(hitPoint);
    if (s.shape === 'sphere') s.R = Math.max(1, len);
    else {
      s.center.copy(start).add(hitPoint).multiplyScalar(0.5);
      s.L = len;
      s.angle = Math.atan2(-(hitPoint.x - start.x), hitPoint.y - start.y);
      s.R = THREE.MathUtils.clamp(len * 0.22, 2.5, 10);
    }
    drawShell(s);
  });
  on(window, 'pointerup', () => {
    if (!drag) return;
    const made = drag.kind === 'create' ? drag.s : null;
    drag = null;
    controls.enabled = true;
    if (made) { setWtool('move'); setCur(made); }    // drawn: now move, size and turn it
    saveDraft();
  });
  on(editor.querySelector('.ed-copy'), 'click', async () => {
    editorText.select();
    try { await navigator.clipboard.writeText(editorText.value); } catch { document.execCommand('copy'); }
  });
  on(editor.querySelector('.ed-discard'), 'click', () => {
    if (!confirm('Throw away your unsaved arrangement?')) return;
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    location.reload();
  });
  on(editor.querySelector('.ed-close'), 'click', () => { editor.hidden = true; setCur(null); });
  on(window, 'keydown', (e) => {
    if (e.target.closest?.('textarea, input')) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      undo();
      return;
    }
    if (curShell && !editor.hidden) {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        remember();
        removeShell(curShell);
        saveDraft();
        return;
      }
      if (e.key === '[' || e.key === ']') {
        remember();
        curShell.angle += (e.key === ']' ? -1 : 1) * (Math.PI / 12);
        placeShell(curShell);
        saveDraft();
        return;
      }
    }
    if (e.key === 'e' || e.key === 'E') {
      if (editor.hidden) showEditor(); else { editor.hidden = true; setCur(null); }
      return;
    }
    if (e.key === 'Escape') {
      if (curShell) { setCur(null); return; }
      if (!editor.hidden) { editor.hidden = true; return; }
      deselect();
      flyHome(0.7);
    }
  });

  function layoutLabels() {
    for (const n of model.nodes) {
      const el = labelFor.get(n);
      above.copy(n.pos);
      above.y += n.size * 0.5 * n.obj.scale.y;
      const tip = toScreen(above);
      if (!tip.ok) { el.style.visibility = 'hidden'; continue; }
      el.style.visibility = '';
      el.style.transform = `translate3d(${tip.x.toFixed(1)}px, ${tip.y.toFixed(1)}px, 0) translate(-50%, calc(-100% - 2px))`;
    }
  }

  let last = performance.now();
  const at = new THREE.Vector3();
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (flight) {
      const k = Math.min(1, (now - flight.start) / (flight.dur * 1000));
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(flight.p0, flight.p1, e);
      controls.target.lerpVectors(flight.t0, flight.t1, e);
      if (k >= 1) flight = null;
      pendingZoom = 0;
      wantDist = camera.position.distanceTo(controls.target);
    } else easeZoom();
    controls.autoRotate = spinOn && !reduced && !selected && !hovered && !flight && now - lastInteraction > 7000;
    controls.update();
    const motion = spinOn && !reduced && !document.hidden ? 1 : 0;
    const t = now / 1000;
    for (const n of model.nodes) {
      n.obj.rotation.y += n.spin * dt * motion;
      if (n.heart) {
        const beat = 1 + Math.pow(Math.max(0, Math.sin(t * 2.2)), 12) * 0.22;
        n.heart.scale.setScalar(beat);
        n.heartGlow.scale.setScalar(7 * beat);
      }
    }
    scene.updateMatrixWorld();
    layoutLabels();
    refreshHover();
    if (shown && !panel.hidden && !overPanel) placePanel(shown, shownSource);
    if (bottom.visible) {
      const live = !reduced && !document.hidden ? 1 : 0;
      const floorY = FLOOR_Y + 0.08;
      for (const r of ripples) {
        const p = (t * 0.04 * live + r.userData.phase) % 1;     // slow, calm ripples
        r.position.set(core.pos.x, floorY, core.pos.z);
        r.scale.setScalar(0.4 + Math.pow(p, 1.7) * 380);
        r.material.opacity = (1 - p) * (1 - p) * 0.55;
      }
    }
    holes.forEach((h, i) => {
      h.rings[0].rotation.y += dt * 0.9 * motion;
      h.rings[1].rotation.z += dt * 0.6 * motion;
      h.halo.material.opacity = 0.42 + Math.sin(t * 1.3 + i * 1.7) * 0.12 * motion;
    });
    for (const a of agents) {
      a.t += a.dir * a.speed * dt * motion;
      if (a.t > 1 || a.t < 0) { a.dir *= -1; a.t = THREE.MathUtils.clamp(a.t, 0, 1); }
      a.edge.curve.getPoint(a.t, a.s.position);
    }
    composer.render();
  }

  on(window, 'resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    bloom.setSize(innerWidth, innerHeight);
    for (const m of fatMats) m.resolution.set(innerWidth, innerHeight);
  });

  paint();
  raf = requestAnimationFrame(frame);
  const shot = () => ({
    pos: camera.position.toArray(),
    target: controls.target.toArray(),
    up: camera.up.toArray(),
    nodes: Object.fromEntries(model.nodes.map((n) => [n.name, n.pos.toArray()])),
  });
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
    clearTimeout(holdTimer);
    clearTimeout(hideTimer);
    panel.classList.remove('is-on', 'is-fading');
    panel.hidden = true;
    panel.style.left = '';
    panel.style.top = '';
    ac.abort();
    controls.dispose();
    scene.traverse((o) => {
      o.geometry?.dispose?.();
      for (const m of [].concat(o.material || [])) m.dispose?.();
    });
    composer.dispose?.();
    renderer.dispose();
    renderer.domElement.remove();
    document.body.classList.remove('wow-on');
    for (const el of trash) el.remove();
  };
  stop.shot = shot;
  stop.pause = () => {
    running = false;
    cancelAnimationFrame(raf);
    renderer.domElement.style.pointerEvents = 'none';
  };
  stop.setBottom = (on) => { bottom.visible = !!on; };
  stop.setRotate = (on) => {
    spinOn = !!on;
    if (!spinOn) controls.autoRotate = false;
  };
  stop.reset = () => { deselect(); flyHome(0.8); };
  return stop;
}
