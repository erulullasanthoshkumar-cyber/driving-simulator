import type { TrackId, TrackSummary } from './types.ts';

export interface Vec2 {
  x: number;
  z: number;
}

export interface TrackSample {
  x: number;
  z: number;
  tx: number; // unit tangent x
  tz: number; // unit tangent z
  nx: number; // unit right normal x (tz, -tx)
  nz: number; // unit right normal z
  s: number; // cumulative arc length
  curvature: number; // signed curvature (rad/m)
}

export interface BoostPad {
  s: number; // arc length position
  offset: number; // lateral offset from centerline
  x: number;
  z: number;
  heading: number;
}

export interface TrackPalette {
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  groundBase: string;
  groundAccent: string;
  shoulderColor: string;
  asphaltBase: string;
  curbA: string;
  curbB: string;
  treePrimary: string;
  treeSecondary: string;
  rockColor: string;
  hasWater: boolean;
  waterColor: string;
  waterLevel: number;
  treeStyle: 'cypress' | 'pine' | 'scrub';
}

export interface TrackDefinition {
  id: TrackId;
  summary: TrackSummary;
  roadWidth: number; // full paved width (meters)
  shoulderWidth: number; // gravel/sand runoff outside road edge
  barrierOffset: number; // distance from centerline to guardrail
  samples: TrackSample[];
  totalLength: number;
  boostPads: BoostPad[];
  palette: TrackPalette;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface RawTrackSpec {
  summary: TrackSummary;
  controlPoints: Vec2[];
  roadWidth: number;
  shoulderWidth: number;
  barrierOffset: number;
  boostFractionOffsets: Array<{ frac: number; offset: number }>;
  palette: TrackPalette;
}

export const TRACK_LIST: TrackSummary[] = [
  {
    id: 'coastal',
    name: 'Coastal Grand Prix',
    region: 'Amalfi Bay',
    lengthLabel: '1.1 km',
    surface: 'Fast tarmac',
    accentHex: '#1f6fb2',
  },
  {
    id: 'alpine',
    name: 'Alpine Switchback',
    region: 'Dolomite Pass',
    lengthLabel: '1.2 km',
    surface: 'Technical circuit',
    accentHex: '#1f7a52',
  },
  {
    id: 'canyon',
    name: 'Canyon Speedway',
    region: 'Red Mesa',
    lengthLabel: '1.3 km',
    surface: 'High-speed sweepers',
    accentHex: '#c85a2b',
  },
];

const RAW_TRACKS: Record<TrackId, RawTrackSpec> = {
  coastal: {
    summary: TRACK_LIST[0],
    roadWidth: 16,
    shoulderWidth: 4.5,
    barrierOffset: 12.2,
    controlPoints: [
      { x: 0, z: -120 },
      { x: 88, z: -122 },
      { x: 145, z: -92 },
      { x: 158, z: -28 },
      { x: 122, z: 22 },
      { x: 64, z: 18 },
      { x: 26, z: 54 },
      { x: 52, z: 108 },
      { x: 4, z: 138 },
      { x: -78, z: 128 },
      { x: -136, z: 82 },
      { x: -148, z: 8 },
      { x: -116, z: -64 },
      { x: -64, z: -114 },
    ],
    boostFractionOffsets: [
      { frac: 0.1, offset: 0 },
      { frac: 0.36, offset: -2.2 },
      { frac: 0.64, offset: 2.0 },
      { frac: 0.88, offset: 0 },
    ],
    palette: {
      skyTop: '#4c92d8',
      skyHorizon: '#dceefa',
      fogColor: '#cfe4f2',
      fogDensity: 0.0017,
      sunColor: '#fff1d4',
      sunIntensity: 2.35,
      sunPos: [140, 155, -80],
      hemiSky: '#98c7ef',
      hemiGround: '#7a8a56',
      hemiIntensity: 0.9,
      groundBase: '#6f8f4f',
      groundAccent: '#5e7e41',
      shoulderColor: '#d9c69f',
      asphaltBase: '#3c4048',
      curbA: '#c8282b',
      curbB: '#f1efe9',
      treePrimary: '#2f5d38',
      treeSecondary: '#467346',
      rockColor: '#9b968a',
      hasWater: true,
      waterColor: '#1f7ba8',
      waterLevel: -3.2,
      treeStyle: 'cypress',
    },
  },
  alpine: {
    summary: TRACK_LIST[1],
    roadWidth: 15,
    shoulderWidth: 4.0,
    barrierOffset: 11.4,
    controlPoints: [
      { x: -10, z: -136 },
      { x: 96, z: -132 },
      { x: 162, z: -86 },
      { x: 152, z: -22 },
      { x: 92, z: -6 },
      { x: 66, z: 42 },
      { x: 122, z: 96 },
      { x: 74, z: 146 },
      { x: -18, z: 132 },
      { x: -58, z: 82 },
      { x: -108, z: 112 },
      { x: -158, z: 64 },
      { x: -148, z: -18 },
      { x: -112, z: -96 },
    ],
    boostFractionOffsets: [
      { frac: 0.08, offset: 0 },
      { frac: 0.44, offset: -1.8 },
      { frac: 0.72, offset: 1.8 },
      { frac: 0.91, offset: 0 },
    ],
    palette: {
      skyTop: '#3e77b8',
      skyHorizon: '#d6e5f2',
      fogColor: '#c9dae8',
      fogDensity: 0.0019,
      sunColor: '#fff5e4',
      sunIntensity: 2.25,
      sunPos: [-120, 145, -100],
      hemiSky: '#a8c9eb',
      hemiGround: '#596b4d',
      hemiIntensity: 0.95,
      groundBase: '#4f7644',
      groundAccent: '#3f6338',
      shoulderColor: '#9f9b8c',
      asphaltBase: '#373b42',
      curbA: '#1d6f4f',
      curbB: '#eef1ec',
      treePrimary: '#244b35',
      treeSecondary: '#315e43',
      rockColor: '#7d8287',
      hasWater: false,
      waterColor: '#2d688f',
      waterLevel: -6,
      treeStyle: 'pine',
    },
  },
  canyon: {
    summary: TRACK_LIST[2],
    roadWidth: 18,
    shoulderWidth: 5.5,
    barrierOffset: 13.8,
    controlPoints: [
      { x: 0, z: -148 },
      { x: 116, z: -142 },
      { x: 186, z: -76 },
      { x: 174, z: 24 },
      { x: 118, z: 92 },
      { x: 42, z: 62 },
      { x: -12, z: 108 },
      { x: -92, z: 138 },
      { x: -172, z: 86 },
      { x: -182, z: -18 },
      { x: -126, z: -86 },
      { x: -72, z: -56 },
      { x: -58, z: -124 },
    ],
    boostFractionOffsets: [
      { frac: 0.06, offset: 0 },
      { frac: 0.25, offset: -3.0 },
      { frac: 0.52, offset: 0 },
      { frac: 0.78, offset: 2.5 },
      { frac: 0.92, offset: -1.5 },
    ],
    palette: {
      skyTop: '#3d6ea8',
      skyHorizon: '#f2cba0',
      fogColor: '#e4c29c',
      fogDensity: 0.0016,
      sunColor: '#ffd9a8',
      sunIntensity: 2.5,
      sunPos: [160, 95, 110],
      hemiSky: '#f0cfa8',
      hemiGround: '#8b4e30',
      hemiIntensity: 0.85,
      groundBase: '#c78355',
      groundAccent: '#b06d42',
      shoulderColor: '#d9a476',
      asphaltBase: '#3f3d3e',
      curbA: '#e59a1a',
      curbB: '#f5f0e6',
      treePrimary: '#637541',
      treeSecondary: '#7a8850',
      rockColor: '#a65734',
      hasWater: false,
      waterColor: '#2d688f',
      waterLevel: -6,
      treeStyle: 'scrub',
    },
  },
};

// Closed Catmull-Rom spline evaluation
function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    z:
      0.5 *
      (2 * p1.z +
        (-p0.z + p2.z) * t +
        (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
        (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

function buildTrack(id: TrackId): TrackDefinition {
  const spec = RAW_TRACKS[id];
  const pts = spec.controlPoints;
  const n = pts.length;
  const subdivisions = 28;
  const raw: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < subdivisions; j++) {
      raw.push(catmullRom(p0, p1, p2, p3, j / subdivisions));
    }
  }

  // Compute arc lengths
  const rawLen = raw.length;
  const cumLen = new Float64Array(rawLen + 1);
  for (let i = 1; i <= rawLen; i++) {
    const a = raw[i - 1];
    const b = raw[i % rawLen];
    cumLen[i] = cumLen[i - 1] + Math.hypot(b.x - a.x, b.z - a.z);
  }
  const totalLength = cumLen[rawLen];

  // Resample uniformly every ~3.2m
  const sampleCount = Math.round(totalLength / 3.2);
  const resampled: Vec2[] = [];
  let cursor = 0;
  for (let i = 0; i < sampleCount; i++) {
    const targetS = (i / sampleCount) * totalLength;
    while (cursor < rawLen - 1 && cumLen[cursor + 1] < targetS) {
      cursor++;
    }
    const s0 = cumLen[cursor];
    const s1 = cumLen[cursor + 1];
    const alpha = s1 > s0 ? (targetS - s0) / (s1 - s0) : 0;
    const a = raw[cursor];
    const b = raw[(cursor + 1) % rawLen];
    resampled.push({
      x: a.x + (b.x - a.x) * alpha,
      z: a.z + (b.z - a.z) * alpha,
    });
  }

  const samples: TrackSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const prev = resampled[(i - 1 + sampleCount) % sampleCount];
    const curr = resampled[i];
    const next = resampled[(i + 1) % sampleCount];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    // Right-hand normal in XZ plane
    const nx = -tz;
    const nz = tx;

    // Signed curvature from angle change over 4 samples
    const prev4 = resampled[(i - 4 + sampleCount) % sampleCount];
    const next4 = resampled[(i + 4) % sampleCount];
    const ang1 = Math.atan2(curr.x - prev4.x, curr.z - prev4.z);
    const ang2 = Math.atan2(next4.x - curr.x, next4.z - curr.z);
    let dAng = ang2 - ang1;
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    const arcStep = (8 / sampleCount) * totalLength;
    const curvature = dAng / (arcStep || 1);

    const s = (i / sampleCount) * totalLength;
    samples.push({ x: curr.x, z: curr.z, tx, tz, nx, nz, s, curvature });

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.z < minZ) minZ = curr.z;
    if (curr.z > maxZ) maxZ = curr.z;
  }

  const boostPads: BoostPad[] = spec.boostFractionOffsets.map((bp) => {
    const s = ((bp.frac % 1) + 1) % 1 * totalLength;
    const sample = sampleTrackAtS(samples, totalLength, s);
    return {
      s,
      offset: bp.offset,
      x: sample.x + sample.nx * bp.offset,
      z: sample.z + sample.nz * bp.offset,
      heading: Math.atan2(sample.tx, sample.tz),
    };
  });

  return {
    id,
    summary: {
      ...spec.summary,
      lengthLabel: `${(totalLength / 1000).toFixed(2)} km`,
    },
    roadWidth: spec.roadWidth,
    shoulderWidth: spec.shoulderWidth,
    barrierOffset: spec.barrierOffset,
    samples,
    totalLength,
    boostPads,
    palette: spec.palette,
    bounds: {
      minX: minX - 24,
      maxX: maxX + 24,
      minZ: minZ - 24,
      maxZ: maxZ + 24,
    },
  };
}

function sampleTrackAtS(samples: TrackSample[], totalLength: number, s: number): TrackSample {
  const wrapped = ((s % totalLength) + totalLength) % totalLength;
  const f = (wrapped / totalLength) * samples.length;
  const i0 = Math.floor(f) % samples.length;
  const i1 = (i0 + 1) % samples.length;
  const t = f - Math.floor(f);
  const a = samples[i0];
  const b = samples[i1];
  const tx = a.tx + (b.tx - a.tx) * t;
  const tz = a.tz + (b.tz - a.tz) * t;
  const len = Math.hypot(tx, tz) || 1;
  const utx = tx / len;
  const utz = tz / len;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    tx: utx,
    tz: utz,
    nx: -utz,
    nz: utx,
    s: wrapped,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
  };
}

const TRACK_CACHE: Partial<Record<TrackId, TrackDefinition>> = {};

export function getTrack(id: TrackId): TrackDefinition {
  if (!TRACK_CACHE[id]) {
    TRACK_CACHE[id] = buildTrack(id);
  }
  return TRACK_CACHE[id]!;
}

export function sampleTrack(track: TrackDefinition, s: number): TrackSample {
  return sampleTrackAtS(track.samples, track.totalLength, s);
}

export interface ClosestPointResult {
  sample: TrackSample;
  index: number;
  s: number;
  lateralOffset: number;
  distSq: number;
}

export function findClosestTrackPoint(
  track: TrackDefinition,
  x: number,
  z: number,
  hintS?: number,
): ClosestPointResult {
  const samples = track.samples;
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintS !== undefined) {
    const centerIdx = Math.floor((((hintS % track.totalLength) + track.totalLength) % track.totalLength) / track.totalLength * n) % n;
    const window = 28;
    for (let d = -window; d <= window; d++) {
      const idx = (centerIdx + d + n) % n;
      const sm = samples[idx];
      const dx = x - sm.x;
      const dz = z - sm.z;
      const dsq = dx * dx + dz * dz;
      if (dsq < bestDistSq) {
        bestDistSq = dsq;
        bestIdx = idx;
      }
    }
  }

  // Fallback to full scan if far away or no hint
  if (bestDistSq > 900) {
    for (let i = 0; i < n; i++) {
      const sm = samples[i];
      const dx = x - sm.x;
      const dz = z - sm.z;
      const dsq = dx * dx + dz * dz;
      if (dsq < bestDistSq) {
        bestDistSq = dsq;
        bestIdx = i;
      }
    }
  }

  const sm = samples[bestIdx];
  const dx = x - sm.x;
  const dz = z - sm.z;
  const lateralOffset = dx * sm.nx + dz * sm.nz;
  const along = dx * sm.tx + dz * sm.tz;
  const s = ((sm.s + along) % track.totalLength + track.totalLength) % track.totalLength;

  return { sample: sm, index: bestIdx, s, lateralOffset, distSq: bestDistSq };
}

export function getGridSlotTransform(
  track: TrackDefinition,
  slotIndex: number,
): { x: number; z: number; heading: number; s: number; lateralOffset: number } {
  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2;
  const s = ((track.totalLength - 12 - row * 9.5) % track.totalLength + track.totalLength) % track.totalLength;
  const lateralOffset = col === 0 ? -3.4 : 3.4;
  const sm = sampleTrack(track, s);
  return {
    x: sm.x + sm.nx * lateralOffset,
    z: sm.z + sm.nz * lateralOffset,
    heading: Math.atan2(sm.tx, sm.tz),
    s,
    lateralOffset,
  };
}
