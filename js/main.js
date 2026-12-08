// Visualisation layer only. All project data comes from the source
// (the command dashboard export); nothing here adds or edits projects.
//
//   ?src=<url>      read projects from another URL (default: data/projects.json)
//   ?base=<url>     prefix for project urls that start with "/" (e.g. /basex)
//   ?view=work|wow|list   multiverse, the slow wow open, or the list
//                         (default: list on phones, multiverse on wider screens)
//                         ?view=3d is the old name for work
//   ?layout=<url>   saved 3D positions and sizes (default: data/layout.json)

const params = new URLSearchParams(location.search);
const SOURCE = params.get('src') || 'data/projects.json';
const RELATIVE_BASE = params.get('base') || '';
const LAYOUT = params.get('layout') || 'data/layout.json';

export const slug = (s) => s.toLowerCase()
  .replace(/\(.*?\)/g, '').replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const shortName = (s) => s.replace(/\s*\(.*\)/, '');
export const statusLabel = (s) => (s || '').replace(/-/g, ' ');

// Turn the source JSON into nodes + links. Order in the source array = priority.
function buildModel({ hq, projects }) {
  const nodes = projects.map((p, i) => ({
    ...p,
    id: slug(p.name),
    rank: i,
    href: !p.url ? null : p.url.startsWith('/') ? RELATIVE_BASE + p.url : p.url,
    isCore: p.name === hq,
    tags: [...new Set((p.tags || []).map((t) => t.toLowerCase()))],
  }));
  const byName = new Map(nodes.map((n) => [n.name, n]));
  const core = nodes.find((n) => n.isCore) || nodes[0];
  core.isCore = true;

  // Two kinds of line: 'parent' (part_of: this project is part of that one)
  // and 'sibling' (connects_to). A parent line wins over a sibling line.
  const links = [];
  const index = new Map();
  const add = (A, B, kind) => {
    if (!A || !B || A === B) return;
    const key = [A.id, B.id].sort().join('|');
    const had = index.get(key);
    if (had && (had.kind === 'parent' || kind === 'sibling')) return;
    if (had) links.splice(links.indexOf(had), 1);
    const l = { a: A, b: B, kind };   // for parent lines: a = parent, b = child
    index.set(key, l);
    links.push(l);
  };
  for (const n of nodes) for (const t of n.part_of || []) add(byName.get(t), n, 'parent');
  for (const n of nodes) for (const t of n.connects_to || []) add(n, byName.get(t), 'sibling');

  return { core, nodes, links };
}

export const neighbours = (model, n) => model.links
  .filter((l) => l.a === n || l.b === n)
  .map((l) => (l.a === n ? l.b : l.a))
  .sort((x, y) => x.rank - y.rank);

/* ---------- mobile / fallback list ---------- */
function renderList(model) {
  document.getElementById('list').hidden = false;
  const nav = document.getElementById('m-nav');
  const cards = document.getElementById('m-cards');
  for (const n of model.nodes) {
    const a = document.createElement('a');
    a.href = `#${n.id}`;
    a.textContent = shortName(n.name);
    a.dataset.id = n.id;
    nav.append(a);

    const card = document.createElement('article');
    card.className = 'm-card' + (n.isCore ? ' core' : '');
    card.id = n.id;
    card.innerHTML = `<h2><i class="st-dot st-${n.status}" title=""></i><span></span></h2><p class="m-tagline"></p><a class="m-visit" target="_blank" rel="noopener">Enter ↗</a>`;
    card.querySelector('h2 span').textContent = n.name;
    card.querySelector('.st-dot').title = statusLabel(n.status);
    card.querySelector('.m-tagline').textContent = n.tagline || '';
    if (n.href) card.querySelector('.m-visit').href = n.href;
    else card.querySelector('.m-visit').remove();
    cards.append(card);
  }
  const chips = new Map([...nav.children].map((a) => [a.dataset.id, a]));
  let current = null;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const chip = chips.get(e.target.id);
      if (chip === current) continue;
      current?.classList.remove('on');
      chip.classList.add('on');
      current = chip;
      nav.scrollTo({ left: chip.offsetLeft - 16, behavior: 'smooth' });
    }
  }, { rootMargin: '-45% 0px -50% 0px' });
  cards.querySelectorAll('.m-card').forEach((c) => io.observe(c));
}

const MODES = ['work', 'wow', 'list'];

function modeHref(view) {
  const q = new URLSearchParams(params);
  q.set('view', view);
  return `?${q}`;
}

function markMode(mode) {
  for (const a of document.querySelectorAll('[data-mode]')) {
    a.href = modeHref(a.dataset.mode);
    if (a.dataset.mode === mode) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function writeUrl(mode, push) {
  const url = modeHref(mode);
  const state = { view: mode };
  if (location.search === url) {
    history.replaceState(state, '', url + location.hash);
    return;
  }
  if (push) history.pushState(state, '', url);
  else history.replaceState(state, '', url);
}

/* A fresh copy per view, so one mode's layout never leaks into the other. */
function cloneModel(model) {
  const nodes = model.nodes.map((n) => ({
    ...n,
    tags: [...(n.tags || [])],
    part_of: [...(n.part_of || [])],
    connects_to: [...(n.connects_to || [])],
  }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = model.links.map((l) => ({ a: byId.get(l.a.id), b: byId.get(l.b.id), kind: l.kind }));
  const core = nodes.find((n) => n.isCore) || nodes[0];
  core.isCore = true;
  return { core, nodes, links };
}

/* Matrix rain on the screen edges. Wow mode only. */
let stopRain = () => {};
function startRain() {
  stopRain();
  const c = document.getElementById('rain');
  if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  c.hidden = false;
  const ctx = c.getContext('2d');
  const glyphs = 'アカサタナハマヤラワ0123456789ΣΔΩΨ∞◇△▽PCBXNS'.split('');
  const size = 14;
  let cols = [], w = 0, h = 0, alive = true;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    w = innerWidth; h = innerHeight;
    c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Array.from({ length: Math.ceil(w / size) }, () => Math.random() * -h / size);
  };
  resize();
  addEventListener('resize', resize);
  let last = 0;
  const tick = (t) => {
    if (!alive) return;
    requestAnimationFrame(tick);
    if (c.hidden || document.hidden || t - last < 70) return;
    last = t;
    ctx.fillStyle = 'rgba(2, 8, 5, 0.16)';
    ctx.fillRect(0, 0, w, h);
    ctx.font = `${size - 2}px "Share Tech Mono", monospace`;
    for (let i = 0; i < cols.length; i++) {
      const y = cols[i] * size;
      ctx.fillStyle = Math.random() < 0.04 ? '#d9ffe6' : '#1fbf62';
      ctx.fillText(glyphs[(Math.random() * glyphs.length) | 0], i * size, y);
      cols[i] = y > h && Math.random() > 0.975 ? 0 : cols[i] + 1;
    }
  };
  requestAnimationFrame(tick);
  stopRain = () => {
    alive = false;
    removeEventListener('resize', resize);
    c.hidden = true;
  };
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

let listBuilt = false;
function showList(model) {
  if (!listBuilt) {
    renderList(model);
    listBuilt = true;
  } else document.getElementById('list').hidden = false;
  document.getElementById('stage').hidden = true;
}

async function boot() {
  const wowReady = import('./wow.js?v=18');
  const sceneReady = import('./scene.js?v=18');
  const res = await fetch(SOURCE, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${SOURCE}: ${res.status}`);
  const model = buildModel(await res.json());
  const asked = params.get('view') === '3d' ? 'work' : params.get('view');
  const phone = matchMedia('(max-width: 820px)').matches;
  let current = null;
  let token = 0;
  let stopView = () => {};
  let bottomOn = false;
  const toggleBottom = () => {
    bottomOn = !bottomOn;
    stopView.setBottom?.(bottomOn);
  };
  addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest?.('textarea, input')) return;
    const key = e.key.toLowerCase();
    if (key === 'b') {
      e.preventDefault();
      toggleBottom();
      return;
    }
    if (key !== 'w') return;
    e.preventDefault();
    enter(current === 'wow' ? 'work' : 'wow', { push: true });
  });

  async function enter(mode, { push = false } = {}) {
    if (!MODES.includes(mode) || mode === current) return;
    const my = ++token;
    const prev = stopView;
    const held = typeof prev.shot === 'function' ? prev.shot() : null;
    const swap3d = (mode === 'work' || mode === 'wow') && hasWebGL() && !!held;
    stopView = () => {};
    if (swap3d) {
      prev.pause?.();
      for (const el of document.querySelectorAll('#labels .label')) el.style.visibility = 'hidden';
    } else prev();
    if (mode !== 'wow') stopRain();
    current = mode;
    markMode(mode);
    writeUrl(mode, push);
    document.querySelector('.wow-chrome').hidden = mode !== 'wow';
    document.getElementById('panel').hidden = true;
    document.getElementById('editor').hidden = true;
    document.getElementById('wow-index').replaceChildren();
    document.getElementById('wow-filters').replaceChildren();
    if (!swap3d) {
      document.getElementById('labels').replaceChildren();
      document.getElementById('gl').replaceChildren();
    }
    const sub = document.querySelector('#stage .brand-sub');
    if (mode !== 'wow') {
      document.body.classList.remove('wow-on');
      if (sub) sub.textContent = 'projects multiverse';
    }
    try {
      if (mode === 'list' || !hasWebGL()) {
        showList(model);
        if (!hasWebGL() && mode !== 'list') {
          current = 'list';
          markMode('list');
        }
        return;
      }
      document.getElementById('list').hidden = true;
      document.getElementById('stage').hidden = false;
      const view = mode === 'wow'
        ? await (await wowReady).startWow(cloneModel(model), {
          neighbours, shortName, statusLabel, view: held, bottomOn,
        })
        : await (await sceneReady).startScene(cloneModel(model), {
          neighbours, shortName, statusLabel, layoutUrl: LAYOUT,
          cancelled: () => my !== token, view: held,
        });
      if (my !== token) {
        view?.();
        if (swap3d) prev();
        return;
      }
      if (swap3d) prev();
      stopView = view || (() => {});
      if (mode === 'wow') startRain();
    } catch (err) {
      if (my !== token) return;
      if (swap3d) prev();
      console.error('3D failed, falling back to list', err);
      stopView = () => {};
      showList(model);
      current = 'list';
      markMode('list');
    }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-mode]');
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    enter(a.dataset.mode, { push: true });
  });
  addEventListener('popstate', () => {
    const askedNow = new URLSearchParams(location.search).get('view');
    const next = askedNow === '3d' ? 'work' : askedNow;
    enter(MODES.includes(next) ? next : current, { push: false });
  });

  const mode = MODES.includes(asked) ? asked : (phone ? 'list' : 'work');
  await enter(mode);
}

boot().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend',
    '<p style="color:#7f7;padding:2rem;font-family:monospace">Could not load project data. Serve this folder over HTTP (e.g. <code>python3 -m http.server</code>).</p>');
});
