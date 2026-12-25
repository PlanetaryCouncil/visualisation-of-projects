/*! pelican-loader - MIT. Images, and whole websites, as living ASCII.
 *  Glyph look inspired by https://github.com/chetaslua/pelican-ride (MIT, ChetasLua). No code shared.
 *
 *  1. <pelican-loader src="a.jpg" to="b.jpg" motion="wave"></pelican-loader>
 *  2. Load this file first in <head> on both sites, with data-to and data-from. See README.md
 */
(() => {
'use strict';
if (window.PelicanLoader) return;

const script = document.currentScript;
const LOOP = 6;                       // seconds; every motion repeats exactly on this period
const MOTIONS = ['still', 'drift', 'wave', 'ripple', 'rain', 'glitch'];
const MAX_W = 128, MAX_H = 128;       // size limit of the frame handed from site to site
const KEY = 'pelican';
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ colour */
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
probe.canvas.width = probe.canvas.height = 1;
function rgba(css) {                  // any CSS colour -> [r,g,b,a] 0..255
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000'; probe.fillStyle = css;
  probe.fillRect(0, 0, 1, 1);
  return [...probe.getImageData(0, 0, 1, 1).data];
}
const hex = c => c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const unhex = s => [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16));
const cellSize = (w, kind) => kind === 4 ? clamp(Math.round(w / 210), 5, 10) : clamp(Math.round(w / 165), 6, 11);

/* ----------------------------------------------------------------- shaders */
const VERT = `#version 300 es
void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0,1); }`;

const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uA,uB,uCA,uCB,uAtlas,uR;
uniform float uRide,uFront,uDown;
uniform vec2 uSize,uCell,uGrid,uOrigin; uniform vec3 uPtr;
uniform vec3 uBgA,uBgB; uniform vec4 uTint;
uniform float uTime,uCover,uMorph,uLetA,uLetB,uMotA,uMotB,uFlip;
out vec4 outColor;
const float TAU=6.2831853;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
const int RAMP[10]=int[10](32,46,58,45,61,43,42,35,37,64);

struct Look{ vec3 bg; vec3 ink; int code; };

vec2 warp(sampler2D T, vec2 uv, float m, inout float gain){
  float w=uTime*TAU/${LOOP}.;
  int k=int(m+.5);
  if(k==1){ float z=lum(texture(T,uv).rgb)-.35;            // brightness stands in for depth
    uv=(uv-.5)*(.965-.02*sin(w))+.5; uv+=z*vec2(cos(w),.6*sin(w))*.028; }
  else if(k==2){ uv.x+=.013*sin(uv.y*11.+w*2.); uv.y+=.018*sin(uv.x*8.+w*2.); }
  else if(k==3){ vec2 d=(uv-uOrigin)*vec2(uGrid.x*uCell.x/(uGrid.y*uCell.y),1.); float r=length(d);
    float s=sin(r*30.-w*4.); uv+=normalize(d+1e-4)*s*.011; gain*=1.+.22*s; }
  else if(k==4){ float col=floor(uv.x*uGrid.x), v=1.+floor(hash(vec2(col,3.))*3.);
    float t=fract(uv.y*.8-v*uTime/${LOOP}.+hash(vec2(col,9.))); gain*=.45+1.0*pow(t,3.); uv.y+=.012*sin(w+col); }
  else if(k==5){ float f=floor(mod(uTime,${LOOP}.)*9.), row=floor(uv.y*uGrid.y/3.);
    float on=step(.86,hash(vec2(row,f))); uv.x+=on*(hash(vec2(f,row))-.5)*.16; gain*=1.+.35*on; }
  if(uPtr.z>0.){ vec2 asp=vec2(uGrid.x*uCell.x/(uGrid.y*uCell.y),1.), d=(uv-uPtr.xy)*asp;
    float f=exp(-dot(d,d)*42.)*uPtr.z; uv-=d/asp*f*.45; gain*=1.+f*.35; }
  return uv;
}

Look look(sampler2D T, sampler2D C, vec3 bg, float let, float mot, vec2 cell){
  float gain=1.; vec2 uv=(cell+.5)/uGrid, px=1./uGrid;
  uv=warp(T,uv,mot,gain);
  vec3 c=texture(T,uv).rgb;
  float dark=step(lum(bg),.5);
  Look o;
  vec4 ch=texelFetch(C,ivec2(cell),0);
  if(ch.a>0.){                                             // a real letter from the page, or the road sign
    o.bg=let>.5?clamp(c*2.-ch.rgb,0.,1.):bg; o.ink=ch.rgb; o.code=int(ch.a*255.+.5); return o; }
  vec3 df=abs(c-bg); float d=max(df.r,max(df.g,df.b))*1.12;
  float tick=floor(mod(uTime,${LOOP}.)*7.);
  float s=d*gain+(hash(cell+tick*17.)-.5)*.10*step(.05,d);
  o.code=RAMP[int(clamp(s,0.,.999)*10.)];
  float gx=lum(texture(T,uv+vec2(px.x,0)).rgb)-lum(texture(T,uv-vec2(px.x,0)).rgb);
  float gy=lum(texture(T,uv+vec2(0,px.y)).rgb)-lum(texture(T,uv-vec2(0,px.y)).rgb);
  if(let<.5 && length(vec2(gx,gy))>.24 && d>.1){           // outline with the glyph that follows the edge
    float ax=abs(gx), ay=abs(gy);
    o.code = ay<.4*ax ? 124 : ax<.4*ay ? 45 : gx*gy>0. ? 47 : 92; }
  if(let>.5){ o.bg=mix(bg,c,.88); o.ink=c+(lum(c)>.5?-.16:.16); return o; }
  float mx=max(c.r,max(c.g,c.b));
  vec3 ink=dark>.5 ? c/max(mx,.02)*(.3+.7*mx) : c*.86;
  ink=mix(ink,uTint.rgb*(dark>.5?.35+.65*mx:1.),uTint.a);
  o.ink=clamp(ink*mix(1.,gain,dark),0.,1.);
  o.bg=mix(bg,uTint.a>.5?bg:c,.24);
  return o;
}

/* The rider: A is the page as letters, B is the road. uRide 1 = leaving, 2 = arriving. */
vec4 rider(vec2 c){ return texture(uR,(c+.5)/uGrid); }
/* The lawn (uDown 2): B's own alpha says where grass stands. A thin edge shows the page as letters. */
float lawn(vec2 cell, vec2 uv, float n, out Look o, out float hot){
  float a=texture(uB,uv).a; hot=0.;
  if(a>.6){ o=look(uB,uCB,uBgB,0.,0.,cell); return 1.; }
  o=look(uA,uCA,uBgA,uLetA,0.,cell);
  if(a<.12) return 0.;
  hot=step(.55,n); return 1.;
}
float ride(vec2 cell, vec2 uv, float n, out Look o, out float hot){
  bool leave=uRide<1.5; float alpha=1.; hot=0.;
  vec2 q=uDown>.5?uv.yx:uv;                                // q.x runs along the direction of travel
  float d=uFront-(q.x+(n-.5)*.11+.018*sin(q.y*9.+uTime*3.));
  bool page=d>0. && d<(leave?.17:.23);
  if(page) o=look(uA,uCA,uBgA,uLetA,0.,cell); else o=look(uB,uCB,uBgB,0.,0.,cell);
  if(uDown>1.5) alpha=lawn(cell,uv,n,o,hot);
  else if(d<=0.) alpha=leave?0.:1.;
  else if(d<.05){ hot=1.; if(leave) alpha=smoothstep(0.,.03,d); }
  else if(d>.17){ if(leave) hot=d<.23?1.:0.; else { hot=d<.23?1.:0.; alpha=1.-smoothstep(.18,.23,d); } }
  vec4 r=rider(cell);
  vec4 e=rider(cell+vec2(1,0)), w=rider(cell-vec2(1,0)), s=rider(cell+vec2(0,1)), t=rider(cell-vec2(0,1));
  if(r.a>.38){
    float mx=max(r.r,max(r.g,r.b)); hot=0.; alpha=1.;
    o.bg=mix(uBgB,r.rgb,.26); o.ink=r.rgb/max(mx,.02)*(.3+.7*mx);
    o.code=RAMP[int(clamp(mx*1.08,.12,.999)*10.)];
    float gx=lum(e.rgb)*e.a-lum(w.rgb)*w.a, gy=lum(s.rgb)*s.a-lum(t.rgb)*t.a;
    if(length(vec2(gx,gy))>.3){ float ax=abs(gx), ay=abs(gy); o.code= ay<.4*ax?124: ax<.4*ay?45: gx*gy>0.?47:92; }
  } else if(max(max(e.a,w.a),max(s.a,t.a))>.38){           // dark rim, so the bird reads on a pale page
    hot=0.; alpha=1.; o.bg=uBgB; o.ink=uBgB; o.code=32; }
  return alpha;
}

void main(){
  vec2 p=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y), cell=floor(p/uCell), f=p-cell*uCell;
  vec2 uv=(cell+.5)/uGrid, asp=vec2(uSize.x/uSize.y,1.);
  float far=0.; for(int i=0;i<4;i++) far=max(far,length((vec2(i&1,i>>1)-uOrigin)*asp));
  float n=hash(cell+3.), ord=length((uv-uOrigin)*asp)/far*.72+n*.28;
  const float W=.26;
  float km=uMorph*(1.+W)-ord, kc=uCover*(1.+W)-(uFlip>.5?1.-ord:ord);
  Look a,o; float hot=0., alpha=1.;
  if(uRide>.5){ alpha=ride(cell,uv,n,o,hot); if(alpha<=0.){ outColor=vec4(0); return; } }
  else {
  if(kc<=0.){ outColor=vec4(0); return; }
  a=look(uA,uCA,uBgA,uLetA,uMotA,cell); o=a;
  if(km>0.){ Look b=look(uB,uCB,uBgB,uLetB,uMotB,cell);
    if(km<W){ hot=1.-km/W; o.bg=mix(a.bg,b.bg,km/W); o.ink=b.ink; o.code=b.code; } else o=b; }
  if(kc<W){ hot=max(hot,1.-kc/W); alpha=smoothstep(0.,.55,kc/W); }
  }
  if(hot>.25){                                             // mid-change: scrambled, high-contrast glyph
    o.code=33+int(hash(cell+floor(uTime*24.)*7.)*93.);
    vec3 pop=vec3(1.-step(.5,lum(o.bg))); o.ink=mix(o.ink,mix(pop,uTint.rgb,uTint.a),.65*hot); }
  int g=clamp(o.code-32,0,94);
  ivec2 at=ivec2(g%16,g/16)*ivec2(uCell)+ivec2(f);
  float m=texelFetch(uAtlas,at,0).r;
  float glyphA=max(alpha,m);
  outColor=vec4(mix(o.bg,o.ink,m)*glyphA,glyphA);
}`;

/* ------------------------------------------------------------------ engine */
class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('pelican-loader: WebGL2 is not available');
    const prog = this.prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.u = {};
    for (let i = 0, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const { name } = gl.getActiveUniform(prog, i); this.u[name] = gl.getUniformLocation(prog, name);
    }
    this.atlas = gl.createTexture();
    this.empty = this.texture(new Uint8Array(4), 1, 1, true);
    this.state = { time: 0, cover: 1, morph: 0, flip: 0, origin: [.5, .5], ptr: [0, 0, 0], tint: null, a: null, b: null, ride: 0, front: 0, down: 0, rider: null };
  }
  resize(w, h, cell) {                // CSS pixels; `cell` = glyph width
    const dpr = Math.min(devicePixelRatio || 1, 2), gl = this.gl;
    const cw = Math.max(4, Math.round(cell * dpr)), ch = Math.round(cw * 1.75);
    this.canvas.width = Math.max(1, Math.round(w * dpr)); this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.cw = cw / dpr; this.ch = ch / dpr; this.px = [cw, ch];
    this.cols = Math.ceil(this.canvas.width / cw); this.rows = Math.ceil(this.canvas.height / ch);
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = cw * 16; c.height = ch * 6;
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `600 ${Math.round(cw * 1.6)}px ui-monospace,"SF Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace`;
    for (let i = 0; i < 95; i++) {
      const gx = i % 16 * cw, gy = (i >> 4) * ch;
      x.save(); x.beginPath(); x.rect(gx, gy, cw, ch); x.clip();
      x.fillText(String.fromCharCode(32 + i), gx + cw / 2, gy + ch / 2 + .5); x.restore();
    }
    this.upload(this.atlas, c, 0, 0, true);
  }
  upload(tex, src, w, h, nearest) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (src instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, nearest ? gl.NEAREST : gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    return tex;
  }
  texture(src, w, h, nearest) { return this.upload(this.gl.createTexture(), src, w, h, nearest); }
  /* source: {tex, chars?, bg:[r,g,b], motion} */
  release(s) { if (s) { this.gl.deleteTexture(s.tex); if (s.chars) this.gl.deleteTexture(s.chars); } }
  draw() {
    const { gl, u, state: s } = this, a = s.a, b = s.b || a;
    if (!a || gl.isContextLost()) return;
    [a.tex, b.tex, a.chars || this.empty, b.chars || this.empty, this.atlas, s.rider || this.empty].forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
    });
    ['uA', 'uB', 'uCA', 'uCB', 'uAtlas', 'uR'].forEach((n, i) => gl.uniform1i(u[n], i));
    gl.uniform2f(u.uSize, this.canvas.width, this.canvas.height);
    gl.uniform2f(u.uCell, ...this.px); gl.uniform2f(u.uGrid, this.cols, this.rows);
    gl.uniform2f(u.uOrigin, ...s.origin); gl.uniform3f(u.uPtr, ...s.ptr);
    gl.uniform3f(u.uBgA, ...a.bg.map(v => v / 255)); gl.uniform3f(u.uBgB, ...b.bg.map(v => v / 255));
    gl.uniform4f(u.uTint, ...(s.tint ? [...s.tint.map(v => v / 255), 1] : [0, 0, 0, 0]));
    gl.uniform1f(u.uRide, s.ride); gl.uniform1f(u.uFront, s.front); gl.uniform1f(u.uDown, s.down);
    gl.uniform1f(u.uLetA, a.chars ? 1 : 0); gl.uniform1f(u.uLetB, b.chars ? 1 : 0);
    gl.uniform1f(u.uMotA, a.motion || 0); gl.uniform1f(u.uMotB, b.motion || 0);
    gl.uniform1f(u.uTime, s.time % (LOOP * 100)); gl.uniform1f(u.uFlip, s.flip);
    gl.uniform1f(u.uCover, s.cover); gl.uniform1f(u.uMorph, s.b ? s.morph : 0);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  destroy() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}

/* ------------------------------------------------------------------ images */
function loadImage(src) {
  return new Promise((ok, no) => {
    const i = new Image();
    if (!/^(data|blob):/.test(src)) i.crossOrigin = 'anonymous';
    i.onload = () => ok(i); i.onerror = () => no(new Error('pelican-loader: could not load ' + src.slice(0, 80)));
    i.src = src;
  });
}
function fitImage(img, w, h, aspect, bg, fit) {   // aspect = real width/height of the target area
  const c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true });
  c.width = w; c.height = h;
  x.fillStyle = `rgb(${bg})`; x.fillRect(0, 0, w, h);
  const iw = img.naturalWidth || img.width || 1, ih = img.naturalHeight || img.height || 1, ia = iw / ih;
  const wide = fit === 'contain' ? ia > aspect : ia < aspect;
  const k = fit === 'contain' ? .86 : 1;
  const dw = (wide ? 1 : ia / aspect) * k * w, dh = (wide ? aspect / ia : 1) * k * h;
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c;
}

/* ----------------------------------------------- live page -> glyph sketch */
/* Browsers do not let a page screenshot itself. At one sample per glyph we do
 * not need one: boxes, images and text positions are enough.                 */
function pageBackground() {
  for (const el of [document.body, document.documentElement]) {
    const c = el && rgba(getComputedStyle(el).backgroundColor);
    if (c && c[3] > 127) return c.slice(0, 3);
  }
  return rgba('Canvas').slice(0, 3);
}
function sketchPage(engine) {
  const { cols, rows, cw, ch } = engine, bg = pageBackground();
  const vw = cols * cw, vh = rows * ch;
  const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
  cv.width = cols; cv.height = rows;
  x.fillStyle = `rgb(${bg})`; x.fillRect(0, 0, cols, rows);
  x.scale(1 / cw, 1 / ch);
  const on = r => r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;

  const shape = (r, st) => {          // a box with its rounded corners
    const p = new Path2D(), most = Math.min(r.width, r.height) / 2;
    const radii = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(k => { const v = st[`border${k}Radius`]; return Math.min(most, parseFloat(v) * (v.includes('%') ? Math.min(r.width, r.height) / 100 : 1) || 0); });
    p.roundRect ? p.roundRect(r.left, r.top, r.width, r.height, radii) : p.rect(r.left, r.top, r.width, r.height);
    return p;
  };
  const items = []; let count = 0;
  (function walk(el, op, z, clips) {
    if (++count > 6000 || el.hasAttribute('data-pelican-ui') || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) return;
    const st = getComputedStyle(el);
    if (st.display === 'none' || (op *= +st.opacity) < .05) return;
    if (st.position !== 'static') { const n = parseInt(st.zIndex) || 0; z += n + (st.position === 'fixed' || st.position === 'sticky' ? n > 0 ? 1e4 : n < 0 ? 0 : .5 : 0); }   // fixed without a z-index is often just a backdrop
    items.push({ el, st, op, z, clips });
    if (el !== document.body && /hidden|clip|auto|scroll/.test(st.overflow)) clips = [...clips, shape(el.getBoundingClientRect(), st)];
    if (el.tagName.toLowerCase() === 'svg') return;
    for (const kid of [...(el.shadowRoot?.children || []), ...el.children]) walk(kid, op, z, clips);
  })(document.body, 1, 0, []);
  items.sort((a, b) => a.z - b.z);

  const chars = new Uint8Array(cols * rows * 4);
  const wipe = r => {                 // a later box hides letters beneath it
    for (let j = Math.max(0, Math.ceil(r.top / ch - .5)); j < Math.min(rows, r.bottom / ch - .5); j++)
      for (let i = Math.max(0, Math.ceil(r.left / cw - .5)); i < Math.min(cols, r.right / cw - .5); i++) chars[(j * cols + i) * 4 + 3] = 0;
  };
  const media = el => {               // false if the browser would refuse to let us read the pixels
    try { probe.clearRect(0, 0, 1, 1); probe.drawImage(el, 0, 0, 1, 1); probe.getImageData(0, 0, 1, 1); return true; }
    catch { probe.canvas.width = 1; return false; }
  };
  const range = document.createRange(); let words = 0;
  x.save();

  for (const { el, st, op, clips } of items) {
    if (st.visibility !== 'visible') continue;
    x.restore(); x.save(); clips.forEach(c => x.clip(c));
    const r = el.getBoundingClientRect(), tag = el.tagName.toLowerCase();
    x.globalAlpha = op;
    if (on(r) && el !== document.body) {
      const box = shape(r, st);
      const [br, bgc, bb, ba] = rgba(st.backgroundColor);
      if (ba > 8) { x.fillStyle = `rgba(${br},${bgc},${bb},${ba / 255})`; x.fill(box); if (ba * op > 160) wipe(r); }
      const tiled = /\dpx/.test(st.backgroundSize) || !/^(none|)$/.test(st.maskImage || st.webkitMaskImage || '');   // fine patterns vanish at this size
      const stops = !tiled && /gradient/.test(st.backgroundImage) && st.backgroundImage.match(/(rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)/g);
      if (stops && stops.length > 1) {
        const mx = r.left + r.width / 2, my = r.top + r.height / 2;
        const g = /^radial/.test(st.backgroundImage) ? x.createRadialGradient(mx, my, 0, mx, my, Math.max(r.width, r.height) / 2) : x.createLinearGradient(r.left, r.top, r.left, r.bottom);
        stops.forEach((s, i) => { try { g.addColorStop(i / (stops.length - 1), s); } catch {} });
        x.fillStyle = g; x.fill(box);
      }
      for (const [side, a, b, c, d] of [['Top', r.left, r.top, r.width, 0], ['Bottom', r.left, r.bottom, r.width, 0], ['Left', r.left, r.top, 0, r.height], ['Right', r.right, r.top, 0, r.height]]) {
        const w = parseFloat(st[`border${side}Width`]);
        if (w > 0) { x.fillStyle = st[`border${side}Color`]; x.fillRect(a - (side === 'Right' ? w : 0), b - (side === 'Bottom' ? w : 0), c || w, d || w); }
      }
      if (/^(img|video|canvas)$/.test(tag)) {
        const iw = el.naturalWidth || el.videoWidth || el.width, ih = el.naturalHeight || el.videoHeight || el.height;
        if (iw && ih && media(el)) {
          let sx = 0, sy = 0, sw = iw, sh = ih;
          if (st.objectFit === 'cover') { const k = Math.max(r.width / iw, r.height / ih); sw = r.width / k; sh = r.height / k; sx = (iw - sw) / 2; sy = (ih - sh) / 2; }
          x.save(); x.clip(box); if (st.filter !== 'none' && 'filter' in x) x.filter = st.filter; x.drawImage(el, sx, sy, sw, sh, r.left, r.top, r.width, r.height); x.restore();
        } else if (tag !== 'canvas') { x.fillStyle = 'rgba(128,128,128,.6)'; x.fillRect(r.left, r.top, r.width, r.height); }
        wipe(r);
      } else if (tag === 'svg') { x.globalAlpha = op * (r.width > 120 ? .07 : .6); x.fillStyle = st.color; x.fillRect(r.left, r.top, r.width, r.height); x.globalAlpha = op; }
    }
    if (tag === 'svg') continue;
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !node.data.trim()) continue;
      range.selectNodeContents(node);
      if (!on(range.getBoundingClientRect())) continue;
      const size = parseFloat(st.fontSize), big = size > ch * 1.9, ink = rgba(st.color);
      if (ink[3] < 40) continue;
      let lastRow = -1, end = -1;
      for (const m of node.data.matchAll(/\S+/g)) {
        if (++words > 3000) break;
        range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
        const w = range.getClientRects()[0];
        if (!w || !on(w)) continue;
        const text = st.textTransform === 'uppercase' ? m[0].toUpperCase() : st.textTransform === 'lowercase' ? m[0].toLowerCase() : m[0];
        if (big) {
          x.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
          if ('letterSpacing' in x) x.letterSpacing = st.letterSpacing === 'normal' ? '0px' : st.letterSpacing;
          x.fillStyle = st.color;
          x.fillText(text, w.left, w.top + x.measureText(text).fontBoundingBoxAscent);
        } else {
          const row = Math.floor((w.top + w.height / 2) / ch);
          let col = Math.round(w.left / cw);
          if (row === lastRow) col = Math.max(col, end + 1);
          for (const c of text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')) {
            if (row >= 0 && row < rows && col >= 0 && col < cols) {
              const code = c.charCodeAt(0), k = (row * cols + col) * 4;
              chars[k] = ink[0]; chars[k + 1] = ink[1]; chars[k + 2] = ink[2];
              chars[k + 3] = code > 32 && code < 127 ? code : c === '\u2192' ? 62 : /[\u2018\u2019]/.test(c) ? 39 : /[\u2013\u2014]/.test(c) ? 45 : 42;
            }
            col++;
          }
          lastRow = row; end = col;
        }
      }
    }
  }
  x.restore();
  /* Tint text cells halfway to their ink. The shader undoes this when it shows the letter. */
  const data = x.getImageData(0, 0, cols, rows);
  for (let k = 0; k < chars.length; k += 4) if (chars[k + 3]) for (let i = 0; i < 3; i++) data.data[k + i] = (data.data[k + i] + chars[k + i]) / 2;
  x.putImageData(data, 0, 0);
  return { canvas: cv, chars, bg };
}
function pageSource(engine) {
  const s = sketchPage(engine);
  return { canvas: s.canvas, bg: s.bg, motion: 0, tex: engine.texture(s.canvas), chars: engine.texture(s.chars, engine.cols, engine.rows, true) };
}

/* ---------------------------------------------------------------- hand-off */
/* A tiny 12-bit picture in the URL fragment. Fragments never reach a server,
 * and the arriving page strips it at once. No page text is ever included.    */
function pack(canvas) {               // -> {bytes, rgba}
  const { width: w, height: h } = canvas, d = canvas.getContext('2d').getImageData(0, 0, w, h).data, n = [];
  for (let i = 0; i < d.length; i += 4) n.push(Math.round(d[i] / 17), Math.round(d[i + 1] / 17), Math.round(d[i + 2] / 17));
  if (n.length & 1) n.push(0);
  let s = ''; for (let i = 0; i < n.length; i += 2) s += String.fromCharCode(n[i] << 4 | n[i + 1]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unpack(str, w, h) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')), out = new Uint8Array(w * h * 4).fill(255);
  if (s.length !== Math.ceil(w * h * 3 / 2)) throw new Error('bad frame');
  for (let i = 0; i < w * h * 3; i++) { const b = s.charCodeAt(i >> 1); out[(i / 3 | 0) * 4 + i % 3] = (i & 1 ? b & 15 : b >> 4) * 17; }
  return out;
}
function encode(f) {
  return ['1', f.w, f.h, f.cell, Math.round(f.t0), ...f.origin.map(v => Math.round(clamp(v, 0, 1) * 1000)), f.motion, hex(f.bg), f.tint ? hex(f.tint) : 'x', f.data].join('.');
}
function decode(str) {
  const ride = /^2\.(\d{1,2})\.(\d{13})\.([0-2])\.([0-4])$/.exec(str);
  if (ride) { const [cell, t0, planet, kind] = ride.slice(1).map(Number); return cell < 4 || cell > 40 || Math.abs(Date.now() - t0) > 120000 ? null : { ride: true, cell, t0, planet, kind }; }
  const m = /^1\.(\d{1,3})\.(\d{1,3})\.(\d{1,2})\.(\d{13})\.(\d{1,4})\.(\d{1,4})\.(\d)\.([0-9a-f]{6})\.([0-9a-f]{6}|x)\.([\w-]+)$/.exec(str);
  if (!m) return null;
  const [w, h, cell, t0, ox, oy, motion] = m.slice(1, 8).map(Number);
  if (!w || !h || w > MAX_W || h > MAX_H || cell < 4 || cell > 40 || motion >= MOTIONS.length) return null;
  if (Math.abs(Date.now() - t0) > 120000) return null;      // an old, copied or bookmarked link
  try { return { w, h, cell, t0, origin: [ox / 1000, oy / 1000], motion, bg: unhex(m[8]), tint: m[9] === 'x' ? null : unhex(m[9]), px: unpack(m[10], w, h) }; }
  catch { return null; }
}
function takeHandoff() {              // read and remove our part of the URL
  const m = new RegExp(`[#&]${KEY}=([^&]*)$`).exec(location.hash);
  if (!m) return null;
  const rest = location.hash.slice(0, m.index);
  history.replaceState(history.state, '', location.pathname + location.search + rest);
  return { frame: decode(m[1]), anchor: rest.slice(1) };
}

/* ---------------------------------------------------------------- the ride */
/* Everything here is a pure function of the shared clock, so two websites
 * draw the same turn of the same pedal without exchanging a picture.        */
const RIDES = ['pelican', 'flamingo', 'lawnmower', 'bicycle', 'flamingo-3d'], PLANETS = ['sun', 'mars', 'earth'], NIGHT = [10, 13, 28], SPEED = 620;   // SPEED: bike units per second
const TITLES = ['Glad you made it.', 'Glad you made it down.', 'Freshly mown.', 'Glad you made it.', 'Freshly mown.'];
class Ride {
  static bg = NIGHT; static leave = 2000; static arrive = 2100;   // milliseconds
  constructor(engine, W, H, planet, sign) {
    this.e = engine; this.W = W; this.H = H; this.planet = planet;
    this.size();
    const mk = () => { const c = document.createElement('canvas'); c.width = engine.cols * 2; c.height = engine.rows * 2;
      const x = c.getContext('2d'); x.scale(c.width / (engine.cols * engine.cw), c.height / (engine.rows * engine.ch)); return x; };
    this.back = mk(); this.fore = mk();
    this.source = { tex: engine.texture(this.back.canvas), chars: this.sign(sign), bg: this.constructor.bg, motion: 0 };
    engine.state.rider = engine.texture(this.fore.canvas); engine.state.b = this.source;
    engine.state.down = +this.down || 0;
  }
  free() { this.e.release(this.source); this.e.gl.deleteTexture(this.e.state.rider); }
  size() {                            // k: drawing units -> CSS px. gap: middle of the rider to its trailing edge
    this.k = Math.min(.6 * this.H / 650, .8 * this.W / 800); this.gap = 375 * this.k / this.W;
  }
  get by() { return 'riding a pelican to '; }
  sign(host) {
    const { cols, rows } = this.e, a = new Uint8Array(cols * rows * 4);
    const text = (typeof host === 'string' ? host : (cols > 60 ? this.by : 'to ') + host.to).replace(/[^ -~]/g, '*').slice(0, cols - 4), row = rows - 3, at = (cols - text.length) >> 1;
    [...text].forEach((c, i) => { if (c !== ' ') a.set([255, 226, 122, c.charCodeAt(0)], (row * cols + at + i) * 4); });
    return this.e.texture(a, cols, rows, true);
  }
  paint(t, X) { this.scene(t, X); this.bird(t, X); this.e.upload(this.source.tex, this.back.canvas); this.e.upload(this.e.state.rider, this.fore.canvas); }
  scene(t) {
    const { back: x, W, H, k } = this, odo = t * SPEED * k, ground = H * .8;
    x.fillStyle = `rgb(${NIGHT})`; x.fillRect(0, 0, W + 20, H + 20);
    x.fillStyle = '#cfd8ff';
    for (let i = 0; i < 46; i++) { const a = Math.sin(i * 127.1) * 43758.5, b = Math.sin(i * 311.7) * 12543.1; x.globalAlpha = .35 + .5 * Math.abs(Math.sin(t * 1.4 + i)); x.fillRect(((a - Math.floor(a)) * W - odo * .01 % W + W) % W, (b - Math.floor(b)) * H * .55, 5, 7); }
    x.globalAlpha = 1;
    const px = W * .8, py = H * .27, r = Math.min(W, H) * .19, disc = (c, q) => { x.fillStyle = c; x.beginPath(); x.arc(px, py, q, 0, 7); x.fill(); };
    if (this.planet === 0) { disc('#ff7a3d', r); disc('#ffc04d', r * .74); }
    else {
      const mars = this.planet === 1;
      disc(mars ? '#e2552b' : '#1f6bff', r); x.save(); x.beginPath(); x.arc(px, py, r, 0, 7); x.clip();
      for (let i = 0; i < 7; i++) {                         // craters or continents, slowly turning
        const u = (((i * .37 + t * .035) % 1) * 3 - 1.5) * r, v = Math.sin(i * 2.4) * r * .62, q = r * (.2 + .13 * Math.abs(Math.sin(i * 5.1)));
        x.fillStyle = mars ? (i % 2 ? '#8f2a14' : '#ff9a5e') : '#3fd06c'; x.beginPath(); x.ellipse(px + u, py + v, q * (mars ? 1 : 1.5), q * .8, i, 0, 7); x.fill();
      }
      x.fillStyle = '#fff'; x.beginPath(); x.ellipse(px, py - r * .98, r * .5, r * .2, 0, 0, 7); x.fill(); x.restore();
    }
    for (const [c, speed, base, amp, len] of [['#2c2f6b', .08, .7, .13, 210], ['#1d5a55', .22, .78, .06, 130]]) {
      x.fillStyle = c; x.beginPath(); x.moveTo(-20, H + 20);
      for (let i = -20; i <= W + 40; i += 10) { const u = (i + odo * speed) / len; x.lineTo(i, H * base - (Math.sin(u) * .6 + Math.sin(u * 2.3 + 1) * .4 + .4) * H * amp); }
      x.lineTo(W + 40, H + 20); x.fill();
    }
    x.fillStyle = '#123b3a'; x.fillRect(0, ground - H * .015, W + 20, H); x.fillStyle = '#20263a'; x.fillRect(0, ground, W + 20, H * .115);
    x.fillStyle = '#ffd84a'; const gap = 190 * k; for (let i = -(odo % gap) - gap; i < W + gap; i += gap) x.fillRect(i, ground + H * .075, gap * .5, H * .02);
    x.fillStyle = '#8f9ac2'; const pole = 900 * k; for (let i = -(odo % pole) - pole; i < W + pole; i += pole) { x.fillRect(i, ground - H * .24, 9, H * .235); x.fillRect(i - 16, ground - H * .22, 41, 9); }
  }
  bird(t, X) {
    const { fore: x, W, H, k } = this, TAU = Math.PI * 2;
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, x.canvas.width, x.canvas.height); x.restore();
    x.save(); x.translate(X * W, H * .845); x.scale(k, k); x.translate(-785, -785);
    x.lineCap = x.lineJoin = 'round';
    const line = (c, w, ...p) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
    const roll = t * SPEED / 135, crank = roll / 1.9, bob = Math.sin(crank * 2) * 7;
    const leg = (a, c, foot) => {                           // hip -> knee -> pedal, bent forwards
      const hx = 688, hy = 455 + bob, fx = 752 + Math.cos(a) * 52, fy = 652 + Math.sin(a) * 52, L = 146;
      const dx = fx - hx, dy = fy - hy, d = Math.min(Math.hypot(dx, dy), L * 2 - 1), h = Math.sqrt(L * L - d * d / 4), q = Math.hypot(dx, dy);
      const kx = (hx + fx) / 2 + dy / q * h, ky = (hy + fy) / 2 - dx / q * h;
      line('#8791b5', 12, 752, 652, fx, fy); line(c, 25, hx, hy, kx, ky, fx, fy); line(foot, 23, fx - 16, fy + 4, fx + 36, fy + 6);
    };
    leg(crank + Math.PI, this.legs[0], this.legs[0]);
    for (const cx of [560, 1010]) {
      for (let i = 0; i < 3; i++) { const a = roll + i * TAU / 6; line('#7f8aa8', 9, cx - Math.cos(a) * 125, 650 - Math.sin(a) * 125, cx + Math.cos(a) * 125, 650 + Math.sin(a) * 125); }
      x.strokeStyle = '#eef2ff'; x.lineWidth = 21; x.beginPath(); x.arc(cx, 650, 126, 0, TAU); x.stroke();
    }
    line('#2fe0cf', 22, 560, 650, 670, 490, 935, 490, 752, 652, 560, 650); line('#2fe0cf', 22, 670, 490, 752, 652); line('#2fe0cf', 22, 1010, 650, 920, 425, 985, 425);
    x.save(); x.translate(0, bob);
    this.cyclist(x, line, t, crank, bob);
    x.restore();
    leg(crank, this.legs[1], this.legs[1]);
    x.restore();
  }
  get legs() { return ['#b5601c', '#ff9a2e']; }
  cyclist(x, line, t, crank, bob) {
    const flap = i => Math.sin(t * 13 - i * 1.1) * (8 + i * 9);
    line('#ff3b52', 30, 800, 318, 730, 300 + flap(1), 660, 290 + flap(2), 585, 285 + flap(3));
    x.fillStyle = '#f7f4ea'; x.fill(new Path2D('M430 330C520 260 720 250 800 330C850 390 800 470 690 470C580 470 500 420 400 400Z'));
    line('#f7f4ea', 34, 780, 370, 915, 420 - bob);          // near wing holds the handlebar
    x.save(); x.translate(690, 350); x.rotate(Math.sin(t * 6) * .05); x.translate(-690, -350);
    x.fillStyle = '#8e9bbd'; x.fill(new Path2D('M470 338C560 305 660 318 700 378C640 422 540 412 400 385Z')); x.restore();
    x.translate(820, 320); x.rotate(Math.sin(crank * 2 + 1) * .045); x.translate(-820, -320);
    x.fillStyle = '#fffdf4'; x.fill(new Path2D('M740 380C850 370 830 280 800 220C780 150 880 110 920 170C940 215 880 230 885 290C890 380 830 450 740 440Z'));
    const jig = Math.sin(crank * 2 + 2) * 16;               // pouch wobble
    x.fillStyle = '#ff8a4a'; x.fill(new Path2D(`M900 196L1180 250C1120 ${328 + jig} 960 ${322 + jig} 900 200Z`));
    x.fillStyle = '#ffd84a'; x.fill(new Path2D('M908 158L1195 234L1182 256L900 208Z'));
    x.fillStyle = '#0a0d1c'; x.beginPath(); x.arc(880, 172, 15, 0, 7); x.fill();
    line('#ff3b52', 34, 800, 305, 868, 320);
  }
}
/* A flamingo skiing down the screen. Everything repeats on RUN seconds, so exports loop cleanly. */
const RUN = 8, turn = (t, n) => Math.sin(t * n * Math.PI * 2 / RUN), turnC = (t, n) => Math.cos(t * n * Math.PI * 2 / RUN);
/* Body, neck and head, shared by every flamingo. Feet at 0,0, hip at -6,-330, looking right. */
function flamingo(x, line, wing, nod, flap, hand, hat) {
  const scarf = hat === 'goggles' ? '#38e0cf' : '#ffd84a';
  x.fillStyle = '#ff5fa6'; x.fill(new Path2D('M-190 -440C-120 -510 60 -520 118 -430C130 -350 40 -300 -50 -312C-120 -322 -150 -380 -205 -385Z'));
  x.save(); x.translate(60, -440); x.rotate(wing); x.translate(-60, 440);
  x.fillStyle = '#d92f7f'; x.fill(new Path2D('M-165 -432C-90 -470 20 -470 62 -415C20 -365 -70 -355 -175 -400Z')); x.restore();
  line('#ff5fa6', 30, 50, -410, ...hand);
  x.strokeStyle = '#ff7ab6'; x.lineWidth = 46; x.stroke(new Path2D(`M88 -432C215 -470 20 -${570 + nod} 72 -${655 + nod}C98 -${712 + nod} 160 -${712 + nod} 172 -${672 + nod}`));
  line(scarf, 30, 92, -520, 40, -532 - flap(1), -30, -528 - flap(2), -105, -540 - flap(3));
  x.save(); x.translate(0, -nod);
  x.fillStyle = '#ff7ab6'; x.beginPath(); x.arc(160, -672, 45, 0, 7); x.fill();
  x.fillStyle = '#fff0e4'; x.fill(new Path2D('M190 -706C245 -700 272 -668 268 -628L214 -636Z'));
  x.fillStyle = '#5b4a86'; x.fill(new Path2D('M216 -640L272 -634C274 -596 256 -572 236 -562C236 -592 228 -616 216 -640Z'));
  if (hat === 'goggles') line(scarf, 32, 118, -692, 178, -690);
  else {
    x.fillStyle = '#1d0626'; x.beginPath(); x.arc(176, -676, 12, 0, 7); x.fill();
    if (hat === 'straw') { line('#ffe08a', 24, 50, -712, 262, -712); x.fillStyle = '#ffe08a'; x.fillRect(96, -782, 124, 70); line('#ff3b52', 18, 100, -734, 216, -734); }
    else { x.fillStyle = '#2fe0cf'; x.beginPath(); x.arc(158, -700, 58, Math.PI, 0); x.fill(); line('#2fe0cf', 16, 100, -700, 216, -700); }
  }
  x.restore();
}
const rand = n => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
class Flamingo extends Ride {
  static bg = [24, 9, 38];
  get down() { return true; }
  get by() { return 'skiing with a flamingo to '; }
  size() { this.k = Math.min(.6 * this.H / 780, .74 * this.W / 560); this.gap = 400 * this.k / this.H; }
  path(t) { return this.W * (.5 + .12 * turn(t, 2)); }      // where the skis are, left to right
  scene(t, Y) {
    const { back: x, W, H, k } = this, v = 640 * k, tile = v * RUN, odo = t * v % tile;
    x.fillStyle = `rgb(${Flamingo.bg})`; x.fillRect(0, 0, W + 20, H + 20);
    const each = (n, seed, pad, fn) => {                    // things fixed to the snow, sliding up past us
      for (let i = 0; i < n; i++) { const y = ((i + rand(i + seed) * .7) / n * tile - odo + tile) % tile; for (const at of [y, y - tile]) if (at > -pad && at < H + pad) fn(i, at); }
    };
    each(110, 5, 20, (i, y) => { x.fillStyle = i % 3 ? '#6f6bb0' : '#cfd8ff'; x.fillRect(rand(i + 900) * W, y, i % 3 ? 26 : 9, i % 3 ? 5 : 8); });
    const feet = Y * H + 372 * k;                           // two tracks left behind by the skis
    x.strokeStyle = '#a9b6ff'; x.lineWidth = 7;
    for (const off of [-26, 26]) { x.beginPath(); for (let y = feet; y > -20; y -= 12) x.lineTo(this.path(t - (feet - y) / v) + off * k, y); x.stroke(); }
    each(10, 40, 160 * k, (i, y) => {                       // slalom gates
      const c = i % 2 ? '#3f8cff' : '#ff3b52', gx = this.path(t + (y - feet) / v), w = 210 * k;
      for (const side of [-1, 1]) { x.fillStyle = c; x.fillRect(gx + side * w - 4, y - 130 * k, 9, 130 * k); x.beginPath(); x.moveTo(gx + side * w, y - 130 * k); x.lineTo(gx + side * (w + 78 * k), y - 104 * k); x.lineTo(gx + side * w, y - 74 * k); x.fill(); }
    });
    each(26, 70, 260 * k, (i, y) => {                       // pines, kept to the edges
      const left = i % 2, px = (left ? rand(i + 300) * .2 : .8 + rand(i + 300) * .2) * W, s = (.75 + rand(i + 500) * .6) * k;
      x.fillStyle = '#7a4a34'; x.fillRect(px - 9 * s, y - 40 * s, 18 * s, 44 * s);
      for (let j = 0; j < 3; j++) { x.fillStyle = ['#0f7a68', '#17a184', '#e8f4ff'][j]; const b = y - (30 + j * 56) * s, w = (84 - j * 22) * s; x.beginPath(); x.moveTo(px - w, b); x.lineTo(px + w, b); x.lineTo(px, b - 100 * s); x.fill(); }
    });
    const R = Math.max(H * .55, W * .5), py = H * .87 + R, mars = this.planet === 1;   // the destination, rising from below
    x.save(); x.beginPath(); x.arc(W / 2, py, R, 0, 7); x.fillStyle = ['#ff8a3d', '#e2552b', '#1f6bff'][this.planet]; x.fill(); x.clip();
    if (this.planet) for (let i = 0; i < 12; i++) {
      const a = ((i / 12 + t / RUN / 6) % 1) * Math.PI * 2, d = R * (.9 - .1 * (i % 2)), q = R * .11;
      x.fillStyle = mars ? '#8f2a14' : '#3fd06c'; x.beginPath(); x.ellipse(W / 2 + Math.cos(a) * d, py + Math.sin(a) * d, q * 1.5, q * .7, a + Math.PI / 2, 0, 7); x.fill();
    }
    x.restore();
  }
  bird(t, Y) {
    const { fore: x, W, H, k } = this, TAU = Math.PI * 2;
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, x.canvas.width, x.canvas.height); x.restore();
    const go = turnC(t, 2), face = Math.sign(go || 1) * clamp(Math.abs(go) * 3.2, .55, 1);   // which way it is carving
    const squat = 26 + 22 * turnC(t, 4), flap = i => turn(t, 16) * (5 + i * 6) + turn(t, 10) * i * 5;
    x.save(); x.translate(this.path(t), Y * H + 372 * k); x.scale(k, k);
    x.fillStyle = '#e9f0ff';                                // powder thrown off the outside edge
    for (let i = 0; i < 16; i++) { const a = (t * 2 + rand(i)) % 1; x.globalAlpha = 1 - a; x.fillRect(-Math.sign(go) * (90 + a * 230 * (.4 + rand(i + 50))), -10 - Math.sin(a * 3) * 120 * rand(i + 90), 20, 16); }
    x.globalAlpha = 1; x.scale(face, 1); x.rotate(.2 * Math.abs(go));
    x.lineCap = x.lineJoin = 'round';
    const line = (c, w, ...p) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
    const curve = (c, w, d) => { x.strokeStyle = c; x.lineWidth = w; x.stroke(new Path2D(d)); };
    const hip = -330 + squat;
    line('#c9a227', 17, -170, -26, 200, -26, 238, -52); line('#c23a78', 21, -48, hip, 38, -185 + squat * .4, -14, -34);
    line('#ffd84a', 21, -210, 6, 190, 6, 232, -24); line('#ff6fae', 23, -6, hip, 82, -178 + squat * .4, 24, -6);
    x.translate(0, squat);
    line('#d6def5', 11, 95, -385, -120, -150 - squat);      // pole
    flamingo(x, line, turn(t, 6) * .06, turnC(t, 4) * 9, flap, [105, -372], 'goggles');
    x.restore();
  }
}
class Cyclist extends Ride {
  get by() { return 'cycling with a flamingo to '; }
  get legs() { return ['#c23a78', '#ff6fae']; }
  cyclist(x, line, t, crank, bob) {
    x.translate(694, 785);
    flamingo(x, line, Math.sin(t * 6) * .05, Math.sin(crank * 2 + 1) * 10, i => Math.sin(t * 13 - i * 1.1) * (8 + i * 7), [245, -360 - bob], 'helmet');
  }
}
/* A gang of flamingos mowing. Grass covers the old page, and the next page is underneath. */
class Mowers extends Ride {
  static bg = [6, 26, 14];
  get down() { return 2; }
  get by() { return 'flamingos are mowing the way to '; }
  size() {
    const { W, H } = this, k = this.k = Math.min(.42 * H / 730, .84 * W / 880), tall = 800 * k;
    this.n = 1 + clamp(Math.round((H - tall) / ((W < 1400 * k ? 640 : 480) * k)), 1, 5); this.lane = (H - tall) / (this.n - 1); this.first = tall;
    this.gap = 420 * k / W; this.v = 380 * k; this.tile = this.v * RUN;
    this.grass = [this.turf(true), this.turf(false)];
  }
  turf(tall) {                        // one strip of lawn that repeats sideways
    const { k, tile } = this, h = Math.max(this.lane, this.first) + 90 * k, z = 2 / this.e.cw, c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = Math.ceil(tile * z); c.height = Math.ceil(h * z); x.scale(c.width / tile, c.height / h);
    x.fillStyle = tall ? '#1c7a33' : '#17572a'; x.fillRect(0, 60 * k, tile, h); x.lineCap = 'round';
    const rows = Math.ceil(h / (34 * k)), per = Math.ceil(tile / (17 * k));
    for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) {
      const id = j * per + i, y = 90 * k + j * 34 * k, px = (i + rand(id)) / per * tile, up = (tall ? 58 + 42 * rand(id + 7) : 12) * k, lean = (rand(id + 3) - .5) * 44 * k;
      x.strokeStyle = tall ? ['#146128', '#2fae4a', '#58d264', '#a4ec6c'][id * 7 % 4] : ['#1d6a31', '#26803b'][id % 2]; x.lineWidth = (tall ? 9 : 7) * k;
      for (const at of [px - tile, px, px + tile]) { x.beginPath(); x.moveTo(at, y); x.quadraticCurveTo(at, y - up * .6, at + lean, y - up); x.stroke(); }
      if (tall && rand(id + 21) > .985) { x.fillStyle = ['#fff', '#ffd84a', '#ff5a5a'][id % 3]; x.beginPath(); x.arc(clamp(px, 20 * k, tile - 20 * k), y - up, 17 * k, 0, 7); x.fill(); }
    }
    return { c, h };
  }
  /* phase 1 leaving (grass grows), 2 arriving (grass is cut), 0 a loop for the element */
  paint(t, X, phase = 0, u = 0) {
    const { back: x, fore: f, W, H, k, n, tile } = this;
    for (const c of [x, f]) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.restore(); }
    const cuts = [];
    for (let i = 0; i < n; i++) {
      const y1 = this.first + i * this.lane, y0 = i ? y1 - this.lane : 0, rest = W < 1400 * k ? [.42, .46, .4, .48][i % 4] : [.3, .26, .35, .28][i % 4], late = [0, .16, .07, .2][i % 4];
      let cut = -1, at = rest;
      if (phase === 1) { const q = clamp((u - .4 - late * .5) / .5, 0, 1); at = -this.gap - .1 + (rest + this.gap + .1) * (1 - (1 - q) ** 2); }
      if (phase === 2) { cut = -.25 + (1.4 + .25) * clamp(u * 1.2 - late, 0, 1); at = -smin(-cut - this.gap, -rest, .12); }
      const strip = (g, a, b) => {      // paint one piece of the lane, scrolled by the shared clock
        if (b <= a) return; x.save(); x.beginPath(); x.rect(a, y0 - 90 * k, b - a, y1 - y0 + 90 * k + (i === n - 1 ? 40 : 0)); x.clip();
        for (let px = -(t * this.v + i * 300 * k) % tile; px < W + 20; px += tile) x.drawImage(g.c, px, y0 - 90 * k, tile, g.h);
        x.restore();
      };
      for (const c of [x, f]) { c.save(); if (i % 2) { c.translate(W, 0); c.scale(-1, 1); } }   // every other lane runs back the other way
      const blade = at * W + 340 * k;
      strip(this.grass[1], -20, blade); strip(this.grass[0], blade, W + 20);
      if (cut > -.2) cuts.push(() => {                      // cut grass gone: letters first, then the page itself
        x.save(); if (i % 2) { x.translate(W, 0); x.scale(-1, 1); }
        x.globalCompositeOperation = 'destination-out'; const e = cut * W, top = i ? y0 : -20, tall = y1 - top + (i === n - 1 ? 40 : this.e.ch * .7);
        x.fillStyle = '#000'; x.fillRect(-20, top, e - W * .1 + 20, tall); x.globalAlpha = .66; x.fillRect(e - W * .1, top, W * .1, tall); x.restore();
      });
      this.mower(f, t + i * 1.37, at * W, y1 - 14 * k, blade < W + 40);
      x.restore(); f.restore();
    }
    cuts.forEach(cut => cut());                             // last, or the next lane's tall blades would hang over a mown one
    if (phase === 1 && u < .75) {                           // ragged grass line climbing the old page
      x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.moveTo(-20, -20);
      const line = H * 1.12 - (H * 1.12 + 170 * k) * u / .62, step = 15 * k;
      for (let i = 0; i * step < W + 40; i++) x.lineTo(i * step - 10, line + (i % 2 ? 0 : 110 * k) + 70 * k * (rand(i) + Math.sin(i * .13)));
      x.lineTo(W + 40, -20); x.fill(); x.restore();
    }
    this.e.upload(this.source.tex, x.canvas); this.e.upload(this.e.state.rider, f.canvas);
  }
  mower(x, t, X, Y) {
    const { k } = this, step = t * Math.PI * 2 * 12 / RUN, bob = Math.abs(Math.sin(step)) * 12, shake = turn(t, 60) * 3;
    x.save(); x.translate(X, Y); x.scale(k, k); x.lineCap = x.lineJoin = 'round';
    const line = (c, w, ...p) => { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
    for (let i = 0; i < 18; i++) {                          // clippings, thrown back over the shoulder
      const a = (t * 1.25 + rand(i)) % 1; x.fillStyle = i % 3 ? '#8df06a' : '#d8ff8a'; x.globalAlpha = 1 - a * a;
      x.fillRect(200 - a * (330 + 330 * rand(i + 50)), -60 - Math.sin(a * 3) * 250 * (.4 + rand(i + 90)), 22, 18);
    }
    for (let i = 0; i < 4; i++) { const a = (t * 1.5 + i / 4) % 1; x.globalAlpha = .75 * (1 - a); x.fillStyle = '#dfe6f5'; x.beginPath(); x.arc(330 - a * 70, -175 - a * 130, 14 + a * 26, 0, 7); x.fill(); }
    x.globalAlpha = 1;
    x.save(); x.translate(-190, -bob);
    const leg = (a, c) => { const fx = 20 + Math.cos(a) * 95, fy = -Math.max(0, Math.sin(a)) * 80 + bob; line(c, 24, -6, -330, 34 + Math.cos(a) * 34 - 26, -178, fx, fy - 8, fx + 48, fy - 8); };
    leg(step + Math.PI, '#c23a78');
    flamingo(x, line, turn(t, 6) * .06, turnC(t, 12) * 9, i => turn(t, 16) * (5 + i * 5), [168, -300 + bob], 'straw');
    leg(step, '#ff6fae'); x.restore();
    x.translate(-46, shake); x.scale(1.24, 1.24);
    line('#e9f0ff', 16, -4, -240, 26, -240, 215, -95);     // handle
    x.fillStyle = '#ff3b52'; x.fill(new Path2D('M190 -40L205 -105L395 -105L440 -40Z'));
    x.fillStyle = '#ffd84a'; x.fillRect(262, -158, 96, 54); line('#3a2a50', 16, 330, -160, 330, -178);
    for (const cx of [228, 398]) { x.fillStyle = '#1b1430'; x.beginPath(); x.arc(cx, -34, 36, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(cx, -34, 15, 0, 7); x.fill(); }
    x.restore();
  }
}
/* ------------------------------------------------------- the 3D lawnmowers */
/* The page is the ground. Grass comes up through it in patches, the camera drops to a low shot, five birds
 * run in from five directions, fall into line and mow, and only then does the next page show through. Pass 1 casts four rays per glyph, pass 2 picks the glyph that fits.   */
const BIRDS = 5, BITS = 40, JOINTS = 11, TALL = .2, SEEDS = 8, TURNS = 5;
const RAYS = `#version 300 es
precision highp float; precision highp int;
uniform vec2 uGrid; uniform float uAsp,uSub,uTime,uPage,uLeft,uGrow,uBare,uFocal; uniform int uPlanet;
uniform vec3 uCam,uRight,uUp,uFwd; uniform vec4 uBird[${BIRDS}]; uniform vec3 uJ[${BIRDS * JOINTS}]; uniform vec4 uBit[${BITS}];
uniform vec3 uSeed[${SEEDS}]; uniform vec4 uTrail[${BIRDS * TURNS}]; uniform float uJoin[${BIRDS}];   // where grass starts, what was cut on the way in, where each lane begins
out vec4 outColor;
const float TALL=${TALL};
const vec3 KEY=vec3(-.36,.72,.59);
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float ell(vec3 p,vec3 r){ float a=length(p/r),b=length(p/(r*r)); return a*(a-1.)/max(b,1e-4); }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 d=b-a; p-=a; return length(p-d*clamp(dot(p,d)/dot(d,d),0.,1.))-r; }
float box(vec3 p,vec3 b,float r){ p=abs(p)-b+r; return length(max(p,0.))+min(max(p.x,max(p.y,p.z)),0.)-r; }
float disc(vec3 p,float r,float h){ vec2 d=vec2(length(p.xz)-r,abs(p.y)-h); return min(max(d.x,d.y),0.)+length(max(d,0.)); }
int bird=0; int mat=0;
void put(inout float d,float e,int m){ if(e<d){ d=e; mat=m; } }
/* one flamingo and its mower, looking along +x, feet at y 0 */
float map(vec3 p){
  const float Z=.7;
  int j=bird*${JOINTS}; vec3 b=p-uJ[j], s=vec3(p.xy,abs(p.z)); vec3 bs=vec3(b.xy,abs(b.z)); mat=7;
  float d=ell(b,vec3(.25,.155,.145)); vec3 q=b-vec3(-.21,.035,0.); q.xy=mat2(.95,-.31,.31,.95)*q.xy;
  d=smin(d,ell(q,vec3(.18,.06,.085)),.09);
  float n=cap(p,uJ[j+5],uJ[j+6],.052); n=smin(n,cap(p,uJ[j+6],uJ[j+7],.045),.03); n=smin(n,cap(p,uJ[j+7],uJ[j+8],.041),.03); n=smin(n,cap(p,uJ[j+8],uJ[j+9],.040),.03);
  d=smin(d,n,.09);
  vec3 h=p-uJ[j+9]; vec3 lk=uJ[j+10]; float c=cos(lk.x),sn=sin(lk.x); h.xz=mat2(c,-sn,sn,c)*h.xz; c=cos(lk.y); sn=sin(lk.y); h.xy=mat2(c,-sn,sn,c)*h.xy; h*=Z;   // big heads read better
  d=smin(d,ell(h,vec3(.076,.066,.058))/Z,.03);
  put(d,ell(bs-vec3(-.05,.03,.125),vec3(.215,.105,.05)),b.x<-.17?9:8);
  put(d,cap(s,vec3(uJ[j].x+.09,uJ[j].y-.01,.135),vec3(.36,.585,.14),.03),8);
  put(d,ell(p-uJ[j+6]-vec3(-.005,.02,0.),vec3(.068,.03,.066)),13);
  put(d,(cap(h,vec3(.05,-.004,0.),vec3(.118,-.022,0.),.031))/Z,10); put(d,(cap(h,vec3(.125,-.03,0.),vec3(.128,-.09,0.),.022))/Z,9);
  vec3 hs=vec3(h.xy,abs(h.z)); put(d,(length(hs-vec3(.03,.016,.042))-.027)/Z,19); put(d,(length(hs-vec3(.043,.016,.058))-.017)/Z,9);
  if((bird&1)==0){ vec3 t=h-vec3(-.008,.056,0.); t.xy=mat2(.985,-.17,.17,.985)*t.xy; put(d,(disc(t,.145,.007)-.006)/Z,12); put(d,(disc(t-vec3(0.,.05,0.),.072,.045)-.008)/Z,t.y<.034?13:12); }
  else { vec3 t=h-vec3(-.004,.03,0.); put(d,max(length(t)-.075,-t.y)/Z,14); put(d,box(t-vec3(.085,.012,0.),vec3(.062,.009,.058),.008)/Z,14); }
  for(int i=0;i<2;i++){ vec3 k=uJ[j+1+i*2],f=uJ[j+2+i*2]; float z=i==0?.06:-.06; int m=i==0?11:20;
    put(d,min(cap(p,vec3(-.02,.52,z),k,.022),cap(p,k,f,.018)),m); put(d,box(p-f-vec3(.035,-.008,0.),vec3(.062,.012,.042),.01),m); }
  vec3 w=p-vec3(.79,.155,0.); float taper=w.x*.12; put(d,box(w,vec3(.23,.052-taper*.3,.2),.03),14);
  put(d,disc(w-vec3(-.01,.095,0.),.092,.05)-.01,16); put(d,disc(w-vec3(-.01,.168,0.),.05,.012)-.008,9); put(d,cap(w,vec3(.09,.1,.06),vec3(.15,.13,.1),.022),15);
  put(d,min(cap(s,vec3(.62,.17,.13),vec3(.35,.56,.14),.0145),cap(p,vec3(.35,.56,-.15),vec3(.35,.56,.15),.0165)),16);
  vec3 wh=vec3(abs(p.x-.79)-.165,p.y-.075,abs(p.z)-.215); float r=length(wh.xy); put(d,max(r-.076,abs(wh.z)-.026),r<.034?12:15);
  return d;
}
vec2 slab(vec3 ro,vec3 rd,vec3 a,vec3 b){ vec3 i=1./rd,t=(a-ro)*i,u=(b-ro)*i,n=min(t,u),f=max(t,u); return vec2(max(max(n.x,n.y),n.z),min(min(f.x,f.y),f.z)); }
const vec3 LO=vec3(-.46,-.01,-.27),HI=vec3(1.05,1.62,.27);
vec3 into(vec3 v,int i){ vec2 h=uBird[i].zw; return vec3(v.x*h.x+v.z*h.y,v.y,v.z*h.x-v.x*h.y); }   // into the bird's own directions
vec3 back(vec3 v,int i){ vec2 h=uBird[i].zw; return vec3(v.x*h.x-v.z*h.y,v.y,v.z*h.x+v.x*h.y); }
int laneOf(float z){ return z>1.?-1:int(floor((1.-z)*1.5)); }
bool inPage(vec2 p){ return uPage>.5&&abs(p.x-uLeft)<uAsp&&abs(p.y)<1.; }
bool mown(vec2 p){
  int l=laneOf(p.y); if(l<0||(l<${BIRDS}&&p.x>uJoin[l]&&p.x<uBird[l].x+.79)) return true;
  if(uJoin[0]>-99.) for(int i=0;i<${BIRDS * TURNS};i++){ vec4 s=uTrail[i]; vec2 d=s.zw-s.xy,q=p-s.xy; q-=d*clamp(dot(q,d)/max(dot(d,d),1e-5),0.,1.); if(dot(q,q)<.085) return true; }
  return false;
}
/* when (0 to 1) the change reaches this spot: it spreads from a few places that start one after another */
float due(vec2 p,float n){ float d=.88,k=.95*inversesqrt(clamp(uAsp,.4,2.)); for(int i=0;i<${SEEDS};i++) d=min(d,uSeed[i].z+length(p-uSeed[i].xy)*k); return d+n*.1; }
/* height of the grass here. kind: 4 tall, 5 cut, 6 the page itself */
float turf(vec2 p,out int kind,out float id){
  const float F=20.; vec2 g=p*F, c=floor(g); vec2 key=vec2(mod(c.x,8.*F),c.y); id=hash(key+.5);
  bool cut=mown((c+.5)/F), page=inPage(p); kind=cut?5:4;
  vec2 o=vec2(hash(key+7.),hash(key+31.))*.4+.3; o.x+=.16*sin(uTime*3.927+c.x*.35+c.y*.6);
  float up=1.;
  if(uGrow<1.) up=clamp((uGrow*1.2-due(p,hash(key+77.)))*4.,0.,1.);
  else if(page&&uBare>0.) up=1.-clamp((uBare*1.5-due(p,hash(key+77.))-(cut?0.:.3))*6.,0.,1.);
  if(up<=0.){ if(page) kind=6; return 0.; }
  return (cut?.032:TALL*(.55+.45*id))*(1.-.95*min(1.,length(g-c-o)*1.35))*up;
}
float shade(vec3 p){                                       // the birds' shadow on the ground
  float s=1.;
  for(int i=0;i<${BIRDS};i++){ vec3 o=into(p-vec3(uBird[i].x,0.,uBird[i].y),i),key=into(KEY,i); vec2 t=slab(o,key,LO,HI); if(t.y<max(t.x,0.)) continue;
    bird=i; float d=max(t.x,.02); for(int k=0;k<14;k++){ float e=map(o+key*d); s=min(s,9.*e/max(d,.15)); d+=clamp(e,.03,.16); if(s<.02||d>t.y) break; } }
  return .3+.7*clamp(s,0.,1.);
}
vec3 glow(){ return uPlanet==2?vec3(.42,.72,1.):uPlanet==1?vec3(1.,.46,.24):vec3(1.,.72,.3); }
vec4 sky(vec3 rd){
  const vec3 P=vec3(-.29,.24,-.926); const float R=.235;
  float az=atan(rd.x,-rd.z), hill=.018+.03*(.5+.5*sin(az*5.+1.))+.018*sin(az*13.)+.01*sin(az*31.);
  if(rd.y<hill) return vec4(mix(vec3(.10,.07,.2),glow()*.35,smoothstep(hill-.02,hill,rd.y)*.6),3.);
  float m=dot(rd,P), a=acos(clamp(m,-1.,1.));
  if(a<R){ vec3 u=normalize(cross(vec3(0,1,0),P)),v=cross(P,u); vec2 q=vec2(dot(rd,u),dot(rd,v))/sin(R); float z=sqrt(max(0.,1.-dot(q,q))); vec3 n=vec3(q,z);
    float lon=atan(n.x,n.z)+uTime*.12, land=sin(lon*3.+sin(n.y*5.))+sin(n.y*7.+lon*2.)*.7+sin(lon*7.-n.y*4.)*.4, lit=pow(clamp(dot(n,normalize(vec3(-.5,.55,.65))),0.,1.),.8);
    vec3 col=uPlanet==2?(abs(n.y)>.86?vec3(1.):land>.35?vec3(.25,.85,.42):vec3(.12,.4,1.)):uPlanet==1?mix(vec3(1.,.42,.2),vec3(.55,.16,.09),step(.4,land)):mix(vec3(1.,.8,.35),vec3(1.,.5,.2),n.y<0.?step(.5,fract(n.y*7.)):0.);
    return vec4(uPlanet==0?col:col*(.12+1.05*lit)+glow()*pow(1.-z,3.)*.5,1.); }
  vec3 col=vec3(.035,.03,.09)+glow()*(.26*exp(-(a-R)*5.)+.12*exp(-rd.y*9.));
  vec2 g=vec2(az*46.,rd.y*52.), c=floor(g); float s=hash(c+9.);
  if(s>.965&&length(g-c-.5)<.3) return vec4(vec3(.75,.8,1.)*(.5+.5*sin(uTime*2.356+s*900.)),2.);
  return vec4(col,0.);
}
void main(){
  vec2 uv=gl_FragCoord.xy/(uGrid*uSub), sc=vec2((uv.x*2.-1.)*uAsp,1.-uv.y*2.);
  vec3 rd=normalize(uFwd*uFocal+uRight*sc.x+uUp*sc.y), ro=uCam, col; float T=60.; int M=0,obj=0;
  /* birds */
  for(int i=0;i<${BIRDS};i++){ vec3 o=into(ro-vec3(uBird[i].x,0.,uBird[i].y),i),v=into(rd,i); vec2 t=slab(o,v,LO,HI); t.x=max(t.x,0.); if(t.y<t.x||t.x>T) continue;
    bird=i; float d=t.x; for(int k=0;k<56;k++){ float e=map(o+v*d); if(e<.0022*max(1.,d*.35)){ if(d<T){ T=d; M=mat; obj=i+1; } break; } d+=e*.92; if(d>t.y) break; } }
  vec3 N=vec3(0,1,0);
  if(obj>0){ bird=obj-1; int keep=M; vec3 p=into(ro+rd*T-vec3(uBird[bird].x,0.,uBird[bird].y),bird); N=vec3(0);
    for(int i=0;i<4;i++){ vec3 e=.5773*(2.*vec3(((i+3)>>1)&1,(i>>1)&1,i&1)-1.); N+=e*map(p+e*.0025); } N=back(normalize(N),bird); M=keep;
    vec3 deck=bird==0?vec3(1.,.16,.2):bird==1?vec3(.1,.85,.95):bird==2?vec3(1.,.72,.1):bird==3?vec3(.62,.4,1.):vec3(1.,.42,.12);
    vec3 a=M==7?vec3(1.,.36,.62):M==8?vec3(.95,.17,.47):M==9?vec3(.13,.1,.2):M==10?vec3(1.,.9,.74):M==11?vec3(1.,.42,.62):M==12?vec3(1.,.83,.4):M==13?(bird==0?vec3(.1,.9,.85):vec3(1.,.85,.15)):M==14?deck:M==15?vec3(.2,.2,.3):M==16?vec3(.8,.85,.95):M==19?vec3(1.):vec3(.75,.24,.45);
    if(M==7) a=mix(a,vec3(1.,.66,.8),smoothstep(.75,1.1,p.y)*.35);
    if(M==8) a*=.82+.3*step(.5,fract((p.x-p.y*.6)*13.));    // rows of feathers
    float k=max(dot(N,KEY),0.), up=.5+.5*N.y, rim=pow(1.-max(dot(N,-rd),0.),2.6);
    col=a*(.16+.2*up+.95*k)+glow()*rim*(.35+.9*max(dot(N,normalize(vec3(.3,.45,-.84))),0.));
    if(M==7||M==14||M==16||M==9||M==19) col+=pow(max(dot(reflect(rd,N),KEY),0.),24.)*(M==14||M==16?.9:.35);
    col*=.55+.45*smoothstep(0.,.45,p.y);
    col*=exp(-max(T-3.4,0.)*.13);
  }
  /* ground */
  if(rd.y<-.002){
    float t0=max((ro.y-TALL)/-rd.y,0.), t1=ro.y/-rd.y, len=min(t1-t0,1.1), t=t0, h=0., id=0.; int kind=5; bool hit=false; vec3 p;
    if(t0<T&&t0<15.){
      for(int i=0;i<30;i++){ t=t0+len*(float(i)+.6)/30.; p=ro+rd*t; h=turf(p.xz,kind,id); if(p.y<h){ hit=true; break; } }
      if(!hit){ t=t0+len; p=ro+rd*t; turf(p.xz,kind,id); }
      if(t<T){ T=t; obj=0; M=kind; float s=shade(p+vec3(0,.01,0));
        if(kind==6) col=vec3(s);
        else { float tip=kind==4?max(clamp(p.y/TALL,0.,1.),.62*smoothstep(0.,.3,1.-uGrow)):.42; int l=laneOf(p.z);
          col=kind==4?mix(vec3(.02,.12,.06),mix(vec3(.2,.78,.24),vec3(.72,.98,.3),id),tip*tip*1.25+.04):vec3(.10,.40,.17)*((l&1)==0?1.15:.72)*(.6+.7*id);
          if(kind==4&&id>.972){ col=fract(id*991.)>.5?vec3(1.):vec3(1.,.85,.2); M=12; }
          col=col*(.35+.75*s)+glow()*tip*tip*(kind==4?.16:.05); col*=exp(-max(t-3.2,0.)*.22); } }
    }
  }
  if(T>50.){ vec4 k=sky(rd); col=k.rgb; M=int(k.a); }
  for(int i=0;i<${BITS};i++){ vec4 b=uBit[i]; if(b.w>0.&&b.z<T+.02&&length(sc-b.xy)<b.w){ bool smoke=i%8>5; col=smoke?mix(vec3(.75,.78,.9),col,.35):i%3==0?vec3(.95,1.,.5):vec3(.45,.95,.35); M=smoke?18:17; obj=0; } }
  outColor=vec4(clamp(col,0.,1.),float(M+obj*32)/255.);
}`;
const TYPE = `#version 300 es
precision highp float; precision highp int;
uniform sampler2D uS,uP,uC,uAtlas,uSign; uniform vec2 uSize,uCell,uGrid; uniform vec3 uCam,uRight,uUp,uFwd;
uniform float uAsp,uSub,uFocal,uLeft,uShow,uText,uTime;
out vec4 outColor;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
const int RAMP[50]=int[50](32,46,58,45,61,43,42,35,37,64,  32,46,58,126,43,118,119,119,87,77,  32,46,44,59,105,118,119,121,89,87,  32,46,58,61,120,88,35,88,88,35,  32,46,58,111,111,79,48,48,64,64);
void main(){
  vec2 p=vec2(gl_FragCoord.x,uSize.y-gl_FragCoord.y), cell=floor(p/uCell), f=p-cell*uCell; float n=hash(cell+3.);
  if(n>=uShow){ outColor=vec4(0); return; }
  int S=int(uSub); vec4 s[4]; int m[4]; int top=0;
  for(int i=0;i<4;i++){ s[i]=texelFetch(uS,ivec2(cell)*S+(S>1?ivec2(i&1,i>>1):ivec2(0)),0); m[i]=int(s[i].a*255.+.5); top=max(top,m[i]>>5); }
  vec3 c=vec3(0); float w=0.; int bits=0, kind=0;
  for(int i=0;i<4;i++) if((m[i]>>5)==top){ c+=s[i].rgb; w+=1.; bits|=1<<i; kind=m[i]&31; }
  c/=w; vec3 bg,ink; int code;
  vec4 sg=texelFetch(uSign,ivec2(cell),0);
  if(uText>.5&&sg.a>0.){ bg=vec3(.02,.02,.05); ink=sg.rgb; code=int(sg.a*255.+.5); }
  else if(kind==6){                                         // the page, lying on the ground
    vec2 uv=(cell+.5)/uGrid; vec3 rd=uFwd*uFocal+uRight*(uv.x*2.-1.)*uAsp+uUp*(1.-uv.y*2.); vec3 h=uCam+rd*(uCam.y/max(-rd.y,1e-3));
    vec2 q=clamp(vec2((h.x-uLeft)/uAsp*.5+.5,h.z*.5+.5),0.,.9999); ivec2 at=ivec2(q*uGrid);
    vec3 g=texelFetch(uP,at,0).rgb; vec4 ch=texelFetch(uC,at,0);
    if(ch.a>0.){ bg=clamp(g*2.-ch.rgb,0.,1.)*c.r; ink=ch.rgb*c.r; code=int(ch.a*255.+.5); }
    else { bg=g*c.r; ink=clamp(g+(lum(g)>.5?-.1:.1),0.,1.)*c.r; code=46; }
  } else {
    float mx=max(c.r,max(c.g,c.b)), l=clamp(mx*(kind<3?.8:1.12)+(kind==4||kind==5?(n-.5)*.22:0.),0.,.999);
    int set=kind==7||kind==8||kind==11||kind==20?1:kind==4||kind==5?2:kind==12||kind==16?3:kind==15?4:0;
    code=RAMP[set*10+int(l*10.)];
    if(kind==2) code=43; if(kind==17) code=n>.5?39:44; if(kind==18) code=111; if(kind==3) code=94;
    if(S>1&&top>0&&bits!=15) code= bits==5||bits==10?124: bits==3?34: bits==12?95: bits==7||bits==14||bits==1||bits==8?47: 92;   // the four rays show how the outline crosses this cell
    ink=c/max(mx,.02)*(.22+.78*pow(mx,.8)); bg=c*(top>0?(bits==15||S<2?.34:.06):kind<4?.22:.24); if(top>0&&bits!=15) ink=ink*.75+.18;
  }
  int g=clamp(code-32,0,94); ivec2 at=ivec2(g%16,g/16)*ivec2(uCell)+ivec2(f);
  outColor=vec4(mix(bg,ink,texelFetch(uAtlas,at,0).r),1.);
}`;
const step01 = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const mouse = [0, 0]; addEventListener('pointermove', e => { mouse[0] = e.clientX / innerWidth * 2 - 1; mouse[1] = e.clientY / innerHeight * 2 - 1; }, { passive: true });
class Lawn3D {
  static bg = [5, 9, 14];
  static leave = 4600; static arrive = 3200; static hold = 7900;     // hold: the page never shows before this
  static grown = 2.6; static line = 4.4;                              // seconds: grass is up, last bird is in line
  /* start (from the spot where it falls into line), first direction, moment it is in line, seconds it takes to get there */
  static ways = [[-2.3, 2, 1.2, -.9, 3.7, 1.5], [3.4, -.3, -2.6, -.3, 4.1, 1.7], [-3.6, .2, 1.5, -.2, 3.4, 1.3], [3, -2.4, -2.2, -.2, 4.4, 1.7], [-.6, -4, -.2, 1.6, 3.9, 1.6]];
  static seeds = [[-.62, .45], [.7, -.5], [.12, .75], [-.25, -.65], [.82, .55], [-.9, -.35], [.3, -.05], [-.35, .1]];
  static lanes = [2 / 3, 0, -2 / 3, -4 / 3, -2]; static stagger = [-.5, .62, -.2, .95, .2];
  constructor(engine, W, H, planet, sign) {
    const gl = engine.gl; this.e = engine; this.planet = planet; this.asp = engine.cols * engine.cw / (engine.rows * engine.ch);
    this.rays = this.program(RAYS); this.type = this.program(TYPE);
    this.fbo = gl.createFramebuffer(); this.scene = gl.createTexture(); this.sharp(2);
    this.source = { tex: engine.texture(new Uint8Array([...Lawn3D.bg, 255]), 1, 1), chars: Ride.prototype.sign.call({ e: engine, by: 'flamingos are mowing the way to ' }, sign), bg: Lawn3D.bg, motion: 0 };
    this.look = [0, 0]; this.slow = 0;
    this.ways = Lawn3D.ways.map(([x, z, vx, vz, at, secs], i) => {      // the way in, measured so that a bird can walk it at any pace
      const X = at + Lawn3D.stagger[i], Z = Lawn3D.lanes[i], p = [[X + x, Z + z], [X + x + vx, Z + z + vz], [X - 1.5, Z], [X, Z]], pts = []; let len = 0;
      for (let k = 0; k <= 48; k++) {
        const a = k / 48, b = 1 - a, w = [b * b * b, 3 * b * b * a, 3 * b * a * a, a * a * a], v = [0, 1].map(j => p.reduce((s, q, n) => s + q[j] * w[n], 0));
        if (k) len += Math.hypot(v[0] - pts[k - 1][0], v[1] - pts[k - 1][1]); pts.push([...v, len]);
      }
      return { at, secs, len, pts, X };
    });
  }
  along({ pts, len, X }, i, s) {      // x, z and heading after s units
    if (s >= len) return [X + s - len, Lawn3D.lanes[i], 1, 0];
    let k = 1; while (k < 48 && pts[k][2] < s) k++;
    const a = pts[k - 1], b = pts[k], c = pts[Math.min(48, k + 1)], z = pts[Math.max(0, k - 2)], f = (s - a[2]) / (b[2] - a[2]), n = (u, v) => { const d = Math.hypot(v[0] - u[0], v[1] - u[1]); return [(v[0] - u[0]) / d, (v[1] - u[1]) / d]; };
    const g = n(z, b), h = n(a, c), dx = g[0] + (h[0] - g[0]) * f, dz = g[1] + (h[1] - g[1]) * f, d = Math.hypot(dx, dz);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, dx / d, dz / d];
  }
  program(frag) {
    const { gl } = this.e, p = gl.createProgram(), u = {};
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  sharp(sub) {                        // 2: four rays per glyph. 1: one ray, for slow machines
    const { gl, cols, rows } = this.e; this.sub = sub;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.scene); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols * sub, rows * sub, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, q, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.scene, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  free() { const { gl, prog } = this.e; this.e.release(this.source); gl.deleteTexture(this.scene); gl.deleteFramebuffer(this.fbo); gl.deleteProgram(this.rays.p); gl.deleteProgram(this.type.p); gl.useProgram(prog); }
  pose(x, i) {                        // joints of one bird after walking x units: two steps per unit, so 8 units loop
    const a = (x * 2 + i * .37) * Math.PI * 2, bob = Math.abs(Math.sin(a)) * .022, by = .635 + bob, out = [[0, by, 0]];
    for (const side of [0, 1]) {
      const f = ((a / (Math.PI * 2) + side / 2) % 1 + 1) % 1, down = f < .5, s = down ? f * 2 : f * 2 - 1, fx = -.02 + (down ? .125 - .25 * s : -.125 + .25 * step01(0, 1, s)), fy = .02 + (down ? 0 : Math.sin(s * Math.PI) * .15), z = side ? -.06 : .06;
      const hx = -.02, hy = .52, dx = fx - hx, dy = fy - hy, d = Math.min(Math.hypot(dx, dy), .597), q = Math.sqrt(.09 - d * d / 4);
      out.push([(hx + fx) / 2 + dy / d * q, (hy + fy) / 2 - dx / d * q, z], [fx, fy, z]);   // the knee of a flamingo bends backwards
    }
    const nod = Math.sin(a * 2 + 1) * .022, sway = Math.sin(a + i) * .02;
    out.push([.17, by + .03, 0], [.335, by + .13, sway * .4], [.29 + nod * .5, by + .30, sway * .8], [.225 + nod, by + .43, sway], [.30 + nod, by + .545, sway], [0, 0, 0]);
    return out;
  }
  paint(t, X, phase = 0, u = 0) {
    if (phase) t *= cfg.speed;
    const { asp } = this, q = u < .5 ? Math.sqrt(u / 2) : 1 - Math.sqrt((1 - u) / 2), off = Lawn3D.stagger, { grown, line } = Lawn3D, T = Lawn3D.arrive / 1000, home = line + .42;
    let P = t, Q = phase ? -smin(-t, -line, 1) : t, left = home, page = 0, bare = 0, flat = 0, show = 1;        // the gang walks one unit a second, the camera waits for it
    const grow = phase ? clamp(t / grown, 0, 1) : 1;
    if (phase) flat = 1 - step01(1.6, 3.5, t);
    if (phase === 1) { page = +(t < grown); show = clamp(t / .3, 0, 1) * 1.01; }
    else if (phase === 2 && u > 0) {                                     // mown long enough: the page comes through and the gang walks off it
      this.t1 ??= t; left = this.t1 + .3 - asp * .6; page = 1; bare = clamp(q / .62, 0, 1);
      P += Math.max(0, 1.5 + asp * .4 - T * .7) * step01(0, .8, q); Q = P + (left - .42 - P) * step01(0, .5, q); flat = step01(.12, .72, q); show = 1.01 * (1 - clamp((q - .86) / .14, 0, 1));
    }
    const w = t * Math.PI / 4, free = 1 - flat, F = this.F = 3;
    if (!phase || phase === 2) for (const i of [0, 1]) this.look[i] += (mouse[i] - this.look[i]) * .06;
    const lerp = (a, b) => a + (b - a) * flat, el = lerp((asp < 1 ? .40 : .17) + .09 * Math.sin(w + 1) - this.look[1] * .06, Math.PI / 2), az = (.30 + .42 * Math.sin(w) + this.look[0] * .22) * free, d = lerp(Math.max(F * 1.12, F * .80 / asp), F);
    const at = [lerp(Q + .42, left), lerp(asp < 1 ? .3 : .56, 0), lerp(asp < 1 ? -.1 : .2, 0)], ce = Math.cos(el), se = Math.sin(el), ca = Math.cos(az), sa = Math.sin(az), dir = [ce * sa, se, ce * ca];
    this.cam = at.map((v, i) => v + dir[i] * d); this.fwd = dir.map(v => -v); this.right = [ca, 0, -sa]; this.up = [-se * sa, ce, -se * ca];
    this.seeds = Lawn3D.seeds.flatMap(([x, z], i) => [left + x * asp, z, i * (bare ? .05 : .1)]);
    this.trail = []; this.join = [];
    const walk = off.map((o, i) => {                                     // each bird: x, z, heading, units walked
      const way = this.ways[i]; if (!phase) { this.join.push(-100); this.trail.push(...Array(TURNS * 4).fill(-100)); return [P + o, Lawn3D.lanes[i], 1, 0, P + o]; }
      const wait = way.at - t, s = wait > 0 ? way.len - wait - (way.len - way.secs) * (wait / way.secs) ** 2 : way.len + P - way.at;   // runs in, slows to walking pace
      const cut = k => { const [x, z, dx, dz] = this.along(way, i, clamp(Math.min(s, way.len * k / TURNS), 0, way.len)); return [x + dx * .55, z + dz * .55]; };
      this.join.push(way.X + .5); for (let k = 0; k < TURNS; k++) this.trail.push(...(wait < way.secs ? [...cut(k), ...cut(k + 1)] : [-100, -100, -100, -100]));
      return wait >= way.secs ? [-100, 0, 1, 0, 0] : [...this.along(way, i, s), way.X + s - way.len];
    });
    this.birds = walk.flatMap(b => b.slice(0, 4));
    this.joints = walk.flatMap((b, i) => { const j = this.pose(b[4], i), idle = Math.sin(w * (i % 2 ? 2 : 1) + i * 2); j[10] = [clamp(this.look[0] * -.3 + .28 * idle - (i % 2 ? .25 : .5) * step01(.2, .9, Math.sin(w + i)), -.9, .6), this.look[1] * -.2, 0]; return j.flat(); });
    this.bits = [];
    for (let i = 0; i < BIRDS; i++) for (let k = 0; k < 8; k++) {        // six clippings and two puffs of smoke each
      const id = i * 8 + k, smoke = k > 5, a = ((t * (smoke ? .75 : 1.25) + rand(id)) % 1 + 1) % 1, side = k % 2 ? 1 : -1;
      const [bx, bz, hx, hz] = walk[i], fx = (smoke ? .93 - a * .35 : .55 - a * (.5 + .5 * rand(id + 60))), wy = smoke ? .3 + a * .42 : .12 + Math.sin(a * Math.PI) * (.22 + .4 * rand(id + 90)), fz = smoke ? .1 : side * (.16 + a * .22 * rand(id + 30)), wx = bx + fx * hx - fz * hz, wz = bz + fx * hz + fz * hx;
      const v = [wx - this.cam[0], wy - this.cam[1], wz - this.cam[2]], dot = b => v[0] * b[0] + v[1] * b[1] + v[2] * b[2], z = dot(this.fwd);
      this.bits.push(dot(this.right) * F / z, dot(this.up) * F / z, Math.hypot(...v), z < .3 ? 0 : (smoke ? .018 + a * .04 : .017) * F / z);
    }
    Object.assign(this, { t, page, left, grow, bare, show, text: !phase || (t > line - .6 && q * (phase - 1) < .06) });
  }
  draw() {
    const { e, sub, asp } = this, { gl, atlas } = e, s = e.state.a?.chars ? e.state.a : this.source, now = performance.now();
    if (gl.isContextLost()) return;
    if (this.last && sub > 1) { this.slow = this.slow * .85 + Math.min(200, now - this.last) * .15; if (++this.seen > 12 && this.slow > 40) this.sharp(1); } else this.seen ??= 0;
    this.last = now;
    const use = ({ p, u }, one, two, three) => { gl.useProgram(p); for (const k in one) gl.uniform1f(u[k], one[k]); for (const k in two) gl.uniform2f(u[k], ...two[k]); for (const k in three) gl.uniform3f(u[k], ...three[k]); return u; };
    const one = { uAsp: asp, uSub: this.sub, uFocal: this.F, uLeft: this.left, uTime: this.t }, cam = { uCam: this.cam, uRight: this.right, uUp: this.up, uFwd: this.fwd };
    let u = use(this.rays, { ...one, uPage: this.page, uGrow: this.grow, uBare: this.bare }, { uGrid: [e.cols, e.rows] }, cam);
    gl.uniform1i(u.uPlanet, this.planet); gl.uniform4fv(u.uBird, this.birds); gl.uniform3fv(u.uJ, this.joints); gl.uniform4fv(u.uBit, this.bits); gl.uniform3fv(u.uSeed, this.seeds); gl.uniform4fv(u.uTrail, this.trail); gl.uniform1fv(u.uJoin, this.join);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, e.cols * this.sub, e.rows * this.sub); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, e.canvas.width, e.canvas.height);
    u = use(this.type, { ...one, uShow: this.show, uText: +this.text }, { uGrid: [e.cols, e.rows], uCell: e.px, uSize: [e.canvas.width, e.canvas.height] }, cam);
    [[u.uS, this.scene], [u.uP, s.tex], [u.uC, s.chars], [u.uAtlas, atlas], [u.uSign, this.source.chars]].forEach(([loc, tex], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, i); });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
const KINDS = [Ride, Flamingo, Mowers, Cyclist, Lawn3D];
const newRide = (kind, ...a) => new (KINDS[kind] || Ride)(...a);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; };

/* ----------------------------------------------------------- site switching */
const cfg = { to: [], from: [], image: null, fit: 'cover', bg: '#08090d', motion: 'wave', tint: null, cell: 0, speed: 1, intro: false, maxWait: 4000, ride: null, rideTo: 'sun', rideHere: null, sameTab: false, cta: null, ctaTitle: null, wait: null };
const origins = v => (Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).filter(Boolean).map(o => { try { return new URL(o, location.href).origin; } catch { return null; } }).filter(Boolean);
let active = null, middle = null;
/* ?flamingo-mode=lawnmower on the address plays that ride at once and keeps it on for the trip. For testing. */
const MODE = 'flamingo-mode', MODES = { bicycle: 'bicycle', bike: 'bicycle', skiing: 'flamingo', ski: 'flamingo', lawnmower: 'lawnmower', mower: 'lawnmower', mowing: 'lawnmower', 'flamingo-3d': 'flamingo-3d', 'lawnmower-3d': 'flamingo-3d', '3d': 'flamingo-3d' };
let picked = (new URLSearchParams(location.search).get(MODE) || '').toLowerCase();
if (!Object.hasOwn(MODES, picked)) picked = null;
const kindOf = name => Math.max(0, RIDES.indexOf(name));

class Curtain {                       // full-window overlay
  constructor(cell, t0) {
    const c = this.canvas = document.createElement('canvas');
    c.setAttribute('aria-hidden', 'true'); c.setAttribute('data-pelican-ui', '');
    this.w = innerWidth; this.h = innerHeight;
    Object.assign(c.style, { position: 'fixed', left: 0, top: 0, width: this.w + 'px', height: this.h + 'px', maxWidth: 'none', margin: 0, zIndex: 2147483647, display: 'block' });
    this.engine = new Engine(c); this.cell = cell; this.t0 = t0;
    this.engine.resize(this.w, this.h, cell);
    this.s = this.engine.state; this.alive = true;
    document.documentElement.append(c);
    document.documentElement.classList.add('pelican-active');
  }
  mount(kind, planet, to) { this.ride = newRide(kind, this.engine, this.w, this.h, planet, { to }); this.s.u = 0; this.s.a ||= this.ride.source; }
  frame() {
    const s = this.s, r = this.ride; s.time = (Date.now() - this.t0) / 1000;
    if (r) {                          // the front edge of the wipe is the back wheel, until the road overtakes
      const from = s.ride === 1 ? -(2.3 * r.gap + .05) : -.1; s.front = from + (1.36 - from) * s.u;
      r.paint(s.time, s.ride === 1 ? smin(s.front + r.gap, .5, .25) : -smin(-s.front - r.gap, -.5, .15), s.ride, s.u);
    }
    r?.draw ? r.draw() : this.engine.draw();
  }
  begin() { this.frame(); const g = this.engine.gl; g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); this.t0 = Date.now(); }   // the story starts once the graphics are built, however long that took
  run() { const f = () => { if (this.alive) { this.frame(); requestAnimationFrame(f); } }; f(); }
  tween(key, a, b, ms) {              // timer-backed, so a background tab cannot get stuck
    ms /= cfg.speed; const start = performance.now(), s = this.s; s[key] = a;
    return new Promise(done => {
      const end = () => { if (done) { s[key] = b; done(); done = null; } };
      const step = () => { if (!done) return; const t = (performance.now() - start) / ms; if (t >= 1) return end(); s[key] = a + (b - a) * ease(t); requestAnimationFrame(step); };
      step(); setTimeout(end, ms + 400);
    });
  }
  remove() {
    if (!this.alive) return;
    this.alive = false; this.canvas.remove(); this.engine.destroy();
    document.documentElement.classList.remove('pelican-active');
    if (active === this) active = null;
  }
}
const handoffSize = e => { const k = Math.min(1, MAX_W / e.cols, MAX_H / e.rows); return [Math.max(1, Math.round(e.cols * k)), Math.max(1, Math.round(e.rows * k))]; };
const emit = (name, detail) => dispatchEvent(new CustomEvent('pelican:' + name, { detail }));

async function go(url, from) {
  url = new URL(url, location.href);
  if (active) return;
  if (reduced() || !/^https?:$/.test(url.protocol)) { location.assign(url); return; }
  let c;
  try {
    active = {};                                            // blocks a double click during the wait
    await Promise.race([new Promise(requestAnimationFrame), new Promise(r => setTimeout(r, 200))]);   // 3D canvases can only be read right after they draw
    c = active = new Curtain(cfg.cell || cellSize(innerWidth, cfg.ride && kindOf(cfg.ride)), Date.now());
    const e = c.engine, s = c.s, page = pageSource(e);
    if (cfg.ride) {
      const planet = Math.max(0, PLANETS.indexOf(cfg.rideTo));
      const kind = kindOf(cfg.ride);
      s.a = page; s.ride = 1; c.mount(kind, planet, url.host); c.begin();
      c.run(); emit('leave', { url: url.href });
      await c.tween('u', 0, 1, KINDS[kind].leave);
      if (!c.alive) return;
      if (picked) url.searchParams.set(MODE, picked);
      url.hash = (url.hash ? url.hash + '&' : '#') + `${KEY}=2.${c.cell}.${c.t0}.${planet}.${kind}`;
      location.assign(url); setTimeout(() => c.remove(), 15000); return;
    }
    s.origin = from || [.5, .5]; s.cover = 0; s.tint = cfg.tint && rgba(cfg.tint).slice(0, 3); s.a = page;
    const [w, h] = handoffSize(e), motion = Math.max(0, MOTIONS.indexOf(cfg.motion));
    /* Image configured but not loaded yet: pass plain background, never the page. */
    const pic = middle || (cfg.image && document.createElement('canvas'));
    const bg = pic ? rgba(cfg.bg).slice(0, 3) : page.bg;
    const small = fitImage(pic || page.canvas, w, h, pic ? c.w / c.h : page.canvas.width / page.canvas.height, bg, pic ? cfg.fit : 'cover');
    const data = pack(small);
    s.b = { tex: e.texture(unpack(data, w, h), w, h), bg, motion };
    c.run(); emit('leave', { url: url.href });
    await c.tween('cover', 0, 1, 750);
    await c.tween('morph', 0, 1, 850);
    if (!c.alive) return;
    const frame = encode({ w, h, cell: c.cell, t0: c.t0, origin: s.origin, motion, bg, tint: s.tint, data });
    url.hash = (url.hash ? url.hash + '&' : '#') + `${KEY}=${frame}`;
    /* Keeps animating on this page until the next one is ready to take over. */
    location.assign(url);
    setTimeout(() => c.remove(), 15000);                    // navigation failed or was a download
  } catch (err) { console.warn(err); c?.remove(); active = null; location.assign(url); }
}

async function arrive(frame, anchor) {
  const root = document.documentElement;
  let c;
  try {
    c = active = new Curtain(frame ? frame.cell : cfg.cell || cellSize(innerWidth), frame ? frame.t0 : Date.now());
    const e = c.engine, s = c.s, ride = frame?.ride, base = ride ? KINDS[frame.kind].bg : frame ? frame.bg : rgba(cfg.bg).slice(0, 3);
    root.style.setProperty('background', `rgb(${base})`, 'important');
    s.cover = 1; s.flip = 1;
    if (ride) { s.ride = 2; c.mount(frame.kind, frame.planet, location.host); if (frame.fresh) c.begin(); }
    else {
    s.tint = frame ? frame.tint : cfg.tint && rgba(cfg.tint).slice(0, 3);
    if (frame) s.origin = frame.origin;
    s.a = frame ? { tex: e.texture(frame.px, frame.w, frame.h), bg: frame.bg, motion: frame.motion }
                : { tex: e.texture(new Uint8Array([...base, 255]), 1, 1), bg: base, motion: 0 };
    }
    c.run();                                                // first frame is drawn before the body is parsed
    const start = performance.now();
    if (!frame) {
      const img = await loadImage(cfg.image);
      const pic = fitImage(img, e.cols * 2, e.rows * 2, c.w / c.h, base, cfg.fit);
      s.b = { tex: e.texture(pic), bg: base, motion: Math.max(0, MOTIONS.indexOf(cfg.motion)) };
      await c.tween('morph', 0, 1, 900);
      e.release(s.a); s.a = s.b; s.b = null; s.morph = 0;
    }
    await Promise.race([
      new Promise(r => document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true })),
      new Promise(r => setTimeout(r, Math.max(0, cfg.maxWait - (performance.now() - start))))
    ]);
    if (cfg.wait) try {                                     // pages that draw themselves late say what to look for
      while (!document.querySelector(cfg.wait) && performance.now() - start < cfg.maxWait) await new Promise(r => setTimeout(r, 60));
    } catch (e) { console.warn(e); }
    if (!document.body) await new Promise(r => addEventListener('DOMContentLoaded', r, { once: true }));
    const held = performance.now() - start, min = ride ? Math.max(700, (KINDS[frame.kind].hold || 0) / cfg.speed - (Date.now() - c.t0) + held) : frame ? 250 : 1900;
    if (held < min) await new Promise(r => setTimeout(r, min - held));
    root.style.removeProperty('background');
    if (anchor) { let id = anchor; try { id = decodeURIComponent(anchor); } catch {} document.getElementById(id)?.scrollIntoView({ behavior: 'instant' }); }
    const page = pageSource(e); emit('arrive');
    if (ride) { s.a = page; await c.tween('u', 0, 1, KINDS[frame.kind].arrive); }
    else {
    s.b = page;
    await c.tween('morph', 0, 1, 1000);
    await c.tween('cover', 1, 0, 750);
    }
  } catch (err) { console.warn(err); }
  root.style.removeProperty('background');
  c?.remove(); emit('done');
  if (frame) invite(frame.kind);
}

/* After landing: one small card with links, once per visit. data-cta="Sign up|https://...; Follow me|https://..." */
function invite(kind) {
  const links = String(cfg.cta || '').split(';').map(v => v.split('|').map(t => t.trim())).filter(([label, url]) => { try { return label && /^(https?|mailto):$/.test(new URL(url, location.href).protocol); } catch { return false; } });
  if (!links.length || !document.body) return;
  try { if (sessionStorage.getItem('pelican-cta')) return; sessionStorage.setItem('pelican-cta', '1'); } catch {}
  const host = document.createElement('aside'), root = host.attachShadow({ mode: 'open' });
  host.setAttribute('data-pelican-ui', ''); host.setAttribute('aria-label', cfg.ctaTitle || 'Stay in touch');
  root.innerHTML = `<style>:host{all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483000;max-width:calc(100vw - 32px)}
    div{box-sizing:border-box;width:300px;max-width:100%;padding:18px;border-radius:20px;background:#ff5fa6;color:#1d0626;font:600 17px/1.3 system-ui,sans-serif;box-shadow:0 12px 40px #18092666;animation:in .5s cubic-bezier(.2,1.3,.4,1)}
    p{margin:0 34px 14px 0}a{display:block;margin-top:8px;padding:12px 16px;border-radius:12px;background:#1d0626;color:#fff;text-decoration:none;text-align:center}
    a+a{background:none;color:#1d0626;box-shadow:inset 0 0 0 2px #1d0626}a:hover{background:#fff;color:#1d0626}
    button{position:absolute;right:8px;top:8px;width:36px;height:36px;border:0;border-radius:50%;background:none;color:inherit;font:600 24px/1 system-ui;cursor:pointer}button:hover{background:#ffffff66}
    a:focus-visible,button:focus-visible{outline:3px solid #fff;outline-offset:2px}@keyframes in{from{transform:translateY(130%)}}@media(prefers-reduced-motion:reduce){div{animation:none}}</style><div><p></p><button type="button" aria-label="Close">\u00d7</button></div>`;
  const box = root.querySelector('div'); root.querySelector('p').textContent = cfg.ctaTitle || TITLES[kind] || TITLES[0];
  for (const [label, url] of links) { const a = document.createElement('a'); a.textContent = label; a.href = url; a.target = '_blank'; a.rel = 'noopener'; box.append(a); }
  root.querySelector('button').onclick = () => host.remove();
  document.body.append(host);
}

const warmed = new Set();
function warm(url) {                  // start fetching the next site while the pointer is over the link
  const key = url.origin + url.pathname + url.search;
  if (warmed.has(key)) return; warmed.add(key);
  if (HTMLScriptElement.supports?.('speculationrules')) {
    const s = document.createElement('script'); s.type = 'speculationrules';
    s.textContent = JSON.stringify({ prefetch: [{ source: 'list', urls: [key] }] }); document.head.append(s);
  } else { const l = document.createElement('link'); l.rel = 'preconnect'; l.href = url.origin; document.head.append(l); }
}
function gateLink(e) {
  const a = e.target.closest?.('a[href]');
  if (!a || a.dataset.pelican === 'off' || a.hasAttribute('download') || (a.target && a.target !== '_self' && !(cfg.sameTab && a.target === '_blank'))) return null;
  let url; try { url = new URL(a.href, location.href); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search) return null;
  if (a.target === '_blank' && !cfg.to.includes(url.origin)) return null;
  return a.hasAttribute('data-pelican') || (url.origin !== location.origin && cfg.to.includes(url.origin)) ? { a, url } : null;
}
function connect(options = {}) {
  Object.assign(cfg, options);
  cfg.to = origins(cfg.to); cfg.from = origins(cfg.from); cfg.speed = clamp(+cfg.speed || 1, .25, 4); cfg.cell = cfg.cell ? clamp(Math.round(+cfg.cell), 4, 40) : 0;
  middle = null;
  if (cfg.image) loadImage(cfg.image).then(i => middle = i, e => console.warn(e));
}
addEventListener('click', e => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const g = gateLink(e); if (!g) return;
  e.preventDefault();
  const r = g.a.getBoundingClientRect(), key = !e.clientX && !e.clientY;
  go(g.url, [(key ? r.left + r.width / 2 : e.clientX) / innerWidth, (key ? r.top + r.height / 2 : e.clientY) / innerHeight]);
});
addEventListener('pointerover', e => { const g = gateLink(e); if (g && !reduced()) warm(g.url); }, { passive: true });
addEventListener('pageshow', e => { if (e.persisted) active?.remove?.(); });   // Back button restores a clean page

/* ------------------------------------------------- <pelican-loader> element */
class PelicanLoaderElement extends HTMLElement {
  static observedAttributes = ['src', 'to', 'motion', 'fit', 'bg', 'tint', 'cell', 'ride', 'planet', 'sign'];
  connectedCallback() {
    if (!this.style.display && getComputedStyle(this).display === 'inline') this.style.display = 'block';
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.style.cssText = 'display:block;width:100%;height:100%';
      this.attachShadow({ mode: 'open' }).append(this.canvas);
      if (!this.hasAttribute('role')) this.setAttribute('role', 'img');
      this.ptr = [0, 0, 0]; this.want = 0; this.hover = 0;
      this.addEventListener('pointermove', e => { const r = this.getBoundingClientRect(); this.ptr[0] = (e.clientX - r.left) / r.width; this.ptr[1] = (e.clientY - r.top) / r.height; this.want = 1; });
      this.addEventListener('pointerleave', () => this.want = 0);
    }
    try { this.engine = new Engine(this.canvas); }
    catch (e) {                       // no WebGL2: show the plain picture
      const i = new Image(); i.src = this.getAttribute('src') || ''; i.style.cssText = `width:100%;height:100%;object-fit:${this.getAttribute('fit') || 'cover'}`;
      this.canvas.replaceWith(i); return;
    }
    this.start = performance.now(); this.shown = true;
    this.ro = new ResizeObserver(() => this.build()); this.ro.observe(this);
    this.io = new IntersectionObserver(([x]) => { this.shown = x.isIntersecting; if (this.shown) this.tick(); }); this.io.observe(this);
    this.reload();
  }
  disconnectedCallback() {
    this.ro?.disconnect(); this.io?.disconnect(); cancelAnimationFrame(this.raf); this.raf = 0;
    this.engine?.destroy(); this.engine = this.srcs = this.ride = null;
    const c = this.canvas.cloneNode(); this.canvas.replaceWith(c); this.canvas = c;   // a lost context cannot be reused
  }
  attributeChangedCallback(name) { if (this.engine) name === 'src' || name === 'to' ? this.reload() : this.build(); }
  async reload() {
    const job = this.job = {}, urls = ['src', 'to'].map(a => this.getAttribute(a));
    const imgs = await Promise.all(urls.map(u => u ? loadImage(u).catch(e => (console.warn(e), null)) : null));
    if (job !== this.job || !this.engine) return;
    this.imgs = imgs.filter(Boolean); this.build();
    this.dispatchEvent(new Event(this.imgs.length ? 'load' : 'error'));
  }
  build() {
    const w = this.clientWidth, h = this.clientHeight, e = this.engine;
    if (!e || !w || !h) return;
    this.ride?.free(); this.ride = null; e.state.ride = 0; e.state.rider = null;
    if (this.hasAttribute('ride')) {
      const kind = kindOf(this.getAttribute('ride')); e.resize(w, h, +this.getAttribute('cell') || cellSize(w, kind));
      this.ride = newRide(kind, e, w, h, Math.max(0, PLANETS.indexOf(this.getAttribute('planet'))), this.getAttribute('sign') || '');
      e.state.ride = 2; e.state.front = -1; e.state.a = this.ride.source; this.tick(); return;
    }
    if (!this.imgs?.length) return;
    e.resize(w, h, +this.getAttribute('cell') || cellSize(w));
    const bg = rgba(this.getAttribute('bg') || '#08090d').slice(0, 3), motion = MOTIONS.indexOf(this.getAttribute('motion') || 'drift');
    this.srcs?.forEach(s => e.release(s));
    this.srcs = this.imgs.map(i => ({ tex: e.texture(fitImage(i, e.cols * 2, e.rows * 2, w / h, bg, this.getAttribute('fit'))), bg, motion: Math.max(0, motion) }));
    e.state.tint = this.getAttribute('tint') ? rgba(this.getAttribute('tint')).slice(0, 3) : null;
    this.tick();
  }
  /* seconds in one seamless repeat */
  get loopSeconds() { return this.ride ? RUN : this.srcs?.length > 1 && this.getAttribute('trigger') !== 'hover' ? LOOP * 2 : LOOP; }
  tick() {
    cancelAnimationFrame(this.raf); this.raf = 0;
    const e = this.engine; if (!e || !this.shown) return;
    if (this.ride) {                  // set .at to a number of seconds to freeze on an exact frame
      const t = this.at ?? (reduced() ? 1 : (performance.now() - this.start) / 1000);
      e.state.time = t; this.ride.paint(t, .5); this.ride.draw ? this.ride.draw() : e.draw();
      if (this.at == null && !reduced()) this.raf = requestAnimationFrame(() => this.tick());
      return;
    }
    if (!this.srcs) return;
    const s = e.state, t = reduced() ? 0 : (performance.now() - this.start) / 1000, [a, b] = this.srcs;
    s.time = t; s.a = a; s.b = null; s.cover = reduced() ? 1 : ease(clamp(t / 1.3, 0, 1));
    this.ptr[2] += (this.want - this.ptr[2]) * .12; s.ptr = this.ptr;
    if (b && this.getAttribute('trigger') === 'hover') {
      this.hover = clamp(this.hover + (this.want ? 1 : -1) / 60, 0, 1); s.b = b; s.morph = ease(this.hover);
    } else if (b) {
      const odd = Math.floor(t / LOOP) % 2, k = t % LOOP;
      s.a = odd ? b : a; s.b = odd ? a : b; s.morph = ease(clamp((k - (LOOP - 1.7)) / 1.7, 0, 1));
    }
    e.draw();
    if (!reduced()) this.raf = requestAnimationFrame(() => this.tick());
  }
}
customElements.define('pelican-loader', PelicanLoaderElement);

/* -------------------------------------------------------------------- boot */
window.PelicanLoader = { connect, go: (url, origin) => go(url, origin), motions: MOTIONS, _test: { pack, unpack, encode, decode } };
const d = script?.dataset || {};
connect({
  to: d.to, from: d.from, image: d.image || null, fit: d.fit || cfg.fit, bg: d.bg || cfg.bg, motion: d.motion || cfg.motion,
  tint: d.tint || null, cell: d.cell, speed: d.speed || 1, intro: 'intro' in d, maxWait: +d.maxWait || cfg.maxWait,
  ride: 'ride' in d ? d.ride || 'pelican' : null, cta: d.cta || null, ctaTitle: d.ctaTitle || null, wait: d.wait || null, rideTo: d.rideTo || cfg.rideTo, rideHere: d.rideHere || null, sameTab: 'sameTab' in d
});
if (cfg.ride && picked) cfg.ride = MODES[picked]; else picked = null;
const hand = takeHandoff();
let referrer = ''; try { referrer = new URL(document.referrer).origin; } catch {}
const trusted = referrer && (referrer === location.origin || cfg.from.includes(referrer));
const playing = !reduced() && hand?.frame && trusted;
if (playing) arrive(hand.frame, hand.anchor);
else {
  if (hand?.anchor) addEventListener('DOMContentLoaded', () => { let id = hand.anchor; try { id = decodeURIComponent(id); } catch {} document.getElementById(id)?.scrollIntoView(); }, { once: true });
  if (!reduced() && (cfg.intro || picked) && (cfg.image || cfg.ride) && document.readyState === 'loading')
    arrive(cfg.ride ? { ride: true, fresh: true, cell: cfg.cell || cellSize(innerWidth, kindOf(cfg.ride)), t0: Date.now(), planet: Math.max(0, PLANETS.indexOf(cfg.rideHere || cfg.rideTo)), kind: kindOf(cfg.ride) } : null, hand?.anchor);
}
})();
