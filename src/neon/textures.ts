import * as THREE from 'three';

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

/**
 * Tileable 2D FBM via 4-corner blending so road puddles repeat seamlessly with zero seams
 */
function tileableFbm(u: number, v: number, scale: number): number {
  const x = u * scale;
  const y = v * scale;
  const a = fbm(x, y, 4);
  const b = fbm(x - scale, y, 4);
  const c = fbm(x, y - scale, 4);
  const d = fbm(x - scale, y - scale, 4);
  const wx = u;
  const wy = v;
  return a * (1 - wx) * (1 - wy) + b * wx * (1 - wy) + c * (1 - wx) * wy + d * wx * wy;
}

/**
 * Procedural Night Cyberpunk HDRI Equirectangular Map
 * Deep midnight sky with vivid HDR (>1.0) horizon neon ribbons (cyan, electric blue,
 * magenta, amber) so clearcoat car paint and wet glass catch authentic city reflections.
 */
export function createNightCityHdriTexture(): THREE.DataTexture {
  const width = 256;
  const height = 128;
  const data = new Float32Array(width * height * 4);

  // Realistic urban night sky reflections: warm sodium streetlamps, cool LED overpasses, muted distant towers
  const strips = [
    { az: 0.08, el: 0.14, w: 0.04, h: 0.07, r: 1.5, g: 1.15, b: 0.72 }, // sodium amber
    { az: 0.24, el: 0.11, w: 0.035, h: 0.05, r: 0.9, g: 1.05, b: 1.3 }, // cool office glow
    { az: 0.36, el: 0.19, w: 0.04, h: 0.06, r: 1.4, g: 1.18, b: 0.85 }, // warm tungsten
    { az: 0.5, el: 0.09, w: 0.05, h: 0.04, r: 1.6, g: 1.05, b: 0.62 }, // streetlamp bank
    { az: 0.64, el: 0.16, w: 0.04, h: 0.08, r: 0.85, g: 0.98, b: 1.2 }, // muted slate-blue
    { az: 0.79, el: 0.12, w: 0.035, h: 0.05, r: 1.35, g: 1.1, b: 0.78 }, // warm amber
    { az: 0.92, el: 0.17, w: 0.03, h: 0.06, r: 1.15, g: 0.65, b: 0.58 }, // subtle tail/red sign
    // Overhead overcast highway LED lamp strips
    { az: 0.25, el: 0.62, w: 0.2, h: 0.028, r: 1.55, g: 1.5, b: 1.38 },
    { az: 0.75, el: 0.62, w: 0.2, h: 0.028, r: 1.55, g: 1.5, b: 1.38 },
  ];

  for (let y = 0; y < height; y++) {
    const v = y / (height - 1);
    const el = 1 - v; // 1 = zenith, 0 = nadir
    for (let x = 0; x < width; x++) {
      const u = x / width;
      // Realistic overcast rainy midnight sky (muted charcoal-navy zenith -> misty slate horizon)
      let r = 0.02;
      let g = 0.024;
      let b = 0.036;

      if (el >= 0.48) {
        const skyT = (el - 0.48) / 0.52;
        const horizonGlow = Math.exp(-skyT * 6.0);
        r = 0.018 + horizonGlow * 0.14;
        g = 0.022 + horizonGlow * 0.145;
        b = 0.032 + horizonGlow * 0.165;
        const cloud = fbm(u * 8, skyT * 5, 3);
        const cm = 0.72 + cloud * 0.55;
        r *= cm;
        g *= cm;
        b *= cm;
      } else {
        const groundT = (0.48 - el) / 0.48;
        const bounce = Math.exp(-groundT * 5.0);
        r = 0.02 + bounce * 0.06;
        g = 0.022 + bounce * 0.062;
        b = 0.028 + bounce * 0.072;
      }

      // Add sharp HDR neon billboards & overhead light bars around the car
      const horizonEl = el - 0.46;
      for (const s of strips) {
        let du = Math.abs(u - s.az);
        if (du > 0.5) du = 1 - du;
        const dv = Math.abs(horizonEl - s.el);
        const fall = Math.exp(-(du * du) / (s.w * s.w) - (dv * dv) / (s.h * s.h));
        r += s.r * fall;
        g += s.g * fall;
        b += s.b * fall;
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1.0;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface WetRoadTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  alphaMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

/**
 * Generates synchronized wet asphalt albedo (with 4-lane markings), puddle roughness map,
 * puddle reflection alpha map (dark = transparent puddle letting real-time Reflector shine through),
 * and micro-aggregate ripple normal map.
 */
export function createWetRoadTextures(anisotropy: number): WetRoadTextures {
  const w = 512;
  const h = 512;

  // 1. Albedo + Road Markings
  const colCanvas = document.createElement('canvas');
  colCanvas.width = w;
  colCanvas.height = h;
  const cCtx = colCanvas.getContext('2d')!;
  cCtx.fillStyle = '#0d111a';
  cCtx.fillRect(0, 0, w, h);

  // Fine wet aggregate grain & dark worn tire tracks in each lane
  const cImg = cCtx.getImageData(0, 0, w, h);
  const laneU = [0.125, 0.375, 0.625, 0.875];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const grit = (hash2(x, y) - 0.5) * 14;
      const macro = (tileableFbm(u, v, 6) - 0.5) * 14;
      let trackDark = 0;
      for (const lc of laneU) {
        const d1 = Math.abs(u - (lc - 0.04));
        const d2 = Math.abs(u - (lc + 0.04));
        trackDark += Math.exp(-(d1 * d1) / 0.00055) + Math.exp(-(d2 * d2) / 0.00055);
      }
      const p = (y * w + x) * 4;
      const baseR = 20 + grit + macro - trackDark * 6;
      const baseG = 21 + grit + macro - trackDark * 6;
      const baseB = 24 + grit + macro - trackDark * 6;
      cImg.data[p] = Math.max(8, Math.min(48, baseR));
      cImg.data[p + 1] = Math.max(9, Math.min(50, baseG));
      cImg.data[p + 2] = Math.max(11, Math.min(54, baseB));
      cImg.data[p + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);

  // Subtle realistic weathered highway markings
  cCtx.fillStyle = '#c8cbd0';
  cCtx.fillRect(10, 0, 7, h);
  cCtx.fillRect(w - 17, 0, 7, h);

  // Muted worn amber double center divider
  cCtx.fillStyle = '#b98b3f';
  cCtx.fillRect(w * 0.5 - 8, 0, 5, h);
  cCtx.fillRect(w * 0.5 + 3, 0, 5, h);

  // Dashed lane separators at 25% and 75%
  cCtx.fillStyle = '#b9bec6';
  const dashes = 4;
  const step = h / dashes;
  for (let i = 0; i < dashes; i++) {
    cCtx.fillRect(w * 0.25 - 3, i * step + 22, 6, step * 0.44);
    cCtx.fillRect(w * 0.75 - 3, i * step + 22, 6, step * 0.44);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  // 2. Roughness map & Puddle Alpha Map
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 256;
  rCanvas.height = 256;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(256, 256);

  const aCanvas = document.createElement('canvas');
  aCanvas.width = 256;
  aCanvas.height = 256;
  const aCtx = aCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(256, 256);

  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = x / 256;
      const v = y / 256;
      const n = tileableFbm(u, v, 5);
      // Tire tracks are naturally wetter & smoother
      let wheelWet = 0;
      for (const lc of laneU) {
        const d1 = Math.abs(u - (lc - 0.04));
        const d2 = Math.abs(u - (lc + 0.04));
        wheelWet += Math.exp(-(d1 * d1) / 0.00075) + Math.exp(-(d2 * d2) / 0.00075);
      }
      // Puddle factor 0 = damp asphalt, 1 = deep mirror puddle
      const puddleRaw = Math.max(0, Math.min(1, (n - 0.42) * 3.8 + wheelWet * 0.25));
      const rough = Math.round(135 * (1 - puddleRaw) + 12 * puddleRaw); // ~0.53 damp down to ~0.05 mirror
      // Alpha controls how much of the real-time Reflector shows through (lower alpha = stronger reflection!)
      const alpha = Math.round(215 * (1 - puddleRaw) + 72 * puddleRaw);

      // Keep road markings crisp even over puddles
      const onCenter = Math.abs(u - 0.5) < 0.025;
      const onEdge = u < 0.04 || u > 0.96;
      const finalAlpha = onCenter || onEdge ? Math.max(alpha, 215) : alpha;

      const idx = (y * 256 + x) * 4;
      rImg.data[idx] = rough;
      rImg.data[idx + 1] = rough;
      rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      aImg.data[idx] = finalAlpha;
      aImg.data[idx + 1] = finalAlpha;
      aImg.data[idx + 2] = finalAlpha;
      aImg.data[idx + 3] = 255;
    }
  }
  rCtx.putImageData(rImg, 0, 0);
  aCtx.putImageData(aImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = anisotropy;

  const alphaMap = new THREE.CanvasTexture(aCanvas);
  alphaMap.colorSpace = THREE.NoColorSpace;
  alphaMap.wrapS = THREE.RepeatWrapping;
  alphaMap.wrapT = THREE.RepeatWrapping;
  alphaMap.anisotropy = anisotropy;

  // 3. Wet asphalt micro-aggregate & subtle rain ripple normal map
  const nCanvas = document.createElement('canvas');
  nCanvas.width = 256;
  nCanvas.height = 256;
  const nCtx = nCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const hL = tileableFbm(((x - 1 + 256) % 256) / 256, y / 256, 12);
      const hR = tileableFbm(((x + 1) % 256) / 256, y / 256, 12);
      const hD = tileableFbm(x / 256, ((y - 1 + 256) % 256) / 256, 12);
      const hU = tileableFbm(x / 256, ((y + 1) % 256) / 256, 12);
      const nx = (hL - hR) * 1.4;
      const ny = (hD - hU) * 1.4;
      const nz = 1.0;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * 256 + x) * 4;
      nImg.data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = anisotropy;

  return { map, roughnessMap, alphaMap, normalMap };
}

export function createSidewalkTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b2230';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = '#0c1018';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = (i * size) / 4;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 16);
  map.anisotropy = anisotropy;

  const rc = document.createElement('canvas');
  rc.width = 128;
  rc.height = 128;
  const rctx = rc.getContext('2d')!;
  const rimg = rctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const n = tileableFbm(x / 128, y / 128, 5);
      const val = Math.round(n > 0.54 ? 28 : 135);
      const p = (y * 128 + x) * 4;
      rimg.data[p] = val;
      rimg.data[p + 1] = val;
      rimg.data[p + 2] = val;
      rimg.data[p + 3] = 255;
    }
  }
  rctx.putImageData(rimg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 16);

  return { map, roughnessMap };
}

export interface BuildingFacadeSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

/**
 * Generates 4 cyberpunk skyscraper window atlases (albedo + glowing emissive map)
 */
export function createBuildingFacadeSets(anisotropy: number): BuildingFacadeSet[] {
  const palettes = [
    { bg: '#15181e', lit: ['#e8d4ad', '#cfd6df', '#c7b59a', '#9ea9b8'], density: 0.34 },
    { bg: '#16191f', lit: ['#d9c5a0', '#b8c3cf', '#a6b1be', '#e5dec9'], density: 0.29 },
    { bg: '#191a1d', lit: ['#e3cfa8', '#b8a88d', '#d0d5dc', '#9ba3ad'], density: 0.31 },
    { bg: '#13171d', lit: ['#c3d0dc', '#dfcdb0', '#96a7b8', '#e6e8eb'], density: 0.36 },
  ];

  return palettes.map((pal, seedOffset) => {
    const w = 256;
    const h = 512;
    const colC = document.createElement('canvas');
    colC.width = w;
    colC.height = h;
    const cCtx = colC.getContext('2d')!;

    const emC = document.createElement('canvas');
    emC.width = w;
    emC.height = h;
    const eCtx = emC.getContext('2d')!;

    cCtx.fillStyle = pal.bg;
    cCtx.fillRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Subtle structural mullion bands
    const cols = 10;
    const rows = 28;
    const cellW = w / cols;
    const cellH = h / rows;

    for (let r = 0; r < rows; r++) {
      const isMechFloor = r % 9 === 4;
      const floorLitBoost = isMechFloor ? 0.06 : pal.density;
      for (let c = 0; c < cols; c++) {
        const rnd = hash2(c + seedOffset * 17, r + seedOffset * 31);
        const lit = rnd < floorLitBoost;
        const padX = 3;
        const padY = 4;
        const wx = c * cellW + padX;
        const wy = r * cellH + padY;
        const ww = cellW - padX * 2;
        const wh = cellH - padY * 2;

        cCtx.fillStyle = lit ? '#2b3038' : '#181c22';
        cCtx.fillRect(wx, wy, ww, wh);

        if (lit) {
          const colorIdx = Math.floor(hash2(c * 3 + seedOffset, r * 5) * pal.lit.length);
          const col = pal.lit[colorIdx];
          const alpha = 0.25 + hash2(c * 7, r * 11 + seedOffset) * 0.45;
          eCtx.globalAlpha = alpha;
          eCtx.fillStyle = col;
          eCtx.fillRect(wx, wy, ww, wh);
        }
      }
    }
    eCtx.globalAlpha = 1;

    // Very subtle warm architectural facade lighting band
    eCtx.globalAlpha = 0.45;
    eCtx.fillStyle = pal.lit[0];
    eCtx.fillRect(0, h * 0.04, w, 3);
    eCtx.globalAlpha = 1;

    const map = new THREE.CanvasTexture(colC);
    map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = anisotropy;

    const emissiveMap = new THREE.CanvasTexture(emC);
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = THREE.RepeatWrapping;
    emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.anisotropy = anisotropy;

    return { map, emissiveMap };
  });
}

export interface NeonSignTexture {
  texture: THREE.CanvasTexture;
  color: string;
}

/**
 * Generates crisp glowing neon signboard canvases in blue, cyan, red, purple & orange
 */
export function createNeonSignTextures(anisotropy: number): {
  wide: NeonSignTexture[];
  vertical: NeonSignTexture[];
} {
  const wideSpecs = [
    { text: 'METRO', sub: 'NORTH EXIT 4', color: '#9ab0c7', bg: '#161b22' },
    { text: 'SOLARIS', sub: 'HOTEL & SUITES', color: '#d4b483', bg: '#1b1814' },
    { text: 'KINETIC', sub: 'ENGINEERING', color: '#c0c8d2', bg: '#171a1f' },
    { text: 'BAYVIEW', sub: 'FINANCIAL CTR', color: '#8ea8bd', bg: '#151a20' },
    { text: 'HARBOR', sub: 'TRANSIT HUB', color: '#c88d7a', bg: '#1c1716' },
    { text: 'AVENUE', sub: 'PARKING P2', color: '#aeb8c2', bg: '#16191e' },
  ];

  const wide = wideSpecs.map((spec) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = spec.bg;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, c.width - 24, c.height - 24);

    ctx.fillStyle = '#e6e9ed';
    ctx.font = '600 72px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.text, c.width / 2, 84);

    ctx.fillStyle = spec.color;
    ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(spec.sub, c.width / 2, 142);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    return { texture: tex, color: spec.color };
  });

  const vertSpecs = [
    { chars: ['H', 'O', 'T', 'E', 'L'], color: '#d4b483', bg: '#1b1814' },
    { chars: ['P', 'A', 'R', 'K'], color: '#8ea8bd', bg: '#14191f' },
    { chars: ['O', 'P', 'E', 'N'], color: '#c88d7a', bg: '#1c1615' },
    { chars: ['B', 'A', 'N', 'K'], color: '#a5b5c4', bg: '#161a1f' },
    { chars: ['C', 'A', 'F', 'E'], color: '#cfbc99', bg: '#191714' },
  ];

  const vertical = vertSpecs.map((spec) => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = spec.bg;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, c.width - 16, c.height - 16);

    ctx.fillStyle = '#e6e9ed';
    ctx.font = '600 62px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const step = (c.height - 64) / spec.chars.length;
    spec.chars.forEach((ch, idx) => {
      ctx.fillText(ch, c.width / 2, 32 + step * (idx + 0.5));
    });

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    return { texture: tex, color: spec.color };
  });

  return { wide, vertical };
}

export function createCarPaintRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const flake = hash2(i % size, Math.floor(i / size));
    const v = Math.round(32 + flake * 32);
    const p = i * 4;
    img.data[p] = v;
    img.data[p + 1] = v;
    img.data[p + 2] = v;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  return tex;
}

export function createClearcoatNormalMap(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const sample = (x: number, y: number): number => {
    const u = (((x % size) + size) % size) / size * Math.PI * 2;
    const v = (((y % size) + size) % size) / size * Math.PI * 2;
    return (
      Math.sin(u * 4 + Math.cos(v * 3) * 0.5) * 0.3 +
      Math.cos(v * 5 + Math.sin(u * 4) * 0.5) * 0.3 +
      (hash2(x, y) - 0.5) * 0.08
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (sample(x - 1, y) - sample(x + 1, y)) * 0.45;
      const ny = (sample(x, y - 1) - sample(x, y + 1)) * 0.45;
      const nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      img.data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function createCarbonTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#111419';
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += 8) {
    for (let x = 0; x < size; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      ctx.fillStyle = diag ? '#252b36' : '#161b23';
      ctx.fillRect(x, y, 6, 4);
      ctx.fillStyle = diag ? '#161b23' : '#2b3240';
      ctx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = anisotropy;
  return tex;
}

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.2, 'rgba(255,255,255,0.75)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSplashRingTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.strokeStyle = 'rgba(186, 230, 253, 0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(32, 32, 22, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 118);
  grad.addColorStop(0, 'rgba(0,0,0,0.92)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.scale(0.62, 1.0);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 220, 256);
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRoadReflectionPoolTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 96, 6, 64, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
