/* COSMOS STUDIO — materials.js
 * Procedural textures (Canvas API + 3D value noise sampled on the sphere, so
 * there are no seams or pole pinching), shared sprite textures, a reference-
 * counted texture cache, rim-light shader injection and atmosphere shaders.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const T = THREE;

  // ---------------------------------------------------------------- noise
  const perm = new Uint8Array(512);
  const vals = new Float32Array(256);
  (function initNoise() {
    let s = 1337;
    const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) vals[i] = rand();
  })();

  function noise3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const a = perm[X] + Y, b = perm[X + 1] + Y;
    const aa = perm[a] + Z, ab = perm[a + 1] + Z, ba = perm[b] + Z, bb = perm[b + 1] + Z;
    const x1 = vals[perm[aa]] + u * (vals[perm[ba]] - vals[perm[aa]]);
    const x2 = vals[perm[ab]] + u * (vals[perm[bb]] - vals[perm[ab]]);
    const x3 = vals[perm[aa + 1]] + u * (vals[perm[ba + 1]] - vals[perm[aa + 1]]);
    const x4 = vals[perm[ab + 1]] + u * (vals[perm[bb + 1]] - vals[perm[ab + 1]]);
    const y1 = x1 + v * (x2 - x1);
    const y2 = x3 + v * (x4 - x3);
    return y1 + w * (y2 - y1);
  }

  function rawFbm(x, y, z, octaves) {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise3(x * f, y * f, z * f);
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  // Planet generators sample fbm through a seed-dependent domain offset,
  // so each seed yields a different variation of the same surface type.
  let seedOffset = [0, 0, 0];
  const fbm = (x, y, z, oct) => rawFbm(x + seedOffset[0], y + seedOffset[1], z + seedOffset[2], oct);

  const ridge = (n) => 1 - Math.abs(2 * n - 1);
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  function hexToRgb(hex) {
    const c = new T.Color(hex); // sRGB components are what we paint into the canvas
    const out = {};
    c.getRGB(out, T.SRGBColorSpace);
    return [out.r, out.g, out.b];
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

  /** Paint an equirectangular canvas by evaluating fn on the unit sphere. */
  function paintSphere(w, h, wantEmissive, fn) {
    const mk = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const colC = mk(), hC = mk(), eC = wantEmissive ? mk() : null;
    const ctx = colC.getContext('2d'), hctx = hC.getContext('2d'), ectx = eC && eC.getContext('2d');
    const col = ctx.createImageData(w, h), hd = hctx.createImageData(w, h), ed = ectx && ectx.createImageData(w, h);
    const o = { r: 0, g: 0, b: 0, h: 0.5, e: 0 };
    for (let y = 0; y < h; y++) {
      const lat = (0.5 - (y + 0.5) / h) * Math.PI;
      const cl = Math.cos(lat), sl = Math.sin(lat);
      for (let x = 0; x < w; x++) {
        const lon = ((x + 0.5) / w) * Math.PI * 2;
        o.e = 0; o.h = 0.5;
        fn(cl * Math.cos(lon), sl, cl * Math.sin(lon), o);
        const i = (y * w + x) * 4;
        col.data[i] = clamp01(o.r) * 255; col.data[i + 1] = clamp01(o.g) * 255; col.data[i + 2] = clamp01(o.b) * 255; col.data[i + 3] = 255;
        const hv = clamp01(o.h) * 255;
        hd.data[i] = hd.data[i + 1] = hd.data[i + 2] = hv; hd.data[i + 3] = 255;
        if (ed) {
          const e = clamp01(o.e);
          ed.data[i] = clamp01(o.r) * 255 * e; ed.data[i + 1] = clamp01(o.g) * 255 * e; ed.data[i + 2] = clamp01(o.b) * 255 * e; ed.data[i + 3] = 255;
        }
      }
    }
    ctx.putImageData(col, 0, 0); hctx.putImageData(hd, 0, 0); if (ectx) ectx.putImageData(ed, 0, 0);
    return { color: colC, height: hC, emissive: eC };
  }

  // Each generator receives a direction (x,y,z), base colour c1, secondary c2.
  const GENERATORS = {
    earth(x, y, z, c1, c2, o) {
      const n = fbm(x * 1.8, y * 1.8, z * 1.8, 6);
      const sea = 0.52;
      let c;
      if (n < sea) {
        const depth = (sea - n) / sea;
        c = mix(c2, scale(c2, 0.35), clamp01(depth * 2.2));
        o.h = 0.35;
      } else {
        const t = (n - sea) / (1 - sea);
        const detail = fbm(x * 9, y * 9, z * 9, 3);
        c = mix(c1, mix(scale(c1, 0.6), [0.55, 0.45, 0.32], 0.5), clamp01(t * 2.2 + (detail - 0.5) * 0.6));
        if (t > 0.45) c = mix(c, [0.82, 0.82, 0.84], smooth(0.45, 0.75, t));
        o.h = 0.4 + t * 0.6;
      }
      const ice = Math.abs(y) + (fbm(x * 4, y * 4, z * 4, 3) - 0.5) * 0.3;
      if (ice > 0.8) { c = mix(c, [0.94, 0.96, 1], smooth(0.8, 0.86, ice)); o.h = 0.6; }
      o.r = c[0]; o.g = c[1]; o.b = c[2];
    },
    volcanic(x, y, z, c1, c2, o) {
      const n = fbm(x * 2.2, y * 2.2, z * 2.2, 5);
      const crack = Math.pow(ridge(fbm(x * 4.5 + 7, y * 4.5, z * 4.5, 4)), 9);
      const rock = mix(scale(c1, 0.45), c1, n);
      const c = mix(rock, c2, clamp01(crack * 1.4));
      o.r = c[0]; o.g = c[1]; o.b = c[2];
      o.e = clamp01(crack * 1.6);
      o.h = n * (1 - crack);
    },
    ice(x, y, z, c1, c2, o) {
      const n = fbm(x * 3, y * 3, z * 3, 5);
      const crack = Math.pow(ridge(fbm(x * 6 + 3, y * 6, z * 6, 4)), 14);
      let c = mix(scale(c1, 0.82), c1, n);
      c = mix(c, c2, clamp01(crack * 0.9));
      o.r = c[0]; o.g = c[1]; o.b = c[2];
      o.h = 0.5 + n * 0.3 - crack * 0.4;
    },
    desert(x, y, z, c1, c2, o) {
      const n = fbm(x * 2.5, y * 2.5, z * 2.5, 5);
      const dunes = 0.5 + 0.5 * Math.sin((x * 4 + z * 3 + y * 2) * 9 + n * 12);
      const c = mix(c2, c1, clamp01(n * 0.8 + dunes * 0.35));
      o.r = c[0]; o.g = c[1]; o.b = c[2];
      o.h = dunes * 0.45 + n * 0.55;
    },
    ocean(x, y, z, c1, c2, o) {
      const n = fbm(x * 2, y * 2, z * 2, 6);
      const waves = fbm(x * 14, y * 14, z * 14, 3);
      let c;
      if (n > 0.66) { c = mix(c1, scale(c1, 0.7), smooth(0.66, 0.8, n)); o.h = 0.7; }
      else { c = mix(scale(c2, 0.35), c2, clamp01(n / 0.66)); c = mix(c, [1, 1, 1], (waves - 0.5) * 0.12 + 0.03); o.h = 0.45 + waves * 0.1; }
      o.r = c[0]; o.g = c[1]; o.b = c[2];
    },
    gas(x, y, z, c1, c2, o) {
      const turb = fbm(x * 2.2, y * 7, z * 2.2, 5) - 0.5;
      const band = 0.5 + 0.5 * Math.sin(y * 19 + turb * 5);
      const fine = fbm(x * 3, y * 40, z * 3, 3);
      let c = mix(c1, c2, band);
      c = scale(c, 0.82 + fine * 0.36);
      // a single storm vortex
      const dx = x + 0.55, dy = (y + 0.32) * 2.2, dz = z - 0.6;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 0.32) c = mix(c, mix(c2, [1, 0.95, 0.9], 0.25), smooth(0.32, 0.12, d));
      o.r = c[0]; o.g = c[1]; o.b = c[2];
      o.h = 0.5 + (band - 0.5) * 0.1;
    },
    noise(x, y, z, c1, c2, o) {
      const n = fbm(x * 3, y * 3, z * 3, 6);
      const c = mix(c2, c1, smooth(0.25, 0.75, n));
      o.r = c[0]; o.g = c[1]; o.b = c[2];
      o.h = n;
    },
  };

  C.TEXTURES = [
    { value: 'earth', label: 'Earth-like surface' },
    { value: 'volcanic', label: 'Volcanic surface' },
    { value: 'ice', label: 'Ice surface' },
    { value: 'desert', label: 'Desert surface' },
    { value: 'ocean', label: 'Ocean surface' },
    { value: 'gas', label: 'Gas giant bands' },
    { value: 'noise', label: 'Procedural noise' },
    { value: 'none', label: 'None (solid colour)' },
  ];

  // ------------------------------------------------- reference-counted cache
  const cache = new Map();

  function generatePlanet(type, c1hex, c2hex, seed) {
    const c1 = hexToRgb(c1hex), c2 = hexToRgb(c2hex);
    const gen = GENERATORS[type] || GENERATORS.noise;
    seedOffset = [seed * 17.31, seed * 7.77, seed * 3.19];
    const canv = paintSphere(512, 256, type === 'volcanic', (x, y, z, o) => gen(x, y, z, c1, c2, o));
    seedOffset = [0, 0, 0];
    return canv;
  }

  function makeTex(canvas, srgb) {
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  C.textures = {
    acquire(type, c1, c2, seed) {
      const key = [type, c1, c2, seed].join('|');
      let entry = cache.get(key);
      if (!entry) {
        const canv = generatePlanet(type, c1, c2, seed);
        entry = {
          refs: 0, key,
          map: makeTex(canv.color, true),
          bump: makeTex(canv.height, false),
          emissive: canv.emissive ? makeTex(canv.emissive, true) : null,
        };
        cache.set(key, entry);
      }
      entry.refs++;
      return entry;
    },
    release(key) {
      const entry = key && cache.get(key);
      if (!entry) return;
      if (--entry.refs <= 0) {
        entry.map.dispose(); entry.bump.dispose(); if (entry.emissive) entry.emissive.dispose();
        cache.delete(key);
      }
    },
    size() { return cache.size; },
  };

  // ----------------------------------------------------- shared textures
  function radialTexture(size, stops) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col));
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    return makeTex(c, true);
  }
  let softDot, glow, ringTex, nebulaTex;
  C.sharedTextures = {
    softDot() {
      return softDot || (softDot = radialTexture(64, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.75)'], [0.6, 'rgba(255,255,255,0.15)'], [1, 'rgba(255,255,255,0)']]));
    },
    glow() {
      return glow || (glow = radialTexture(256, [[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,255,255,0.7)'], [0.35, 'rgba(255,255,255,0.22)'], [0.7, 'rgba(255,255,255,0.05)'], [1, 'rgba(255,255,255,0)']]));
    },
    /** Radial band texture for planetary rings: u = 0 inner edge → 1 outer edge. */
    ring() {
      if (ringTex) return ringTex;
      const w = 512, c = document.createElement('canvas'); c.width = w; c.height = 4;
      const ctx = c.getContext('2d'); const img = ctx.createImageData(w, 4);
      for (let x = 0; x < w; x++) {
        const t = x / w;
        const n = rawFbm(t * 40, 0.5, 0.5, 4);
        const gap = rawFbm(t * 9 + 3, 1.5, 0.5, 2);
        let a = smooth(0.0, 0.06, t) * smooth(1.0, 0.9, t) * (0.35 + 0.65 * n) * (gap < 0.38 ? 0.15 : 1);
        const b = 0.7 + 0.3 * n;
        for (let y = 0; y < 4; y++) {
          const i = (y * w + x) * 4;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = b * 255; img.data[i + 3] = a * 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      ringTex = makeTex(c, true);
      return ringTex;
    },
    /** Two cloud-density fields in R and G; coloured in the background shader. */
    nebula() {
      if (nebulaTex) return nebulaTex;
      const w = 512, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d'); const img = ctx.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        const lat = (0.5 - (y + 0.5) / h) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
        for (let x = 0; x < w; x++) {
          const lon = ((x + 0.5) / w) * Math.PI * 2;
          const dx = cl * Math.cos(lon), dy = sl, dz = cl * Math.sin(lon);
          const band = Math.exp(-Math.pow((dy - 0.15 * Math.sin(lon * 2)) * 2.4, 2));
          const a = Math.pow(smooth(0.42, 0.85, rawFbm(dx * 2.2 + 5, dy * 2.2, dz * 2.2, 6)), 1.6) * (0.35 + 0.65 * band);
          const b = Math.pow(smooth(0.45, 0.9, rawFbm(dx * 3 + 11, dy * 3 + 2, dz * 3, 6)), 1.8) * (0.3 + 0.7 * band);
          const i = (y * w + x) * 4;
          img.data[i] = a * 255; img.data[i + 1] = b * 255; img.data[i + 2] = 0; img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      nebulaTex = makeTex(c, false);
      nebulaTex.wrapS = T.RepeatWrapping;
      nebulaTex.generateMipmaps = false;
      nebulaTex.minFilter = T.LinearFilter;
      return nebulaTex;
    },
  };

  // ------------------------------------------------------------ rim light
  /** Inject a global fresnel rim term into a MeshStandardMaterial. */
  C.applyRim = function (material, rim) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.rimColor = rim.color;
      shader.uniforms.rimIntensity = rim.intensity;
      shader.uniforms.rimPower = rim.power;
      shader.fragmentShader =
        'uniform vec3 rimColor;\nuniform float rimIntensity;\nuniform float rimPower;\n' +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), rimPower);
            totalEmissiveRadiance += rimColor * rimIntensity * rimF;
          }`
        );
    };
  };

  // ------------------------------------------------------ atmosphere glow
  const ATMO_VERT = `
    varying vec3 vN; varying vec3 vV;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`;
  const ATMO_INNER_FRAG = `
    uniform vec3 glowColor; uniform float glowIntensity;
    varying vec3 vN; varying vec3 vV;
    void main() {
      float f = pow(1.0 - max(dot(vN, vV), 0.0), 3.0) * glowIntensity;
      gl_FragColor = vec4(glowColor * f, f);
    }`;
  const ATMO_HALO_FRAG = `
    uniform vec3 glowColor; uniform float glowIntensity;
    varying vec3 vN; varying vec3 vV;
    void main() {
      float f = pow(clamp(-dot(vN, vV), 0.0, 1.0), 2.2) * glowIntensity * 1.6;
      gl_FragColor = vec4(glowColor * f, f);
    }`;

  /** Returns { inner, halo, uniforms } — two shells sharing one uniform set. */
  C.createAtmosphere = function (geometry) {
    const uniforms = { glowColor: { value: new T.Color() }, glowIntensity: { value: 1 } };
    const common = { uniforms, vertexShader: ATMO_VERT, transparent: true, depthWrite: false, blending: T.AdditiveBlending };
    const inner = new T.Mesh(geometry, new T.ShaderMaterial(Object.assign({ fragmentShader: ATMO_INNER_FRAG, side: T.FrontSide }, common)));
    const halo = new T.Mesh(geometry, new T.ShaderMaterial(Object.assign({ fragmentShader: ATMO_HALO_FRAG, side: T.BackSide }, common)));
    inner.scale.setScalar(1.015);
    halo.scale.setScalar(1.2);
    return { inner, halo, uniforms };
  };
})();
