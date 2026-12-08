// Wow mode, inspired by the first commit: a floor, a heart in Planetary
// Council, bloom, and the side index. The workable map does not load this.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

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
  for (const c of clusters) {
    const members = model.nodes
      .filter((n) => (n.cluster || 'rooms') === c.id)
      .sort((a, b) => a.rank - b.rank);
    const core = members.find((n) => n.isCore);
    const nucleus = core || members[0];
    const ring = members.filter((n) => n !== nucleus);
    const center = new THREE.Vector3(...c.center);
    const tilt = new THREE.Euler(...c.tilt);
    if (nucleus) nucleus.pos = center.clone();
    ring.forEach((n, i) => {
      const a = Math.PI / 2 + (i / ring.length) * Math.PI * 2;
      const v = new THREE.Vector3(
        Math.cos(a) * c.radius,
        Math.sin(a * 2) * c.radius * 0.16,
        Math.sin(a) * c.radius,
      );
      v.applyEuler(tilt);
      n.pos = center.clone().add(v);
    });
    c.vCenter = center;
  }
}

export async function startWow(model, { neighbours, shortName, statusLabel, view, bottomOn }) {
  document.getElementById('stage').hidden = false;
  document.body.classList.add('wow-on');
  const sub = document.querySelector('#stage .brand-sub');
  if (sub) sub.textContent = 'holonic map of projects';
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
    controls.update();
  }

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
    for (const c of clusters) {
      const members = model.nodes.filter((n) => (n.cluster || 'rooms') === c.id && n.pos);
      if (!members.length) continue;
      const acc = new THREE.Vector3();
      for (const n of members) acc.add(n.pos);
      c.vCenter = acc.multiplyScalar(1 / members.length);
    }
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
  const floor = new THREE.PolarGridHelper(70, 24, 10, 80, 0x1a6b3d, 0x0f3d24);
  floor.position.y = FLOOR_Y;
  floor.material.transparent = true;
  floor.material.opacity = 0.34;
  const grid = new THREE.GridHelper(460, 80, 0x0b2a18, 0x0b2a18);
  grid.position.y = FLOOR_Y - 0.05;
  grid.material.transparent = true;
  grid.material.opacity = 0.4;
  bottom.add(floor, grid);

  const ripples = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 96),
      new THREE.MeshBasicMaterial({
        color: NEON, transparent: true, opacity: 0, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(core.pos.x, FLOOR_Y + 0.08, core.pos.z);
    m.userData.phase = i / 4;
    bottom.add(m);
    ripples.push(m);
  }
  {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.7, Math.abs(FLOOR_Y) + core.pos.y - 2, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: NEON, transparent: true, opacity: 0.12,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    beam.position.set(core.pos.x, (FLOOR_Y + core.pos.y) / 2, core.pos.z);
    bottom.add(beam);
  }

  const pickables = [];
  for (const n of model.nodes) {
    const color = new THREE.Color(n.isCore ? NEON : STATUS_COLOR[n.status] || NEON);
    const size = n.isCore ? 4.8 : Math.max(1.7, 2.8 - n.rank * 0.04);
    n.size = size;
    const g = new THREE.Group();
    g.position.copy(n.pos);
    const box = new THREE.BoxGeometry(size, size, size);
    const face = new THREE.Mesh(box, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: n.isCore ? 0.03 : 0.07,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    face.userData.node = n;
    pickables.push(face);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(box),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
    );
    const inner = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(size * 0.38, size * 0.38, size * 0.38)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }),
    );
    inner.rotation.set(0.6, 0.8, 0);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow, color, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    halo.scale.setScalar(size * (n.isCore ? 1.6 : 2.2));
    g.add(face, edges, inner, halo);
    const mats = [
      { m: face.material, base: n.isCore ? 0.03 : 0.07 },
      { m: edges.material, base: 0.95 },
      { m: inner.material, base: 0.55 },
      { m: halo.material, base: 0.28 },
    ];
    if (n.isCore) {
      const heart = new THREE.Mesh(heartGeometry(), new THREE.MeshBasicMaterial({ color: LOVE }));
      const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color: LOVE, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      heartGlow.scale.setScalar(7);
      const twin = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(size, size, size)),
        new THREE.LineBasicMaterial({ color: NEON, transparent: true, opacity: 0.4 }),
      );
      twin.rotation.set(Math.PI / 4, Math.PI / 4, 0);
      g.add(heart, heartGlow, twin);
      inner.visible = false;
      n.heart = heart;
      n.heartGlow = heartGlow;
      n.twin = twin;
      mats.push({ m: twin.material, base: 0.4 });
    }
    n.obj = g;
    n.inner = inner;
    n.mats = mats;
    n.spin = (Math.random() - 0.5) * 0.22;
    g.rotation.y = Math.random() * Math.PI;
    scene.add(g);
  }

  const edges = [];
  const makeEdge = (a, b, kind) => {
    const d = a.pos.distanceTo(b.pos);
    const ctrl = kind === 'branch'
      ? new THREE.Vector3(b.pos.x * 0.2, Math.max(a.pos.y, b.pos.y) + d * 0.15, b.pos.z * 0.2)
      : a.pos.clone().lerp(b.pos, 0.5).add(new THREE.Vector3(0, d * 0.22, 0));
    const curve = new THREE.QuadraticBezierCurve3(a.pos.clone(), ctrl, b.pos.clone());
    const base = kind === 'parent' ? 0.72 : kind === 'sibling' ? 0.4 : 0.1;
    const mat = kind === 'sibling'
      ? new THREE.LineDashedMaterial({ color: NEON, dashSize: 0.65, gapSize: 0.45, transparent: true, opacity: base })
      : new THREE.LineBasicMaterial({ color: kind === 'branch' ? 0x1f8f4d : NEON, transparent: true, opacity: base });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)), mat);
    if (kind === 'sibling') line.computeLineDistances();
    scene.add(line);
    const e = { a, b, kind, curve, line, base };
    edges.push(e);
    return e;
  };
  const tied = new Set();
  for (const l of model.links) {
    if (l.a === core || l.b === core) { tied.add(l.a); tied.add(l.b); }
    makeEdge(l.a, l.b, l.kind === 'parent' ? 'parent' : 'sibling');
  }
  for (const n of model.nodes) if (n !== core && !tied.has(n)) makeEdge(core, n, 'branch');

  const agents = [];
  const agentMat = new THREE.SpriteMaterial({
    map: glow, color: 0xeafff2, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const spawn = (edge) => {
    const s = new THREE.Sprite(agentMat);
    s.scale.setScalar(0.85);
    scene.add(s);
    agents.push({
      s, edge, dir: Math.random() < 0.5 ? 1 : -1, t: Math.random(),
      speed: 0.07 + Math.random() * 0.08,
    });
  };
  for (const e of edges) {
    if (e.kind === 'branch') continue;
    spawn(e);
    if (e.kind === 'parent') spawn(e);
  }

  const labelFor = new Map();
  for (const n of model.nodes) {
    const el = document.createElement('div');
    el.className = 'label show' + (n.isCore ? ' core' : '');
    el.textContent = shortName(n.name);
    labelsEl.append(el);
    trash.push(el);
    labelFor.set(n, el);
  }
  for (const c of clusters) {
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
    const h = document.createElement('h3');
    h.textContent = gr.label;
    indexEl.append(h);
    trash.push(h);
    for (const n of gr.nodes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = '<span class="n"></span><span></span>';
      b.children[0].textContent = String(num++).padStart(2, '0');
      b.children[1].textContent = shortName(n.name);
      on(b, 'click', () => select(n));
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
      activeTag = t;
      for (const x of filtersEl.children) x.setAttribute('aria-pressed', String(x === b));
      paint();
    });
    filtersEl.append(b);
    trash.push(b);
  }

  const live = model.nodes.filter((n) => n.status === 'active').length;
  const statusText = document.getElementById('status-text');
  const statusBar = document.getElementById('status-bar');
  if (statusText) statusText.textContent = `${live}/${model.nodes.length} ROOMS LIVE · ${agents.length} AGENTS`;
  if (statusBar) requestAnimationFrame(() => { statusBar.style.width = `${Math.round((live / model.nodes.length) * 100)}%`; });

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
        btn.classList.toggle('on', n === selected);
        btn.classList.toggle('dim', !matches(n));
      }
    }
  }
  function flyTo(pos, target, dur) {
    flight = {
      p0: camera.position.clone(), t0: controls.target.clone(),
      p1: pos.clone(), t1: target.clone(), start: performance.now(), dur,
    };
  }
  function flyHome(dur) {
    flyTo(HOME.pos, HOME.target, dur);
  }
  function flyToNode(n) {
    const dir = camera.position.clone().sub(controls.target);
    if (dir.length() < 1) dir.set(0, 0.3, 1);
    dir.normalize();
    dir.y = THREE.MathUtils.clamp(dir.y, 0.15, 0.55);
    dir.normalize();
    const dist = n.isCore ? 28 : 16;
    const target = n.pos.clone();
    flyTo(target.clone().add(dir.multiplyScalar(dist)), target, reduced ? 0.01 : 0.7);
  }
  function select(n) {
    selected = n;
    hovered = null;
    panel.hidden = false;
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
      b.addEventListener('click', () => select(o));
      return b;
    }));
    if (here) here.textContent = shortName(n.name);
    paint();
    flyToNode(n);
    lastInteraction = performance.now();
  }
  function deselect() {
    selected = null;
    panel.hidden = true;
    if (here) here.textContent = 'THE MULTIVERSE';
    paint();
  }

  on(panel.querySelector('.panel-close'), 'click', () => { deselect(); flyHome(0.6); });
  on(document.getElementById('btn-reset'), 'click', () => { deselect(); flyHome(0.8); });

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (ev) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    return hit ? hit.object.userData.node : null;
  };
  let down = null;
  on(renderer.domElement, 'pointerdown', (ev) => {
    flight = null;
    lastInteraction = performance.now();
    down = { x: ev.clientX, y: ev.clientY };
  });
  on(renderer.domElement, 'pointerup', (ev) => {
    const click = down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5;
    down = null;
    if (!click) return;
    const n = pick(ev);
    if (n) select(n);
    else deselect();
  });
  on(renderer.domElement, 'pointermove', (ev) => {
    if (down) return;
    const n = pick(ev);
    if (n === hovered) return;
    hovered = n;
    host.classList.toggle('pointing', !!n);
    paint();
  });
  on(window, 'keydown', (e) => {
    if (e.target.closest?.('textarea, input')) return;
    if (e.key === 'Escape') { deselect(); flyHome(0.7); }
  });

  const tmp = new THREE.Vector3();
  const place = (el, world, lift) => {
    tmp.copy(world).project(camera);
    if (tmp.z > 1 || tmp.z < -1) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = '';
    const x = (tmp.x * 0.5 + 0.5) * innerWidth;
    const y = (-tmp.y * 0.5 + 0.5) * innerHeight;
    el.style.transform = `translate3d(${x | 0}px, ${y | 0}px, 0) translate(-50%, ${lift}px)`;
  };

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
    }
    controls.autoRotate = !reduced && !selected && !hovered && !flight && now - lastInteraction > 7000;
    controls.update();
    const motion = reduced || document.hidden ? 0 : 1;
    const t = now / 1000;
    for (const n of model.nodes) {
      n.obj.rotation.y += n.spin * dt * motion;
      if (n.inner?.visible) {
        n.inner.rotation.x += dt * 0.45 * motion;
        n.inner.rotation.y -= dt * 0.6 * motion;
      }
      if (n.heart) {
        const beat = 1 + Math.pow(Math.max(0, Math.sin(t * 2.2)), 12) * 0.22;
        n.heart.scale.setScalar(beat);
        n.heartGlow.scale.setScalar(7 * beat);
        n.twin.rotation.x += dt * 0.15 * motion;
      }
      place(labelFor.get(n), n.pos.clone().add(new THREE.Vector3(0, n.size * 0.72, 0)), -18);
    }
    for (const c of clusters) {
      place(c.labelEl, c.vCenter.clone().add(new THREE.Vector3(0, c.radius * 0.72, 0)), -10);
    }
    if (bottom.visible) {
      for (const r of ripples) {
        const p = (t * 0.08 * motion + r.userData.phase) % 1;
        r.scale.setScalar(6 + p * 62);
        r.material.opacity = (1 - p) * (1 - p) * 0.2;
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
    composer.dispose?.();
    renderer.dispose();
    renderer.domElement.remove();
    document.body.classList.remove('wow-on');
    const brand = document.querySelector('#stage .brand-sub');
    if (brand) brand.textContent = 'projects multiverse';
    for (const el of trash) el.remove();
  };
  stop.shot = shot;
  stop.pause = () => {
    running = false;
    cancelAnimationFrame(raf);
    renderer.domElement.style.pointerEvents = 'none';
  };
  stop.setBottom = (on) => { bottom.visible = !!on; };
  return stop;
}
