'use strict';
// ---------------------------------------------------------------------------
// Картинка «Dead Quarter»: загрузка, улица, отражение в мостовой, зомби, частицы, постобработка.
// Правил игры здесь нет: на вход идёт состояние волны W из ядра и её события. Мир Three: x, y как в ядре, z = −s.
// Оружие от первого лица — src/gun.js (в том же проходе, глубина сжата к камере).
// ---------------------------------------------------------------------------
const GFX_CFG = {
  FOV: 62,                 // вертикальный угол обзора, °
  REFL: 0.40,              // размер отражения относительно кадра
  LOD_FAR: 11.5,             // дальше — лёгкая модель зомби, м
  FX_MAX: 420,             // частиц одновременно
  SNOW: 950,               // хлопьев снега
  DECALS: 90,              // пятен на мостовой (кровь и тени вместе)
  SLOTS: 22,               // зомби в кадре вместе с телами
  EXPOSURE: 1.55,          // экспозиция
  DPR_MAX: 1.5, DPR_MIN: 0.7, // границы масштаба пикселей
  POW: { fire: 15.7, neon: 1.9, lamp: 3.3 },   // яркость точечных светов, как при запекании
};
const SKIN_OF = { walker: ['office', 'woman', 'worker', 'cop', 'office', 'worker', 'woman'], runner: ['girl', 'woman', 'girl'], crawler: ['romero'], armored: ['soldier'], burner: ['office', 'worker', 'woman'], brute: ['cop', 'worker'], boss: ['war'] };

const NEON = [0.045, 0.92, 0.60];             // тот же цвет, что NEON в shaders.js

function createGfx(canvas, THREE) {
  const S = window.DQ_SH, V3 = THREE.Vector3, G3 = THREE.GLSL3, rnd = mulberry32(20261225), R = () => rnd();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }); renderer.autoClear = false; renderer.info.autoReset = false; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(GFX_CFG.FOV, 0.5, 0.035, 260), reCam = new THREE.PerspectiveCamera(GFX_CFG.FOV, 0.5, 0.08, 200);
  scene.matrixWorldAutoUpdate = true; cam.rotation.order = 'YXZ'; cam.layers.enable(1); reCam.layers.enable(2);
  const v3 = (x = 0, y = 0, z = 0) => ({ value: new V3(x, y, z) }), f1 = (v = 0) => ({ value: v }), arr = (n, C = V3) => ({ value: Array.from({ length: n }, () => new C()) });
  // Общие величины света: одни и те же объекты во всех материалах
  const U = { uT: f1(), uCam: v3(), uSkyK: f1(1), uFireK: f1(1), uNeonK: f1(1), uLampK: f1(1), uWind: { value: new THREE.Vector2(0, 0.4) }, uMuzP: v3(), uMuzC: v3(), uBoomP: v3(), uBoomC: v3(), uTorP: v3(), uTorD: v3(0, 0, -1), uTorC: v3(), uFogC: v3(0.027, 0.0275, 0.044), uFogK: f1(0.0175), uEvD: arr(6, THREE.Vector4), uEvC: arr(6) };
  const near = { uLp: arr(4), uLc: arr(4) };         // четыре главных света у игрока (оружие, снег, туман, пятна)
  const mat = (vs, fs, u, o = {}) => new THREE.RawShaderMaterial(Object.assign({ glslVersion: G3, vertexShader: 'precision highp float; precision highp int;\n' + vs, fragmentShader: fs, uniforms: Object.assign({}, U, u) }, o));
  const quad = new THREE.PlaneGeometry(1, 1), full = new THREE.BufferGeometry(); full.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const g = { THREE, renderer, scene, cam, U, near, mat, view: { s: 0, x: 0, y: CFG.EYE, yaw: 0, pitch: 0, roll: 0, shake: 0, fov: GFX_CFG.FOV }, tex: {}, models: {}, chars: {}, quality: 1, stats: {}, hurt: 0, low: 0, fade: 1, cine: null };

  // ---------- Загрузка ----------
  const url = (p) => (g.base || '') + 'assets/' + p; let done = 0, total = 1; const tick = () => { done++; if (g.onProgress) g.onProgress(Math.min(1, done / total)); };
  const need = async (p, how) => { const r = await fetch(url(p)); if (!r.ok) throw new Error(p + ' ' + r.status); return r[how](); };
  async function gz(p) { const r = await fetch(url(p)); if (!r.ok) throw new Error(p + ' ' + r.status); const b = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); tick(); return b; }
  const json = async (p) => { const j = await need(p, 'json'); tick(); return j; };
  async function image(p) { const im = new Image(); im.src = url(p); await im.decode(); tick(); return im; }
  async function tex(p, o = {}) { const t = new THREE.Texture(await image(p)); t.colorSpace = o.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.flipY = !!o.flip; t.anisotropy = o.aniso || 4; t.generateMipmaps = o.mip !== false; t.minFilter = o.mip === false ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter; t.needsUpdate = true; renderer.initTexture(t); return t; }
  async function layers(p, srgb) {                   // полоса квадратов → массив текстур
    const im = await image(p), w = im.width, n = im.height / w, c = document.createElement('canvas'); c.width = w; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); const d = new Uint8Array(x.getImageData(0, 0, w, im.height).data.buffer), row = w * 4;
    for (let k = 0; k < n; k++) for (let y = 0; y < w / 2; y++) { const a = (k * w + y) * row, b = (k * w + w - 1 - y) * row, t = d.slice(a, a + row); d.copyWithin(a, b, b + row); d.set(t, b); }   // v снизу вверх, как в Blender
    const t = new THREE.DataArrayTexture(d, w, w, n); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 6; t.needsUpdate = true; renderer.initTexture(t); t.image.data = null; c.width = c.height = 1; return t;
  }
  const attr = (a, n, norm) => new THREE.BufferAttribute(a, n, norm);
  function decode(m, buf, flip) { const P = new Uint16Array(buf, m.pos, m.n * 3), p = new Float32Array(m.n * 3); for (let i = 0; i < m.n; i++) for (let k = 0; k < 3; k++) p[i * 3 + k] = m.lo[k] + P[i * 3 + k] * (m.dir !== undefined && k === 2 ? -m.sp : m.sp); /* у улицы глубина записана вперёд, в Three она идёт в −z */ const u = new Uint16Array(buf, m.uv, m.n * 2), q = new Float32Array(m.n * 2); for (let i = 0; i < q.length; i++) q[i] = flip && i & 1 ? 1 - u[i] / m.uvs : u[i] / m.uvs; const ge = new THREE.BufferGeometry(); ge.setAttribute('position', attr(p, 3)); ge.setAttribute('aUv', attr(q, 2)); ge.setIndex(attr(m.wide ? new Uint32Array(buf, m.idx, m.i) : new Uint16Array(buf, m.idx, m.i), 1)); return ge; }

  async function load(onProgress) {
    g.onProgress = onProgress; total = 44;
    const [stJ, stB, chJ, chB, moJ, moB, anJ, anB] = await Promise.all([json('street.json'), gz('street.bin.gz'), json('chars.json'), gz('chars.bin.gz'), json('models.json'), gz('models.bin.gz'), json('anims.json'), need('anims.bin', 'arrayBuffer')]); tick();
    const T = g.tex; await Promise.all([['Ad', 'A_d', 1], ['An', 'A_n', 0], ['Bd', 'B_d', 1], ['Bn', 'B_n', 0], ['Cd', 'C_d', 1], ['Cn', 'C_n', 0], ['Pd', 'P_d', 1], ['Pn', 'P_n', 0]].map(async ([k, f, s]) => { T[k] = await layers('t/' + f + '.webp', !!s); }));
    [T.gh, T.ls, T.ld, T.fire, T.boom] = await Promise.all([tex('t/ground_h.webp', { flip: true }), tex('t/lm_sky.webp', { clamp: true, flip: true }), tex('t/lm_dyn.webp', { clamp: true, flip: true }), tex('fx/fire.webp', { clamp: true, flip: true }), tex('fx/boom.webp', { clamp: true, flip: true })]);
    await Promise.all(Object.keys(chJ).map(async (k) => { const [b, n] = await Promise.all([tex('z/' + k + '.webp', { clamp: true, flip: true }), tex('z/' + k + '_n.webp', { clamp: true, flip: true })]); g.chars[k] = { b, n }; }));
    await Promise.all(['rifle_a', 'rifle_b', 'shotgun_a', 'hand_r', 'hand_l', 'minigun', 'barrel', 'tyre'].map(async (k) => { const [b, n, m] = await Promise.all([tex('g/' + k + '.webp', { flip: true }), tex('g/' + k + '_n.webp', { flip: true }), tex('g/' + k + '_m.webp', { flip: true })]); T[k] = { b, n, m }; }));
    T.fx = fxAtlas(); buildStreet(stJ, stB); buildChars(chJ, chB, new Anims(anJ, anB)); for (const [k, m] of Object.entries(moJ)) { const ge = decode(m, moB, true); ge.setAttribute('aNor', attr(new Int8Array(moB, m.nor, m.n * 4), 4, true)); g.models[k] = ge; }
    buildFx(stJ); buildPost(); buildProps(); if (g.onLoad) g.onLoad(); if (g.onProgress) g.onProgress(1);
  }

  // ---------- Рисованные текстуры: циферблат и атлас частиц ----------
  function fxAtlas() {                                // 4×4: 0 дым, 1 свечение, 2 брызги, 3 кровяная пыль, 4 кольцо, 5 осколок, 6 вспышка, 7 трасса, 8–11 пятна, 12 тень, 13 вспышка-2, 14 искра, 15 пыль
    const N = 256, c = document.createElement('canvas'); c.width = c.height = N * 4; const x = c.getContext('2d', { willReadFrequently: true }), at = (i, f) => { x.save(); x.translate((i % 4) * N + N / 2, Math.floor(i / 4) * N + N / 2); x.beginPath(); x.rect(-N / 2, -N / 2, N, N); x.clip(); f(); x.restore(); };
    const rad = (r, st, X = 0, Y = 0) => { const q = x.createRadialGradient(X, Y, 0, X, Y, r); st.forEach(([p, a]) => q.addColorStop(p, `rgba(255,255,255,${a})`)); x.fillStyle = q; x.beginPath(); x.arc(X, Y, r, 0, 7); x.fill(); };
    const puff = (n, r0, r1, sp, a) => { for (let i = 0; i < n; i++) { const t = R() * 6.28, d = Math.sqrt(R()) * sp; rad(r0 + R() * (r1 - r0), [[0, a], [0.5, a * 0.5], [1, 0]], Math.cos(t) * d, Math.sin(t) * d); } };
    at(0, () => puff(46, 18, 50, 66, 0.20)); at(1, () => rad(122, [[0, 1], [0.08, 0.72], [0.25, 0.25], [0.55, 0.06], [1, 0]]));
    const blob = (r, k) => { x.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40 * 6.283, q = r * (1 + k * (Math.sin(t * 3 + R() * 0.3) * 0.4 + Math.sin(t * 7) * 0.25 + (R() - 0.5) * 0.35)); x[i ? 'lineTo' : 'moveTo'](Math.cos(t) * q, Math.sin(t) * q); } x.closePath(); x.fill(); };
    at(2, () => { x.fillStyle = '#fff'; blob(18, 0.5); for (let i = 0; i < 46; i++) { const t = R() * 6.28, d = 22 + R() * 92, r = (1 - d / 128) * 9 * R() + 1.4; x.save(); x.translate(Math.cos(t) * d, Math.sin(t) * d); x.rotate(t); x.scale(1 + R() * 2.4, 1); x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.restore(); } });
    at(3, () => puff(70, 5, 26, 74, 0.26)); at(4, () => { x.strokeStyle = '#fff'; x.lineWidth = 9; x.globalAlpha = 0.8; x.beginPath(); x.arc(0, 0, 96, 0, 7); x.stroke(); }); at(5, () => { x.fillStyle = '#fff'; x.beginPath(); [[-46, -20], [-10, -52], [40, -30], [52, 18], [6, 48], [-38, 30]].forEach(([a, b], i) => x[i ? 'lineTo' : 'moveTo'](a, b)); x.fill(); });
    const flash = (n, k) => { rad(44, [[0, 1], [0.3, 0.55], [1, 0]]); for (let i = 0; i < n; i++) { const t = i / n * 6.283 + R() * 0.5, l = 70 + R() * 54 * k; x.save(); x.rotate(t); const q = x.createLinearGradient(0, 0, l, 0); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(0.5, 'rgba(255,255,255,.5)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.beginPath(); x.moveTo(0, -15); x.quadraticCurveTo(l * 0.5, -9, l, 0); x.quadraticCurveTo(l * 0.5, 9, 0, 15); x.fill(); x.restore(); } }; at(6, () => flash(7, 1)); at(13, () => flash(5, 0.7));
    at(7, () => { const q = x.createLinearGradient(-124, 0, 124, 0); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(0.8, 'rgba(255,255,255,.9)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; for (let i = 0; i < 14; i++) { x.globalAlpha = 0.12; x.fillRect(-124, -i, 248, i * 2); } });
    for (let k = 8; k < 12; k++) at(k, () => { x.fillStyle = '#fff'; blob(44 + R() * 16, 0.55); for (let i = 0; i < 34; i++) { const t = R() * 6.28, d = 48 + R() * 68, r = (1 - d / 130) * 17 * R() + 1.5; x.save(); x.translate(Math.cos(t) * d, Math.sin(t) * d); x.rotate(t); x.scale(1 + R() * 1.8, 1); x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill(); x.restore(); } });
    at(12, () => rad(124, [[0, 1], [0.3, 0.78], [0.7, 0.22], [1, 0]])); at(14, () => rad(124, [[0, 1], [0.18, 1], [0.3, 0.25], [1, 0]])); at(15, () => puff(60, 10, 38, 70, 0.14));
    const t = new THREE.CanvasTexture(c); t.premultiplyAlpha = false; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
  }

  // ---------- Улица ----------
  function buildStreet(j, buf) {
    const T = g.tex, sc = { value: new THREE.Vector4(j.scale.sky, j.scale.fire, j.scale.neon, j.scale.lamp) }; g.street = j; g.reU = { tRe: { value: null }, uReM: { value: new THREE.Matrix4() }, uReOn: f1(1) };
    const lm = { tLs: { value: T.ls }, tLd: { value: T.ld }, tH: { value: T.gh }, uScale: sc, ...g.reU }, mk = (d, n, def, u) => mat(S.VS_STATIC, S.FS_STATIC, { tD: { value: d }, tN: { value: n }, uScale: sc, ...u }, { defines: def });
    const M = { lmA: mk(T.Ad, T.An, { LM: 1 }, lm), lmB: mk(T.Bd, T.Bn, { LM: 1 }, lm), vcA: mk(T.Ad, T.An, {}), vcB: mk(T.Bd, T.Bn, {}), prC: mk(T.Cd, T.Cn, {}), prP: mk(T.Pd, T.Pn, {}), vcE: mat(S.VS_STATIC, S.FS_EMIT, { uScale: sc, uGlow: f1(0) }), glow: mat(S.VS_STATIC, S.FS_EMIT, { uScale: sc, uGlow: f1(1) }) };
    for (const m of j.groups) {
      const ge = decode(m, buf, m.kind.startsWith('pr')); ge.setAttribute('aNor', attr(new Int8Array(buf, m.nor, m.n * 4), 4)); ge.setAttribute('aDir', attr(new Int8Array(buf, m.dir, m.n * 4), 4));
      if (m.kind.startsWith('lm')) ge.setAttribute('aLm', attr(new Uint16Array(buf, m.ex, m.n * 2), 2, true)); else { const b = new THREE.InterleavedBuffer(new Uint8Array(buf, m.ex, m.n * 8), 8); ge.setAttribute('aC0', new THREE.InterleavedBufferAttribute(b, 4, 0, true)); ge.setAttribute('aC1', new THREE.InterleavedBufferAttribute(b, 4, 4, true)); }
      ge.computeBoundingSphere(); const o = new THREE.Mesh(ge, M[m.kind]); o.matrixAutoUpdate = false; o.name = m.name; if (['vcA', 'vcB', 'prP'].includes(m.kind)) o.layers.set(1); o.renderOrder = m.kind.startsWith('lm') ? 1 : 0; scene.add(o);
    }
    const sky = new THREE.Mesh(full, g.skyM = mat(S.VS_QUAD, S.FS_SKY, { uC2W: { value: new THREE.Matrix3() }, uTan: { value: new THREE.Vector2() } }, { depthWrite: false, depthFunc: THREE.LessEqualDepth })); sky.frustumCulled = false; sky.renderOrder = 5; scene.add(sky);
    g.lights = []; for (const [k, L] of Object.entries(j.lights)) L.forEach((p, i) => g.lights.push({ k, p: new V3(...p), c: k === 'fire' ? [1, 0.36, 0.085] : k === 'neon' ? NEON : [1, 0.62, 0.27], w: GFX_CFG.POW[k] * (k === 'neon' ? 2.4 : 1), ph: i * 1.7 })); g.lights = g.lights.filter((l) => l.k !== 'neon' || [1, 5].includes(Math.round(l.ph / 1.7)));
  }
  // Четыре самых заметных света в точке → массивы для шейдера
  function pick(p, out, k = 1) {
    const L = g.lights; for (const l of L) { const d = l.p.distanceToSquared(p); l.v = l.w / (d + 1.2); } const best = L.slice().sort((a, b) => b.v - a.v);
    for (let i = 0; i < 4; i++) { const l = best[i], f = l.k === 'fire' ? U.uFireK.value * (0.86 + 0.22 * Math.sin(g.t * 11 + l.ph * 5) * Math.sin(g.t * 7.3 + l.ph)) : l.k === 'neon' ? U.uNeonK.value : U.uLampK.value; out.uLp.value[i].copy(l.p); out.uLc.value[i].set(l.c[0], l.c[1], l.c[2]).multiplyScalar(l.w * f * k); }
  }

  // ---------- Зомби ----------
  function buildChars(j, buf, A) {
    g.A = A; const tw = 80 * 3; g.boneData = new Float32Array(tw * GFX_CFG.SLOTS * 4); g.boneT = new THREE.DataTexture(g.boneData, tw, GFX_CFG.SLOTS, THREE.RGBAFormat, THREE.FloatType); g.boneT.needsUpdate = true; g.boneRow = tw * 4;
    for (const [k, c] of Object.entries(j)) { const q = g.chars[k]; q.lod = c.lod.map((m) => { const ge = decode(m, buf, true); ge.setAttribute('aNor', attr(new Int8Array(buf, m.nor, m.n * 4), 4, true)); ge.setAttribute('aJo', attr(new Uint8Array(buf, m.jo, m.n * 4), 4)); ge.setAttribute('aWe', attr(new Uint8Array(buf, m.we, m.n * 4), 4, true)); return ge; }); const minY = c.lod[0].lo[1]; q.h = { cop: 1.80, girl: 1.75, romero: 1.80, war: 1.91, office: 1.80, woman: 1.80, worker: 1.80, soldier: 1.90 }[k]; q.sk = new Skeleton(c, A, minY, q.h); }
    g.slots = Array.from({ length: GFX_CFG.SLOTS }, (_, i) => {
      const u = { tBone: { value: g.boneT }, uSlot: f1(i), tB: { value: null }, tNr: { value: null }, uLp: arr(4), uLc: arr(4), uWo: arr(8, THREE.Vector4), uBurn: f1(), uChar: f1(), uHit: f1(), uSeed: f1(), uTint: v3(1, 1, 1) }, m = mat(S.VS_CHAR, S.FS_CHAR, u, { defines: { SKIN: 1 }, side: THREE.DoubleSide });
      const a = new THREE.Mesh(quad, m), b = new THREE.Mesh(quad, m); for (const o of [a, b]) { o.frustumCulled = false; o.visible = false; o.matrixAutoUpdate = false; scene.add(o); } a.layers.set(1); b.layers.set(2); return { i, u, a, b, z: null };
    });
    // Каска бронированного: слетает отдельным предметом
    const h = new THREE.SphereGeometry(0.142, 28, 16, 0, 6.2832, 0, 1.78), P = h.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i), a = Math.atan2(P.getZ(i), P.getX(i)), br = y < 0.01 ? 1 + 0.10 * (1 - Math.max(0, y + 0.03) / 0.04) : 1; P.setXYZ(i, P.getX(i) * 0.93 * br, y * 0.94 - (y < 0.03 ? 0.030 * Math.max(0, -Math.sin(a)) : 0), P.getZ(i) * 1.12 * br); } h.computeVertexNormals(); g.helmetG = plain(h);
  }
  function plain(ge) { const o = new THREE.BufferGeometry(), n = ge.attributes.normal; o.setAttribute('position', ge.attributes.position); const N = new Int8Array(n.count * 4); for (let i = 0; i < n.count; i++) { N[i * 4] = n.getX(i) * 127; N[i * 4 + 1] = n.getY(i) * 127; N[i * 4 + 2] = n.getZ(i) * 127; } o.setAttribute('aNor', attr(N, 4, true)); o.setAttribute('aUv', ge.attributes.uv || attr(new Float32Array(n.count * 2), 2)); if (ge.index) o.setIndex(ge.index); return o; }
  g.plain = plain;
  // Материал предмета мира (бочки, каски, хлам): тот же шейдер, что у оружия, но в мировых координатах
  function objMat(t, o = {}) { const u = { tB: { value: t && t.b }, tNr: { value: t && t.n }, tM: { value: t && t.m }, uLp: arr(4), uLc: arr(4), uTint: v3(...(o.tint || [1, 1, 1])), uEmis: v3(), uMetK: f1(o.met || 0), uRoK: f1(o.ro || 0.5), uHot: f1(), uFlat: f1(t ? 0 : 1) }; return mat(S.VS_CHAR, S.FS_GUN, u, { side: o.side || THREE.FrontSide, defines: o.gun ? { GUN: 1 } : {} }); }
  g.objMat = objMat;
  function buildProps() { const T = g.tex; g.barrelM = Array.from({ length: 8 }, () => { const o = new THREE.Mesh(g.models.barrel, objMat(T.barrel)); o.visible = false; scene.add(o); return o; }); g.junkM = Array.from({ length: 3 }, () => { const o = new THREE.Mesh(g.models.tyre, objMat(T.tyre)); o.visible = false; scene.add(o); return o; }); g.gibs = Array.from({ length: 4 }, () => { const o = new THREE.Mesh(g.helmetG, objMat(null, { tint: [0.030, 0.034, 0.022], ro: 0.42, met: 0.1, side: THREE.DoubleSide })); o.visible = false; scene.add(o); return { o, v: new V3(), w: new V3(), on: false }; });
    // колючая проволока у баррикады: спираль с шипами
    const pt3 = []; for (let i = 0; i <= 420; i++) { const a = i / 420 * 6.283 * 17; pt3.push(new V3(-3.3 + 6.6 * i / 420 + Math.sin(i * 7.1) * 0.012, 0.30 + Math.sin(a) * 0.27, Math.cos(a) * 0.25)); } const wm = objMat(null, { tint: [0.34, 0.34, 0.36], met: 0.9, ro: 0.38 }); g.wire = new THREE.Group(); g.wire.add(new THREE.Mesh(plain(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pt3), 900, 0.0055, 4)), wm)); g.wireM = wm; g.wire.visible = false; scene.add(g.wire); }

  const gone = new Set();                            // тела, чьё место отдали живым
  const zv = new Map();                              // вид зомби по id
  g.zv = zv;
  function addZ(z) {
    let slot = g.slots.find((s) => !s.z); if (!slot) { const old = [...zv.values()].filter((q) => q.z.state === 'dead').sort((a, b) => b.dead - a.dead)[0]; if (!old) return null; slot = old.slot; dropZ(old); gone.add(old.z.id); } const L = SKIN_OF[z.type], k = L[z.look % L.length], ch = g.chars[k], pose = new Pose(ch.sk), v = { z, slot, k, ch, pose, scale: z.d.h / ch.h, yaw: 0, wi: 0, hit: 0, sink: 0, helmet: null, shapes: null, pos: new V3(), bob: 0, state: '', dead: 0, burn: 0, char: 0 };
    slot.z = v; const u = slot.u; u.tB.value = ch.b; u.tNr.value = ch.n; u.uSeed.value = z.look % 97; for (const w of u.uWo.value) w.set(0, 0, 0, 0); const t = 0.80 + (z.look % 100) / 100 * 0.42; u.uTint.value.set(t, t * (0.95 + (z.look % 7) * 0.012), t * (0.93 + (z.look % 5) * 0.02)); if (z.d.tough) u.uTint.value.multiplyScalar(0.72); if (z.d.aflame) { v.char = 0.55; v.burn = 1; } u.uBurn.value = v.burn; u.uChar.value = v.char; slot.a.geometry = ch.lod[0]; slot.b.geometry = ch.lod[1]; slot.a.visible = slot.b.visible = true;
    pose.curl = 0.45 + (z.look % 10) * 0.05; pose.t = (z.look % 40) / 10;
    if (z.helmet > 0) { v.helmet = new THREE.Mesh(g.helmetG, objMat(null, { tint: [0.030, 0.034, 0.022], ro: 0.42, met: 0.1, side: THREE.DoubleSide })); v.helmet.matrixAutoUpdate = false; scene.add(v.helmet); }
    zv.set(z.id, v); return v;
  }
  function dropZ(v) { v.slot.z = null; v.slot.a.visible = v.slot.b.visible = false; if (v.helmet) { scene.remove(v.helmet); v.helmet = null; } zv.delete(v.z.id); }
  const M4 = new THREE.Matrix4(), M5 = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler(0, 0, 0, 'YXZ'), sc3 = new V3(), tv = new V3(), tw = new V3();
  const toW = (v, p) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), k = v.scale; return new V3(v.pos.x + (p[0] * c + p[2] * s) * k, v.pos.y + p[1] * k, v.pos.z + (-p[0] * s + p[2] * c) * k); };
  const toL = (v, w) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), k = 1 / v.scale, x = (w.x - v.pos.x) * k, y = (w.y - v.pos.y) * k, z = (w.z - v.pos.z) * k; return [x * c - z * s, y, x * s + z * c]; };
  function anim(W, v, dt) {                          // какой клип играет зомби: смотрит только на состояние из ядра
    const z = v.z, p = v.pose, d = z.d, dist = z.s - W.base, st = z.state, sp = v.speed || 0, ch = st !== v.state; let reach = 0;
    if (ch && st === 'strike') { v.alt = !v.alt; }
    if (st === 'dead') { if (ch) { const k = v.kill || {}, back = k.blast ? 'enemy_death_back' : z.low ? null : k.part === 'head' ? 'enemy_death_headshot' : ['death_back', 'enemy_death_back', 'death_forward', 'enemy_death_front'][(z.look + z.id) % 4]; if (back) p.play(back, { again: true, fade: 0.12, rate: d.boss ? 0.8 : k.blast ? 1.5 : 1.25, at: k.blast ? 0.25 : 0.05 }); else { p.rate = 0; } } }
    else if (st === 'window') p.play(z.st < z.enter ? 'idle' : 'enemy_jump_down', { rate: 1.5, at: 0.35 });
    else if (st === 'land') p.play('enemy_jump_down', { rate: 1.3 });
    else if (st === 'fall') p.play('death_forward', { rate: 1.6, fade: 0.1 });
    else if (st === 'entry' || st === 'call') p.play('scream', { fade: 0.3, rate: st === 'call' ? 1.5 : 1.15 });
    else if (st === 'wind') { if (ch) p.play('attack', { again: true, rate: 0.62, at: 0.2, fade: 0.25 }); }
    else if (st === 'throw') { if (ch) p.rate = 2.4; }
    else if (z.low) { p.play('crawl', { loop: true, fade: 0.3, rate: st === 'walk' ? Math.max(0.25, sp / 0.435 * 0.62) : st === 'strike' ? 1.9 : 0.35 }); }
    else if (st === 'strike') { if (ch) p.play('attack_swipe', { again: true, fade: 0.2, at: Math.max(0, 1.02 - d.wind * 1.15), rate: 1.15 }); }
    else if (st === 'ready') { p.play('idle', { loop: true, rate: 1.2, fade: 0.35 }); reach = 0.85; }
    else if (d.weave) { p.stride = 1; p.play(z.look % 2 ? 'run' : 'run_b', { loop: true, rate: Math.max(0.35, sp / 3.1), fade: 0.2 }); reach = dist < 6 ? 0.45 : 0.12; }
    else { p.stride = 1.35; p.play('walk', { loop: true, rate: Math.max(0.3, sp / 0.46 * 0.86), fade: 0.3 }); reach = 0.18 + 0.62 * Math.max(0, Math.min(1, (9 - dist) / 5)) * (0.7 + (z.look % 4) * 0.1); }
    if (st !== 'walk' && !z.low) p.stride += (1 - p.stride) * Math.min(1, dt * 8);
    p.reach += (reach - p.reach) * Math.min(1, dt * 3.5); v.state = st;
  }
  // Формы для пуль по настоящим костям (подменяет simShapes ядра)
  function shapes(z) {
    const v = zv.get(z.id); if (!v || !v.ready) return simShapes(z); if (v.shapes) return v.shapes; const p = v.pose, k = v.scale, h = toW(v, p.at('Head')), n = toW(v, p.at('Neck')), c = toW(v, p.at('Spine2')), hip = toW(v, p.at('Hips')), up = tv.copy(h).sub(n).normalize(), H = h.clone().addScaledVector(up, 0.085 * k);
    const cap = (part, a, b, r) => ({ part, ax: a.x, ay: a.y, as: -a.z, bx: b.x, by: b.y, bs: -b.z, r }), L = [cap('head', H, H, CFG.HEAD_R * k * (z.helmet > 0 ? 1.08 : 1)), cap('torso', c, hip, 0.20 * k)];
    for (const s of ['Left', 'Right']) L.push(cap('legs', toW(v, p.at(s + 'UpLeg')), toW(v, p.at(s + 'Leg')), 0.105 * k), cap('legs', toW(v, p.at(s + 'Leg')), toW(v, p.at(s + 'Foot')), 0.09 * k), cap('torso', toW(v, p.at(s + 'Arm')), toW(v, p.at(s + 'ForeArm')), 0.075 * k), cap('torso', toW(v, p.at(s + 'ForeArm')), toW(v, p.at(s + 'Hand')), 0.065 * k));
    return (v.shapes = L);
  }
  g.shapes = shapes;
  function stepZ(W, dt, vis) {
    for (const z of W.z) if (!zv.has(z.id) && !gone.has(z.id)) addZ(z);
    const ids = new Set(W.z.map((z) => z.id));
    for (const v of [...zv.values()]) {
      const z = v.z; if (!ids.has(z.id)) { v.sink += dt * 0.55; if (v.sink > 1) { dropZ(v); continue; } }
      const px = v.px === undefined ? z.x : v.px, ps = v.ps === undefined ? z.s : v.ps; if (dt > 0) { const sp = Math.hypot(z.x - px, z.s - ps) / dt; v.speed = (v.speed || 0) + (Math.min(sp, 6) - (v.speed || 0)) * Math.min(1, dt * 9); } v.px = z.x; v.ps = z.s;
      if (z.state !== 'dead') { const face = Math.atan2(-z.x * 0.8, z.s - W.base + 0.4) * -1, vx = Math.max(-0.5, Math.min(0.5, (z.vx || 0) * 0.35)); v.yaw += ((z.state === 'window' ? -Math.sign(z.x) * 1.35 * Math.max(0, 1 - z.st / 1.1) : -face * 0 + Math.atan2(-z.x, Math.max(1.2, z.s - W.base)) + vx) - v.yaw) * Math.min(1, dt * 6 + (v.ready ? 0 : 1)); } else v.dead += dt;
      anim(W, v, dt); v.pos.set(z.x, z.y - v.sink * 0.55 - (z.low && z.state !== 'dead' ? 0.02 : 0), -z.s); v.pose.look[0] = Math.sin(g.t * 0.7 + z.ph) * 0.10; v.pose.look[1] = 0.05 + Math.sin(g.t * 1.1 + z.ph * 2) * 0.05; v.pose.update(dt); v.shapes = null; v.ready = true;
      v.pose.write(g.boneData, v.slot.i * g.boneRow); const u = v.slot.u; v.hit = Math.max(0, v.hit - dt * 7); u.uHit.value = v.hit; v.burn += ((z.burn > 0 || (z.d.aflame && z.state !== 'dead') ? 1 : 0) - v.burn) * Math.min(1, dt * 4); u.uBurn.value = v.burn; if (z.burn > 0 || (v.kill && v.kill.blast)) v.char = Math.min(1, v.char + dt * (v.kill && v.kill.blast ? 3 : 0.45)); u.uChar.value = v.char;
      M4.compose(v.pos, qt.setFromEuler(eu.set(0, v.yaw, 0)), sc3.setScalar(v.scale)); v.slot.a.matrix.copy(M4); v.slot.b.matrix.copy(M4); v.slot.a.matrixWorldNeedsUpdate = v.slot.b.matrixWorldNeedsUpdate = true; const dist = z.s - g.view.s; v.slot.a.geometry = v.ch.lod[dist > GFX_CFG.LOD_FAR && !z.d.boss ? 1 : 0]; tv.copy(v.pos); tv.y += 1.1; pick(tv, u);
      if (v.helmet) { const sk = v.ch.sk, i = sk.ix.Head, P = v.pose.P, S0 = v.pose.S; tv.set(0, 0.150, 0.018).applyQuaternion(qt.set(S0[i * 4], S0[i * 4 + 1], S0[i * 4 + 2], S0[i * 4 + 3])); M5.compose(tw.set(P[i * 3] + tv.x, P[i * 3 + 1] + tv.y, P[i * 3 + 2] + tv.z), qt, sc3.setScalar(1.0)); v.helmet.matrix.multiplyMatrices(M4, M5); v.helmet.matrixWorldNeedsUpdate = true; const m = v.helmet.material.uniforms; m.uLp.value.forEach((q, k) => q.copy(u.uLp.value[k])); m.uLc.value.forEach((q, k) => q.copy(u.uLc.value[k])); }
    }
    g.boneT.needsUpdate = true;
  }
  function wound(v, w, r) { const p = v.pose.toRest(toL(v, w)), q = v.slot.u.uWo.value[v.wi++ % 8]; q.set(p[0], p[1], p[2], r / v.scale); }

  // ---------- Частицы, огонь, дождь, туман, пятна ----------
  const inst = (n, names) => { const ge = new THREE.InstancedBufferGeometry(); ge.index = quad.index; ge.setAttribute('position', quad.attributes.position); const a = {}; for (const k of names) { a[k] = new Float32Array(n * 4); const t = new THREE.InstancedBufferAttribute(a[k], 4); t.setUsage(THREE.DynamicDrawUsage); ge.setAttribute(k, t); } ge.instanceCount = 0; return { ge, a, up: () => names.forEach((k) => { ge.attributes[k].needsUpdate = true; }) }; };
  const parts = []; g.parts = parts; const prem = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, side: THREE.DoubleSide };
  function puff(o) { if (parts.length >= GFX_CFG.FX_MAX) parts.shift(); parts.push(Object.assign({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, life: 1, r: 0.1, gr: 0, rot: R() * 6.28, w: 0, st: 1, tex: 0, c: [1, 1, 1], a: 1, add: 0, grav: 0, drag: 0, inA: 0.08 }, o)); }
  g.puff = puff; const decals = []; g.decals = decals;
  function buildFx(j) {
    const T = g.tex, add = (ge, m, o, l = 0) => { const q = new THREE.Mesh(ge, m); q.frustumCulled = false; q.renderOrder = o; q.layers.set(l); scene.add(q); return q; };
    g.fx = inst(GFX_CFG.FX_MAX, ['iP', 'iR', 'iC']); add(g.fx.ge, mat(S.VS_FX, S.FS_FX, { tFx: { value: T.fx } }, prem), 30);
    g.dec = inst(GFX_CFG.DECALS + GFX_CFG.SLOTS * 3, ['iP', 'iR', 'iC']); add(g.dec.ge, mat(S.VS_DECAL, S.FS_DECAL, { tFx: { value: T.fx }, ...near }, { ...prem, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), 8, 1);
    // огни: по нескольку языков на очаг (0 — мусорный бак, 1–5 — бочки, дальше завалы на площади)
    const F = []; for (const [i, p] of j.lights.fire.entries()) { const drum = i > 0 && i < 6, big = i > 5 ? 1.25 : drum ? 0.62 : 0.60, w = drum ? 0.16 : 1.1, n = drum ? 2 : i ? 4 : 3; for (let k = 0; k < n; k++) F.push([p[0] + (R() - 0.5) * w, Math.max(0.05, p[1] - (drum ? 0.72 : 0.85) + (R() - 0.5) * (drum ? 0.08 : 0.35)), p[2] + (R() - 0.5) * w, (1.5 + R() * 1.1) * big, drum ? 0.50 : 0.62, 1, F.length * 3.7, R() < 0.5 ? -1 : 1]); } g.flames = F;
    const fi = inst(F.length + 10, ['iP', 'iR']); F.forEach((f, i) => { fi.a.iP.set(f.slice(0, 4), i * 4); fi.a.iR.set(f.slice(4), i * 4); }); fi.ge.instanceCount = F.length; fi.up(); g.fireI = fi; g.fireN = F.length; g.fireM = mat(S.VS_FIRE, S.FS_FIRE, { tF: { value: T.fire }, tX: { value: T.boom }, uBoomA: f1(-1) }, prem); add(fi.ge, g.fireM, 20);
    g.booms = Array.from({ length: 4 }, () => { const b = inst(1, ['iP', 'iR']); b.ge.instanceCount = 1; const m = mat(S.VS_FIRE, S.FS_FIRE, { tF: { value: T.fire }, tX: { value: T.boom }, uBoomA: f1(0) }, prem), o = add(b.ge, m, 24); o.visible = false; return { b, m, o, t: 9 }; });
    const sn = inst(GFX_CFG.SNOW, ['iP']); for (let i = 0; i < GFX_CFG.SNOW * 4; i++) sn.a.iP[i] = R(); sn.ge.instanceCount = GFX_CFG.SNOW; add(sn.ge, mat(S.VS_SNOW, S.FS_SNOW, near, prem), 40, 1);
    const mi = inst(6, ['iP']); [[5, 9, 2.6, 0.1], [9, 12, 3.6, 0.7], [15, 16, 5, 0.25], [24, 22, 7, 0.85], [38, 30, 9, 0.4], [58, 44, 13, 0.6]].forEach((q, i) => mi.a.iP.set(q, i * 4)); mi.ge.instanceCount = 6; add(mi.ge, mat(S.VS_MIST, S.FS_MIST, near, prem), 26, 1);
    g.halo = []; for (const l of g.lights) if (l.k !== 'neon') g.halo.push([l.p, l.k === 'fire' ? 3.4 : 1.9, l.c, l.k]); g.halo.push([new V3(-3.18, 5.9, -17.3), 3.2, NEON, 'neon'], [new V3(0, 14.6, -113), 13, [1, 0.50, 0.22], 'wheel']);
  }
  function blood(p, d, n, big) {
    for (let i = 0; i < n; i++) puff({ x: p.x, y: p.y, z: p.z, vx: d.x * -1.2 + (R() - 0.5) * 2.6, vy: 0.6 + R() * 1.8, vz: -d.z * 1.2 + (R() - 0.5) * 2.4, r: 0.05 + R() * 0.09, gr: 0.28, life: 0.32 + R() * 0.28, tex: 2, c: [0.052, 0.0032, 0.0028], a: 0.95, grav: 7, inA: 0 });
    puff({ x: p.x, y: p.y, z: p.z + 0.05, vx: (R() - 0.5) * 0.6, vy: 0.3, vz: 0.4, r: big ? 0.26 : 0.13, gr: big ? 1.0 : 0.65, life: 0.42, tex: 3, c: [0.060, 0.0050, 0.0045], a: 0.6, inA: 0 });
  }
  const groundY = (x) => 0.05 * (1 - Math.min(1, Math.abs(x) / 3.05) ** 2);
  function splat(x, z, r) { decals.push({ x: Math.max(-4, Math.min(4, x)), z, r, rot: R() * 6.28, tex: 8 + Math.floor(R() * 4), t: 0 }); if (decals.length > GFX_CFG.DECALS) decals.shift(); }
  function impact(o, d) {                            // промах: искры и пыль на мостовой или стене
    const c = []; if (d.y < -0.004) c.push(-o.y / d.y); if (Math.abs(d.x) > 0.01) c.push((Math.sign(d.x) * (o.z < -50 ? 9 : 4.15) - o.x) / d.x); const t = Math.min(...c, 70); if (t > 60) return; const p = tv.copy(d).multiplyScalar(t).add(o), k = Math.min(2.2, 0.7 + t * 0.05);
    puff({ x: p.x, y: p.y + 0.04, z: p.z, vy: 0.7, vx: -d.x * 0.7, vz: 0.4, r: 0.10 * k, gr: 0.75 * k, life: 0.6, tex: 15, c: [0.20, 0.21, 0.26], a: 0.62 }); for (let i = 0; i < 4; i++) puff({ x: p.x, y: p.y + 0.03, z: p.z, vx: (R() - 0.5) * 4, vy: 1.5 + R() * 3, vz: (R() - 0.2) * 3, r: 0.016 * k, life: 0.22 + R() * 0.25, tex: 14, c: [9, 4.2, 1.2], add: 1, grav: 9, inA: 0 });
  }
  function boom(x, y, z, k = 1) {
    const b = g.booms.reduce((a, q) => (q.t > a.t ? q : a)); b.t = 0; b.b.a.iP.set([x, 0.0, z, 4.9 * k]); b.b.a.iR.set([1.0, 1, R() * 9, R() < 0.5 ? -1 : 1]); b.b.up(); b.o.visible = true; U.uBoomP.value.set(x, 1.3, z); g.boomI = 58 * k; g.view.shake = Math.min(1, g.view.shake + 0.75 / (1 + Math.abs(z + g.view.s) * 0.05));
    for (let i = 0; i < 16; i++) puff({ x: x + (R() - 0.5), y: 0.5 + R() * 1.2, z: z + (R() - 0.5), vx: (R() - 0.5) * 3.2, vy: 1.2 + R() * 2.2, vz: (R() - 0.5) * 3.2, r: 0.55 + R() * 0.5, gr: 1.5, life: 1.5 + R() * 1.5, tex: 0, c: [0.030, 0.028, 0.028], a: 0.62, drag: 1.6, inA: 0.12 });
    for (let i = 0; i < 34; i++) { const a = R() * 6.28, s = 3 + R() * 8; puff({ x, y: 0.7, z, vx: Math.cos(a) * s, vy: 2 + R() * 7, vz: Math.sin(a) * s, r: 0.02 + R() * 0.03, life: 0.5 + R() * 0.9, tex: 14, c: [10, 3.6, 0.8], add: 1, grav: 9, inA: 0 }); }
    for (let i = 0; i < 10; i++) { const a = R() * 6.28, s = 2 + R() * 5; puff({ x, y: 0.7, z, vx: Math.cos(a) * s, vy: 3 + R() * 5, vz: Math.sin(a) * s, r: 0.05 + R() * 0.07, life: 1.1, tex: 5, c: [0.03, 0.025, 0.022], a: 1, grav: 9.5, w: 9, inA: 0 }); } splat(x, z, 0.01); decals.push({ x, z, r: 1.7, rot: 0, tex: 12, t: 0, black: 0.75 });
  }
  g.boom = boom;
  // События ядра → картинка
  function events(W, ev) {
    const cv = g.view;
    for (const e of ev) {
      const v = e.id ? zv.get(e.id) : null;
      if (e.k === 'spawn') { const z = W.z.find((q) => q.id === e.id); if (z && !zv.has(z.id)) addZ(z); }
      else if (e.k === 'hit' && v) {
        const p = e.p ? new V3(e.p[0], e.p[1], -e.p[2]) : null, d = e.d ? new V3(e.d[0], e.d[1], -e.d[2]) : new V3(0, 0, -1); v.hit = 1; const s = p ? Math.sign(p.x - v.pos.x) || 1 : 1; v.pose.punch(s * 0.09 * (e.part === 'torso' ? 1.5 : 0.7), (e.part === 'head' ? 0.10 : 0.06) * -1.2, e.part === 'head');
        if (p) { if (e.armor) { for (let i = 0; i < 6; i++) puff({ x: p.x, y: p.y, z: p.z + 0.1, vx: (R() - 0.5) * 5, vy: R() * 3.5, vz: 1 + R() * 3, r: 0.02, life: 0.25, tex: 14, c: [10, 6, 2.6], add: 1, grav: 8, inA: 0 }); puff({ x: p.x, y: p.y, z: p.z + 0.1, r: 0.12, gr: 0.6, life: 0.09, tex: 1, c: [6, 4, 2], add: 1, inA: 0 }); } else { blood(p, d, e.part === 'head' ? 6 : 4, e.part === 'head'); wound(v, p, e.part === 'head' ? 0.062 : 0.052); if (R() < 0.35) splat(p.x + (R() - 0.5) * 0.5, p.z - 0.3 - R() * 0.9, 0.16 + R() * 0.26); } }
      } else if (e.k === 'kill' && v) { v.kill = e; const h = toW(v, v.pose.at('Head')); if (e.head && !e.blast) { blood(h, new V3(0, 0, -1), 14, true); puff({ x: h.x, y: h.y, z: h.z, r: 0.3, gr: 1.6, life: 0.6, tex: 3, c: [0.056, 0.0045, 0.0042], a: 0.7, vy: 0.6, inA: 0 }); } splat(v.pos.x + (R() - 0.5) * 0.4, v.pos.z - 0.5, 0.5 + R() * 0.4); if (e.blast && !e.burn) for (let i = 0; i < 3; i++) splat(v.pos.x + (R() - 0.5) * 2, v.pos.z + (R() - 0.5) * 2, 0.3 + R() * 0.4); }
      else if (e.k === 'helmet' && v && v.helmet) { const q = g.gibs.find((a) => !a.on) || g.gibs[0]; q.on = true; q.t = 0; q.o.visible = true; v.helmet.matrix.decompose(q.o.position, q.o.quaternion, q.o.scale); q.v.set((R() - 0.5) * 2, 3.4, -1.6); q.w.set(R() * 9, R() * 6, R() * 9); q.src = v.helmet.material.uniforms; scene.remove(v.helmet); v.helmet = null; }
      else if (e.k === 'shot') { const o = g.muzzleW ? g.muzzleW() : cam.position.clone(); let i = 0; for (const h of e.hits) { const d = new V3(h.d[0], h.d[1], -h.d[2]); if (!h.p) impact(cam.position, d); if (i++ < 4 && (i === 1 ? R() < (e.gun === 'minigun' ? 0.5 : 0.6) : true)) { const far = h.t || 45, m = Math.min(16, far * 0.5), q = d.clone().multiplyScalar(far).add(cam.position).sub(o), l = q.length(); q.normalize(); g.tracer(o, q, l, m); } } }
      else if (e.k === 'boom') boom(e.x, e.y, -e.s, Math.max(0.42, (e.r || 3.7) / 3.7)); else if (e.k === 'rico') { const a = new V3(e.a[0], e.a[1], -e.a[2]), b = new V3(e.b[0], e.b[1], -e.b[2]).sub(a), l = b.length(); b.normalize(); g.tracer(a, b, l, l * 0.8); }
      else if (e.k === 'arc') { for (let i = 0; i + 1 < e.pts.length; i++) { const a = new V3(e.pts[i][0], e.pts[i][1], -e.pts[i][2]), b = new V3(e.pts[i + 1][0], e.pts[i + 1][1], -e.pts[i + 1][2]); for (let q = 0; q < 2; q++) { let o = a; const n = 5; for (let j = 1; j <= n; j++) { const m = a.clone().lerp(b, j / n); if (j < n) m.add(new V3((R() - 0.5) * 0.42, (R() - 0.5) * 0.42, (R() - 0.5) * 0.3)); puff({ sg: [o, m], x: o.x, y: o.y, z: o.z, r: q ? 0.012 : 0.026, life: 0.12 + R() * 0.10, tex: 7, c: q ? [6, 9, 14] : [2.4, 4.6, 9], a: 1, add: 1, inA: 0 }); o = m; } } puff({ x: b.x, y: b.y, z: b.z, r: 0.34, life: 0.16, tex: 1, c: [2, 4, 8], add: 2, inA: 0 }); } U.uBoomP.value.set(e.pts[1][0], 1.6, -e.pts[1][2]); } else if (e.k === 'clang') { const p = e.p; for (let i = 0; i < 7; i++) puff({ x: p[0], y: p[1], z: -p[2] + 0.05, vx: (R() - 0.5) * 5, vy: R() * 4, vz: R() * 3, r: 0.02, life: 0.3, tex: 14, c: [10, 5, 1.6], add: 1, grav: 9, inA: 0 }); }
      else if (e.k === 'land' && v) { puff({ x: v.pos.x, y: 0.15, z: v.pos.z, r: 0.5, gr: 1.2, life: 0.7, tex: 15, c: [0.08, 0.08, 0.085], a: 0.5 }); cv.shake = Math.min(1, cv.shake + 0.08); }
      else if (e.k === 'chip' || e.k === 'junkbreak') { const p = e.p; for (let i = 0; i < (e.k === 'chip' ? 5 : 22); i++) puff({ x: p[0], y: p[1], z: -p[2], vx: (R() - 0.5) * 6, vy: R() * 4, vz: (R() - 0.5) * 6, r: 0.03 + R() * 0.05, life: 0.7, tex: 5, c: [0.02, 0.02, 0.02], grav: 9, w: 8, inA: 0 }); }
      else if (e.k === 'hurt') { g.hurt = 1; cv.shake = Math.min(1, cv.shake + 0.6); cv.kr = (e.x || 0) > 0 ? -1 : 1; } else if (e.k === 'junkhit') { cv.shake = 1; }
      else if (e.k === 'legs' && v) splat(v.pos.x, v.pos.z, 0.55);
      else if (e.k === 'bossdown') cv.shake = 1;
    }
  }
  g.events = events;
  g.tracer = (o, d, l, m) => { puff({ tr: 1, x: o.x, y: o.y, z: o.z, vx: d.x * 230, vy: d.y * 230, vz: d.z * 230, len: m, max: l, r: 0.011, life: l / 230 + 0.02, tex: 7, c: [9, 5.2, 2.0], a: 0.75, add: 1, inA: 0 }); };

  // ---------- Постобработка ----------
  function buildPost() {
    const mk = (fs, u) => new THREE.RawShaderMaterial({ glslVersion: G3, vertexShader: 'precision highp float;\n' + S.VS_QUAD, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
    g.ps = new THREE.Scene(); g.pc = new THREE.Camera(); g.pq = new THREE.Mesh(full, null); g.pq.frustumCulled = false; g.ps.add(g.pq); const px = () => ({ value: new THREE.Vector2() });
    g.mBright = mk(S.FS_BRIGHT, { tI: { value: null }, uPx: px() }); g.mDown = mk(S.FS_DOWN, { tI: { value: null }, uPx: px() }); g.mUp = mk(S.FS_UP, { tI: { value: null }, uPx: px(), uK: f1(1) }); g.mUp.blending = THREE.CustomBlending; g.mUp.blendSrc = THREE.OneFactor; g.mUp.blendDst = THREE.OneFactor; g.mUp.transparent = true;
    g.mComp = mk(S.FS_COMPOSITE, { tI: { value: null }, tBl: { value: null }, uT: U.uT, uHurt: f1(), uExp: f1(GFX_CFG.EXPOSURE), uLow: f1(), uFade: f1(1), uKick: f1(), uRes: { value: new THREE.Vector2() } }); size(true);
  }
  let W0 = 0, H0 = 0, dpr = 1; const HF = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
  function size(force) {
    const r = canvas.parentElement.getBoundingClientRect(), w = Math.max(80, Math.round(r.width)), h = Math.max(120, Math.round(r.height)), d = Math.max(GFX_CFG.DPR_MIN, Math.min(window.devicePixelRatio || 1, GFX_CFG.DPR_MAX) * g.quality); if (!force && w === W0 && h === H0 && Math.abs(d - dpr) < 0.01) return; W0 = w; H0 = h; dpr = d; renderer.setPixelRatio(d); renderer.setSize(w, h, false); const pw = Math.round(w * d), ph = Math.round(h * d);
    for (const t of [g.rt, g.re, ...(g.bl || [])]) if (t) t.dispose(); g.rt = new THREE.WebGLRenderTarget(pw, ph, { ...HF, depthBuffer: true, samples: 4 }); g.re = new THREE.WebGLRenderTarget(Math.round(pw * GFX_CFG.REFL), Math.round(ph * GFX_CFG.REFL), { ...HF, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); g.bl = []; let a = pw >> 1, b = ph >> 1; for (let i = 0; i < 6; i++) { g.bl.push(new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), HF)); a >>= 1; b >>= 1; }
    for (const c of [cam, reCam]) { c.aspect = w / h; c.updateProjectionMatrix(); } if (g.reU) g.reU.tRe.value = g.re.texture; if (g.mComp) g.mComp.uniforms.uRes.value.set(pw, ph);
  }
  g.size = size;
  const pass = (m, to) => { g.pq.material = m; renderer.setRenderTarget(to); renderer.render(g.ps, g.pc); };

  // ---------- Кадр ----------
  g.t = 0; let gu = 0, guT = 7, guL = 0, avg = 16, qT = 0;
  function atmosphere(dt) {                          // мерцание огней и неона, порывы ветра
    const t = g.t; U.uT.value = t; U.uFireK.value = 0.92 + 0.13 * Math.sin(t * 9.1) * Math.sin(t * 5.3) + 0.09 * Math.sin(t * 17.7 + Math.sin(t * 3)); const n = Math.sin(t * 0.9) + Math.sin(t * 2.3); U.uNeonK.value = n > 1.55 ? (Math.sin(t * 61) > -0.2 ? 0.9 : 0.12) : 1 + 0.04 * Math.sin(t * 40); U.uLampK.value = 1 + 0.03 * Math.sin(t * 23); const c = g.cond || {}, ck = Math.min(1, dt * 1.6); g.dk = (g.dk || 0) + ((c.dark ? 1 : 0) - (g.dk || 0)) * ck; g.fk = (g.fk || 0) + ((c.fog ? 1 : 0) - (g.fk || 0)) * ck; const blink = c.dark && g.dk < 0.9 ? (Math.sin(t * 47) > 0 ? 1 : 0.3) : 1; U.uLampK.value *= (1 - g.dk) * blink; U.uNeonK.value *= (1 - 0.94 * g.dk) * blink; U.uSkyK.value = 1 - 0.55 * g.dk; U.uFireK.value *= 1 - 0.35 * g.dk; U.uFogK.value = 0.0175 * (1 + 2.1 * g.fk);
    guT -= dt; if (guT < 0) { guL = 1.8 + R() * 2; guT = guL + 9 + R() * 12; if (g.onGust) g.onGust(guL); } guL -= dt; gu += ((guL > 0 ? 1 : 0) - gu) * Math.min(1, dt * (guL > 0 ? 1.6 : 0.8)); const wi = 0.35 + 0.25 * Math.sin(t * 0.31) + gu * 3.4; U.uWind.value.set((U.uWind.value.x + wi * dt) % 4000, wi);
    if (g.boomI > 0.05) { g.boomI *= Math.exp(-dt * 7.5); U.uBoomC.value.set(1, 0.45, 0.14).multiplyScalar(g.boomI); } else U.uBoomC.value.set(0, 0, 0);
  }
  g.gust = () => { guT = 0; };
  function particles(dt) {
    // дым и искры над очагами
    g.em = (g.em || 0) + dt; while (g.em > 0.05) { g.em -= 0.05; const f = g.flames[Math.floor(R() * g.flames.length)], near_ = -f[2] - g.view.s; if (near_ > -3 && near_ < 60) { if (R() < 0.5) puff({ x: f[0], y: f[1] + f[3] * 0.7, z: f[2], vx: 0.12 + R() * 0.2, vy: 0.9 + R() * 0.5, vz: (R() - 0.5) * 0.2, r: 0.35, gr: 0.42, life: 3.6, tex: 0, c: [0.026, 0.023, 0.022], a: 0.34, w: 0.2, inA: 0.25 }); else puff({ x: f[0] + (R() - 0.5) * 0.5, y: f[1] + 0.4 + R() * 0.6, z: f[2], vx: (R() - 0.3) * 0.9, vy: 1.3 + R() * 1.8, vz: (R() - 0.5) * 0.8, r: 0.008 + R() * 0.010, life: 1.2 + R() * 1.4, tex: 14, c: [8, 2.6, 0.5], add: 1, drag: 0.3, inA: 0 }); } }
    let fn = g.fireN; for (const v of [...zv.values()].filter((q) => q.burn > 0.08).sort((a, b) => a.z.s - b.z.s).slice(0, 10)) { const p = toW(v, v.pose.at('Spine')), hd = toW(v, v.pose.at('Head')), i = fn * 4, hgt = Math.max(1.15, hd.y - v.pos.y + 0.75) * (0.55 + 0.45 * v.burn), o = v.z.look % 13; g.fireI.a.iP.set([p.x * 0.6 + hd.x * 0.4, v.pos.y + 0.12, p.z + 0.16, hgt], i); g.fireI.a.iR.set([0.62, v.burn, o * 1.7, o % 2 ? 1 : -1], i); fn++; } g.fireI.ge.instanceCount = fn; if (fn !== g.fireN || g.fireWas !== fn) g.fireI.up(); g.fireWas = fn;
    for (const v of zv.values()) if (v.burn > 0.2 && R() < dt * 9) { const b = ['Head', 'Spine2', 'LeftArm', 'RightForeArm', 'Hips', 'LeftLeg'][Math.floor(R() * 6)], p = toW(v, v.pose.at(b)); puff({ x: p.x, y: p.y, z: p.z + 0.08, vy: 1.1 + R(), r: 0.009 + R() * 0.010, life: 0.6 + R() * 0.6, vx: (R() - 0.5) * 0.8, tex: 14, c: [8, 2.6, 0.5], add: 1, inA: 0 }); }
    const A = g.fx.a; let n = 0; const cx = cam.position, L = [];
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t += dt; if (p.t >= p.life) { parts.splice(i, 1); continue; } if (p.sg) { L.push(p); p.dz = 0; continue; } if (p.tr) { p.d = (p.d || 0) + 230 * dt; L.push(p); p.dz = 0; continue; } const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.gr * dt; p.rot += p.w * dt; if (p.grav > 0 && p.y < 0.05) { if (p.tex === 2 && !p.sp && R() < 0.16) { p.sp = 1; splat(p.x, p.z, 0.07 + R() * 0.13); } if (p.vy < -1 && p.tex !== 2) { p.vy *= -0.32; p.vx *= 0.5; p.vz *= 0.5; } p.y = 0.05; } p.dz = (p.x - cx.x) ** 2 + (p.y - cx.y) ** 2 + (p.z - cx.z) ** 2; L.push(p); }
    for (const [p, r, c, k] of g.halo) { const f = k === 'fire' ? U.uFireK.value : k === 'neon' ? U.uNeonK.value : k === 'wheel' ? U.uLampK.value : 1; if (-p.z < g.view.s - 1) continue; L.push({ x: p.x, y: p.y, z: p.z + 0.25, r, rot: 0, st: 1, tex: 1, c: c.map((q) => q * f * (k === 'neon' ? 0.42 : k === 'fire' ? 0.40 : k === 'wheel' ? 0.035 : 0.55)), a: 1, add: 2, t: 1, life: 1e9, inA: 0, dz: (p.x - cx.x) ** 2 + (p.z - cx.z) ** 2 }); }
    L.sort((a, b) => b.dz - a.dz);
    for (const p of L) { if (n >= GFX_CFG.FX_MAX) break; const i = n * 4, u = p.t / p.life; let al = p.a * Math.min(1, p.inA ? u / p.inA : 1) * Math.min(1, (1 - u) * 2.2), x = p.x, y = p.y, z = p.z, st = p.st, rot = p.rot, r = p.r * 2; if (!p.add) { const dc = Math.sqrt(p.dz); if (dc < 2.6) { al *= Math.max(0, (dc - 0.6) / 2.0); r *= 0.45 + 0.21 * dc; } }
      if (p.sg) { tv.copy(p.sg[0]).applyMatrix4(cam.matrixWorldInverse); tw.copy(p.sg[1]).applyMatrix4(cam.matrixWorldInverse); x = (p.sg[0].x + p.sg[1].x) / 2; y = (p.sg[0].y + p.sg[1].y) / 2; z = (p.sg[0].z + p.sg[1].z) / 2; const zm = (tv.z + tw.z) / 2, ax = tw.x / tw.z * zm - tv.x / tv.z * zm, ay = tw.y / tw.z * zm - tv.y / tv.z * zm; rot = Math.atan2(ay, ax); r = Math.max(0.03, Math.hypot(ax, ay) * 1.15); st = Math.min(1, p.r * 7 / r); }
      if (p.tr) { const h = Math.min(p.max, p.d + 1.5), t0 = Math.max(0.4, h - p.len), m = (h + t0) / 2, q = 1 / 230; tv.set(p.x + p.vx * q * t0, p.y + p.vy * q * t0, p.z + p.vz * q * t0).applyMatrix4(cam.matrixWorldInverse); tw.set(p.x + p.vx * q * h, p.y + p.vy * q * h, p.z + p.vz * q * h).applyMatrix4(cam.matrixWorldInverse); if (h - t0 < 0.3) continue; x = p.x + p.vx * q * m; y = p.y + p.vy * q * m; z = p.z + p.vz * q * m; const zm = (tv.z + tw.z) / 2, ax = tw.x / tw.z * zm - tv.x / tv.z * zm, ay = tw.y / tw.z * zm - tv.y / tv.z * zm; rot = Math.atan2(ay, ax); r = Math.max(0.03, Math.hypot(ax, ay)); st = Math.min(1, (0.05 + 0.0022 * -zm) / r); al = p.a; }
      A.iP[i] = x; A.iP[i + 1] = y; A.iP[i + 2] = z; A.iP[i + 3] = r; A.iR[i] = rot; A.iR[i + 1] = st; A.iR[i + 2] = p.tex; A.iR[i + 3] = p.add; const lit = p.add ? 1 : 1 + 0; A.iC[i] = p.c[0] * lit; A.iC[i + 1] = p.c[1] * lit; A.iC[i + 2] = p.c[2] * lit; A.iC[i + 3] = al; n++; }
    g.fx.ge.instanceCount = n; g.fx.up();
    // пятна крови и тени под ногами
    const D = g.dec.a; let m = 0; const put = (x, z, r, rot, st, tex_, c, a) => { const i = m * 4; D.iP[i] = x; D.iP[i + 1] = 0.012; D.iP[i + 2] = z; D.iP[i + 3] = r * 2; D.iR[i] = rot; D.iR[i + 1] = st; D.iR[i + 2] = tex_; D.iC[i] = c[0]; D.iC[i + 1] = c[1]; D.iC[i + 2] = c[2]; D.iC[i + 3] = a; m++; };
    for (const d of decals) { d.t += dt; put(d.x, d.z, d.r * Math.min(1, 0.55 + d.t * 1.6), d.rot, 1, d.tex, d.black ? [0, 0, 0] : [0.075, 0.0035, 0.003], d.black || 0.94); }
    for (const v of zv.values()) { if (v.z.state === 'window') continue; const a = 0.72 * (1 - v.sink), k = v.scale; for (const b of ['LeftFoot', 'RightFoot']) { const p = toW(v, v.pose.at(b)); put(p.x, p.z, 0.24 * k, 0, 1, 12, [0, 0, 0], a * Math.max(0, 1 - p.y * 1.6)); } const p = toW(v, v.pose.at('Spine')); put(p.x, p.z, 0.62 * k, 0, 1, 12, [0, 0, 0], a * 0.75); }
    g.dec.ge.instanceCount = m; g.dec.up();
    for (const b of g.booms) if (b.t < 1.1) { b.t += dt; b.m.uniforms.uBoomA.value = Math.min(1, b.t / 0.95); b.o.visible = b.t < 0.95; }
    for (const q of g.gibs) if (q.on) { q.t += dt; q.v.y -= 9.8 * dt; q.o.position.addScaledVector(q.v, dt); q.o.rotation.x += q.w.x * dt; q.o.rotation.z += q.w.z * dt; if (q.o.position.y < 0.12 && q.v.y < 0) { q.v.y *= -0.35; q.v.x *= 0.6; q.v.z *= 0.6; q.w.multiplyScalar(0.5); q.o.position.y = 0.12; } if (q.t > 6) { q.on = false; q.o.visible = false; } }
  }
  function lobes() { const c = cam.position, E = []; for (const l of g.lights) { tv.copy(l.p).sub(c); tv.y -= 0.1; const d = tv.length(), f = l.k === 'fire' ? U.uFireK.value : l.k === 'neon' ? U.uNeonK.value : U.uLampK.value; E.push([tv.clone().divideScalar(d), l, l.w * f / (d * d + 5) * (l.k === 'neon' ? 3 : 1)]); } E.sort((a, b) => b[2] - a[2]); const F = E.filter((e) => e[1].k === 'fire').slice(0, 2), N = E.filter((e) => e[1].k !== 'fire').slice(0, 3), A = [...F, ...N]; for (let i = 0; i < 5; i++) { const e = A[i]; if (!e) { U.uEvC.value[i].set(0, 0, 0); continue; } U.uEvD.value[i].set(e[0].x, e[0].y, e[0].z, 0); U.uEvC.value[i].set(...e[1].c).multiplyScalar(Math.min(1.4, 0.10 + e[2] * 1.5)); } const m = tv.set(0.42, 1, -1.25).normalize(); U.uEvD.value[5].set(m.x, m.y, m.z, 0); U.uEvC.value[5].set(0.16, 0.21, 0.30); }

  g.frame = (W, dt, ev) => {
    if (!g.mComp) return; const t0 = performance.now(); size(); g.t += dt; const v = g.view; v.shake = Math.max(0, v.shake - dt * 2.4); g.hurt = Math.max(0, g.hurt - dt * 1.5); atmosphere(dt);
    const sh = v.shake * v.shake, sx = Math.sin(g.t * 61) * sh, sy = Math.sin(g.t * 53 + 2) * sh; cam.fov = v.fov; cam.position.set(v.x + sx * 0.06, v.y + sy * 0.06, -v.s); cam.rotation.set(v.pitch + sy * 0.022, -v.yaw + sx * 0.022, (v.roll || 0) + Math.sin(g.t * 47) * sh * 0.03 + (v.kr || 0) * g.hurt * g.hurt * 0.09); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); U.uCam.value.copy(cam.position);
    if (ev && ev.length) events(W, ev); stepZ(W, dt); pick(tv.set(v.x, 1.3, -v.s - 1.2).clone(), near); lobes();
    g.barrelM.forEach((o, i) => { const b = W.barrels[i]; o.visible = !!b && !b.dead; if (b) { o.position.set(b.x, groundY(b.x) - 0.01, -b.s); o.rotation.y = i * 1.9; pick(o.position, o.material.uniforms); } }); g.junkM.forEach((o, i) => { const j = W.junk[i]; o.visible = !!j && !j.dead; if (j) { o.position.set(j.x, j.y, -j.s); o.rotation.set(j.t * 5, j.t * 3, 0); o.scale.setScalar(1.25); pick(o.position, o.material.uniforms); } }); for (const q of g.gibs) if (q.on) pick(q.o.position, q.o.material.uniforms);
    g.wire.visible = !!(W.run && W.run.cards.wire); if (g.wire.visible) { g.wire.position.set(0, groundY(0) - 0.03, -W.base - 2.35); pick(g.wire.position, g.wireM.uniforms); }
    for (const o of g.quarter || (g.quarter = scene.children.filter((q) => q.name && q.geometry.boundingBox === null ? (q.geometry.computeBoundingBox(), true) : !!q.name))) o.visible = -o.geometry.boundingBox.min.z > v.s - 2.5;   // квартал за спиной не рисуем
    if (g.gun) g.gun.frame(W, dt, ev || []); particles(dt);
    const C2 = new THREE.Matrix3().setFromMatrix4(cam.matrixWorld), th = Math.tan(cam.fov * Math.PI / 360); renderer.info.reset();
    // отражение: камера под мостовой смотрит вверх
    const su = g.skyM.uniforms, fw = tv.set(0, 0, -1).applyQuaternion(cam.quaternion).clone(), up = tw.set(0, 1, 0).applyQuaternion(cam.quaternion).clone(); fw.y *= -1; up.y *= -1; reCam.fov = cam.fov; reCam.position.set(cam.position.x, -cam.position.y, cam.position.z); reCam.up.copy(up).multiplyScalar(-1); reCam.lookAt(reCam.position.x + fw.x, reCam.position.y + fw.y, reCam.position.z + fw.z); reCam.updateProjectionMatrix(); reCam.updateMatrixWorld(true); g.reU.uReM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(reCam.projectionMatrix).multiply(reCam.matrixWorldInverse);
    if (!g.noRefl) { su.uC2W.value.setFromMatrix4(reCam.matrixWorld); su.uTan.value.set(th * cam.aspect, th); U.uCam.value.copy(reCam.position); g.reU.tRe.value = null; renderer.setRenderTarget(g.re); renderer.clear(); renderer.render(scene, reCam); g.reU.tRe.value = g.re.texture; U.uCam.value.copy(cam.position); }
    su.uC2W.value.copy(C2); su.uTan.value.set(th * cam.aspect, th); renderer.setRenderTarget(g.rt); renderer.clear(); renderer.render(scene, cam);
    const B = g.bl, set = (m, t, k) => { m.uniforms.tI.value = t.texture; m.uniforms.uPx.value.set(k / t.width, k / t.height); return m; }; pass(set(g.mBright, g.rt, 1), B[0]); for (let i = 1; i < B.length; i++) pass(set(g.mDown, B[i - 1], 1), B[i]); renderer.autoClear = false; for (let i = B.length - 1; i > 0; i--) { g.mUp.uniforms.uK.value = 0.80; pass(set(g.mUp, B[i], 1), B[i - 1]); }
    const c = g.mComp.uniforms; c.tI.value = g.rt.texture; c.tBl.value = B[0].texture; c.uHurt.value = g.hurt; c.uLow.value = g.low; c.uFade.value = g.fade; c.uKick.value = W.kick || 0; pass(g.mComp, null); g.stats.calls = renderer.info.render.calls; g.stats.tris = renderer.info.render.triangles; g.stats.cpu = performance.now() - t0; g.stats.dpr = dpr;
  };
  // Прогон без отрисовки: для drive() в скрытой вкладке
  g.sim = (W, dt, ev) => { g.t += dt; g.fade = Math.max(0, g.fade - dt * 1.1); const v = g.view; v.shake = Math.max(0, v.shake - dt * 2.4); g.hurt = Math.max(0, g.hurt - dt * 1.5); atmosphere(dt); cam.position.set(v.x, v.y, -v.s); cam.rotation.set(v.pitch, -v.yaw, v.roll || 0); cam.updateMatrixWorld(true); U.uCam.value.copy(cam.position); if (ev && ev.length) events(W, ev); stepZ(W, dt); if (g.gun) g.gun.frame(W, dt, ev || []); particles(dt); };
  // Подстройка качества по частоте кадров: сначала масштаб пикселей, затем отражение
  g.adapt = (ms) => { if (ms > 120) return; avg += (ms - avg) * 0.04; qT += ms; g.stats.ms = avg; if (qT < 1600) return; qT = 0; if (avg > 21 && g.quality > 0.5) g.quality = Math.max(0.5, g.quality - 0.12); else if (avg < 15.5 && g.quality < 1 && !g.lockQ) { g.quality = Math.min(1, g.quality + 0.06); if (g.quality > 0.95) g.lockQ = true; } };
  g.reset = () => { for (const v of [...zv.values()]) dropZ(v); gone.clear(); parts.length = 0; decals.length = 0; g.gibs.forEach((q) => { q.on = false; q.o.visible = false; }); };
  g.load = load; g.toW = toW; g.pick = pick; g.R = R; g.f1 = f1; g.v3 = v3; return g;
}
