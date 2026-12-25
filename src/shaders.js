'use strict';
// ---------------------------------------------------------------------------
// Шейдеры «Dead Quarter». Общий свет и туман для улицы, зомби и оружия: всё считается в линейном HDR,
// тон и цвет собирает последний проход (COMPOSITE). Живые света мерцают множителями uFireK / uNeonK / uLampK.
// ---------------------------------------------------------------------------
const GL_COMMON = `
precision highp float; precision highp int; precision highp sampler2DArray;
uniform float uT; uniform vec3 uCam; uniform float uSkyK, uFireK, uNeonK, uLampK; uniform vec2 uWind;
uniform vec3 uMuzP, uMuzC, uBoomP, uBoomC, uTorP, uTorD, uTorC, uFogC; uniform float uFogK; uniform vec4 uEvD[6]; uniform vec3 uEvC[6];
float sst(float a, float b, float x) { x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); }   // своя: встроенная не определена при a > b
const vec3 FIRE = vec3(1., .36, .085), NEON = vec3(.045, .92, .60), LAMP = vec3(1., .62, .27), MOONC = vec3(.66, .73, 1.), SNOW = vec3(.58, .62, .70);
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + 1.), f.x), f.y); }
float fb(vec2 p) { return ns(p) * .5 + ns(p * 2.13 + 7.1) * .27 + ns(p * 4.31 + 3.7) * .15 + ns(p * 8.7 + 1.3) * .08; }
vec3 bumpN(vec3 N, vec3 nm, vec3 p, vec2 uv) { vec3 q0 = dFdx(p), q1 = dFdy(p); vec2 s0 = dFdx(uv), s1 = dFdy(uv); vec3 a = cross(q1, N), b = cross(N, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y; float m = max(dot(T, T), dot(B, B)); return normalize((T * nm.x + B * nm.y) * (m > 0. ? inversesqrt(m) : 0.) + N * nm.z); }
vec3 unpackN(vec2 t, float k) { vec2 q = (t * 2. - 1.) * k; return vec3(q, sqrt(max(.05, 1. - dot(q, q)))); }
float ggx(vec3 n, vec3 v, vec3 l, float r) { vec3 h = normalize(v + l); float a = r * r, a2 = a * a, nh = max(dot(n, h), 0.), d = nh * nh * (a2 - 1.) + 1., lh = max(dot(l, h), .05); return a2 / (3.1416 * d * d * max(.1, lh * lh) * (r * 4. + 2.)); }
// точечный свет: рассеянная часть + блик
void pt(vec3 P, vec3 C, vec3 w, vec3 n, vec3 v, float r, float wrap, float f0, inout vec3 D, inout vec3 S) { vec3 l = P - w; float d2 = dot(l, l); l *= inversesqrt(d2); vec3 c = C / (d2 + .35); float nl = dot(n, l); D += c * max(0., (nl + wrap) / (1. + wrap)); nl = max(nl, 0.); S += c * nl * ggx(n, v, l, r) * (f0 + (1. - f0) * pow(1. - max(dot(normalize(v + l), v), 0.), 5.)) * 3.1416; }
void live(vec3 w, vec3 n, vec3 v, float r, float wrap, float f0, inout vec3 D, inout vec3 S) {
  if (uMuzC.r > .001) { vec3 q = uMuzP - w; float m = dot(q, q); pt(uMuzP, uMuzC * m / (m + 1.6), w, n, v, r, wrap, f0, D, S); }
  if (uBoomC.r > .001) pt(uBoomP, uBoomC, w, n, v, r, wrap, f0, D, S);
  vec3 l = uTorP - w; float d2 = dot(l, l), d = sqrt(d2); l /= d; float c = dot(-l, uTorD), cone = sst(.955, .990, c) * .75 + sst(.90, .96, c) * .25; vec3 tc = uTorC * cone / (d2 * .42 + 16.); float nl = max(dot(n, l), 0.); D += tc * (nl * .85 + .06); S += tc * nl * ggx(n, v, l, r) * f0 * 3.1416; }
vec3 env(vec3 r, float rough) { vec3 c = mix(vec3(.011, .011, .014), vec3(.030, .032, .052), sst(-.35, .75, r.y)) * uSkyK; float k = 1.6 / (rough * rough + .012); for (int i = 0; i < 6; i++) c += uEvC[i] * exp(k * (dot(r, uEvD[i].xyz) - 1.)) * (k * .055 + .10); return c; }
vec3 fogIt(vec3 c, vec3 w) { vec3 d = w - uCam; float m = length(d); d /= m; float h = mix(1., .16, sst(2., 14., w.y)), f = 1. - exp(-uFogK * m * h - uFogK * uFogK * m * m * .55 * h); vec3 g = uFogC * uSkyK * (1. + .55 * d.y) + FIRE * .004 * uFireK; g += FIRE * uFireK * .030 * pow(max(0., dot(d, uEvD[0].xyz)), 14.) + FIRE * .010 * sst(.35, -.05, d.y) * sst(14., 60., m); return mix(c, g, clamp(f, 0., 1.)); }
`;
const VS_STATIC = `
in vec3 position; in vec4 aNor; in vec4 aDir; in vec2 aUv;
#ifdef LM
in vec2 aLm; out vec2 vLm;
#else
in vec4 aC0; in vec4 aC1; out vec4 vC0; out vec4 vC1;
#endif
uniform mat4 viewMatrix, projectionMatrix; out vec3 vW; out vec3 vN; out vec3 vD; out vec2 vUv; flat out float vL;
void main() { vW = position; vN = aNor.xyz / 127.; vL = aNor.w; vD = aDir.xyz / 127.; vUv = aUv;
#ifdef LM
  vLm = aLm;
#else
  vC0 = aC0; vC1 = aC1;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const FS_STATIC = GL_COMMON + `
in vec3 vW; in vec3 vN; in vec3 vD; in vec2 vUv; flat in float vL; uniform sampler2DArray tD, tN; uniform vec4 uScale;
#ifdef LM
in vec2 vLm; uniform sampler2D tLs, tLd, tH, tRe; uniform mat4 uReM; uniform float uReOn;
#else
in vec4 vC0; in vec4 vC1;
#endif
out vec4 o;
#ifdef LM
// снег на мостовой: у стен сугроб, в колеях слякоть, на макушках камней сдуло
float cover(vec2 p, float hgt) { float r = abs(p.x), lane = exp(-pow((r - .80) / .27, 2.)) * step(-71., p.y); return fb(p * vec2(.52, .27) + 5.) * 1.15 + sst(1.4, 3.5, r) * .42 - lane * (.26 + .34 * ns(vec2(p.y * .45, r * 1.5))) - hgt * .20; }
float lump(vec2 p) { return ns(p * 1.7) * .55 + ns(p * 4.3 + 3.1) * .28 + ns(p * 11. + 7.7) * .10; }
#endif
void main() {
  vec3 N = normalize(vN), V = normalize(uCam - vW), uv = vec3(vUv, vL); vec3 alb = texture(tD, uv).rgb, nt = texture(tN, uv).rgb; float rough = nt.b;
  float mac = fb(vW.xz * .55 + vW.y * vec2(.37, .61)); alb *= .62 + .72 * mac;
#ifdef LM
  vec3 ls = texture(tLs, vLm).rgb, ld = texture(tLd, vLm).rgb; vec3 sky = ls * ls * uScale.x; vec3 dyn = ld * ld * uScale.yzw;
#else
  vec3 sky = vC0.rgb * vC0.rgb * uScale.x, dyn = vec3(vC0.a, vC1.rg); dyn *= dyn * uScale.yzw; float burn = vC1.b;
  if (burn > .01) { float a = fb(vW.zy * 5. + vW.x * 3.) * .6 + fb(vW.zy * 17. + vW.x * 9.) * .4, b = sst(.70, .35, a) * burn; alb = mix(alb, vec3(.012, .010, .009) + alb * .10, clamp(burn * .75 + b, 0., 1.)); rough = mix(rough, .82, burn); }
#endif
  vec3 n = bumpN(N, unpackN(nt.rg, 1.35), vW, vUv);
  vec3 D = normalize(vD + N * .001); float flat_ = max(dot(N, D), .22), k = mix(1., max(dot(n, D), 0.) / flat_, .88);
  vec3 E = sky * uSkyK * MOONC * 1.25 + FIRE * dyn.x * uFireK + NEON * dyn.y * uNeonK + LAMP * dyn.z * uLampK, spec = vec3(0.);
  float up = sst(.5, .95, N.y), wet = .55 + .45 * up; rough = mix(rough, rough * .52, wet); alb *= mix(1., .62, wet * .8);
  float open = clamp(dot(sky, vec3(1.)) * 3.2, 0., 1.);
  bool road = false; float sn = 0., hgt = 0.;
#ifdef LM
  road = vL < 1.5 && N.y > .7; if (road) { hgt = texture(tH, vUv).r; sn = sst(.27, .60, cover(vW.xz, hgt)); if (sn > .01) { vec2 q = vW.xz; float a = lump(q); vec3 m = normalize(vec3((a - lump(q + vec2(.07, 0.))) * 2.1, 1., (a - lump(q + vec2(0., .07))) * 2.1)); n = normalize(mix(n, m, sn)); } }
#endif
  if (!road) { float q = ns(vW.xz * 4.7 + vW.y * 3.) - .5, lee = fb(vec2(vW.x + vW.z, vW.y * 1.9) * 1.1 + 2.); sn = sst(.42, .80, N.y + q * .34) * sst(.12, .5, open); sn = max(sn, sst(.52, .02, vW.y + (lee - .5) * 1.3) * .85 * sst(-.2, .3, N.y + .2)); sn = max(sn, sst(.60, .86, lee) * .34 * open); if (abs(vW.x) < 1.7) sn *= sst(.03, .12, vW.y); n = normalize(mix(n, N, sn * .7)); }   // рельсы и люк чистые: их накатали и согрели
  alb = mix(alb, mix(vec3(.15, .155, .17), SNOW, sst(.30, .95, sn)), sn); rough = mix(rough, .78, sn); k = mix(k, mix(1., max(dot(n, D), 0.) / flat_, .75), sn);
  vec3 dif = E * k; spec += E * k * ggx(n, V, D, max(rough, .16)) * .045 * 3.1416; live(vW, n, V, max(rough, .2), sn * .25, .045, dif, spec);
  vec3 col; float nv = max(dot(n, V), 0.);
#ifdef LM
  if (road) {                                       // мостовая и тротуар: мокрый камень, отражение, слякоть под снегом
    float low = fb(vW.xz * vec2(.62, .34) + 3.1), pud = vL < .5 ? sst(.0, .16, (low - .40) * 1.7 - hgt * .42 + .10) : sst(.60, .74, low) * .7; pud *= 1. - sn;
    vec3 nw = normalize(vec3((ns(vW.xz * 3. + uT * .4) - .5) * .014, 1., (ns(vW.xz * 3.3 - uT * .4) - .5) * .014)); n = normalize(mix(n, nw, pud)); rough = mix(rough, .03, pud); alb *= mix(1., .30, pud); nv = max(dot(n, V), 0.);
    vec4 q = uReM * vec4(vW, 1.); vec2 ru = q.xy / q.w; float far = sst(2., 30., length(vW - uCam)); vec2 dst = (n.xz - N.xz) * vec2(.10, .30) * mix(1., .35, far); float lod = mix(1.2 + rough * 6.5, .0, pud);
    vec3 re = textureLod(tRe, ru + dst, lod).rgb * .5 + textureLod(tRe, ru + dst * 1.6 + vec2(0., .018), lod + .7).rgb * .3 + textureLod(tRe, ru + dst * .5 - vec2(0., .02), lod + .7).rgb * .2; float F = .03 + .97 * pow(1. - max(dot(N, V), 0.), mix(3.6, 4.2, pud)); re = mix(re, env(reflect(-V, n), .5), 1. - uReOn);
    dif = mix(dif, dif * .85, pud); col = alb * dif + spec * mix(1.6, .5, sn) + re * F * mix(.62, 1.15, pud) * (.45 + .55 * sst(.0, .5, hgt + pud)) * (1. - sn * .94);
    float gl = h21(floor(vW.xz * 150.) + floor(V.xz * 30.) + 3517.3); col += dif * sn * step(.9975, gl) * sst(9., 2., length(vW - uCam)) * 2.2;
  } else
#endif
  { float F = .04 + .96 * pow(1. - nv, 5.), occ = clamp(dot(E, vec3(1.6)) + .12, 0., 1.); col = alb * dif + spec * 1.5 + env(reflect(-V, n), rough) * F * occ * .9 * (1. - sn * .8); }
  o = vec4(fogIt(col, vW), 1.);
}`;
// Стёкла, горящие окна, неон, гирлянды, плафоны (слой: 0 стекло, 1 окно, 2 неон, 3 лампочки, 4 плафон)
const FS_EMIT = GL_COMMON + `
in vec3 vW; in vec3 vN; in vec3 vD; in vec2 vUv; flat in float vL; in vec4 vC0; in vec4 vC1; uniform vec4 uScale; uniform float uGlow; out vec4 o;
void main() { vec3 N = normalize(vN), V = normalize(uCam - vW), c; float nv = max(dot(N, V), 0.);
  if (uGlow > .5 || vL > 3.5) c = LAMP * 5.5 * uLampK * (.6 + .4 * nv);
  else if (vL < .5) { vec3 n = normalize(N + vec3(ns(vW.zy * 1.7) - .5, ns(vW.zy * 1.3 + 9.) - .5, ns(vW.zy * 1.9 + 4.) - .5) * .06); vec3 r = reflect(-V, n); c = vec3(.004, .005, .007) + env(r, .10) * (.10 + .9 * pow(1. - nv, 4.)) * 1.5 + (FIRE * vC0.a * vC0.a * uFireK * 9. + NEON * vC1.r * vC1.r * uNeonK * 3.) * .05; vec3 d = vec3(0.), s = vec3(0.); live(vW, n, V, .12, 0., .06, d, s); c += s * .4; float sn = sst(.30, .72, N.y + (ns(vW.xz * 5.) - .5) * .5); if (sn > .01) { vec3 E = vC0.rgb * vC0.rgb * uScale.x * uSkyK * MOONC * 1.25 + FIRE * vC0.a * vC0.a * uScale.y * uFireK + NEON * vC1.r * vC1.r * uScale.z * uNeonK + LAMP * vC1.g * vC1.g * uScale.w * uLampK; d = s = vec3(0.); live(vW, N, V, .8, .2, .04, d, s); c = mix(c, SNOW * (E + d), sn); } }
  else if (vL < 1.5) { float cur = ns(vec2(vUv.x * 9., 1.)) * .5 + .5, wn = sst(.0, .35, fract(vUv.y * .33)); c = vec3(1., .50, .17) * mix(.55, 1.5, cur) * (.5 + .5 * wn) * (.85 + .15 * ns(vec2(uT * 3., floor(vW.z)))); }
  else if (vL < 2.5) c = mix(vec3(.02, .85, .52), vec3(.42, 1., .80), pow(nv, 3.)) * 4.6 * uNeonK;
  else { bool sign = vW.z < -106. && vW.z > -109. && vW.y > 5.15 && vW.y < 6.1 && abs(vW.x) < 3.; float k = sign ? .5 : h21(floor(vW.xy * 2.3 + vW.z * .7)), on = step(.13, k) * (k > .92 ? step(.45, ns(vec2(uT * 6., k * 90.))) : 1.), run = vW.z < -112. ? .30 + sst(-.3, .9, sin(atan(vW.y - 14.6, vW.x) * 5. - uT * .9)) : 1.; c = vec3(1., .62, .25) * (sign ? 6. : 5.2 + 7. * sst(20., 100., length(vW - uCam))) * on * run * uLampK; }   // колесо: огни медленно бегут по кругу
  o = vec4(fogIt(c, vW), 1.); }`;
const VS_CHAR = `
in vec3 position; in vec4 aNor; in vec2 aUv;
#ifdef SKIN
in vec4 aJo; in vec4 aWe; uniform highp sampler2D tBone; uniform float uSlot;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec3 vW; out vec3 vN; out vec3 vR; out vec2 vUv; out float vHy;
void main() { vec4 p = vec4(position, 1.); vec3 n = aNor.xyz; vR = position; vUv = aUv;
#ifdef SKIN
  int s = int(uSlot); vec4 a = vec4(0.), b = a, c = a; for (int i = 0; i < 4; i++) { int j = int(aJo[i] + .5) * 3; float w = aWe[i]; if (w > .001) { a += texelFetch(tBone, ivec2(j, s), 0) * w; b += texelFetch(tBone, ivec2(j + 1, s), 0) * w; c += texelFetch(tBone, ivec2(j + 2, s), 0) * w; } }
  p = vec4(dot(a, p), dot(b, p), dot(c, p), 1.); n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n));
#endif
  vec4 w = modelMatrix * p; vW = w.xyz; vHy = p.y; vN = mat3(modelMatrix) * n; gl_Position = projectionMatrix * viewMatrix * w;
#ifdef GUN
  gl_Position.z = (gl_Position.z / gl_Position.w * .03 - .97) * gl_Position.w;   // оружие всегда поверх мира
#endif
}`;
const FS_CHAR = GL_COMMON + `
in vec3 vW; in vec3 vN; in vec3 vR; in vec2 vUv; in float vHy; uniform sampler2D tB, tNr; uniform vec3 uLp[4], uLc[4]; uniform vec4 uWo[8]; uniform float uBurn, uChar, uHit, uSeed; uniform vec3 uTint; out vec4 o;
void main() { vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 V = normalize(uCam - vW), alb = texture(tB, vUv).rgb, nt = texture(tNr, vUv).rgb; alb *= alb * uTint; vec3 n = bumpN(N, unpackN(nt.rg, 1.25), vW, vUv); float rough = clamp(nt.b * .55 + .40, .48, .95), gore = 0., edge = 0.;
  for (int i = 0; i < 8; i++) { if (uWo[i].w <= 0.) continue; float d = length(vR - uWo[i].xyz) / uWo[i].w; if (d > 2.6) continue; d += (ns(vR.xy * 55. + float(i)) + ns(vR.zy * 90.) - 1.) * .42; gore = max(gore, sst(1.05, .55, d)); edge = max(edge, sst(2.3, .7, d)); }
  alb = mix(alb, vec3(.090, .004, .003), edge * .82); alb = mix(alb, vec3(.030, .002, .002), gore * .9); rough = mix(rough, .26, max(edge * .6, gore));
  float ch = uChar * sst(.75, .30, fb(vR.xy * 9. + vR.z * 7.) + (1. - uChar) * .5); alb = mix(alb, vec3(.010, .009, .008), ch);
  float sn = sst(.38, .84, N.y + (ns(vR.xz * 47. + vR.y * 31.) - .5) * .7) * sst(.40, .62, fb(vR.xz * 7. + vR.y * 5. + uSeed)) * .85 * (1. - min(1., uBurn + uChar)) * (1. - max(edge, gore)); alb = mix(alb, SNOW * .85, sn); rough = mix(rough, .85, sn);
  float wet = (sst(-.1, .9, N.y) * .5 + .32) * (1. - sn); rough *= 1. - wet * .30; alb *= 1. - wet * .14; float ao = .55 + .45 * sst(-.6, .5, n.y + N.z * .4);
  vec3 D = vec3(0.), S = vec3(0.); for (int i = 0; i < 4; i++) pt(uLp[i], uLc[i], vW, n, V, rough, .18, .045, D, S); live(vW, n, V, rough, .10, .045, D, S);
  D += mix(vec3(.026, .027, .034), vec3(.040, .044, .068), n.y * .5 + .5) * uSkyK * ao;
  vec3 M = normalize(vec3(.42, 1.0, -1.25)); float ml = max(dot(n, M), 0.); D += MOONC * ml * .16 * uSkyK; S += MOONC * ml * ggx(n, V, M, rough) * .045 * .9 * uSkyK;
  float F = .035 + .965 * pow(1. - max(dot(n, V), 0.), 5.); vec3 c = alb * D * ao * 1.25 + S * .62 * ao + env(reflect(-V, n), rough) * F * ao * .55;
  float em = uBurn * sst(.45, .85, fb(vR.xy * 14. + vec2(vR.z * 9., -uT * 1.3))); c += FIRE * em * 2.6 + vec3(.9, .10, .06) * uHit * .05; o = vec4(fogIt(c, vW), 1.); }`;
const FS_GUN = GL_COMMON + `
in vec3 vW; in vec3 vN; in vec3 vR; in vec2 vUv; in float vHy; uniform sampler2D tB, tNr, tM; uniform vec3 uLp[4], uLc[4]; uniform vec3 uTint, uEmis; uniform float uMetK, uRoK, uHot, uFlat; out vec4 o;
void main() { vec3 N = normalize(vN), wp = vW; if (!gl_FrontFacing) N = -N; vec3 V = normalize(uCam - wp), alb = uTint, n = N; float rough = .5, met = 0.;
  if (uFlat < .5) { alb = texture(tB, vUv).rgb; alb *= alb * uTint; vec3 nt = texture(tNr, vUv).rgb; n = bumpN(N, unpackN(nt.rg, 1.15), wp, vUv); rough = nt.b; met = texture(tM, vUv).r; } else { rough = uRoK; met = uMetK; }
  float sm = fb(vR.zy * 38.) * .5 + fb(vR.xz * 90.) * .5; rough = clamp(rough + (sm - .5) * .16, .16, .95); vec2 cell = vR.zy * 420.; float dr = step(.975, h21(floor(cell))) * sst(.45, .1, length(fract(cell) - .5)) * sst(.1, .7, N.y); alb = mix(alb, SNOW, dr); rough = mix(rough, .9, dr); met *= 1. - dr;
  vec3 f0 = mix(vec3(.045), alb, met), D = vec3(0.), S = vec3(0.); float f = max(f0.r, max(f0.g, f0.b));
  for (int i = 0; i < 4; i++) pt(uLp[i], uLc[i], wp, n, V, rough, .12, 1., D, S); if (uMuzC.r > .001) pt(uMuzP, uMuzC * .20, wp, n, V, rough, .1, 1., D, S); if (uBoomC.r > .001) pt(uBoomP, uBoomC, wp, n, V, rough, .1, 1., D, S);
  D += mix(vec3(.012, .012, .013), vec3(.050, .066, .098), n.y * .5 + .5) * uSkyK; vec3 M = normalize(vec3(.42, 1.0, -1.25)); float ml = max(dot(n, M), 0.); D += MOONC * ml * .20 * uSkyK; S += MOONC * ml * ggx(n, V, M, rough) * 1.1 * uSkyK;
  vec3 F = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - max(dot(n, V), 0.), 5.); vec3 c = alb * (1. - met) * D + S * f0 * .55 + env(reflect(-V, n), rough) * F * 1.7 + uEmis; c += vec3(1., .16, .03) * uHot * sst(-.40, -.56, vR.z) * 1.6;
#ifndef GUN
  c = fogIt(c, vW);
#endif
  o = vec4(c, 1.); }`;
const FS_SKY = GL_COMMON + `
in vec2 vQ; uniform mat3 uC2W; uniform vec2 uTan; out vec4 o;
void main() { vec3 d = normalize(uC2W * vec3(vQ * uTan, -1.)); float y = max(d.y, 0.); vec2 p = d.xz / (y + .22) * 1.15; vec2 w = vec2(uT * .010, uT * .004); float a = fb(p * 1.3 + w), b = fb(p * 3.1 + w * 2.3 + a * .9), cl = sst(.30, .78, a * .62 + b * .42); float md = max(dot(d, normalize(vec3(.30, .62, -1.))), 0.);
  vec3 c = mix(vec3(.0125, .0125, .0235), vec3(.036, .035, .056), cl) * (1. + .7 * pow(md, 5.)); c += FIRE * .055 * pow(1. - y, 7.) * (.35 + .9 * b) * sst(-.2, .9, -d.z) + vec3(.40, .16, .22) * .030 * pow(1. - y, 3.) * cl; c *= uSkyK; vec3 g = uFogC * uSkyK * 1.15 + FIRE * .020; o = vec4(mix(c, g, sst(.26, .0, d.y) * .75), 1.); }`;
const VS_QUAD = `in vec3 position; out vec2 vQ; void main() { vQ = position.xy; gl_Position = vec4(position.xy, .99999, 1.); }`;
// Частицы: одна отрисовка на всё, цвет умножен на прозрачность (add = 1 — чистое свечение)
const VS_FX = `in vec3 position; in vec4 iP; in vec4 iR; in vec4 iC; uniform mat4 viewMatrix, projectionMatrix; out vec2 vU, vL; out vec4 vC; out float vA, vS; out vec3 vW;
void main() { vL = position.xy * 2.; vS = iR.z; vec4 v = viewMatrix * vec4(iP.xyz, 1.); float c = cos(iR.x), s = sin(iR.x); vec2 q = position.xy * vec2(1., iR.y); v.xy += mat2(c, s, -s, c) * q * iP.w; vec2 cell = vec2(mod(iR.z, 4.), floor(iR.z / 4.)); vU = (cell + position.xy * .485 + .5) / 4.; vC = iC; vA = iR.w; vW = iP.xyz; gl_Position = projectionMatrix * v; }`;
const FS_FX = GL_COMMON + `in vec2 vU, vL; in vec4 vC; in float vA, vS; in vec3 vW; uniform sampler2D tFx; out vec4 o; void main() { if (vA > 1.5) { float d = length(vL), h = .014 / (d * d + .012) * pow(max(0., 1. - d), 2.2); o = vec4(vC.rgb * h, 0.); return; } vec4 t = texture(tFx, vU); float a = t.a * vC.a; vec3 c = vC.rgb; if (vS < .5 || vS == 3. || vS == 15.) a *= sst(1., .45, length(vL)); float f = exp(-uFogK * length(vW - uCam)); o = vec4(c * a * mix(f, 1., .35), a * (1. - vA)); }`;
const VS_FIRE = `in vec3 position; in vec4 iP; in vec4 iR; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uCam; out vec2 vU; out vec4 vR; out vec3 vW;
void main() { vec3 f = uCam - iP.xyz; f.y = 0.; f = normalize(f); vec3 r = vec3(f.z, 0., -f.x), w = iP.xyz + r * position.x * iP.w * iR.x * iR.w + vec3(0., 1., 0.) * (position.y + .5) * iP.w * iR.y; vU = position.xy + .5; vR = iR; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`;
const FS_FIRE = GL_COMMON + `in vec2 vU; in vec4 vR; in vec3 vW; uniform sampler2D tF, tX; uniform float uBoomA; out vec4 o;
float fr(sampler2D t, vec2 u, float i, vec2 g) { i = mod(i, g.x * g.y); vec2 c = vec2(mod(i, g.x), g.y - 1. - floor(i / g.x)); return texture(t, (c + clamp(u, .01, .99)) / g).r; }
void main() { float l; vec2 u = vU; if (uBoomA < 0.) { u.x += (ns(vec2(u.y * 3. - uT * 2.2, vR.z)) - .5) * .10 * u.y; float t = uT * 17. + vR.z * 7.; l = mix(fr(tF, u, floor(t), vec2(8., 3.)), fr(tF, u, floor(t) + 1., vec2(8., 3.)), fract(t)); l *= .86 + .24 * ns(vec2(uT * 9., vR.z)); } else { float t = uBoomA * 15.; l = mix(fr(tX, u, floor(t), vec2(4.)), fr(tX, u, min(15., floor(t) + 1.), vec2(4.)), fract(t)) * 1.25; }
  vec3 c = vec3(1., .16, .018) * sst(.02, .35, l) * 1.0 + vec3(1., .42, .07) * sst(.22, .75, l) * 3.4 + vec3(1., .78, .36) * sst(.62, 1., l) * 4.5; float a = sst(.04, .5, l) * .35; if (uBoomA >= 0.) { float k = sst(.0, .16, uBoomA) * sst(1., .45, uBoomA); c = (vec3(1., .13, .012) * sst(.03, .40, l) * .9 + vec3(1., .40, .06) * sst(.40, .85, l) * 1.5 + vec3(1., .74, .32) * sst(.80, 1.05, l) * 1.9) * mix(.55, 1.15, k); a = sst(.03, .35, l) * .82; } o = vec4(c * mix(1., exp(-uFogK * length(vW - uCam)), .6) * uFireK, a); }`;
// Хлопья: стоят в мире (шаг вперёд проходит сквозь них), ближние крупные и размытые, порыв ветра вытягивает и сносит
const VS_SNOW = `float sst(float a, float b, float x) { x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); } in vec3 position; in vec4 iP; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uCam; uniform vec2 uWind; uniform float uT; out float vA; out vec2 vU; out vec3 vW;
void main() { float far = step(.45, iP.w), q = fract(iP.w * 13.7), R = mix(7., 34., far), W = mix(8., 20., far), H = mix(6., 14., far), sp = .75 + q * .8, a = iP.x * 41., dr = uWind.x * (.7 + .5 * q) + sin(uT * (.6 + q * .7) + a) * .28; vec3 p;
  p.x = uCam.x + mod(iP.x * W + dr, W) - W * .5; p.y = mod(iP.y * H - uT * sp + sin(uT * .9 + a) * .08, H) - .15; p.z = uCam.z - .55 - mod(iP.z * R + uCam.z + cos(uT * (.5 + q * .6) + a) * .22, R); float d = length(uCam - p), nr = sst(1.9, .7, d);
  vec4 v = viewMatrix * vec4(p, 1.); vec2 dir = normalize(vec2(uWind.y * .8 + .001, -sp)); float r = (.0075 + .0085 * q) * (1. + nr * 1.1) + d * .00075; v.xy += (dir * position.y * (1. + .22 * abs(uWind.y)) + vec2(-dir.y, dir.x) * position.x) * r * 2.; vA = sst(.5, 1.0, d) * mix(1., .34, nr) * sst(36., 24., d); vU = position.xy; vW = p; gl_Position = projectionMatrix * v; }`;
const FS_SNOW = GL_COMMON + `in float vA; in vec2 vU; in vec3 vW; uniform vec3 uLp[4], uLc[4]; out vec4 o; void main() { float a = sst(.5, .10, length(vU)) * vA; vec3 c = vec3(.105, .110, .150) * uSkyK; for (int i = 0; i < 4; i++) { vec3 l = uLp[i] - vW; c += uLc[i] / (dot(l, l) + 1.2) * .20; } vec3 l = uTorP - vW; float d2 = dot(l, l); c += uTorC * sst(.90, .985, dot(-l * inversesqrt(d2), uTorD)) / (d2 * .55 + 6.) * .30; if (uMuzC.r > .001) { l = uMuzP - vW; c += uMuzC / (dot(l, l) + .8) * .07; } if (uBoomC.r > .001) { l = uBoomP - vW; c += uBoomC / (dot(l, l) + 2.) * .10; } o = vec4(c * a, a * .75); }`;
const VS_MIST = `in vec3 position; in vec4 iP; uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uCam; out vec2 vU; out float vK; out vec3 vW; void main() { vec3 w = vec3(position.x * iP.y + uCam.x * .6, position.y * iP.z + iP.z * .5 - .6, uCam.z - iP.x); vU = position.xy; vK = iP.w; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`;
const FS_MIST = GL_COMMON + `in vec2 vU; in float vK; in vec3 vW; uniform vec3 uLp[4], uLc[4]; out vec4 o; void main() { vec2 p = vW.xy * vec2(.22, .34) + vK * 9.1 + vec2(uT * .055 * (vK > .5 ? 1. : -1.), 0.); float a = sst(.42, .95, fb(p) * .7 + fb(p * 2.3 - uT * .05) * .5) * sst(.5, .12, vU.y) * sst(-.5, -.30, vU.y) * sst(.5, .3, abs(vU.x)) * .34; vec3 c = uFogC * uSkyK * 2.4; for (int i = 0; i < 4; i++) { vec3 l = uLp[i] - vW; c += uLc[i] / (dot(l, l) + 5.) * .16; } if (uMuzC.r > .001) { vec3 l = uMuzP - vW; c += uMuzC / (dot(l, l) + 6.) * .10; } o = vec4(c * a, a); }`;
const VS_DECAL = `in vec3 position; in vec4 iP; in vec4 iR; in vec4 iC; uniform mat4 viewMatrix, projectionMatrix; out vec2 vU; out vec4 vC; out vec3 vW; void main() { float c = cos(iR.x), s = sin(iR.x); vec2 q = mat2(c, s, -s, c) * (position.xy * vec2(1., iR.y)) * iP.w; vW = iP.xyz + vec3(q.x, 0., q.y); float e = min(1., abs(vW.x) / 3.05); vW.y = vW.y + .05 * (1. - e * e); vec2 cell = vec2(mod(iR.z, 4.), floor(iR.z / 4.)); vU = (cell + position.xy * .485 + .5) / 4.; vC = iC; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.); }`;
const FS_DECAL = GL_COMMON + `in vec2 vU; in vec4 vC; in vec3 vW; uniform sampler2D tFx; uniform vec3 uLp[4], uLc[4]; out vec4 o; void main() { float t = texture(tFx, vU).a, a = sst(.12, .5, t) * vC.a; if (vC.r < .001) { o = vec4(0., 0., 0., t * vC.a); return; } vec3 V = normalize(uCam - vW), D = vec3(.02, .027, .04) * uSkyK, S = vec3(0.), n = normalize(vec3(dFdx(t) * -1.2, 1., dFdy(t) * -1.2)); for (int i = 0; i < 4; i++) pt(uLp[i], uLc[i], vW, n, V, .15, 0., .05, D, S); live(vW, n, V, .2, 0., .05, D, S); vec3 c = vC.rgb * D + S * .8 + env(reflect(-V, n), .15) * (.03 + .97 * pow(1. - max(V.y, 0.), 5.)) * .8; o = vec4(fogIt(c, vW) * a, a); }`;
const FS_BRIGHT = `precision highp float; float sst(float a, float b, float x) { x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); } in vec2 vQ; uniform sampler2D tI; uniform vec2 uPx; out vec4 o; void main() { vec2 u = vQ * .5 + .5; vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec2 d = vec2(i % 2, i / 2) * 2. - 1.; vec3 s = min(texture(tI, u + d * uPx).rgb, vec3(24.)); c += s / (1. + max(s.r, max(s.g, s.b)) * .35); } c *= .25; float m = max(c.r, max(c.g, c.b)); o = vec4(c * sst(.10, .75, m), 1.); }`;
const FS_DOWN = `precision highp float; in vec2 vQ; uniform sampler2D tI; uniform vec2 uPx; out vec4 o; void main() { vec2 u = vQ * .5 + .5; vec3 c = texture(tI, u).rgb * 4.; c += texture(tI, u + uPx).rgb + texture(tI, u - uPx).rgb + texture(tI, u + uPx * vec2(1, -1)).rgb + texture(tI, u - uPx * vec2(1, -1)).rgb; o = vec4(c / 8., 1.); }`;
const FS_UP = `precision highp float; in vec2 vQ; uniform sampler2D tI; uniform vec2 uPx; uniform float uK; out vec4 o; void main() { vec2 u = vQ * .5 + .5, p = uPx; vec3 c = (texture(tI, u + vec2(p.x, 0)).rgb + texture(tI, u - vec2(p.x, 0)).rgb + texture(tI, u + vec2(0, p.y)).rgb + texture(tI, u - vec2(0, p.y)).rgb) * 2.; c += texture(tI, u + p).rgb + texture(tI, u - p).rgb + texture(tI, u + p * vec2(1, -1)).rgb + texture(tI, u - p * vec2(1, -1)).rgb; o = vec4(c / 12. * uK, 1.); }`;
const FS_COMPOSITE = `precision highp float; float sst(float a, float b, float x) { x = clamp((x - a) / (b - a), 0., 1.); return x * x * (3. - 2. * x); } in vec2 vQ; uniform sampler2D tI, tBl; uniform float uT, uHurt, uExp, uLow, uFade, uKick; uniform vec2 uRes; out vec4 o;
float h(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main() { vec2 u = vQ * .5 + .5, c = u - .5; float ca = (.0011 + uHurt * .006 + uKick * .0012) * (dot(c, c) * 4. + .15); vec3 x = vec3(texture(tI, u + c * ca).r, texture(tI, u).g, texture(tI, u - c * ca).b); vec3 b = texture(tBl, u).rgb; x += b * .85; x *= uExp;
  x = mix(x, vec3(dot(x, vec3(.3, .55, .15))), uLow * .45); x = aces(x * 1.05); float y = dot(x, vec3(.3, .59, .11)); x = mix(vec3(y), x, 1.10); x = mix(x * vec3(.96, .97, 1.12) + vec3(.0020, .0012, .0070), x * vec3(1.05, 1.0, .93), sst(.06, .55, y)); x = pow(max(x, 0.), vec3(1. / 2.2)); x = mix(x, x * x * (3. - 2. * x), .28);
  float v = dot(c * vec2(1.0, .82), c * vec2(1.0, .82)); x *= 1. - sst(.10, .62, v) * .62; float e = sst(.05, .42, v); x = mix(x, vec3(.34, .0, .0) * (.35 + y), clamp(uHurt * 1.1 + uLow * (.35 + .18 * sin(uT * 5.)), 0., 1.) * e); x += (h(gl_FragCoord.xy + fract(uT) * 91.7) - .5) * (.030 + .02 * (1. - y)); o = vec4(x * (1. - uFade), 1.); }`;
if (typeof window !== 'undefined') window.DQ_SH = { VS_STATIC, FS_STATIC, FS_EMIT, VS_CHAR, FS_CHAR, FS_GUN, FS_SKY, VS_QUAD, VS_FX, FS_FX, VS_FIRE, FS_FIRE, VS_SNOW, FS_SNOW, VS_MIST, FS_MIST, VS_DECAL, FS_DECAL, FS_BRIGHT, FS_DOWN, FS_UP, FS_COMPOSITE };
