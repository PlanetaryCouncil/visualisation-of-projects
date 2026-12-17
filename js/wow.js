// Wow mode, inspired by the first commit: a floor, a heart in Planetary
// Council, bloom, and the side index. The workable map does not load this.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createPicker } from './hover.js?v=51';

const STATUS_COLOR = {
  active: 0x39ff88,
  'awaiting-deployment': 0xffc857,
  done: 0x5ce1ff,
  'for-sale': 0xff5c8a,
};
const NEON = 0x39ff88;
const LOVE = 0xff3b3b;
const FLOOR_Y = -18;
const HOME = { pos: new THREE.Vector3(10, 26, 112), target: new THREE.Vector3(0, 6, -8) };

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

export async function startWow(model, { neighbours, shortName, statusLabel, view, bottomOn, rotateOn }) {
  let spinOn = !!rotateOn;
  document.getElementById('stage').hidden = false;
  document.body.classList.add('wow-on');
  const hereEl = document.getElementById('here');
  if (hereEl) hereEl.textContent = 'THE MULTIVERSE';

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
  if (view?.nodes) {
    for (const n of model.nodes) {
      const p = view.nodes[n.name];
      if (Array.isArray(p) && p.length === 3) n.pos = new THREE.Vector3(p[0], p[1], p[2]);
    }
  } else {
    try {
      const draft = JSON.parse(localStorage.getItem('projects-multiverse:draft-v3') || 'null');
      const layout = draft?.layout;
      if (layout) {
        for (const n of model.nodes) {
          const p = layout[n.name]?.pos;
          if (Array.isArray(p) && p.length === 3) n.pos = new THREE.Vector3(p[0], p[1], p[2]);
        }
      }
    } catch { /* private mode */ }
  }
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
    m.position.set(core.pos.x, core.pos.y, core.pos.z);
    m.userData.phase = i / 8;
    bottom.add(m);
    ripples.push(m);
  }

  const pickables = [];
  for (const n of model.nodes) {
    const color = new THREE.Color(n.isCore ? NEON : STATUS_COLOR[n.status] || NEON);
    const size = 2.6;
    n.size = size;
    const g = new THREE.Group();
    g.position.copy(n.pos);
    n.pos = g.position;
    const box = new THREE.BoxGeometry(size, size, size);
    const face = new THREE.Mesh(box, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    face.userData.node = n;
    pickables.push(face);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(size * 2.2);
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
    n.spin = (Math.random() - 0.5) * 0.22;
    g.rotation.y = Math.random() * Math.PI;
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
    ev.preventDefault();
    ev.stopPropagation();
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

  const matches = (n) => !activeTag || (n.tags || []).includes(activeTag);
  function paint() {
    const focus = hovered || selected;
    for (const n of model.nodes) {
      const on = matches(n) && (!focus || n === focus || model.links.some((l) => (l.a === n && l.b === focus) || (l.b === n && l.a === focus)));
      const v = on ? 1 : 0.12;
      for (const { m, base } of n.mats) m.opacity = base * v;
      n.obj.scale.setScalar(n === focus ? 1.12 : 1);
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
  const HOLD_MS = 10000;
  const FADE_MS = 1100;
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
        const edge = toScreen(above.copy(n.pos).addScaledVector(camRight, n.size * 0.65));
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
      reveal(n, source);
      return;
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
    if (here) here.textContent = 'THE MULTIVERSE';
    paint();
  }
  on(panel, 'pointerenter', () => {
    overPanel = true;
    brighten();
  });
  on(panel, 'pointerleave', () => {
    overPanel = false;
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
  let down = null, pointer = null;
  const refreshHover = () => {
    if (!pointer || down || drag) return;
    noteHover(pickNode(pointer.x, pointer.y));
  };
  on(renderer.domElement, 'pointerdown', (ev) => {
    flight = null;
    lastInteraction = performance.now();
    pointer = { x: ev.clientX, y: ev.clientY };
    const n = editor.hidden ? null : pick(ev);
    if (n && beginEdit(n, ev)) { ev.stopPropagation(); down = null; return; }
    down = { x: ev.clientX, y: ev.clientY };
  }, { capture: true });
  on(renderer.domElement, 'pointerup', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    const click = down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5;
    down = null;
    if (click) {
      const n = pick(ev);
      if (n) select(n);
      else deselect();
    }
    refreshHover();
  });
  on(renderer.domElement, 'pointermove', (ev) => {
    pointer = { x: ev.clientX, y: ev.clientY };
    refreshHover();
  });
  on(renderer.domElement, 'pointerleave', () => {
    pointer = null;
    if (hovered) noteHover(null);
  });
  const editor = document.getElementById('editor');
  const editorText = editor.querySelector('.ed-json');
  const DRAFT_KEY = 'projects-multiverse:draft-v3';
  let drag = null;
  const plane = new THREE.Plane();
  const hitPoint = new THREE.Vector3();
  const round = (v) => Math.round(v * 1000) / 1000;
  const snapshot = () => ({
    layout: Object.fromEntries(model.nodes.map((n) => [n.name, { pos: n.pos.toArray().map(round), size: 1 }])),
    lines: [],
    standalone: [],
  });
  const exportText = () => {
    const rows = Object.entries(snapshot().layout).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n');
    return `{\n  "layout": {\n${rows}\n  },\n  "part_of": {},\n  "connects_to": {},\n  "standalone": []\n}`;
  };
  const showEditor = () => { editor.hidden = false; editorText.value = exportText(); };
  const saveDraft = () => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(snapshot())); } catch { /* private mode */ }
    if (!editor.hidden) editorText.value = exportText();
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
      if (!row || !Array.isArray(row.pos)) continue;
      n.pos.set(row.pos[0], row.pos[1], row.pos[2]);
    }
    saveDraft();
  };
  const aim = (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  };
  function beginEdit(n, ev) {
    if (ev.shiftKey || editor.hidden || ev.button !== 0) return false;
    ev.preventDefault();
    remember();
    controls.enabled = false;
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), n.pos);
    aim(ev);
    const hit = ray.ray.intersectPlane(plane, hitPoint);
    drag = { n, offset: hit ? n.pos.clone().sub(hit) : new THREE.Vector3() };
    return true;
  }
  on(window, 'pointermove', (ev) => {
    if (!drag) return;
    aim(ev);
    if (!ray.ray.intersectPlane(plane, hitPoint)) return;
    drag.n.pos.copy(hitPoint).add(drag.offset);
  });
  on(window, 'pointerup', () => {
    if (!drag) return;
    drag = null;
    controls.enabled = true;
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
  on(editor.querySelector('.ed-close'), 'click', () => { editor.hidden = true; });
  on(window, 'keydown', (e) => {
    if (e.target.closest?.('textarea, input')) return;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      undo();
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      if (editor.hidden) showEditor(); else editor.hidden = true;
      return;
    }
    if (e.key === 'Escape') {
      if (!editor.hidden) { editor.hidden = true; return; }
      deselect();
      flyHome(0.7);
    }
  });

  function layoutLabels() {
    for (const n of model.nodes) {
      const el = labelFor.get(n);
      above.copy(n.pos);
      above.y += n.size * 0.5;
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
      const split = 0.25;
      const topY = core.pos.y - 0.8;
      const floorY = FLOOR_Y + 0.08;
      for (const r of ripples) {
        const p = (t * 0.085 * live + r.userData.phase) % 1;
        if (p < split) {
          const f = p / split;
          r.position.y = THREE.MathUtils.lerp(topY, floorY, Math.pow(f, 1.15));
          r.scale.setScalar(0.5 + f * 3.0);
          r.material.opacity = Math.sin(Math.min(1, f * 2) * (Math.PI / 2)) * 0.55;
        } else {
          const q = (p - split) / (1 - split);
          r.position.y = floorY;
          r.scale.setScalar(3.5 + Math.pow(q, 1.7) * 380);
          r.material.opacity = (1 - q) * (1 - q) * 0.55;
        }
      }
    }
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
