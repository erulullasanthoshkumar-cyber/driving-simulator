import type { BiomeId, SurfaceType } from './types.ts';

/**
 * Massive 6 km × 6 km open-world state inspired by the geographical diversity
 * and exploration freedom of classic San Andreas:
 *  - San Fierro (West peninsula): steep hills, colorful mid-rises, bay harbor, red suspension bridge
 *  - Bayside & NW Mountains: tall forested alpine peaks, hairpin switchbacks, dam, tunnel, alpine lake
 *  - Bone County Desert (North-Center): red rock mesas, dry lakebed salt flat, airfield, military base, satellite dish
 *  - Las Venturas (Northeast): wide neon Casino Strip, ring thruway, desert airport, roundabouts
 *  - Red & Flint County Countryside (South-Center): rolling farms, rivers, lakes, pine forests, rural towns
 *  - Los Santos (Southeast): Downtown skyscrapers, Luxury Hills, Residential, Industrial Port, Airport, Sandy Beach
 *
 * Coordinate convention (Three.js world space):
 *   +X = East,  -X = West   (range -3000..+3000)
 *   -Z = North, +Z = South  (range -3000..+3000)
 */

export const CITY_HALF_SIZE = 3000;
export const WORLD_SIZE = CITY_HALF_SIZE * 2;
export const MAP_ROAD_WIDTH = 22;
export const MAP_ROAD_HALF = 11;
export const MAP_DRIVE_HALF = 9.4;
export const LANE_OFFSET_INNER = 2.8;
export const LANE_OFFSET_OUTER = 7.1;

export type RoadTier =
  | 'highway'
  | 'city'
  | 'strip'
  | 'bridge'
  | 'suspension_bridge'
  | 'rural'
  | 'mountain'
  | 'dirt'
  | 'tunnel'
  | 'runway';

export type LandmarkCategory =
  | 'city'
  | 'airport'
  | 'bridge'
  | 'landmark'
  | 'service'
  | 'nature';

export interface MapNode {
  id: string;
  x: number;
  z: number;
  label: string;
  kind: 'intersection' | 'hub';
  region: string;
}

export interface MapEdge {
  id: string;
  from: string;
  to: string;
  name: string;
  tier: RoadTier;
  halfWidth: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  length: number;
  dx: number;
  dz: number;
  nx: number;
  nz: number;
  deckY?: number; // fixed/arched deck elevation for bridges & dam
  archHeight?: number;
}

export interface DistrictLabel {
  name: string;
  x: number;
  z: number;
  size: 'major' | 'minor';
}

export interface LandmarkInfo {
  id: string;
  label: string;
  region: string;
  category: LandmarkCategory;
  x: number;
  z: number;
  nodeId: string;
}

export interface CityMapData {
  nodes: MapNode[];
  nodeById: Map<string, MapNode>;
  edges: MapEdge[];
  adjacency: Map<string, Array<{ edge: MapEdge; neighborId: string; dir: 1 | -1 }>>;
  districts: DistrictLabel[];
  landmarks: LandmarkInfo[];
}

// ---------- Deterministic smooth math noise ----------

function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uz);
}

export function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

function boxInfluence(x: number, z: number, x0: number, z0: number, x1: number, z1: number, feather: number): number {
  const dx = Math.max(x0 - x, 0, x - x1);
  const dz = Math.max(z0 - z, 0, z - z1);
  const d = Math.hypot(dx, dz);
  return 1 - smoothstep(0, feather, d);
}

function ellipseInfluence(x: number, z: number, cx: number, cz: number, rx: number, rz: number, feather = 0.25): number {
  const nx = (x - cx) / rx;
  const nz = (z - cz) / rz;
  const d = Math.hypot(nx, nz);
  return 1 - smoothstep(1 - feather, 1 + feather, d);
}

/**
 * Signed land factor in [0, 1] defining the iconic San Andreas–style state silhouette:
 *   0.0 = deep ocean / bay / river
 *   0.35 = shoreline / beach edge
 *   >= 0.5 = solid land
 */
export function getLandFactor(x: number, z: number): number {
  const wobble = (fbm(x * 0.0014 + 3.1, z * 0.0014 - 1.7, 3) - 0.5) * 0.26;

  // 1. San Fierro Peninsula (West: hilly coastal city)
  const sf = boxInfluence(x, z, -2450, -160, -1240, 2150, 290);
  // Carve subtle SF harbor bay notch on eastern side
  const sfHarbor = ellipseInfluence(x, z, -1240, 1480, 210, 260, 0.45) * 0.45;

  // 2. Bayside & NW Mountains (Northwest peninsula)
  const nw = boxInfluence(x, z, -2500, -2380, -680, -1080, 280);
  const nwBridgeTip = boxInfluence(x, z, -2260, -1120, -1840, -1000, 150);

  // 3. Bone County Desert (North-Center)
  const desert = boxInfluence(x, z, -760, -2450, 1020, -350, 280);

  // 4. Las Venturas (Northeast desert metropolis)
  const lv = boxInfluence(x, z, 940, -2420, 2540, -240, 270);

  // 5. Central & South Countryside (Red County / Flint County)
  const country = boxInfluence(x, z, -440, -380, 680, 2180, 310);

  // 6. Los Santos (Southeast coastal metropolis)
  const ls = boxInfluence(x, z, 1040, 360, 2540, 2260, 290);

  // 7. Land bridge connecting desert & countryside cleanly near (-300, -250)
  const neckDesert = boxInfluence(x, z, -480, -520, 660, 200, 220);

  let land = Math.max(sf - sfHarbor, nw, nwBridgeTip, desert, lv, country, ls, neckDesert);
  land += wobble * Math.min(1, land * 2.2);

  // Carve iconic inland lakes / reservoirs
  // Sherman Reservoir (NW Mountain Alpine Lake)
  const shermanLake = ellipseInfluence(x, z, -910, -1260, 210, 175, 0.3);
  // Fisher's Lagoon (Countryside lake)
  const ruralLake = ellipseInfluence(x, z, 230, 1480, 220, 165, 0.35);
  // Carve clean water channel under Garver & Kincaid bridges (San Fierro Bay)
  const sfBayChannel = boxInfluence(x, z, -1180, -960, -520, 2250, 150);
  const sfNorthBay = boxInfluence(x, z, -2600, -960, -480, -260, 140);
  // Carve Northern River Channel between Las Venturas & Los Santos/Countryside
  const riverZ = 55 + Math.sin(x * 0.0028) * 65;
  const lvLsRiver = boxInfluence(x, z, 680, riverZ - 115, 2950, riverZ + 115, 95);
  // Carve Eastern Countryside River between Red County & Los Santos
  const riverX = 870 + Math.sin(z * 0.0024) * 55;
  const countryLsRiver = boxInfluence(x, z, riverX - 105, -200, riverX + 105, 2600, 95);

  const waterCut = Math.max(
    shermanLake * 0.92,
    ruralLake * 0.9,
    sfBayChannel * 0.95,
    sfNorthBay * 0.95,
    lvLsRiver * 0.92,
    countryLsRiver * 0.9,
  );

  // Keep coastal mainland edges natural & never hit world edge box
  const edgeFade = boxInfluence(x, z, -2780, -2720, 2780, 2720, 260);
  land = Math.max(0, (land - waterCut) * edgeFade);
  return Math.max(0, Math.min(1, land));
}

export function getRegionDisplayName(biome: BiomeId, x: number, z: number): string {
  switch (biome) {
    case 'ocean':
      return x < -400 && z < 400 ? 'San Fierro Bay' : 'Pacific Coast';
    case 'beach':
      if (x > 900 && z > 200) return 'Santa Marina Beach';
      if (x < -1000 && z > -200) return 'Ocean Flats Beach';
      return 'Coastal Shoreline';
    case 'los_santos':
      if (z < 850) return 'Los Santos · Luxury Hills';
      if (z > 1520 && x > 1800) return 'Los Santos · East Docks';
      return 'Los Santos · Downtown';
    case 'san_fierro':
      if (x > -1450) return 'San Fierro · Harbor';
      if (z < 500) return 'San Fierro · Financial';
      return 'San Fierro · Hillside';
    case 'las_venturas':
      if (Math.abs(x - 1750) < 280) return 'Las Venturas · The Strip';
      return 'Las Venturas';
    case 'airport':
      if (z > 1200) return 'LS International Airport';
      if (x > 900) return 'Las Venturas Airport';
      return 'Verdant Meadows Airfield';
    case 'industrial':
      return x > 1000 ? 'LS Industrial Docks' : 'Eastern Basin Docks';
    case 'lakebed':
      return 'Bone County · Dry Lakebed';
    case 'desert':
      if (x > -20 && x < 440 && z > -1320 && z < -880) return 'Restricted Zone · Area 69';
      return 'Bone County Desert';
    case 'mountain':
      return 'Bayside Mountains';
    case 'forest':
      return z > 1500 ? 'Back o’ Beyond Woods' : 'Tierra Robada Forest';
    case 'countryside':
    default:
      if (x < 0 && z < 1200) return 'Blueberry · Red County';
      if (x > 400 && z < 900) return 'Palomino · Red County';
      if (z > 1650) return 'Angel Pine · Flint County';
      return 'Red County Countryside';
  }
}

export function sampleBiome(x: number, z: number): BiomeId {
  const land = getLandFactor(x, z);
  if (land < 0.31) return 'ocean';
  if (land < 0.42) return 'beach';

  // Airports (flat concrete plateaus)
  if (Math.abs(x - 1420) < 380 && Math.abs(z - 2080) < 160) return 'airport'; // LS Intl
  if (Math.abs(x - 1340) < 240 && Math.abs(z + 820) < 300) return 'airport'; // LV Airport
  if (Math.abs(x + 180) < 320 && Math.abs(z + 2120) < 140) return 'airport'; // Verdant Meadows

  // Dry lakebed salt flat in Bone County
  if (Math.hypot(x - 170, z + 1820) < 330) return 'lakebed';

  // Industrial ports
  if (x > 1860 && x < 2520 && z > 1560 && z < 2140) return 'industrial';
  if (x > -1480 && x < -1180 && z > 780 && z < 1620) return 'industrial';

  // Major Cities
  if (x > 1060 && z > 320) return 'los_santos';
  if (x < -1160 && z > -240) return 'san_fierro';
  if (x > 960 && z < -200) return 'las_venturas';

  // NW Mountains & Forest
  if (x < -640 && z < -980) {
    const h = sampleTerrainHeightRaw(x, z);
    return h > 34 ? 'mountain' : 'forest';
  }

  // Bone County Desert
  if (z < -360 && x > -760 && x <= 1040) return 'desert';

  // Pine forests in south & foothills
  const forestNoise = fbm(x * 0.0022 + 9.2, z * 0.0022 + 4.1, 3);
  if ((z > 1550 && x < 680) || forestNoise > 0.64) return 'forest';

  return 'countryside';
}

function sampleTerrainHeightRaw(x: number, z: number): number {
  const land = getLandFactor(x, z);
  if (land < 0.25) {
    return -10 - (0.25 - land) * 18;
  }

  const shore = smoothstep(0.25, 0.56, land);
  const roll = fbm(x * 0.0016 + 1.3, z * 0.0016 - 2.4, 4);
  const detail = fbm(x * 0.0065 - 4.1, z * 0.0065 + 7.2, 3);

  // Base terrain elevation above sea level (0 m)
  let h = 2.0 + (roll - 0.35) * 20 + (detail - 0.5) * 5;

  // Los Santos: flat downtown/beach/airport/docks, elevated Luxury Hills in north
  const lsFlat = boxInfluence(x, z, 1080, 780, 2550, 2320, 210);
  const lsHills = ellipseInfluence(x, z, 1520, 560, 480, 240, 0.45);
  h = lerp(h, 2.8 + detail * 0.6, lsFlat);
  h += lsHills * (26 + roll * 16);

  // Las Venturas: flat desert city plateau with gentle dunes at edges
  const lvFlat = boxInfluence(x, z, 960, -2380, 2520, -260, 220);
  h = lerp(h, 4.2 + detail * 0.8, lvFlat);

  // San Fierro: iconic coastal hills rising toward the west side
  const sfMask = boxInfluence(x, z, -2450, -200, -1200, 2180, 200);
  if (sfMask > 0.001) {
    const westRise = smoothstep(-1420, -2220, x);
    const sfHills = 3.2 + westRise * 24 + Math.sin(z * 0.0052) * Math.cos(x * 0.0041) * 11 * westRise;
    h = lerp(h, Math.max(2.6, sfHills), sfMask * 0.88);
  }

  // NW Bayside Mountains: towering alpine peaks!
  const mtPeak1 = ellipseInfluence(x, z, -1720, -1860, 620, 520, 0.55);
  const mtPeak2 = ellipseInfluence(x, z, -1120, -1680, 480, 420, 0.55);
  const mtPeak3 = ellipseInfluence(x, z, -2180, -1580, 390, 360, 0.55);
  const peakNoise = Math.pow(fbm(x * 0.0032 + 5.7, z * 0.0032 - 3.3, 4), 1.35);
  h += mtPeak1 * (92 + peakNoise * 62) + mtPeak2 * (68 + peakNoise * 42) + mtPeak3 * (52 + peakNoise * 35);

  // Bone County Desert: red rock mesas, dunes & flat salt dry lakebed
  const mesa1 = ellipseInfluence(x, z, -80, -1420, 240, 170, 0.3);
  const mesa2 = ellipseInfluence(x, z, 610, -1460, 270, 200, 0.32);
  const mesa3 = ellipseInfluence(x, z, 560, -780, 220, 170, 0.35);
  const mesaStep = (val: number) => Math.min(1, smoothstep(0.25, 0.55, val)) * 38;
  h += mesaStep(mesa1) + mesaStep(mesa2) + mesaStep(mesa3);

  // Gentle dunes across Bone County
  const boneMask = boxInfluence(x, z, -650, -2450, 920, -450, 180);
  if (boneMask > 0) {
    const dune = Math.sin(x * 0.009 + z * 0.004) * 3.8 + detail * 4.5;
    h += boneMask * dune;
  }

  // Flat Dry Lakebed speed flat
  const lakebedMask = ellipseInfluence(x, z, 170, -1820, 370, 320, 0.35);
  h = lerp(h, 2.4, lakebedMask);

  // Flat Airport Runways
  const lsAir = boxInfluence(x, z, 1020, 1920, 1820, 2220, 90);
  const lvAir = boxInfluence(x, z, 1140, -1100, 1540, -520, 90);
  const vmAir = boxInfluence(x, z, -520, -2250, 180, -1980, 90);
  const airFlat = Math.max(lsAir, lvAir, vmAir);
  h = lerp(h, 3.0, airFlat);

  // Gentle rolling Countryside hills
  const countryMask = boxInfluence(x, z, -440, -200, 740, 2150, 200);
  if (countryMask > 0) {
    const cHill = Math.max(0, fbm(x * 0.002 + 2.5, z * 0.002 - 6.1, 3) - 0.42) * 28;
    h += countryMask * cHill;
  }

  // Blend smoothly into ocean floor
  return lerp(-9.5, Math.max(0.8, h), shore);
}

/** Exact terrain surface elevation (excluding bridge decks) at world coordinates (x, z). */
export function sampleTerrainHeight(x: number, z: number): number {
  return sampleTerrainHeightRaw(x, z);
}

// ---------- Interconnected Open-World Road Network ----------

function makeNodeId(id: string): string {
  return id;
}

export const CITY_MAP: CityMapData = (() => {
  const nodes: MapNode[] = [];
  const nodeById = new Map<string, MapNode>();
  const edges: MapEdge[] = [];
  const adjacency = new Map<string, Array<{ edge: MapEdge; neighborId: string; dir: 1 | -1 }>>();
  const landmarks: LandmarkInfo[] = [];

  const addNode = (
    id: string,
    x: number,
    z: number,
    label: string,
    region: string,
    kind: 'intersection' | 'hub' = 'intersection',
  ) => {
    const n: MapNode = { id: makeNodeId(id), x, z, label, region, kind };
    nodes.push(n);
    nodeById.set(id, n);
    adjacency.set(id, []);
    return n;
  };

  let edgeIdx = 0;
  const addEdge = (
    fromId: string,
    toId: string,
    name: string,
    tier: RoadTier,
    halfWidth = 11,
    deckY?: number,
    archHeight?: number,
  ) => {
    const a = nodeById.get(fromId);
    const b = nodeById.get(toId);
    if (!a || !b) return;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const length = Math.hypot(vx, vz);
    if (length < 1) return;
    const dx = vx / length;
    const dz = vz / length;
    const edge: MapEdge = {
      id: `e_${edgeIdx++}`,
      from: fromId,
      to: toId,
      name,
      tier,
      halfWidth,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      length,
      dx,
      dz,
      nx: -dz,
      nz: dx,
      deckY,
      archHeight,
    };
    edges.push(edge);
    adjacency.get(fromId)!.push({ edge, neighborId: toId, dir: 1 });
    adjacency.get(toId)!.push({ edge, neighborId: fromId, dir: -1 });
  };

  const addLandmark = (
    id: string,
    label: string,
    region: string,
    category: LandmarkCategory,
    x: number,
    z: number,
    nodeId: string,
  ) => {
    landmarks.push({ id, label, region, category, x, z, nodeId });
  };

  // === 1. LOS SANTOS (SE Metropolitan City) ===
  addNode('ls_downtown', 1750, 1150, 'LS Central Plaza', 'Los Santos', 'hub');
  addNode('ls_dt_n', 1750, 820, 'Pershing Ave', 'Los Santos');
  addNode('ls_dt_s', 1750, 1520, 'Commerce Blvd', 'Los Santos');
  addNode('ls_dt_w', 1420, 1150, 'Westside Exchange', 'Los Santos');
  addNode('ls_dt_e', 2160, 1150, 'Eastside Mall', 'Los Santos', 'hub');
  addNode('ls_hills_w', 1200, 500, 'Luxury Hills West', 'Los Santos', 'hub');
  addNode('ls_hills_c', 1750, 420, 'Mulholland Ridge', 'Los Santos', 'hub');
  addNode('ls_hills_e', 2280, 480, 'Hills East Exit', 'Los Santos');
  addNode('ls_res_n', 2280, 840, 'Oakwood Heights', 'Los Santos');
  addNode('ls_res_s', 2280, 1520, 'East Residential', 'Los Santos');
  addNode('ls_docks_n', 2380, 1780, 'Port Terminal', 'Los Santos', 'hub');
  addNode('ls_docks_s', 2140, 2080, 'Container Docks', 'Los Santos', 'hub');
  addNode('ls_air_w', 1100, 2080, 'LS Airport West', 'Los Santos', 'hub');
  addNode('ls_air_e', 1780, 2080, 'LS Intl Terminal', 'Los Santos', 'hub');
  addNode('ls_beach_n', 1200, 1150, 'Santa Marina Beach', 'Los Santos', 'hub');
  addNode('ls_beach_s', 1200, 1620, 'Boardwalk Pier', 'Los Santos', 'hub');
  addNode('ls_west_n', 1200, 820, 'Market St Junction', 'Los Santos');

  // LS Grid & Districts
  addEdge('ls_downtown', 'ls_dt_n', 'Grand Blvd', 'city', 12);
  addEdge('ls_downtown', 'ls_dt_s', 'Grand Blvd', 'city', 12);
  addEdge('ls_dt_n', 'ls_hills_c', 'Mulholland Way', 'city', 10);
  addEdge('ls_hills_w', 'ls_hills_c', 'Luxury Hills Dr', 'city', 9.5);
  addEdge('ls_hills_c', 'ls_hills_e', 'Luxury Hills Dr', 'city', 9.5);
  addEdge('ls_hills_w', 'ls_west_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_west_n', 'ls_dt_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_dt_n', 'ls_res_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_hills_e', 'ls_res_n', 'East Ring Hwy', 'highway', 12);
  addEdge('ls_res_n', 'ls_dt_e', 'East Ring Hwy', 'highway', 12);
  addEdge('ls_dt_e', 'ls_res_s', 'East Ring Hwy', 'highway', 12);
  addEdge('ls_res_s', 'ls_docks_n', 'Industrial Ave', 'city', 11);
  addEdge('ls_docks_n', 'ls_docks_s', 'Harbor Cargo Rd', 'city', 11);
  addEdge('ls_docks_s', 'ls_air_e', 'Airport Access Pkwy', 'highway', 12);
  addEdge('ls_beach_n', 'ls_dt_w', 'Central Ave', 'city', 11);
  addEdge('ls_dt_w', 'ls_downtown', 'Central Ave', 'city', 12);
  addEdge('ls_downtown', 'ls_dt_e', 'Central Ave', 'city', 11);
  addEdge('ls_west_n', 'ls_beach_n', 'Pacific Coast Hwy', 'highway', 12);
  addEdge('ls_beach_n', 'ls_beach_s', 'Santa Marina Hwy', 'highway', 12);
  addEdge('ls_beach_s', 'ls_air_w', 'Coastal Blvd', 'highway', 12);
  addEdge('ls_beach_s', 'ls_dt_s', 'South Market St', 'city', 11);
  addEdge('ls_dt_s', 'ls_res_s', 'South Market St', 'city', 11);
  addEdge('ls_dt_s', 'ls_air_e', 'Airport Freeway', 'highway', 12);
  addEdge('ls_air_w', 'ls_air_e', 'LS Intl Runway 27', 'runway', 20);

  // === 2. LAS VENTURAS (NE Desert Entertainment City) ===
  addNode('lv_strip_s', 1750, -340, 'The Strip South', 'Las Venturas', 'hub');
  addNode('lv_strip_m', 1750, -1180, 'Royal Casino Plaza', 'Las Venturas', 'hub');
  addNode('lv_strip_n', 1750, -2120, 'The Strip North', 'Las Venturas', 'hub');
  addNode('lv_sw', 1150, -340, 'Venturas SW Exit', 'Las Venturas');
  addNode('lv_se', 2320, -340, 'Venturas SE Exit', 'Las Venturas');
  addNode('lv_nw', 1150, -2120, 'Venturas NW Gate', 'Las Venturas');
  addNode('lv_ne', 2320, -2120, 'Venturas NE Gate', 'Las Venturas');
  addNode('lv_e_m', 2320, -1180, 'Julius Thruway East', 'Las Venturas', 'hub');
  addNode('lv_w_m', 1150, -1180, 'Blackfield Interchange', 'Las Venturas', 'hub');
  addNode('lv_air_n', 1360, -1040, 'LV Airport North', 'Las Venturas', 'hub');
  addNode('lv_air_s', 1360, -540, 'LV Airport South', 'Las Venturas', 'hub');
  addNode('lv_rb_n', 1750, -1660, 'Starlight Roundabout', 'Las Venturas');
  addNode('lv_rb_s', 1750, -760, 'Mirage Crossing', 'Las Venturas');
  addNode('lv_e_n', 2320, -1660, 'Old Venturas St', 'Las Venturas');
  addNode('lv_e_s', 2320, -760, 'Emerald Blvd', 'Las Venturas');

  // LV Boulevards & Ring Thruway
  addEdge('lv_strip_s', 'lv_rb_s', 'Las Venturas Strip', 'strip', 15);
  addEdge('lv_rb_s', 'lv_strip_m', 'Las Venturas Strip', 'strip', 15);
  addEdge('lv_strip_m', 'lv_rb_n', 'Las Venturas Strip', 'strip', 15);
  addEdge('lv_rb_n', 'lv_strip_n', 'Las Venturas Strip', 'strip', 15);
  addEdge('lv_sw', 'lv_strip_s', 'Julius Thruway S', 'highway', 13);
  addEdge('lv_strip_s', 'lv_se', 'Julius Thruway S', 'highway', 13);
  addEdge('lv_se', 'lv_e_s', 'Julius Thruway E', 'highway', 13);
  addEdge('lv_e_s', 'lv_e_m', 'Julius Thruway E', 'highway', 13);
  addEdge('lv_e_m', 'lv_e_n', 'Julius Thruway E', 'highway', 13);
  addEdge('lv_e_n', 'lv_ne', 'Julius Thruway E', 'highway', 13);
  addEdge('lv_ne', 'lv_strip_n', 'Julius Thruway N', 'highway', 13);
  addEdge('lv_strip_n', 'lv_nw', 'Julius Thruway N', 'highway', 13);
  addEdge('lv_nw', 'lv_w_m', 'Julius Thruway W', 'highway', 13);
  addEdge('lv_w_m', 'lv_sw', 'Julius Thruway W', 'highway', 13);
  addEdge('lv_w_m', 'lv_strip_m', 'Casino Crossway', 'city', 12);
  addEdge('lv_strip_m', 'lv_e_m', 'Casino Crossway', 'city', 12);
  addEdge('lv_rb_n', 'lv_e_n', 'Gold Rush Ave', 'city', 11);
  addEdge('lv_rb_s', 'lv_e_s', 'Desert Oasis Blvd', 'city', 11);
  addEdge('lv_rb_s', 'lv_air_s', 'LV Airport Rd', 'city', 10);
  addEdge('lv_w_m', 'lv_air_n', 'LV Terminal Dr', 'city', 10);
  addEdge('lv_air_n', 'lv_air_s', 'LV Runway 36', 'runway', 18);

  // Bridges connecting Las Venturas ↔ Los Santos across Northern River
  addEdge('lv_sw', 'ls_hills_w', 'West River Bridge', 'bridge', 11.5, 16, 8);
  addEdge('lv_strip_s', 'ls_hills_c', 'Venturas Span Bridge', 'bridge', 12.5, 19, 11);
  addEdge('lv_se', 'ls_hills_e', 'East Parkway Bridge', 'bridge', 11.5, 16, 8);

  // === 3. SAN FIERRO (West Hilly Coastal City) ===
  addNode('sf_gant_s', -2050, -140, 'Gant Bridge South', 'San Fierro', 'hub');
  addNode('sf_palisades', -2220, 320, 'Palisades Bluff', 'San Fierro');
  addNode('sf_downtown', -1680, 320, 'SF Downtown', 'San Fierro', 'hub');
  addNode('sf_harbor_n', -1260, 320, 'Easter Basin Pier', 'San Fierro', 'hub');
  addNode('sf_hills', -2160, 1020, 'Juniper Hills', 'San Fierro', 'hub');
  addNode('sf_mid', -1680, 1020, 'SF Civic Center', 'San Fierro', 'hub');
  addNode('sf_docks_s', -1260, 1020, 'SF Container Port', 'San Fierro', 'hub');
  addNode('sf_ocean_s', -2140, 1840, 'Ocean Flats', 'San Fierro', 'hub');
  addNode('sf_south', -1660, 1840, 'South Bay Gate', 'San Fierro');
  addNode('sf_kincaid_w', -1260, 1840, 'SF Coastal Causeway', 'San Fierro');

  addEdge('sf_gant_s', 'sf_palisades', 'Esplanade West', 'city', 10);
  addEdge('sf_gant_s', 'sf_downtown', 'Battery Point Hwy', 'highway', 11.5);
  addEdge('sf_palisades', 'sf_downtown', 'Calton Hill St', 'city', 9.5);
  addEdge('sf_downtown', 'sf_harbor_n', 'Financial Blvd', 'city', 11);
  addEdge('sf_palisades', 'sf_hills', 'Ocean Coastal Hwy', 'highway', 11);
  addEdge('sf_downtown', 'sf_mid', 'Queens Steep Ave', 'city', 10);
  addEdge('sf_harbor_n', 'sf_docks_s', 'Harbor Front Rd', 'city', 11);
  addEdge('sf_hills', 'sf_mid', 'Garcia Hill Rd', 'city', 9.5);
  addEdge('sf_mid', 'sf_docks_s', 'Doherty Way', 'city', 10);
  addEdge('sf_hills', 'sf_ocean_s', 'Ocean Flats Hwy', 'highway', 11);
  addEdge('sf_mid', 'sf_south', 'SF South Freeway', 'highway', 11.5);
  addEdge('sf_docks_s', 'sf_kincaid_w', 'Missionary Pkwy', 'city', 10.5);
  addEdge('sf_ocean_s', 'sf_south', 'Ocean Flats Blvd', 'city', 10);
  addEdge('sf_south', 'sf_kincaid_w', 'Bay Causeway Blvd', 'highway', 11);

  // === 4. BAYSIDE & NW MOUNTAINS ===
  addNode('bs_gant_n', -2050, -1080, 'Bayside Marina', 'Bayside Mountains', 'hub');
  addNode('bs_tunnel_w', -2220, -1580, 'West Ridge Overlook', 'Bayside Mountains');
  addNode('bs_summit', -1680, -1980, 'Mt. Bayside Summit', 'Bayside Mountains', 'hub');
  addNode('bs_tunnel_e', -1420, -1380, 'Alpine Tunnel East', 'Bayside Mountains');
  addNode('bs_dam_w', -1160, -1260, 'Sherman Dam West', 'Bayside Mountains', 'hub');
  addNode('bs_dam_e', -660, -1260, 'Sherman Dam East', 'Bayside Mountains');
  addNode('bs_north_pass', -980, -2140, 'North Alpine Pass', 'Bayside Mountains');

  // Iconic Red Suspension Bridge (San Fierro ↔ Bayside)
  addEdge('sf_gant_s', 'bs_gant_n', 'Gant Suspension Bridge', 'suspension_bridge', 12, 34, 16);
  // Mountain Tunnel & Hairpin Switchbacks
  addEdge('bs_gant_n', 'bs_tunnel_w', 'Bayside Coastal Rd', 'mountain', 9);
  addEdge('bs_tunnel_w', 'bs_summit', 'Mt. Bayside Switchback', 'mountain', 8.5);
  addEdge('bs_summit', 'bs_north_pass', 'Timberline Ridge Rd', 'mountain', 8.5);
  addEdge('bs_gant_n', 'bs_tunnel_e', 'Bayside Mountain Tunnel', 'tunnel', 10);
  addEdge('bs_tunnel_e', 'bs_dam_w', 'Forest Canyon Rd', 'mountain', 9);
  addEdge('bs_dam_w', 'bs_dam_e', 'Sherman Dam Road', 'bridge', 10, 18, 2);
  addEdge('bs_dam_e', 'bs_north_pass', 'Pine Valley Hwy', 'mountain', 9);

  // === 5. BONE COUNTY DESERT ===
  addNode('bc_air_w', -480, -2120, 'Verdant Meadows W', 'Bone County', 'hub');
  addNode('bc_air_e', 160, -2120, 'Verdant Meadows E', 'Bone County', 'hub');
  addNode('bc_lakebed', 170, -1820, 'Dry Lakebed Flats', 'Bone County', 'hub');
  addNode('bc_area69', 220, -1100, 'Restricted Area 69', 'Bone County', 'hub');
  addNode('bc_big_ear', -340, -760, 'Big Ear Observatory', 'Bone County', 'hub');
  addNode('bc_east_hwy', 760, -1180, 'Bone County East', 'Bone County');
  addNode('bc_north_jct', 760, -2120, 'Desert North Hwy', 'Bone County');
  addNode('bc_south_jct', -380, -260, 'Desert Gate South', 'Bone County');
  addNode('bc_gas', 420, -480, 'Desert Oasis Stop', 'Bone County', 'hub');

  addEdge('bs_north_pass', 'bc_air_w', 'Northern Desert Hwy', 'highway', 11);
  addEdge('bc_air_w', 'bc_air_e', 'Verdant Meadows Strip', 'runway', 16);
  addEdge('bc_air_e', 'bc_north_jct', 'Bone County Freeway', 'highway', 11.5);
  addEdge('bc_north_jct', 'lv_nw', 'Venturas West Freeway', 'highway', 12);
  addEdge('bc_air_e', 'bc_lakebed', 'Salt Flat Trail', 'dirt', 12);
  addEdge('bc_lakebed', 'bc_area69', 'Dry Lake Dirt Track', 'dirt', 10);
  addEdge('bc_lakebed', 'bc_north_jct', 'Gravel Ridge Track', 'dirt', 9.5);
  addEdge('bs_dam_e', 'bc_big_ear', 'Mesa Canyon Rd', 'rural', 9.5);
  addEdge('bc_big_ear', 'bc_area69', 'Red Rock Road', 'dirt', 9.5);
  addEdge('bc_area69', 'bc_east_hwy', 'Military Access Rd', 'rural', 10);
  addEdge('bc_east_hwy', 'lv_w_m', 'Desert Strip Connector', 'highway', 12);
  addEdge('bc_north_jct', 'bc_east_hwy', 'East Desert Hwy', 'highway', 11);
  addEdge('bc_big_ear', 'bc_south_jct', 'Garver Approach Hwy', 'highway', 11);
  addEdge('bc_area69', 'bc_gas', 'Oasis Dirt Trail', 'dirt', 9);
  addEdge('bc_gas', 'lv_sw', 'Southern Desert Hwy', 'highway', 11);
  addEdge('bc_gas', 'bc_south_jct', 'Route 66 West', 'rural', 10);

  // === 6. CENTRAL & SOUTH COUNTRYSIDE (Red County / Flint County) ===
  addNode('rc_montgomery', 240, 480, 'Montgomery Village', 'Red County', 'hub');
  addNode('rc_palomino', 620, 500, 'Palomino Creek', 'Red County', 'hub');
  addNode('rc_blueberry', -280, 1020, 'Blueberry Farms', 'Red County', 'hub');
  addNode('rc_center', 240, 1140, 'Red County Crossing', 'Red County');
  addNode('rc_east', 620, 1150, 'Eastern River Rd', 'Red County');
  addNode('rc_lake', 240, 1780, 'Fisher’s Lagoon', 'Flint County', 'hub');
  addNode('rc_angel', -260, 1900, 'Angel Pine Village', 'Flint County', 'hub');
  addNode('rc_se', 620, 1950, 'South River Crossing', 'Flint County');

  addEdge('bc_south_jct', 'rc_montgomery', 'Central Valley Hwy', 'highway', 11);
  addEdge('bc_gas', 'rc_montgomery', 'Oasis Valley Rd', 'rural', 9.5);
  addEdge('rc_montgomery', 'rc_palomino', 'Palomino Rural Rd', 'rural', 9.5);
  addEdge('rc_montgomery', 'rc_center', 'Central Valley Hwy', 'highway', 11);
  addEdge('rc_blueberry', 'rc_center', 'Farmhouse Rd', 'rural', 9.5);
  addEdge('rc_center', 'rc_east', 'Countryside Crossway', 'rural', 9.5);
  addEdge('rc_palomino', 'rc_east', 'River Bank Rd', 'rural', 9);
  addEdge('rc_blueberry', 'rc_angel', 'Flint County Hwy', 'rural', 9.5);
  addEdge('rc_center', 'rc_lake', 'Lagoon Scenic Rd', 'rural', 9.5);
  addEdge('rc_angel', 'rc_lake', 'Southern Pines Rd', 'rural', 9.5);
  addEdge('rc_lake', 'rc_se', 'Coastal Forest Hwy', 'highway', 11);
  addEdge('rc_east', 'rc_se', 'River Trail', 'rural', 9);
  addEdge('bc_south_jct', 'rc_blueberry', 'West Valley Hwy', 'highway', 11);

  // Bridges connecting San Fierro ↔ Countryside / Desert across SF Bay
  addEdge('sf_harbor_n', 'bc_south_jct', 'Garver Steel Bridge', 'bridge', 11.5, 22, 13);
  addEdge('sf_docks_s', 'rc_blueberry', 'Kincaid Bay Bridge', 'bridge', 11.5, 21, 12);
  addEdge('sf_kincaid_w', 'rc_angel', 'South Bay Causeway', 'bridge', 11, 14, 6);

  // Bridges connecting Countryside ↔ Los Santos across Eastern River
  addEdge('rc_palomino', 'ls_hills_w', 'Palomino River Bridge', 'bridge', 11, 15, 7);
  addEdge('rc_east', 'ls_beach_n', 'LS West Freeway Bridge', 'bridge', 12, 16, 8);
  addEdge('rc_se', 'ls_air_w', 'Coastal River Bridge', 'bridge', 11.5, 14, 6);

  // === DISTRICT LABELS ===
  const districts: DistrictLabel[] = [
    { name: 'LOS SANTOS', x: 1840, z: 1220, size: 'major' },
    { name: 'SAN FIERRO', x: -1720, z: 860, size: 'major' },
    { name: 'LAS VENTURAS', x: 1780, z: -1240, size: 'major' },
    { name: 'BONE COUNTY DESERT', x: 120, z: -1520, size: 'major' },
    { name: 'BAYSIDE MOUNTAINS', x: -1620, z: -1760, size: 'major' },
    { name: 'RED COUNTY', x: 180, z: 880, size: 'major' },
    { name: 'DOWNTOWN', x: 1750, z: 1050, size: 'minor' },
    { name: 'LUXURY HILLS', x: 1580, z: 540, size: 'minor' },
    { name: 'SANTA MARINA', x: 1180, z: 1460, size: 'minor' },
    { name: 'EAST DOCKS', x: 2220, z: 1850, size: 'minor' },
    { name: 'THE STRIP', x: 1750, z: -980, size: 'minor' },
    { name: 'DRY LAKEBED', x: 170, z: -1820, size: 'minor' },
    { name: 'AREA 69', x: 220, z: -1100, size: 'minor' },
    { name: 'FLINT COUNTY', x: 160, z: 1960, size: 'minor' },
  ];

  // === KEY LANDMARKS (all physically built in 3D!) ===
  addLandmark('lm_ls_dt', 'LS Downtown Towers', 'Los Santos', 'city', 1750, 1150, 'ls_downtown');
  addLandmark('lm_ls_hills', 'Luxury Hills Estates', 'Los Santos', 'city', 1550, 480, 'ls_hills_c');
  addLandmark('lm_ls_mall', 'Central Shopping Mall', 'Los Santos', 'service', 2160, 1150, 'ls_dt_e');
  addLandmark('lm_ls_beach', 'Santa Marina Boardwalk', 'Los Santos', 'nature', 1120, 1420, 'ls_beach_s');
  addLandmark('lm_ls_port', 'LS Container Port', 'Los Santos', 'landmark', 2280, 1860, 'ls_docks_n');
  addLandmark('lm_ls_air', 'LS International Airport', 'Los Santos', 'airport', 1420, 2080, 'ls_air_e');
  addLandmark('lm_ls_hosp', 'All Saints Hospital', 'Los Santos', 'service', 2280, 840, 'ls_res_n');
  addLandmark('lm_lv_strip', 'The Neon Casino Strip', 'Las Venturas', 'city', 1750, -1180, 'lv_strip_m');
  addLandmark('lm_lv_pyr', 'Solaris Pyramid Resort', 'Las Venturas', 'landmark', 1600, -1380, 'lv_strip_m');
  addLandmark('lm_lv_air', 'Las Venturas Airport', 'Las Venturas', 'airport', 1360, -790, 'lv_air_s');
  addLandmark('lm_lv_rb', 'Starlight Roundabout', 'Las Venturas', 'landmark', 1750, -1660, 'lv_rb_n');
  addLandmark('lm_lv_n', 'Venturas Plaza North', 'Las Venturas', 'service', 1750, -2120, 'lv_strip_n');
  addLandmark('lm_sf_dt', 'SF Financial District', 'San Fierro', 'city', -1680, 320, 'sf_downtown');
  addLandmark('lm_sf_harbor', 'Easter Basin Harbor', 'San Fierro', 'landmark', -1260, 1020, 'sf_docks_s');
  addLandmark('lm_sf_ocean', 'Ocean Flats Viewpoint', 'San Fierro', 'nature', -2140, 1840, 'sf_ocean_s');
  addLandmark('lm_br_gant', 'Gant Suspension Bridge', 'San Fierro Bay', 'bridge', -2050, -610, 'sf_gant_s');
  addLandmark('lm_br_garver', 'Garver Steel Bridge', 'San Fierro Bay', 'bridge', -810, 30, 'sf_harbor_n');
  addLandmark('lm_br_kincaid', 'Kincaid Bay Bridge', 'San Fierro Bay', 'bridge', -770, 1020, 'sf_docks_s');
  addLandmark('lm_mt_peak', 'Mt. Bayside Viewpoint', 'Bayside Mountains', 'nature', -1680, -1980, 'bs_summit');
  addLandmark('lm_mt_dam', 'Sherman Dam', 'Bayside Mountains', 'landmark', -910, -1260, 'bs_dam_w');
  addLandmark('lm_mt_tun', 'Bayside Tunnel', 'Bayside Mountains', 'landmark', -1730, -1230, 'bs_tunnel_e');
  addLandmark('lm_bc_air', 'Verdant Meadows Airfield', 'Bone County', 'airport', -160, -2120, 'bc_air_w');
  addLandmark('lm_bc_salt', 'Dry Lakebed Speed Flat', 'Bone County', 'nature', 170, -1820, 'bc_lakebed');
  addLandmark('lm_bc_a69', 'Restricted Area 69', 'Bone County', 'landmark', 220, -1100, 'bc_area69');
  addLandmark('lm_bc_ear', 'Big Ear Observatory', 'Bone County', 'landmark', -340, -760, 'bc_big_ear');
  addLandmark('lm_bc_gas', 'Desert Oasis Station', 'Bone County', 'service', 420, -480, 'bc_gas');
  addLandmark('lm_rc_blue', 'Blueberry Farm Town', 'Red County', 'service', -280, 1020, 'rc_blueberry');
  addLandmark('lm_rc_lagoon', 'Fisher’s Lagoon', 'Flint County', 'nature', 240, 1480, 'rc_lake');
  addLandmark('lm_rc_angel', 'Angel Pine Village', 'Flint County', 'service', -260, 1900, 'rc_angel');

  return { nodes, nodeById, edges, adjacency, districts, landmarks };
})();

// ---------- Road Elevation, Surface Detection & Ground Sampling ----------

export function getEdgeDeckY(edge: MapEdge, t: number): number {
  const ct = Math.max(0, Math.min(1, t));
  if (edge.tier === 'bridge' || edge.tier === 'suspension_bridge') {
    const startH = Math.max(2.6, sampleTerrainHeightRaw(edge.ax, edge.az));
    const endH = Math.max(2.6, sampleTerrainHeightRaw(edge.bx, edge.bz));
    const baseDeck = edge.deckY ?? 18;
    const arch = edge.archHeight ?? 8;
    // Smooth ramp up from both shores to deck + graceful arch in mid-span
    const ramp = smoothstep(0, 0.16, ct) * (1 - smoothstep(0.84, 1, ct));
    const shore = lerp(startH, endH, ct);
    const midArch = Math.sin(ct * Math.PI) * arch;
    return lerp(shore, baseDeck + midArch, ramp);
  }
  const px = edge.ax + edge.dx * (ct * edge.length);
  const pz = edge.az + edge.dz * (ct * edge.length);
  return Math.max(1.8, sampleTerrainHeightRaw(px, pz));
}

export interface RoadProjection {
  edge: MapEdge;
  dist: number;
  clearance: number;
  px: number;
  pz: number;
  t: number;
  nx: number;
  nz: number;
  deckY: number;
}

export function findNearestRoad(x: number, z: number): RoadProjection {
  let best: RoadProjection | null = null;
  for (const edge of CITY_MAP.edges) {
    const wx = x - edge.ax;
    const wz = z - edge.az;
    const proj = wx * edge.dx + wz * edge.dz;
    const t = Math.max(0, Math.min(1, proj / edge.length));
    const px = edge.ax + edge.dx * (t * edge.length);
    const pz = edge.az + edge.dz * (t * edge.length);
    const ox = x - px;
    const oz = z - pz;
    const dist = Math.hypot(ox, oz);
    const clearance = dist - edge.halfWidth;
    if (!best || clearance < best.clearance) {
      best = {
        edge,
        dist,
        clearance,
        px,
        pz,
        t,
        nx: dist > 0.001 ? ox / dist : edge.nx,
        nz: dist > 0.001 ? oz / dist : edge.nz,
        deckY: 0,
      };
    }
  }
  best!.deckY = getEdgeDeckY(best!.edge, best!.t);
  return best!;
}

export function isPointNearAnyRoad(x: number, z: number, margin: number): boolean {
  for (const node of CITY_MAP.nodes) {
    if (Math.hypot(x - node.x, z - node.z) < 22 + margin) {
      return true;
    }
  }
  for (const edge of CITY_MAP.edges) {
    const wx = x - edge.ax;
    const wz = z - edge.az;
    const proj = wx * edge.dx + wz * edge.dz;
    if (proj < -margin || proj > edge.length + margin) continue;
    const t = Math.max(0, Math.min(1, proj / edge.length));
    const px = edge.ax + edge.dx * (t * edge.length);
    const pz = edge.az + edge.dz * (t * edge.length);
    if (Math.hypot(x - px, z - pz) < edge.halfWidth + margin) {
      return true;
    }
  }
  return false;
}

export interface GroundSample {
  y: number;
  surface: SurfaceType;
  biome: BiomeId;
  onBridge: boolean;
  roadEdge: MapEdge | null;
}

/** Unified drivable surface sampler — seamlessly blends terrain, bridges, runways, dirt & sand. */
export function sampleGroundInfo(x: number, z: number): GroundSample {
  const terrainY = sampleTerrainHeightRaw(x, z);
  const biome = sampleBiome(x, z);

  // Fast check for road corridor / bridge deck
  const proj = findNearestRoad(x, z);
  if (proj.dist <= proj.edge.halfWidth + 2.5) {
    const isBridge = proj.edge.tier === 'bridge' || proj.edge.tier === 'suspension_bridge';
    if (isBridge && proj.dist <= proj.edge.halfWidth + 0.8) {
      return {
        y: proj.deckY + 0.08,
        surface: 'bridge',
        biome,
        onBridge: true,
        roadEdge: proj.edge,
      };
    }
    if (proj.dist <= proj.edge.halfWidth + 0.5) {
      const surface: SurfaceType =
        proj.edge.tier === 'runway'
          ? 'runway'
          : proj.edge.tier === 'dirt'
            ? 'dirt'
            : 'asphalt';
      return {
        y: Math.max(terrainY, proj.deckY) + 0.06,
        surface,
        biome,
        onBridge: false,
        roadEdge: proj.edge,
      };
    }
  }

  let surface: SurfaceType = 'grass';
  if (biome === 'desert' || biome === 'beach') surface = 'sand';
  else if (biome === 'lakebed') surface = 'dirt';
  else if (biome === 'los_santos' || biome === 'san_fierro' || biome === 'las_venturas' || biome === 'industrial' || biome === 'airport') {
    surface = 'asphalt';
  } else if (biome === 'mountain') surface = 'dirt';

  return { y: terrainY, surface, biome, onBridge: false, roadEdge: null };
}

/** Fast surface height for physics normal probes and object grounding. */
export function sampleGroundHeight(x: number, z: number): number {
  return sampleGroundInfo(x, z).y;
}

// ---------- GPS Routing (Primary Shortest + Optional Alternate Route) ----------

function dijkstraPath(
  startId: string,
  targetNodeId: string,
  penalizeEdges?: Set<string>,
): { nodeIds: string[]; totalDistM: number } {
  if (startId === targetNodeId) return { nodeIds: [startId], totalDistM: 0 };

  const dist = new Map<string, number>();
  const rawDist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const visited = new Set<string>();
  for (const n of CITY_MAP.nodes) {
    dist.set(n.id, Infinity);
    rawDist.set(n.id, Infinity);
    prev.set(n.id, null);
  }
  dist.set(startId, 0);
  rawDist.set(startId, 0);

  while (visited.size < CITY_MAP.nodes.length) {
    let curr: string | null = null;
    let currD = Infinity;
    for (const [id, d] of dist) {
      if (!visited.has(id) && d < currD) {
        currD = d;
        curr = id;
      }
    }
    if (!curr || curr === targetNodeId) break;
    visited.add(curr);
    for (const adj of CITY_MAP.adjacency.get(curr) ?? []) {
      if (visited.has(adj.neighborId)) continue;
      const tierWeight =
        adj.edge.tier === 'highway' || adj.edge.tier === 'strip'
          ? 0.85
          : adj.edge.tier === 'dirt'
            ? 1.45
            : 1.0;
      const altPenalty = penalizeEdges?.has(adj.edge.id) ? 2.4 : 1.0;
      const nd = currD + adj.edge.length * tierWeight * altPenalty;
      if (nd < (dist.get(adj.neighborId) ?? Infinity)) {
        dist.set(adj.neighborId, nd);
        rawDist.set(adj.neighborId, (rawDist.get(curr) ?? 0) + adj.edge.length);
        prev.set(adj.neighborId, curr);
      }
    }
  }

  const path: string[] = [];
  let cursor: string | null = targetNodeId;
  while (cursor) {
    path.unshift(cursor);
    cursor = prev.get(cursor) ?? null;
  }
  if (path.length === 0 || path[0] !== startId) {
    return { nodeIds: [targetNodeId], totalDistM: 0 };
  }
  return { nodeIds: path, totalDistM: Math.round(rawDist.get(targetNodeId) ?? 0) };
}

export function computeNearestNodeId(x: number, z: number): string {
  let startId = CITY_MAP.nodes[0].id;
  let bestD = Infinity;
  for (const n of CITY_MAP.nodes) {
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestD) {
      bestD = d;
      startId = n.id;
    }
  }
  return startId;
}

export function computeRouteNodeIds(
  fromX: number,
  fromZ: number,
  targetNodeId: string,
): string[] {
  const startId = computeNearestNodeId(fromX, fromZ);
  return dijkstraPath(startId, targetNodeId).nodeIds;
}

export function computeRoutes(
  fromX: number,
  fromZ: number,
  targetNodeId: string,
): {
  primary: { nodeIds: string[]; distM: number; etaSec: number };
  alternate: { nodeIds: string[]; distM: number; etaSec: number } | null;
} {
  const startId = computeNearestNodeId(fromX, fromZ);
  const p = dijkstraPath(startId, targetNodeId);
  const pEdges = new Set<string>();
  for (let i = 0; i < p.nodeIds.length - 1; i++) {
    for (const adj of CITY_MAP.adjacency.get(p.nodeIds[i]) ?? []) {
      if (adj.neighborId === p.nodeIds[i + 1]) pEdges.add(adj.edge.id);
    }
  }
  const alt = dijkstraPath(startId, targetNodeId, pEdges);
  const sameAsPrimary =
    alt.nodeIds.length === p.nodeIds.length &&
    alt.nodeIds.every((id, idx) => id === p.nodeIds[idx]);

  // Average realistic cruise speed ~36 m/s (~130 km/h)
  return {
    primary: { nodeIds: p.nodeIds, distM: p.totalDistM, etaSec: Math.round(p.totalDistM / 34) },
    alternate: sameAsPrimary
      ? null
      : { nodeIds: alt.nodeIds, distM: alt.totalDistM, etaSec: Math.round(alt.totalDistM / 30) },
  };
}

export function getCompassLabel(headingRad: number): string {
  const deg = (((headingRad * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

// ---------- Pre-rendered Topographic World Map Canvas Cache ----------

let cachedTerrainCanvas: HTMLCanvasElement | null = null;

/** Generates (once) a crisp topographic + hillshaded biome bitmap matching the exact 3D world! */
export function getWorldMapCanvas(resolution = 512): HTMLCanvasElement {
  if (cachedTerrainCanvas && cachedTerrainCanvas.width === resolution) {
    return cachedTerrainCanvas;
  }
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(resolution, resolution);
  const data = img.data;

  const eps = 24;
  for (let py = 0; py < resolution; py++) {
    const z = -CITY_HALF_SIZE + (py / (resolution - 1)) * WORLD_SIZE;
    for (let px = 0; px < resolution; px++) {
      const x = -CITY_HALF_SIZE + (px / (resolution - 1)) * WORLD_SIZE;
      const land = getLandFactor(x, z);
      const h = sampleTerrainHeightRaw(x, z);
      const biome = sampleBiome(x, z);

      let r = 18;
      let g = 48;
      let b = 78;

      if (land < 0.31) {
        // Coastal bathymetry ocean gradient
        const shallow = smoothstep(0.08, 0.31, land);
        r = lerp(16, 36, shallow);
        g = lerp(38, 76, shallow);
        b = lerp(66, 108, shallow);
      } else if (biome === 'beach') {
        r = 198;
        g = 179;
        b = 132;
      } else if (biome === 'lakebed') {
        r = 214;
        g = 205;
        b = 182;
      } else if (biome === 'desert') {
        const tint = smoothstep(10, 48, h);
        r = lerp(196, 166, tint);
        g = lerp(164, 114, tint);
        b = lerp(114, 78, tint);
      } else if (biome === 'mountain') {
        const snow = smoothstep(92, 132, h);
        r = lerp(84, 212, snow);
        g = lerp(94, 218, snow);
        b = lerp(82, 224, snow);
      } else if (biome === 'forest') {
        r = 52;
        g = 86;
        b = 58;
      } else if (biome === 'los_santos') {
        r = 98;
        g = 104;
        b = 110;
      } else if (biome === 'san_fierro') {
        r = 106;
        g = 108;
        b = 112;
      } else if (biome === 'las_venturas') {
        r = 148;
        g = 132;
        b = 114;
      } else if (biome === 'industrial') {
        r = 86;
        g = 88;
        b = 92;
      } else if (biome === 'airport') {
        r = 118;
        g = 122;
        b = 126;
      } else {
        // Lush green countryside
        r = 76;
        g = 114;
        b = 70;
      }

      // Directional topographic hillshading on land
      if (land >= 0.31) {
        const hx = sampleTerrainHeightRaw(x + eps, z) - sampleTerrainHeightRaw(x - eps, z);
        const hz = sampleTerrainHeightRaw(x, z + eps) - sampleTerrainHeightRaw(x, z - eps);
        const shade = Math.max(0.65, Math.min(1.25, 1.0 + (-hx * 0.5 - hz * 0.65) * 0.018));
        r = Math.min(255, Math.max(0, r * shade));
        g = Math.min(255, Math.max(0, g * shade));
        b = Math.min(255, Math.max(0, b * shade));
      }

      const idx = (py * resolution + px) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedTerrainCanvas = canvas;
  return canvas;
}
