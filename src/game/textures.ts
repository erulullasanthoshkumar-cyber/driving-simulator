import * as THREE from 'three';
import type { TrackDefinition, TrackPalette } from '../shared/tracks.ts';

function configureColorTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureLinearTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  // Linear space (NoColorSpace) is required for roughness, AO, and displacement maps
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

// Fast deterministic 2D hash noise for clouds and terrain relief
function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2(x: number, y: number): number {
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

function fbm2(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

/**
 * Procedural HDRI Equirectangular Sky texture (Float32 DataTexture)
 * Generates physically-inspired Rayleigh sky gradient, warm Mie solar halo,
 * intense HDR sun disc (>1.0 radiance for crisp car clearcoat reflections),
 * soft high-altitude cirrus clouds, and warm ground hemisphere bounce.
 */
export function createHdriSkyTexture(palette: TrackPalette): THREE.DataTexture {
  const width = 512;
  const height = 256;
  const data = new Float32Array(width * height * 4);

  const zenith = new THREE.Color(palette.skyTop);
  const horizon = new THREE.Color(palette.skyHorizon);
  const ground = new THREE.Color(palette.groundBase).multiplyScalar(0.58);
  const sunTint = new THREE.Color(palette.sunColor);

  const sunDir = new THREE.Vector3(
    palette.sunPos[0],
    palette.sunPos[1],
    palette.sunPos[2],
  ).normalize();

  const dir = new THREE.Vector3();

  for (let y = 0; y < height; y++) {
    // v = 1 at zenith (+Y), 0 at nadir (-Y)
    const v = 1 - y / (height - 1);
    const phi = (1 - v) * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x++) {
      const u = x / width;
      const theta = u * Math.PI * 2;
      dir.set(sinPhi * Math.cos(theta), cosPhi, sinPhi * Math.sin(theta));

      let r = 0;
      let g = 0;
      let b = 0;

      if (dir.y >= 0) {
        // Atmospheric Rayleigh zenith -> horizon scattering
        const skyT = Math.pow(Math.max(0, 1 - dir.y), 2.15);
        r = zenith.r + (horizon.r - zenith.r) * skyT;
        g = zenith.g + (horizon.g - zenith.g) * skyT;
        b = zenith.b + (horizon.b - zenith.b) * skyT;

        // Soft wispy cirrus clouds mapped on upper dome
        if (dir.y > 0.04) {
          const cx = (dir.x / (dir.y + 0.22)) * 2.2 + 3.4;
          const cz = (dir.z / (dir.y + 0.22)) * 2.2 - 1.8;
          const cNoise = fbm2(cx, cz, 4);
          const cloudMask = THREE.MathUtils.smoothstep(cNoise, 0.54, 0.84) * THREE.MathUtils.smoothstep(dir.y, 0.04, 0.26);
          const cBright = 1.25 + Math.max(0, dir.dot(sunDir)) * 0.55;
          r = r * (1 - cloudMask * 0.55) + sunTint.r * cBright * cloudMask * 0.55;
          g = g * (1 - cloudMask * 0.55) + sunTint.g * cBright * cloudMask * 0.55;
          b = b * (1 - cloudMask * 0.55) + Math.min(1, sunTint.b * 1.06) * cBright * cloudMask * 0.55;
        }

        // Warm Mie forward-scattering halo & HDR sun disc
        const cosSun = Math.max(0, dir.dot(sunDir));
        const mieHalo = Math.pow(cosSun, 10) * 0.65 + Math.pow(cosSun, 64) * 1.4;
        const sunDisc = Math.pow(cosSun, 420) * 6.5;
        const energy = mieHalo + sunDisc;
        r += sunTint.r * energy;
        g += sunTint.g * energy * 0.94;
        b += sunTint.b * energy * 0.82;
      } else {
        // Warm horizon-to-ground hemisphere bounce for realistic underbody reflections
        const gT = Math.min(1, Math.pow(Math.abs(dir.y), 0.7));
        r = horizon.r * 0.75 + (ground.r - horizon.r * 0.75) * gT;
        g = horizon.g * 0.75 + (ground.g - horizon.g * 0.75) * gT;
        b = horizon.b * 0.75 + (ground.b - horizon.b * 0.75) * gT;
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

export function createAsphaltTexture(baseHex: string, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Darker rubber racing grooves along U lanes
  const leftGroove = ctx.createLinearGradient(size * 0.16, 0, size * 0.44, 0);
  leftGroove.addColorStop(0, 'rgba(0,0,0,0)');
  leftGroove.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  leftGroove.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftGroove;
  ctx.fillRect(0, 0, size, size);

  const rightGroove = ctx.createLinearGradient(size * 0.56, 0, size * 0.84, 0);
  rightGroove.addColorStop(0, 'rgba(0,0,0,0)');
  rightGroove.addColorStop(0.5, 'rgba(0,0,0,0.28)');
  rightGroove.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rightGroove;
  ctx.fillRect(0, 0, size, size);

  // Fine mineral aggregate speckle
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 8000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = rand() > 0.85 ? 2 : 1;
    const v = rand() > 0.5 ? 255 : 0;
    const a = 0.03 + rand() * 0.07;
    ctx.fillStyle = `rgba(${v},${v},${v},${a.toFixed(3)})`;
    ctx.fillRect(x, y, r, r);
  }

  // Crisp white track edge lines
  ctx.fillStyle = 'rgba(244, 243, 238, 0.88)';
  ctx.fillRect(10, 0, 9, size);
  ctx.fillRect(size - 19, 0, 9, size);

  // Subtle dashed center line
  ctx.fillStyle = 'rgba(244, 243, 238, 0.52)';
  for (let y = 24; y < size; y += 128) {
    ctx.fillRect(size / 2 - 4, y, 8, 64);
  }

  const tex = configureColorTexture(canvas, anisotropy, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Linear Roughness Map for asphalt:
 * Dark smooth rubber racing lines (~0.38 roughness) catch elongated sun & sky reflections,
 * rough gritty aggregate edges (~0.92 roughness) stay dry and matte.
 */
export function createAsphaltRoughnessMap(anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base dry asphalt (high roughness)
  ctx.fillStyle = '#dcdcdc';
  ctx.fillRect(0, 0, size, size);

  // Smooth polished rubber racing grooves (darker = glossier!)
  for (const [start, end] of [
    [0.14, 0.44],
    [0.56, 0.86],
  ]) {
    const g = ctx.createLinearGradient(size * start, 0, size * end, 0);
    g.addColorStop(0, 'rgba(90,90,90,0)');
    g.addColorStop(0.5, 'rgba(65,65,65,0.72)');
    g.addColorStop(1, 'rgba(90,90,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // Painted edge lines slightly smoother
  ctx.fillStyle = '#9a9a9a';
  ctx.fillRect(10, 0, 9, size);
  ctx.fillRect(size - 19, 0, 9, size);

  // Micro aggregate speckle variation
  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const v = rand() > 0.5 ? 240 : 120;
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = configureLinearTexture(canvas, anisotropy, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Linear Ambient Occlusion Map along road ribbon width:
 * Subtly darkens crevices next to the curbs & guardrails while keeping center bright.
 */
export function createAsphaltAOMap(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, 256, 0);
  g.addColorStop(0, '#5a5a5a');
  g.addColorStop(0.08, '#c2c2c2');
  g.addColorStop(0.2, '#f5f5f5');
  g.addColorStop(0.5, '#ffffff');
  g.addColorStop(0.8, '#f5f5f5');
  g.addColorStop(0.92, '#c2c2c2');
  g.addColorStop(1, '#5a5a5a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const tex = configureLinearTexture(canvas, anisotropy, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createCurbTexture(curbA: string, curbB: string, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const stripes = 4;
  const sh = canvas.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? curbA : curbB;
    ctx.fillRect(0, i * sh, canvas.width, sh);
  }

  // Crevice AO shading on curb edges
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 0, 14, canvas.height);
  ctx.fillRect(canvas.width - 14, 0, 14, canvas.height);

  return configureColorTexture(canvas, anisotropy, 1, 1);
}

export function createCurbRoughnessMap(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, 128, 256);

  // Glossy painted stripes alternating with rougher tire-scuffed strips
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#6e6e6e' : '#b8b8b8';
    ctx.fillRect(14, i * 64, 100, 64);
  }
  // Rough outer concrete lip
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(114, 0, 14, 256);

  return configureLinearTexture(canvas, anisotropy, 1, 1);
}

export function createGroundTexture(palette: TrackPalette, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = palette.groundBase;
  ctx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 85; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 28 + rand() * 72;
    const grad = ctx.createRadialGradient(x, y, 4, x, y, rad);
    grad.addColorStop(0, palette.groundAccent);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.25 + rand() * 0.24;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < 5200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  return configureColorTexture(canvas, anisotropy, 32, 32);
}

export function createGroundRoughnessMap(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm2(x * 0.055, y * 0.055, 3);
      const val = Math.round(170 + n * 78); // 0.67 .. 0.97 matte variation
      const i = (y * size + x) * 4;
      img.data[i] = val;
      img.data[i + 1] = val;
      img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return configureLinearTexture(canvas, anisotropy, 24, 24);
}

/**
 * World-aligned Terrain Displacement & AO Map pair:
 * Keeps the entire circuit corridor & infield flat (height = 0) so cars, roads,
 * and planar pools sit 100% flush while natural rolling hills rise outside the barrier!
 */
export function createTerrainDisplacementAndAO(
  track: TrackDefinition,
  worldSize: number,
  anisotropy: number,
): { displacementMap: THREE.CanvasTexture; aoMap: THREE.CanvasTexture } {
  const res = 256;
  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = res;
  dispCanvas.height = res;
  const dispCtx = dispCanvas.getContext('2d')!;
  const dispImg = dispCtx.createImageData(res, res);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = res;
  aoCanvas.height = res;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(res, res);

  const samples = track.samples;
  const half = worldSize * 0.5;
  const flatRadius = track.barrierOffset + 12;
  const blendRadius = flatRadius + 46;

  for (let py = 0; py < res; py++) {
    // PlaneGeometry rotated -PI/2 maps UV v=1 to -Z, v=0 to +Z
    const wz = -half + (py / (res - 1)) * worldSize;
    for (let px = 0; px < res; px++) {
      const wx = -half + (px / (res - 1)) * worldSize;

      // Distance to nearest track centerline sample
      let minDistSq = Infinity;
      for (let i = 0; i < samples.length; i += 3) {
        const sm = samples[i];
        const dx = wx - sm.x;
        const dz = wz - sm.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDistSq) minDistSq = dSq;
      }
      const dist = Math.sqrt(minDistSq);

      // Keep coastal eastern sea side low for planar ocean reflection
      let seaSuppress = 1;
      if (track.palette.hasWater) {
        seaSuppress = 1 - THREE.MathUtils.smoothstep(wx, 185, 270);
      }

      const mask = THREE.MathUtils.smoothstep(dist, flatRadius, blendRadius) * seaSuppress;
      const ridge = fbm2(wx * 0.008 + 11, wz * 0.008 - 7, 4);
      const terrace = track.id === 'canyon' ? Math.round(ridge * 5) / 5 : ridge;
      const hNorm = Math.min(1, Math.max(0, terrace * mask));

      // Ambient occlusion darkens valleys & road-embankment bases
      const aoTrackCrevice =
        dist < track.barrierOffset + 10
          ? 0.62 + 0.38 * THREE.MathUtils.smoothstep(dist, track.roadWidth * 0.5, track.barrierOffset + 10)
          : 1.0;
      const aoValley = 0.68 + 0.32 * hNorm;
      const aoVal = Math.min(1, aoTrackCrevice * aoValley);

      const idx = (py * res + px) * 4;
      const hByte = Math.round(hNorm * 255);
      dispImg.data[idx] = hByte;
      dispImg.data[idx + 1] = hByte;
      dispImg.data[idx + 2] = hByte;
      dispImg.data[idx + 3] = 255;

      const aoByte = Math.round(aoVal * 255);
      aoImg.data[idx] = aoByte;
      aoImg.data[idx + 1] = aoByte;
      aoImg.data[idx + 2] = aoByte;
      aoImg.data[idx + 3] = 255;
    }
  }

  dispCtx.putImageData(dispImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  const displacementMap = configureLinearTexture(dispCanvas, anisotropy, 1, 1);
  displacementMap.wrapS = THREE.ClampToEdgeWrapping;
  displacementMap.wrapT = THREE.ClampToEdgeWrapping;

  const aoMap = configureLinearTexture(aoCanvas, anisotropy, 1, 1);
  aoMap.wrapS = THREE.ClampToEdgeWrapping;
  aoMap.wrapT = THREE.ClampToEdgeWrapping;

  return { displacementMap, aoMap };
}

/**
 * Fine metallic flake roughness map for automotive clearcoat car paint
 */
export function createCarPaintRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const flake = hash2(i % size, Math.floor(i / size));
    const v = Math.round(38 + flake * 34); // ~0.15 .. 0.28 base metallic sheen
    const p = i * 4;
    img.data[p] = v;
    img.data[p + 1] = v;
    img.data[p + 2] = v;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle automotive clearcoat orange-peel normal map for tactile double-specular reflections.
 * Linear color space (NoColorSpace) with low-amplitude micro-undulations mimicking sprayed lacquer.
 */
export function createClearcoatNormalMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  const samplePeel = (x: number, y: number): number => {
    const px = ((x % size) + size) % size;
    const py = ((y % size) + size) % size;
    // Tileable sine harmonics blended with subtle noise for clean wrap without seams
    const u = (px / size) * Math.PI * 2;
    const v = (py / size) * Math.PI * 2;
    const macro =
      Math.sin(u * 4 + Math.cos(v * 3) * 0.6) * 0.35 +
      Math.cos(v * 5 + Math.sin(u * 4) * 0.5) * 0.3;
    const micro =
      Math.sin(u * 11 + v * 7) * 0.16 +
      Math.cos(u * 9 - v * 13) * 0.12 +
      (hash2(px, py) - 0.5) * 0.08;
    return macro + micro;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = samplePeel(x - 1, y);
      const hR = samplePeel(x + 1, y);
      const hD = samplePeel(x, y - 1);
      const hU = samplePeel(x, y + 1);
      const nx = (hL - hR) * 0.55;
      const ny = (hD - hU) * 0.55;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Subtle linear clearcoat roughness map giving organic lacquer gloss micro-variation.
 */
export function createClearcoatRoughnessMap(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave = 0.5 + 0.5 * Math.sin(u * 2 + Math.cos(v * 2));
      const grain = hash2(x, y);
      // Values between ~10 (0.04 mirror lacquer) and ~38 (0.15 slight polish haze)
      const val = Math.round(10 + wave * 18 + grain * 10);
      const p = (y * size + x) * 4;
      img.data[p] = val;
      img.data[p + 1] = val;
      img.data[p + 2] = val;
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Animated water surface ripple normal map for planar reflection tint overlay
 */
export function createWaterRippleNormalMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = fbm2((x - 1) * 0.08, y * 0.08, 3);
      const hR = fbm2((x + 1) * 0.08, y * 0.08, 3);
      const hD = fbm2(x * 0.08, (y - 1) * 0.08, 3);
      const hU = fbm2(x * 0.08, (y + 1) * 0.08, 3);
      const nx = (hL - hR) * 2.2;
      const ny = (hD - hU) * 2.2;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round(((nx * invLen) * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round(((ny * invLen) * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round(((nz * invLen) * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.needsUpdate = true;
  return tex;
}

export function createStartFinishTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  const cols = 16;
  const rows = 4;
  const cw = canvas.width / cols;
  const ch = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f3ee' : '#181a1f';
      ctx.fillRect(c * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createGantryBannerTexture(trackName: string, anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#151820';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#c8282b';
  ctx.fillRect(0, 0, canvas.width, 14);
  ctx.fillRect(0, canvas.height - 14, canvas.width, 14);

  const sq = 24;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 3; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f3ee' : '#252932';
      ctx.fillRect(24 + c * sq, 24 + r * sq, sq, sq);
      ctx.fillRect(canvas.width - 24 - 3 * sq + c * sq, 24 + r * sq, sq, sq);
    }
  }

  ctx.fillStyle = '#f4f3ee';
  ctx.font = '700 66px "Barlow Condensed", "Arial Narrow", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX CIRCUIT', canvas.width / 2, 74);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(trackName.toUpperCase(), canvas.width / 2, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createBoostPadTexture(anisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#182430';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < 4; i++) {
    const y = 60 + i * 115;
    ctx.strokeStyle = i % 2 === 0 ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(42, y + 60);
    ctx.lineTo(128, y);
    ctx.lineTo(214, y + 60);
    ctx.stroke();
  }

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.14,
    size / 2,
    size / 2,
    size * 0.48,
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createSoftParticleTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createNameTagTexture(name: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 56;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(15, 18, 24, 0.84)';
  ctx.beginPath();
  ctx.roundRect(12, 8, 232, 40, 8);
  ctx.fill();

  ctx.fillStyle = accentHex;
  ctx.fillRect(12, 8, 8, 40);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 14), 132, 29);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural 2x2 twill carbon-fiber weave albedo & linear roughness map
 * for hard-surface aero splitters, diffusers, dive-planes, skirts, and wing endplates.
 */
export function createCarbonFiberTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 128;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  cCtx.fillStyle = '#15171c';
  cCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#707070';
  rCtx.fillRect(0, 0, size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const phase = ((x / cell) + (y / cell)) % 4;
      const bright = phase < 2;
      const grad = cCtx.createLinearGradient(x, y, x + cell, y + cell);
      grad.addColorStop(0, bright ? '#2a2e38' : '#111317');
      grad.addColorStop(0.5, bright ? '#383d4a' : '#1d2027');
      grad.addColorStop(1, bright ? '#20242c' : '#101216');
      cCtx.fillStyle = grad;
      cCtx.fillRect(x, y, cell, cell);

      rCtx.fillStyle = bright ? '#4a4a4a' : '#9c9c9c';
      rCtx.fillRect(x, y, cell, cell);
    }
  }

  const map = configureColorTexture(cCanvas, anisotropy, 6, 6);
  const roughnessMap = configureLinearTexture(rCanvas, anisotropy, 6, 6);
  return { map, roughnessMap };
}

/**
 * Procedural radial cross-drilled steel brake rotor texture
 */
export function createBrakeRotorTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#6b7280';
  ctx.fillRect(0, 0, size, size);

  // Brushed concentric scoring rings
  for (let r = 42; r < 126; r += 3) {
    ctx.strokeStyle = r % 6 === 0 ? '#9ca3af' : '#525864';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark anodized inner rotor hat
  ctx.fillStyle = '#23272f';
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.fill();

  // Cross-drilled ventilation holes arranged in curved vanes
  ctx.fillStyle = '#111317';
  for (let vane = 0; vane < 12; vane++) {
    const baseAng = (vane / 12) * Math.PI * 2;
    for (let j = 0; j < 3; j++) {
      const rr = 64 + j * 18;
      const a = baseAng + j * 0.12;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 4.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
