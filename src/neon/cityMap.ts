import type { BiomeId, SurfaceType } from './types.ts';

/**
 * Massive 6 km × 6 km open-world state faithfully modeled on the
 * GTA San Andreas 3-city + 5-county geography:
 *
 *                    NORTH (-Z)
 *   Tierra Robada       Bone County       Las Venturas
 *        │                   │                 │
 *    San Fierro ─────── Red County ────────────┤
 *        │                   │                 │
 *     Whetstone         Flint County      Los Santos
 *                    SOUTH (+Z)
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
  deckY?: number;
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
 * Signed land factor in [0, 1] matching the GTA San Andreas 3-city + 5-county silhouette:
 *   0.0 = deep ocean / bay / river
 *   0.35 = shoreline / beach edge
 *   >= 0.5 = solid land
 */
export function getLandFactor(x: number, z: number): number {
  const wobble = (fbm(x * 0.0014 + 3.1, z * 0.0014 - 1.7, 3) - 0.5) * 0.24;

  // 1. San Fierro (West peninsula) + Whetstone (SW: Mount Chiliad & Angel Pine)
  const sfWhetstone = boxInfluence(x, z, -2480, -160, -1200, 2240, 260);
  // Easter Bay Airport reclaimed bayfront apron
  const easterBayApronLand = boxInfluence(x, z, -1450, 640, -1200, 1180, 90);
  // Subtle bay cove south of Easter Bay Airport along Whetstone shoreline
  const wsCove = ellipseInfluence(x, z, -1080, 1520, 115, 190, 0.4) * 0.34;

  // 2. Tierra Robada (NW rocky desert & Bayside coastal peninsula)
  const tierraRobada = boxInfluence(x, z, -2500, -2380, -680, -1080, 270);
  const baysideTip = boxInfluence(x, z, -2260, -1120, -1840, -1000, 140);

  // 3. Bone County Desert (North-Center)
  const boneCounty = boxInfluence(x, z, -760, -2450, 1020, -350, 260);

  // 4. Las Venturas (Northeast desert entertainment city)
  const lasVenturas = boxInfluence(x, z, 940, -2420, 2540, -240, 260);

  // 5. Red County & Flint County (Central & South-Center countryside)
  const countryside = boxInfluence(x, z, -440, -360, 740, 2200, 280);

  // 6. Los Santos (Southeast coastal metropolis)
  const losSantos = boxInfluence(x, z, 1040, 360, 2540, 2260, 270);

  // 7. Land neck linking Bone County desert & Red County countryside cleanly
  const desertNeck = boxInfluence(x, z, -480, -520, 560, 200, 200);

  let land = Math.max(
    sfWhetstone - wsCove,
    easterBayApronLand,
    tierraRobada,
    baysideTip,
    boneCounty,
    lasVenturas,
    countryside,
    losSantos,
    desertNeck,
  );
  land += wobble * Math.min(1, land * 2.1);

  // Carve Sherman Reservoir (between Tierra Robada & Bone County)
  const shermanLake = ellipseInfluence(x, z, -910, -1260, 210, 175, 0.3);
  // Carve Fisher's Lagoon (Flint County lake)
  const ruralLake = ellipseInfluence(x, z, 230, 1480, 215, 160, 0.35);
  // San Fierro Bay Channel (Garver, Kincaid & South Bay Causeway bridges)
  const sfBayChannel = boxInfluence(x, z, -1100, -340, -520, 2300, 110);
  // Northern Bay under Gant Suspension Bridge (SF <-> Tierra Robada)
  const sfNorthBay = boxInfluence(x, z, -2600, -960, -820, -260, 115);
  // Northern River Channel (Las Venturas / Bone County east <-> Los Santos / Red County)
  const riverZ = 55 + Math.sin(x * 0.0028) * 65;
  const lvLsRiver = boxInfluence(x, z, 600, riverZ - 110, 2950, riverZ + 110, 92);
  // Eastern Countryside River (Red/Flint County <-> Los Santos)
  const riverX = 870 + Math.sin(z * 0.0024) * 55;
  const countryLsRiver = boxInfluence(x, z, riverX - 102, -200, riverX + 102, 2600, 92);

  const waterCut = Math.max(
    shermanLake * 0.92,
    ruralLake * 0.9,
    sfBayChannel * 0.95,
    sfNorthBay * 0.95,
    lvLsRiver * 0.92,
    countryLsRiver * 0.9,
  );

  const edgeFade = boxInfluence(x, z, -2780, -2720, 2780, 2720, 260);
  land = Math.max(0, (land - waterCut) * edgeFade);
  return Math.max(0, Math.min(1, land));
}

/** Exact GTA San Andreas region & district display name for HUD, radar, and map. */
export function getRegionDisplayName(biome: BiomeId, x: number, z: number): string {
  if (biome === 'ocean') {
    if (x < -400 && z < 400) return 'San Fierro Bay';
    if (x < -400 && z >= 400) return 'Easter Basin Bay';
    return 'Pacific Coast';
  }
  if (biome === 'beach') {
    if (x > 1000 && z > 1100) return 'Verona / Santa Maria Beach';
    if (x > 1000 && z <= 1100) return 'Playa del Seville';
    if (x < -1100 && z > 1200) return 'Whetstone Coast';
    if (x < -1100) return 'Ocean Flats Beach';
    return 'Coastal Shoreline';
  }
  if (biome === 'airport') {
    if (x > 900 && z > 1200) return 'Los Santos Intl Airport';
    if (x > 900) return 'Las Venturas Airport';
    if (x < -900) return 'Easter Bay Airport';
    return 'Verdant Meadows Airfield';
  }
  if (biome === 'lakebed') return 'Bone County · Dry Lakebed';

  // Los Santos districts (SE)
  if (x > 1040 && z > 320) {
    if (z > 1580 && x > 1860) return 'Los Santos · Ocean Docks';
    if (z < 760) return x < 1460 ? 'Los Santos · Richman' : 'Los Santos · Mulholland';
    if (z < 960) return 'Los Santos · Vinewood';
    if (x < 1380 && z > 1180) return 'Los Santos · Santa Maria';
    if (x < 1560) return z < 1180 ? 'Los Santos · Market' : 'Los Santos · Verona Beach';
    if (x > 1960 && z > 1340) return z > 1540 ? 'Los Santos · Willowfield' : 'Los Santos · Ganton';
    if (x > 1980 && z < 1260) return 'Los Santos · East Los Santos';
    if (z > 1360) return 'Los Santos · Idlewood';
    if (z > 1240) return 'Los Santos · Pershing Square';
    return 'Los Santos · Downtown';
  }

  // Las Venturas districts (NE)
  if (x > 960 && z < -220) {
    if (Math.abs(x - 1750) < 260) return 'Las Venturas · The Strip';
    if (x > 1960 && z < -1280) return 'Las Venturas · Old Venturas';
    if (x < 1360 && z > -1360) return 'Las Venturas · Blackfield';
    if (z < -1860) return 'Las Venturas · Prickle Pine';
    if (x > 2050) return 'Las Venturas · Roca Escalante';
    return 'Las Venturas · Julius Thruway';
  }

  // Whetstone (SW: Mount Chiliad, Angel Pine, Missionary Hill, Shady Creeks)
  if (x < -1140 && z > 1240) {
    if (Math.hypot(x + 2020, z - 1920) < 380) return 'Whetstone · Mount Chiliad';
    if (x > -1580 && z > 1860) return 'Whetstone · Angel Pine';
    if (z < 1500 && x < -1720) return 'Whetstone · Missionary Hill';
    return 'Whetstone · Shady Creeks';
  }

  // San Fierro districts (West)
  if (x < -1140 && z >= -240) {
    if (z < 140) return 'San Fierro · Battery Point';
    if (x > -1520 && z > 620) return 'San Fierro · Easter Basin';
    if (x < -1940 && z < 560) return 'San Fierro · Palisades';
    if (x < -1940) return 'San Fierro · Ocean Flats';
    if (z < 520) return 'San Fierro · Financial';
    if (z < 860) return 'San Fierro · Chinatown';
    return 'San Fierro · Doherty & Garcia';
  }

  // Tierra Robada (NW)
  if (x < -640 && z < -980) {
    if (x < -1800 && z > -1350) return 'Tierra Robada · Bayside';
    if (z < -1740 && x < -1360) return 'Tierra Robada · El Quebrados';
    if (x > -1300 && z < -1760) return 'Tierra Robada · Aldea Malvada';
    if (Math.hypot(x + 910, z + 1260) < 260) return 'Tierra Robada · Sherman Dam';
    return 'Tierra Robada · Las Barrancas';
  }

  // Bone County Desert (North-Center)
  if (z < -340 && x >= -760 && x <= 1040) {
    if (Math.hypot(x - 220, z + 1100) < 220) return 'Bone County · Area 69';
    if (Math.hypot(x + 340, z + 760) < 210) return 'Bone County · The Big Ear';
    if (Math.hypot(x - 460, z + 740) < 210) return 'Bone County · Fort Carson';
    if (Math.hypot(x + 180, z + 1660) < 200) return 'Bone County · Las Payasadas';
    return 'Bone County Desert';
  }

  // Flint County (South-Center)
  if (z > 1180) {
    if (Math.hypot(x - 230, z - 1480) < 260) return 'Flint County · Fisher’s Lagoon';
    if (x > 360 && z < 1520) return 'Flint County · Flint Intersec.';
    if (x < -80 && z > 1680) return 'Flint County · The Farm';
    return 'Flint County · Leafy Hollow';
  }

  // Red County (Center)
  if (x < -100 && z > 720) return 'Red County · Blueberry';
  if (x > 420 && z < 760) return 'Red County · Palomino Creek';
  if (x < 60 && z < 600) return 'Red County · Dillimore';
  if (z < 640) return 'Red County · Montgomery';
  return 'Red County Farmland';
}

/** Suggested traffic density multiplier by region (0.18..1.0) per guide Section 13. */
export function getTrafficDensityMultiplier(x: number, z: number): number {
  const biome = sampleBiome(x, z);
  if (biome === 'los_santos' || biome === 'san_fierro' || biome === 'las_venturas') return 1.0;
  if (biome === 'industrial' || biome === 'airport') return 0.72;
  if (biome === 'countryside') return 0.52;
  if (biome === 'desert' || biome === 'lakebed') return 0.36;
  if (biome === 'forest') return 0.32;
  if (biome === 'mountain') return 0.22;
  return 0.4;
}

export function sampleBiome(x: number, z: number): BiomeId {
  const land = getLandFactor(x, z);
  if (land < 0.31) return 'ocean';
  if (land < 0.42) return 'beach';

  // 4 Airports matching AIRPORT_APRONS
  if (x > 1020 && x < 1850 && z > 1955 && z < 2190) return 'airport'; // LS Intl
  if (x > 1190 && x < 1530 && z > -1105 && z < -495) return 'airport'; // LV Airport
  if (x > -1450 && x < -1210 && z > 650 && z < 1175) return 'airport'; // Easter Bay (SF)
  if (x > -530 && x < 220 && z > -2230 && z < -2020) return 'airport'; // Verdant Meadows

  // Dry lakebed salt flat in Bone County
  if (Math.hypot(x - 170, z + 1820) < 325) return 'lakebed';

  // Industrial ports (Ocean Docks & Easter Basin north of airport)
  if (x > 1860 && x < 2520 && z > 1560 && z < 2140) return 'industrial';
  if (x > -1520 && x < -1180 && z > 200 && z < 650) return 'industrial';

  // 3 Major Cities
  if (x > 1040 && z > 320) return 'los_santos';
  if (x < -1140 && z >= -240 && z <= 1260) return 'san_fierro';
  if (x > 960 && z < -220) return 'las_venturas';

  // Whetstone (SW): Mount Chiliad mountain & Shady Creeks forest
  if (x < -1140 && z > 1260) {
    const h = sampleTerrainHeightRaw(x, z);
    return h > 36 ? 'mountain' : 'forest';
  }

  // Tierra Robada (NW): rocky hills & desert coastal peninsula
  if (x < -640 && z < -980) {
    const h = sampleTerrainHeightRaw(x, z);
    return h > 42 ? 'mountain' : 'desert';
  }

  // Bone County Desert
  if (z < -340 && x >= -760 && x <= 1040) return 'desert';

  // Flint & Red County woodlands / farmland
  const forestNoise = fbm(x * 0.0022 + 9.2, z * 0.0022 + 4.1, 3);
  if ((z > 1580 && x < 680) || forestNoise > 0.64) return 'forest';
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

  let h = 2.0 + (roll - 0.35) * 20 + (detail - 0.5) * 5;

  // Los Santos: flat downtown/beach/airport/docks, Mulholland/Richman hills tucked south of river bridgeheads
  const lsFlat = boxInfluence(x, z, 1080, 780, 2550, 2320, 210);
  const lsHills = ellipseInfluence(x, z, 1620, 645, 310, 140, 0.42);
  h = lerp(h, 2.8 + detail * 0.6, lsFlat);
  h += lsHills * (24 + roll * 14);

  // Las Venturas: flat desert city plateau
  const lvFlat = boxInfluence(x, z, 960, -2380, 2520, -260, 220);
  h = lerp(h, 4.2 + detail * 0.8, lvFlat);

  // San Fierro: iconic coastal hills rising toward the west (Calton/Juniper/Palisades)
  const sfMask = boxInfluence(x, z, -2450, -180, -1200, 1260, 180);
  if (sfMask > 0.001) {
    const westRise = smoothstep(-1460, -2220, x);
    const sfHills = 3.2 + westRise * 25 + Math.sin(z * 0.0052) * Math.cos(x * 0.0041) * 11 * westRise;
    h = lerp(h, Math.max(2.8, sfHills), sfMask * 0.88);
  }

  // Whetstone (SW): towering MOUNT CHILIAD + Missionary Hill overlooking south San Fierro!
  const chiliad = ellipseInfluence(x, z, -2020, 1920, 560, 440, 0.55);
  const chiliadNoise = Math.pow(fbm(x * 0.0034 + 2.1, z * 0.0034 - 4.7, 4), 1.32);
  h += chiliad * (112 + chiliadNoise * 66);

  const missionaryHill = ellipseInfluence(x, z, -1960, 1340, 270, 210, 0.48);
  h += missionaryHill * 42;

  // Angel Pine flat logging village basin
  const angelFlat = ellipseInfluence(x, z, -1340, 2120, 180, 140, 0.4);
  h = lerp(h, 4.8, angelFlat * 0.85);

  // Tierra Robada (NW): rugged rocky hills & coastal bluff (no snow)
  const trHill1 = ellipseInfluence(x, z, -1680, -1820, 560, 460, 0.52);
  const trHill2 = ellipseInfluence(x, z, -1140, -1720, 390, 320, 0.48);
  const trNoise = fbm(x * 0.003 + 5.7, z * 0.003 - 3.3, 4);
  h += trHill1 * (38 + trNoise * 28) + trHill2 * (28 + trNoise * 22);

  // Clean canyon saddle for Sherman Dam approaches so dam sits level above Sherman Reservoir
  const damWestSaddle = ellipseInfluence(x, z, -1160, -1260, 145, 130, 0.45);
  const damEastSaddle = ellipseInfluence(x, z, -660, -1260, 145, 130, 0.45);
  h = lerp(h, 19.2, damWestSaddle * 0.92);
  h = lerp(h, 18.6, damEastSaddle * 0.88);

  // Bone County Desert: red rock mesas, dunes & flat salt dry lakebed
  const mesa1 = ellipseInfluence(x, z, -80, -1420, 240, 170, 0.3);
  const mesa2 = ellipseInfluence(x, z, 610, -1460, 270, 200, 0.32);
  const mesa3 = ellipseInfluence(x, z, 560, -780, 220, 170, 0.35);
  const mesaStep = (val: number) => Math.min(1, smoothstep(0.25, 0.55, val)) * 34;
  h += mesaStep(mesa1) + mesaStep(mesa2) + mesaStep(mesa3);

  const boneMask = boxInfluence(x, z, -650, -2450, 920, -450, 180);
  if (boneMask > 0) {
    const dune = Math.sin(x * 0.009 + z * 0.004) * 3.8 + detail * 4.5;
    h += boneMask * dune;
  }

  // Flat Dry Lakebed speed flat
  const lakebedMask = ellipseInfluence(x, z, 170, -1820, 360, 310, 0.35);
  h = lerp(h, 2.4, lakebedMask);

  // Flat all 4 Airport Aprons
  const lsAir = boxInfluence(x, z, 1020, 1940, 1850, 2200, 80);
  const lvAir = boxInfluence(x, z, 1180, -1100, 1530, -500, 80);
  const sfAir = boxInfluence(x, z, -1460, 640, -1210, 1180, 70);
  const vmAir = boxInfluence(x, z, -530, -2240, 220, -2010, 80);
  h = lerp(h, 3.0, Math.max(lsAir, lvAir, sfAir, vmAir));

  // Gentle rolling Red & Flint County farmland hills
  const countryMask = boxInfluence(x, z, -440, -200, 740, 2150, 200);
  if (countryMask > 0) {
    const cHill = Math.max(0, fbm(x * 0.002 + 2.5, z * 0.002 - 6.1, 3) - 0.42) * 24;
    h += countryMask * cHill;
  }

  const inlandFloor = lerp(0.8, 2.8, smoothstep(0.55, 0.82, land));
  return lerp(-9.5, Math.max(inlandFloor, h), shore);
}

/** Exact terrain surface elevation (excluding bridge decks) at world coordinates (x, z). */
export function sampleTerrainHeight(x: number, z: number): number {
  return sampleTerrainHeightRaw(x, z);
}

// ---------- Interconnected Open-World Road Network ----------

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
    const n: MapNode = { id, x, z, label, region, kind };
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
  addNode('ls_downtown', 1750, 1150, 'LS Downtown Plaza', 'Los Santos', 'hub');
  addNode('ls_dt_n', 1750, 820, 'Vinewood Blvd', 'Los Santos', 'hub');
  addNode('ls_dt_s', 1750, 1520, 'Commerce & Pershing', 'Los Santos', 'hub');
  addNode('ls_dt_w', 1420, 1150, 'Market Exchange', 'Los Santos');
  addNode('ls_dt_e', 2160, 1150, 'East Los Santos', 'Los Santos', 'hub');
  addNode('ls_hills_w', 1200, 500, 'Richman Heights', 'Los Santos', 'hub');
  addNode('ls_hills_c', 1750, 420, 'Mulholland Ridge', 'Los Santos', 'hub');
  addNode('ls_hills_e', 2280, 480, 'Las Colinas Exit', 'Los Santos');
  addNode('ls_res_n', 2280, 840, 'Jefferson & Glen Park', 'Los Santos');
  addNode('ls_res_s', 2280, 1520, 'Ganton & Idlewood', 'Los Santos', 'hub');
  addNode('ls_docks_n', 2380, 1780, 'Ocean Docks North', 'Los Santos', 'hub');
  addNode('ls_docks_s', 2140, 2080, 'Ocean Docks Cargo', 'Los Santos', 'hub');
  addNode('ls_air_w', 1100, 2080, 'LS Intl West', 'Los Santos', 'hub');
  addNode('ls_air_e', 1780, 2080, 'LS Intl Terminal', 'Los Santos', 'hub');
  addNode('ls_beach_n', 1200, 1150, 'Verona Beach', 'Los Santos', 'hub');
  addNode('ls_beach_s', 1200, 1620, 'Santa Maria Beach', 'Los Santos', 'hub');
  addNode('ls_west_n', 1200, 820, 'Rodeo Blvd', 'Los Santos');

  addEdge('ls_downtown', 'ls_dt_n', 'Grand Ave', 'city', 12);
  addEdge('ls_downtown', 'ls_dt_s', 'Pershing & Commerce', 'city', 12);
  addEdge('ls_dt_n', 'ls_hills_c', 'Mulholland Dr', 'city', 10);
  addEdge('ls_hills_w', 'ls_hills_c', 'Mulholland Dr', 'city', 9.5);
  addEdge('ls_hills_c', 'ls_hills_e', 'Mulholland Dr', 'city', 9.5);
  addEdge('ls_hills_w', 'ls_west_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_west_n', 'ls_dt_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_dt_n', 'ls_res_n', 'Vinewood Blvd', 'city', 11);
  addEdge('ls_hills_e', 'ls_res_n', 'East Beach Freeway', 'highway', 12);
  addEdge('ls_res_n', 'ls_dt_e', 'East Beach Freeway', 'highway', 12);
  addEdge('ls_dt_e', 'ls_res_s', 'East Beach Freeway', 'highway', 12);
  addEdge('ls_res_s', 'ls_docks_n', 'Willowfield Pkwy', 'city', 11);
  addEdge('ls_docks_n', 'ls_docks_s', 'Ocean Docks Rd', 'city', 11);
  addEdge('ls_docks_s', 'ls_air_e', 'Airport Freeway', 'highway', 12);
  addEdge('ls_beach_n', 'ls_dt_w', 'Market Ave', 'city', 11);
  addEdge('ls_dt_w', 'ls_downtown', 'Market Ave', 'city', 12);
  addEdge('ls_downtown', 'ls_dt_e', 'Market Ave', 'city', 11);
  addEdge('ls_west_n', 'ls_beach_n', 'Santa Maria Dr', 'highway', 12);
  addEdge('ls_beach_n', 'ls_beach_s', 'Santa Maria Dr', 'highway', 12);
  addEdge('ls_beach_s', 'ls_air_w', 'Coastal Freeway', 'highway', 12);
  addEdge('ls_beach_s', 'ls_dt_s', 'El Corona Ave', 'city', 11);
  addEdge('ls_dt_s', 'ls_res_s', 'Grove & Idlewood St', 'city', 11);
  addEdge('ls_dt_s', 'ls_air_e', 'Los Santos Freeway', 'highway', 12);
  addEdge('ls_air_w', 'ls_air_e', 'LS Intl Runway 27', 'runway', 20);

  // === 2. LAS VENTURAS (NE Desert Entertainment City) ===
  addNode('lv_strip_s', 1750, -340, 'The Strip South', 'Las Venturas', 'hub');
  addNode('lv_strip_m', 1750, -1180, 'Royal Casino Plaza', 'Las Venturas', 'hub');
  addNode('lv_strip_n', 1750, -2120, 'The Strip North', 'Las Venturas', 'hub');
  addNode('lv_sw', 1150, -340, 'Blackfield Junction', 'Las Venturas', 'hub');
  addNode('lv_se', 2320, -340, 'Rockshore East', 'Las Venturas');
  addNode('lv_nw', 1150, -2120, 'Prickle Pine Gate', 'Las Venturas');
  addNode('lv_ne', 2320, -2120, 'Julius Thruway NE', 'Las Venturas');
  addNode('lv_e_m', 2320, -1180, 'Roca Escalante', 'Las Venturas', 'hub');
  addNode('lv_w_m', 1150, -1180, 'Blackfield Freeway', 'Las Venturas', 'hub');
  addNode('lv_air_n', 1360, -1040, 'LV Airport North', 'Las Venturas', 'hub');
  addNode('lv_air_s', 1360, -540, 'LV Airport South', 'Las Venturas', 'hub');
  addNode('lv_rb_n', 1750, -1660, 'Starlight Roundabout', 'Las Venturas', 'hub');
  addNode('lv_rb_s', 1750, -760, 'Four Dragons Crossing', 'Las Venturas', 'hub');
  addNode('lv_e_n', 2320, -1660, 'Old Venturas Strip', 'Las Venturas', 'hub');
  addNode('lv_e_s', 2320, -760, 'Linden Side Blvd', 'Las Venturas');

  addEdge('lv_strip_s', 'lv_rb_s', 'The Strip', 'strip', 15);
  addEdge('lv_rb_s', 'lv_strip_m', 'The Strip', 'strip', 15);
  addEdge('lv_strip_m', 'lv_rb_n', 'The Strip', 'strip', 15);
  addEdge('lv_rb_n', 'lv_strip_n', 'The Strip', 'strip', 15);
  addEdge('lv_sw', 'lv_strip_s', 'Julius Thruway South', 'highway', 13);
  addEdge('lv_strip_s', 'lv_se', 'Julius Thruway South', 'highway', 13);
  addEdge('lv_se', 'lv_e_s', 'Julius Thruway East', 'highway', 13);
  addEdge('lv_e_s', 'lv_e_m', 'Julius Thruway East', 'highway', 13);
  addEdge('lv_e_m', 'lv_e_n', 'Julius Thruway East', 'highway', 13);
  addEdge('lv_e_n', 'lv_ne', 'Julius Thruway East', 'highway', 13);
  addEdge('lv_ne', 'lv_strip_n', 'Julius Thruway North', 'highway', 13);
  addEdge('lv_strip_n', 'lv_nw', 'Julius Thruway North', 'highway', 13);
  addEdge('lv_nw', 'lv_w_m', 'Julius Thruway West', 'highway', 13);
  addEdge('lv_w_m', 'lv_sw', 'Julius Thruway West', 'highway', 13);
  addEdge('lv_w_m', 'lv_strip_m', 'Harry Gold Parkway', 'highway', 12);
  addEdge('lv_strip_m', 'lv_e_m', 'Harry Gold Parkway', 'highway', 12);
  addEdge('lv_rb_n', 'lv_e_n', 'Old Venturas Strip', 'city', 11);
  addEdge('lv_rb_s', 'lv_e_s', 'Creek & Linden Blvd', 'city', 11);
  addEdge('lv_rb_s', 'lv_air_s', 'LV Airport Rd', 'city', 10);
  addEdge('lv_w_m', 'lv_air_n', 'LV Terminal Dr', 'city', 10);
  addEdge('lv_air_n', 'lv_air_s', 'LV Runway 36', 'runway', 18);

  // Bridges connecting Las Venturas ↔ Los Santos across Northern River
  addEdge('lv_sw', 'ls_hills_w', 'West River Bridge', 'bridge', 11.5, 16, 8);
  addEdge('lv_strip_s', 'ls_hills_c', 'Venturas Span Bridge', 'bridge', 12.5, 19, 11);
  addEdge('lv_se', 'ls_hills_e', 'East Parkway Bridge', 'bridge', 11.5, 16, 8);

  // === 3. SAN FIERRO (West Hilly Coastal City) ===
  addNode('sf_gant_s', -2050, -140, 'Battery Point', 'San Fierro', 'hub');
  addNode('sf_palisades', -2260, 320, 'Palisades Bluff', 'San Fierro');
  addNode('sf_downtown', -1680, 320, 'SF Financial District', 'San Fierro', 'hub');
  addNode('sf_harbor_n', -1260, 320, 'Esplanade East', 'San Fierro', 'hub');
  addNode('sf_hills', -2220, 920, 'Ocean Flats & Hashbury', 'San Fierro', 'hub');
  addNode('sf_mid', -1680, 920, 'Chinatown & Garcia', 'San Fierro', 'hub');
  addNode('sf_air_n', -1340, 720, 'Easter Bay North', 'San Fierro', 'hub');
  addNode('sf_air_s', -1340, 1140, 'Easter Bay South', 'San Fierro', 'hub');
  addNode('sf_west_s', -2200, 1220, 'Juniper Hollow', 'San Fierro');

  addEdge('sf_gant_s', 'sf_palisades', 'Esplanade North', 'city', 10);
  addEdge('sf_gant_s', 'sf_downtown', 'Battery Point Hwy', 'highway', 11.5);
  addEdge('sf_palisades', 'sf_downtown', 'Calton Heights St', 'city', 9.5);
  addEdge('sf_downtown', 'sf_harbor_n', 'Financial Blvd', 'city', 11);
  addEdge('sf_palisades', 'sf_hills', 'Ocean Flats Hwy', 'highway', 11);
  addEdge('sf_downtown', 'sf_mid', 'Queens Steep Ave', 'city', 10);
  addEdge('sf_harbor_n', 'sf_air_n', 'Easter Basin Pkwy', 'city', 10.5);
  addEdge('sf_hills', 'sf_mid', 'Hashbury & Garcia St', 'city', 9.5);
  addEdge('sf_mid', 'sf_air_n', 'Doherty Access Rd', 'city', 10);
  addEdge('sf_mid', 'sf_air_s', 'Foster Valley Rd', 'city', 10);
  addEdge('sf_air_n', 'sf_air_s', 'Easter Bay Runway 18', 'runway', 16);
  addEdge('sf_hills', 'sf_west_s', 'San Fierro Bypass', 'highway', 11);
  addEdge('sf_west_s', 'sf_air_s', 'South Basin Pkwy', 'city', 10);

  // === 4. WHETSTONE (SW Mountains: Mount Chiliad, Angel Pine, Missionary Hill) ===
  addNode('ws_missionary', -1960, 1340, 'Missionary Hill', 'Whetstone', 'hub');
  addNode('ws_north', -1680, 1480, 'Easter Tunnel South', 'Whetstone');
  addNode('ws_chiliad_w', -2240, 1900, 'Chiliad West Trail', 'Whetstone');
  addNode('ws_chiliad_summit', -2020, 1920, 'Mount Chiliad Summit', 'Whetstone', 'hub');
  addNode('ws_chiliad_base', -1680, 2120, 'Shady Creeks', 'Whetstone');
  addNode('ws_angel_pine', -1340, 2120, 'Angel Pine Village', 'Whetstone', 'hub');

  addEdge('sf_mid', 'ws_north', 'Easter Tunnel', 'tunnel', 10);
  addEdge('sf_west_s', 'ws_missionary', 'Missionary Hill Rd', 'mountain', 9);
  addEdge('ws_missionary', 'ws_north', 'Shady Ridge Rd', 'mountain', 9);
  addEdge('ws_north', 'ws_chiliad_base', 'Shady Creeks Hwy', 'highway', 10.5);
  addEdge('ws_missionary', 'ws_chiliad_w', 'Whetstone Coastal Hwy', 'highway', 10.5);
  addEdge('ws_chiliad_w', 'ws_chiliad_summit', 'Mount Chiliad Switchback', 'dirt', 8.5);
  addEdge('ws_chiliad_summit', 'ws_chiliad_base', 'Chiliad Summit Descent', 'dirt', 8.5);
  addEdge('ws_chiliad_base', 'ws_angel_pine', 'Angel Pine Main St', 'rural', 9.5);
  addEdge('sf_air_s', 'ws_angel_pine', 'San Fierro Highway', 'highway', 11);

  // === 5. TIERRA ROBADA (NW Coastal Towns, Rocky Hills & Dam) ===
  addNode('tr_bayside', -2050, -1080, 'Bayside Marina', 'Tierra Robada', 'hub');
  addNode('tr_west_ridge', -2240, -1620, 'Bayside Bluff', 'Tierra Robada');
  addNode('tr_el_quebrados', -1580, -1960, 'El Quebrados', 'Tierra Robada', 'hub');
  addNode('tr_aldea', -1120, -2060, 'Aldea Malvada', 'Tierra Robada');
  addNode('tr_barrancas', -1360, -1380, 'Las Barrancas', 'Tierra Robada', 'hub');
  addNode('tr_dam_w', -1160, -1260, 'Sherman Dam West', 'Tierra Robada', 'hub');
  addNode('tr_dam_e', -660, -1260, 'Sherman Dam East', 'Bone County');

  // Iconic Red Suspension Bridge (San Fierro ↔ Tierra Robada)
  addEdge('sf_gant_s', 'tr_bayside', 'Gant Suspension Bridge', 'suspension_bridge', 12, 34, 16);
  addEdge('tr_bayside', 'tr_west_ridge', 'Tierra Robada Coastal Rd', 'rural', 9.5);
  addEdge('tr_west_ridge', 'tr_el_quebrados', 'El Quebrados Hwy', 'highway', 10.5);
  addEdge('tr_el_quebrados', 'tr_aldea', 'Las Venturas Highway', 'highway', 11);
  addEdge('tr_bayside', 'tr_barrancas', 'Barrancas Hill Rd', 'rural', 9.5);
  addEdge('tr_barrancas', 'tr_dam_w', 'Reservoir Approach', 'rural', 9.5);
  addEdge('tr_dam_w', 'tr_dam_e', 'Sherman Dam Road', 'bridge', 10, 20, 0);
  addEdge('tr_dam_e', 'tr_aldea', 'Desert Canyon Hwy', 'highway', 10.5);

  // === 6. BONE COUNTY DESERT (North-Center) ===
  addNode('bc_air_w', -480, -2120, 'Verdant Meadows W', 'Bone County', 'hub');
  addNode('bc_air_e', 160, -2120, 'Verdant Meadows E', 'Bone County', 'hub');
  addNode('bc_payasadas', -180, -1660, 'Las Payasadas', 'Bone County');
  addNode('bc_lakebed', 170, -1820, 'Dry Lakebed Flats', 'Bone County', 'hub');
  addNode('bc_area69', 220, -1100, 'Restricted Area 69', 'Bone County', 'hub');
  addNode('bc_big_ear', -340, -760, 'The Big Ear', 'Bone County', 'hub');
  addNode('bc_fort_carson', 460, -740, 'Fort Carson', 'Bone County', 'hub');
  addNode('bc_east_hwy', 760, -1180, 'Lil’ Probe Junction', 'Bone County');
  addNode('bc_north_jct', 760, -2120, 'Desert North Hwy', 'Bone County');
  addNode('bc_south_jct', -380, -260, 'Desert Gate South', 'Bone County');
  addNode('bc_fallow_n', 740, -340, 'Fallow Bridge North', 'Bone County');

  addEdge('tr_aldea', 'bc_air_w', 'Las Venturas Highway', 'highway', 11);
  addEdge('bc_air_w', 'bc_air_e', 'Verdant Meadows Strip', 'runway', 16);
  addEdge('bc_air_e', 'bc_north_jct', 'Las Venturas Highway', 'highway', 11.5);
  addEdge('bc_north_jct', 'lv_nw', 'Venturas West Freeway', 'highway', 12);
  addEdge('bc_air_w', 'bc_payasadas', 'Payasadas Trail', 'dirt', 9.5);
  addEdge('bc_payasadas', 'bc_lakebed', 'Salt Flat Trail', 'dirt', 10);
  addEdge('bc_air_e', 'bc_lakebed', 'Dry Lake Approach', 'dirt', 11);
  addEdge('bc_lakebed', 'bc_area69', 'Dry Lake Dirt Track', 'dirt', 10);
  addEdge('bc_lakebed', 'bc_north_jct', 'Gravel Ridge Track', 'dirt', 9.5);
  addEdge('tr_dam_e', 'bc_big_ear', 'Mesa Canyon Rd', 'rural', 9.5);
  addEdge('bc_big_ear', 'bc_area69', 'Red Rock Road', 'dirt', 9.5);
  addEdge('bc_area69', 'bc_east_hwy', 'Military Access Rd', 'rural', 10);
  addEdge('bc_east_hwy', 'lv_w_m', 'Desert Strip Connector', 'highway', 12);
  addEdge('bc_north_jct', 'bc_east_hwy', 'East Desert Hwy', 'highway', 11);
  addEdge('bc_big_ear', 'bc_south_jct', 'Garver Approach Hwy', 'highway', 11);
  addEdge('bc_area69', 'bc_fort_carson', 'Carson Link', 'highway', 10.5);
  addEdge('bc_fort_carson', 'bc_fallow_n', 'Carson Link South', 'highway', 10.5);
  addEdge('bc_fallow_n', 'lv_sw', 'Blackfield Link', 'highway', 11);
  addEdge('bc_fort_carson', 'bc_east_hwy', 'Lil’ Probe Inn Rd', 'rural', 9.5);
  addEdge('bc_fort_carson', 'bc_south_jct', 'Bone County West Rd', 'rural', 10);

  // === 7. RED COUNTY & FLINT COUNTY (Central & South-Center) ===
  addNode('rc_dillimore', -80, 440, 'Dillimore', 'Red County', 'hub');
  addNode('rc_montgomery', 260, 460, 'Montgomery', 'Red County', 'hub');
  addNode('rc_palomino', 620, 500, 'Palomino Creek', 'Red County', 'hub');
  addNode('rc_blueberry', -280, 960, 'Blueberry', 'Red County', 'hub');
  addNode('rc_center', 240, 1140, 'Red County Crossing', 'Red County');
  addNode('rc_flint_jct', 620, 1240, 'Flint Intersection', 'Flint County', 'hub');
  addNode('rc_lagoon_e', 500, 1480, 'Lagoon East Overlook', 'Flint County');
  addNode('rc_lake', 240, 1780, 'Fisher’s Lagoon', 'Flint County', 'hub');
  addNode('rc_the_farm', -260, 1900, 'The Farm & Leafy Hollow', 'Flint County', 'hub');
  addNode('rc_se', 620, 1950, 'South River Crossing', 'Flint County');

  addEdge('bc_south_jct', 'rc_dillimore', 'Central Valley Hwy', 'highway', 11);
  addEdge('bc_south_jct', 'rc_montgomery', 'Montgomery Hwy', 'highway', 11);
  addEdge('rc_dillimore', 'rc_montgomery', 'Dillimore Main Rd', 'rural', 9.5);
  addEdge('rc_montgomery', 'rc_palomino', 'Palomino Rural Rd', 'rural', 9.5);
  addEdge('rc_montgomery', 'rc_center', 'Central Valley Hwy', 'highway', 11);
  addEdge('rc_dillimore', 'rc_blueberry', 'Hampton Barns Rd', 'rural', 9.5);
  addEdge('rc_blueberry', 'rc_center', 'Blueberry Way', 'rural', 9.5);
  addEdge('rc_center', 'rc_flint_jct', 'Countryside Crossway', 'rural', 9.5);
  addEdge('rc_palomino', 'rc_flint_jct', 'River Bank Rd', 'rural', 9.5);
  addEdge('rc_blueberry', 'rc_the_farm', 'Flint County Hwy', 'rural', 9.5);
  addEdge('rc_center', 'rc_lagoon_e', 'Lagoon Scenic Rd', 'rural', 9.5);
  addEdge('rc_lagoon_e', 'rc_lake', 'Lagoon Scenic Rd', 'rural', 9.5);
  addEdge('rc_lagoon_e', 'rc_flint_jct', 'Lagoon Ridge Rd', 'rural', 8.5);
  addEdge('rc_the_farm', 'rc_lake', 'Leafy Hollow Rd', 'rural', 9.5);
  addEdge('rc_lake', 'rc_se', 'Coastal Forest Hwy', 'highway', 11);
  addEdge('rc_flint_jct', 'rc_se', 'Flint River Trail', 'rural', 9.5);

  // Bridges connecting Regions cleanly across bays and rivers
  addEdge('bc_fallow_n', 'rc_palomino', 'Fallow Bridge', 'bridge', 11, 15, 7);
  addEdge('sf_harbor_n', 'bc_south_jct', 'Garver Bridge', 'bridge', 11.5, 22, 13);
  addEdge('sf_air_n', 'rc_blueberry', 'Kincaid Bridge', 'bridge', 11.5, 21, 12);
  addEdge('ws_angel_pine', 'rc_the_farm', 'South Bay Causeway', 'bridge', 11, 14, 6);
  addEdge('rc_palomino', 'ls_hills_w', 'Palomino River Bridge', 'bridge', 11, 15, 7);
  addEdge('rc_flint_jct', 'ls_beach_n', 'LS West Freeway Bridge', 'bridge', 12, 16, 8);
  addEdge('rc_se', 'ls_air_w', 'Coastal River Bridge', 'bridge', 11.5, 14, 6);

  // === DISTRICT & COUNTY LABELS ===
  const districts: DistrictLabel[] = [
    { name: 'LOS SANTOS', x: 1840, z: 1220, size: 'major' },
    { name: 'SAN FIERRO', x: -1720, z: 540, size: 'major' },
    { name: 'LAS VENTURAS', x: 1780, z: -1240, size: 'major' },
    { name: 'BONE COUNTY', x: 120, z: -1520, size: 'major' },
    { name: 'TIERRA ROBADA', x: -1620, z: -1760, size: 'major' },
    { name: 'WHETSTONE', x: -1900, z: 1820, size: 'major' },
    { name: 'RED COUNTY', x: 180, z: 740, size: 'major' },
    { name: 'FLINT COUNTY', x: 180, z: 1820, size: 'major' },
    { name: 'VINEWOOD', x: 1750, z: 820, size: 'minor' },
    { name: 'DOWNTOWN', x: 1750, z: 1120, size: 'minor' },
    { name: 'GANTON', x: 2140, z: 1480, size: 'minor' },
    { name: 'MULHOLLAND', x: 1620, z: 620, size: 'minor' },
    { name: 'SANTA MARIA', x: 1180, z: 1520, size: 'minor' },
    { name: 'OCEAN DOCKS', x: 2220, z: 1880, size: 'minor' },
    { name: 'THE STRIP', x: 1750, z: -1020, size: 'minor' },
    { name: 'JULIUS THRUWAY', x: 2260, z: -1200, size: 'minor' },
    { name: 'DRY LAKEBED', x: 170, z: -1820, size: 'minor' },
    { name: 'AREA 69', x: 220, z: -1100, size: 'minor' },
    { name: 'CHINATOWN', x: -1680, z: 780, size: 'minor' },
    { name: 'MOUNT CHILIAD', x: -2020, z: 1920, size: 'minor' },
  ];

  // === KEY LANDMARKS (all physically built in 3D!) ===
  addLandmark('lm_ls_dt', 'Downtown Los Santos', 'Los Santos', 'city', 1750, 1150, 'ls_downtown');
  addLandmark('lm_ls_vw', 'Vinewood Blvd', 'Los Santos', 'city', 1750, 820, 'ls_dt_n');
  addLandmark('lm_ls_ganton', 'Ganton / Idlewood', 'Los Santos', 'city', 2140, 1500, 'ls_res_s');
  addLandmark('lm_ls_hills', 'Mulholland Estates', 'Los Santos', 'city', 1620, 620, 'ls_hills_c');
  addLandmark('lm_ls_beach', 'Verona & Santa Maria', 'Los Santos', 'nature', 1180, 1460, 'ls_beach_s');
  addLandmark('lm_ls_port', 'Ocean Docks', 'Los Santos', 'landmark', 2280, 1860, 'ls_docks_n');
  addLandmark('lm_ls_air', 'Los Santos Intl Airport', 'Los Santos', 'airport', 1420, 2080, 'ls_air_e');
  addLandmark('lm_lv_strip', 'The Strip', 'Las Venturas', 'city', 1750, -1180, 'lv_strip_m');
  addLandmark('lm_lv_camel', 'The Camel’s Toe Pyramid', 'Las Venturas', 'landmark', 1580, -1380, 'lv_strip_m');
  addLandmark('lm_lv_dragon', 'The Four Dragons Casino', 'Las Venturas', 'landmark', 1920, -960, 'lv_rb_s');
  addLandmark('lm_lv_caligula', 'Caligula’s Palace', 'Las Venturas', 'landmark', 1920, -1420, 'lv_strip_m');
  addLandmark('lm_lv_air', 'Las Venturas Airport', 'Las Venturas', 'airport', 1360, -790, 'lv_air_s');
  addLandmark('lm_lv_rb', 'Starlight Roundabout', 'Las Venturas', 'landmark', 1750, -1660, 'lv_rb_n');
  addLandmark('lm_sf_dt', 'SF Financial & Downtown', 'San Fierro', 'city', -1680, 320, 'sf_downtown');
  addLandmark('lm_sf_air', 'Easter Bay Airport', 'San Fierro', 'airport', -1340, 920, 'sf_air_n');
  addLandmark('lm_sf_tun', 'Easter Tunnel', 'San Fierro', 'landmark', -1680, 1200, 'ws_north');
  addLandmark('lm_ws_chiliad', 'Mount Chiliad Summit', 'Whetstone', 'nature', -2020, 1920, 'ws_chiliad_summit');
  addLandmark('lm_ws_tower', 'Missionary Hill Tower', 'Whetstone', 'landmark', -1960, 1340, 'ws_missionary');
  addLandmark('lm_ws_angel', 'Angel Pine', 'Whetstone', 'service', -1340, 2120, 'ws_angel_pine');
  addLandmark('lm_br_gant', 'Gant Bridge', 'San Fierro Bay', 'bridge', -2050, -610, 'sf_gant_s');
  addLandmark('lm_br_garver', 'Garver Bridge', 'San Fierro Bay', 'bridge', -810, 30, 'sf_harbor_n');
  addLandmark('lm_br_kincaid', 'Kincaid Bridge', 'San Fierro Bay', 'bridge', -770, 840, 'sf_air_n');
  addLandmark('lm_br_fallow', 'Fallow Bridge', 'Red County', 'bridge', 680, 80, 'bc_fallow_n');
  addLandmark('lm_tr_bayside', 'Bayside Marina', 'Tierra Robada', 'service', -2050, -1080, 'tr_bayside');
  addLandmark('lm_tr_eq', 'El Quebrados', 'Tierra Robada', 'service', -1580, -1960, 'tr_el_quebrados');
  addLandmark('lm_tr_dam', 'Sherman Dam', 'Tierra Robada', 'landmark', -910, -1260, 'tr_dam_w');
  addLandmark('lm_bc_air', 'Verdant Meadows Airfield', 'Bone County', 'airport', -160, -2120, 'bc_air_w');
  addLandmark('lm_bc_salt', 'Dry Lakebed', 'Bone County', 'nature', 170, -1820, 'bc_lakebed');
  addLandmark('lm_bc_a69', 'Area 69', 'Bone County', 'landmark', 220, -1100, 'bc_area69');
  addLandmark('lm_bc_ear', 'The Big Ear', 'Bone County', 'landmark', -340, -760, 'bc_big_ear');
  addLandmark('lm_bc_carson', 'Fort Carson', 'Bone County', 'service', 460, -740, 'bc_fort_carson');
  addLandmark('lm_rc_dill', 'Dillimore', 'Red County', 'service', -80, 440, 'rc_dillimore');
  addLandmark('lm_rc_blue', 'Blueberry', 'Red County', 'service', -280, 960, 'rc_blueberry');
  addLandmark('lm_rc_lagoon', 'Fisher’s Lagoon', 'Flint County', 'nature', 230, 1480, 'rc_lake');

  return { nodes, nodeById, edges, adjacency, districts, landmarks };
})();

// ---------- Statewide Railway Loop (Section 16) ----------

export interface RailPoint {
  x: number;
  z: number;
}

/** Closed scenic railway loop linking Los Santos, Las Venturas, Bone County, San Fierro & Flint County. */
export const RAILWAY_POINTS: RailPoint[] = [
  { x: 2040, z: 1640 }, // LS East (Unity Station)
  { x: 2390, z: 1200 },
  { x: 2390, z: 460 },
  { x: 2390, z: -380 }, // LV East
  { x: 2390, z: -1360 },
  { x: 2360, z: -2220 }, // LV North (Linden Station)
  { x: 1120, z: -2220 },
  { x: -160, z: -2280 }, // Bone County
  { x: -1480, z: -2060 }, // Tierra Robada
  { x: -1480, z: 380 }, // San Fierro (Cranberry Station)
  { x: -1480, z: 1380 }, // Whetstone border
  { x: -1200, z: 2020 },
  { x: 640, z: 2020 }, // Flint County
  { x: 1940, z: 1920 }, // LS South
  { x: 2040, z: 1640 },
];

// ---------- Road Elevation, Surface Detection & Ground Sampling ----------

export function getEdgeDeckY(edge: MapEdge, t: number): number {
  const ct = Math.max(0, Math.min(1, t));
  if (edge.tier === 'bridge' || edge.tier === 'suspension_bridge') {
    const startH = Math.max(2.6, sampleTerrainHeightRaw(edge.ax, edge.az));
    const endH = Math.max(2.6, sampleTerrainHeightRaw(edge.bx, edge.bz));
    const maxEndH = Math.max(startH, endH);
    const baseDeck = Math.max(edge.deckY ?? 18, maxEndH + 1.2);
    const arch = edge.archHeight ?? 8;
    if (edge.name === 'Sherman Dam Road') {
      const midFlat = smoothstep(0, 0.08, ct) * (1 - smoothstep(0.92, 1, ct));
      return lerp(startH, endH, ct) * (1 - midFlat) + baseDeck * midFlat;
    }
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

export function sampleGroundInfo(x: number, z: number): GroundSample {
  const terrainY = sampleTerrainHeightRaw(x, z);
  const biome = sampleBiome(x, z);

  // Match openCityBuilder.ts rendered heights exactly:
  // - Bridges: buildRoadRibbonGeometry(edge, 0.12) -> +0.14 (+2cm anti-clip tire margin)
  // - Land roads: buildRoadRibbonGeometry(edge, 0.34) -> +0.36 (+2cm anti-clip tire margin)
  // - Junction caps: CircleGeometry(14.5) at Math.max(1.8, sampleTerrainHeight(n.x, n.z)) + 0.36
  // - Airport aprons: BoxGeometry(w, 0.5, d) centered at a.y - 0.12 -> top at a.y + 0.13
  const proj = findNearestRoad(x, z);
  if (proj.dist <= proj.edge.halfWidth + 2.5) {
    const isBridge = proj.edge.tier === 'bridge' || proj.edge.tier === 'suspension_bridge';
    if (isBridge && proj.dist <= proj.edge.halfWidth + 0.9) {
      return {
        y: proj.deckY + 0.14,
        surface: 'bridge',
        biome,
        onBridge: true,
        roadEdge: proj.edge,
      };
    }
    if (!isBridge && proj.dist <= proj.edge.halfWidth + 0.6) {
      const surface: SurfaceType =
        proj.edge.tier === 'runway'
          ? 'runway'
          : proj.edge.tier === 'dirt'
            ? 'dirt'
            : 'asphalt';
      return {
        y: Math.max(terrainY, proj.deckY) + 0.36,
        surface,
        biome,
        onBridge: false,
        roadEdge: proj.edge,
      };
    }
  }

  // Intersection circular junction caps (prevent dropping off corners between edges)
  for (let i = 0; i < CITY_MAP.nodes.length; i++) {
    const n = CITY_MAP.nodes[i];
    const dx = x - n.x;
    const dz = z - n.z;
    if (dx * dx + dz * dz <= 14.8 * 14.8) {
      return {
        y: Math.max(1.8, sampleTerrainHeightRaw(n.x, n.z)) + 0.36,
        surface: 'asphalt',
        biome,
        onBridge: false,
        roadEdge: proj.dist <= proj.edge.halfWidth + 14.8 ? proj.edge : null,
      };
    }
  }

  // Airport tarmac aprons
  for (let i = 0; i < AIRPORT_APRONS.length; i++) {
    const a = AIRPORT_APRONS[i];
    if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) {
      return {
        y: Math.max(terrainY, a.y + 0.13) + 0.02,
        surface: 'asphalt',
        biome,
        onBridge: false,
        roadEdge: null,
      };
    }
  }

  let surface: SurfaceType = 'grass';
  if (biome === 'desert' || biome === 'beach') surface = 'sand';
  else if (biome === 'lakebed') surface = 'dirt';
  else if (
    biome === 'los_santos' ||
    biome === 'san_fierro' ||
    biome === 'las_venturas' ||
    biome === 'industrial' ||
    biome === 'airport'
  ) {
    surface = 'asphalt';
  } else if (biome === 'mountain') surface = 'dirt';

  // Small +0.03m clearance keeps tires seated on top of coarse terrain triangles
  return { y: terrainY + 0.03, surface, biome, onBridge: false, roadEdge: null };
}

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

// ---------- Shared 4 Airport Aprons & Deterministic Street-Aligned Buildings ----------

export interface AirportApron {
  id: string;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  termX: number;
  termZ: number;
}

export const AIRPORT_APRONS: AirportApron[] = [
  { id: 'ls_intl', x0: 1030, z0: 1965, x1: 1840, z1: 2180, y: 3.05, termX: 1460, termZ: 2010 },
  { id: 'lv_intl', x0: 1200, z0: -1095, x1: 1520, z1: -505, y: 3.05, termX: 1270, termZ: -780 },
  { id: 'easter_bay', x0: -1445, z0: 660, x1: -1225, z1: 1170, y: 3.05, termX: -1410, termZ: 920 },
  { id: 'verdant', x0: -520, z0: -2220, x1: 210, z1: -2030, y: 3.05, termX: -180, termZ: -2175 },
];

export type BuildingStyle =
  | 'tower'
  | 'midrise'
  | 'sf_row'
  | 'mansion'
  | 'warehouse'
  | 'casino'
  | 'hotel'
  | 'barn'
  | 'house';

export interface CityBuilding {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rotY: number;
  style: BuildingStyle;
  city: 'ls' | 'sf' | 'lv' | 'rural';
  facadeIdx: number;
  colorHex: number;
  minCornerY: number;
  maxCornerY: number;
  hasSetback: boolean;
  setbackScale: number;
  setbackH: number;
  signSide: -1 | 0 | 1;
  signIdx: number;
  signY: number;
}

function seededRand(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const LANDMARK_EXCLUSIONS: Array<{ x: number; z: number; r: number }> = [
  { x: 1580, z: -1380, r: 132 }, // The Camel's Toe Pyramid
  { x: 1920, z: -960, r: 90 },   // The Four Dragons Casino
  { x: 1920, z: -1420, r: 90 },  // Caligula's Palace
  { x: 1750, z: -1660, r: 72 },  // Starlight Roundabout Obelisk
  { x: -340, z: -760, r: 88 },   // The Big Ear
  { x: 220, z: -1100, r: 150 },  // Area 69
  { x: -910, z: -1260, r: 280 }, // Sherman Dam & Reservoir
  { x: -1960, z: 1340, r: 80 },  // Missionary Hill radio tower
  { x: 1750, z: 1150, r: 54 },   // LS Downtown / Pershing Square
  { x: -1680, z: 920, r: 44 },   // SF Chinatown hub
  { x: 1750, z: -1180, r: 58 },  // LV Royal Casino Plaza
];

function isClearOfLandmarksAndAirports(x: number, z: number, pad: number): boolean {
  for (const ex of LANDMARK_EXCLUSIONS) {
    if (Math.hypot(x - ex.x, z - ex.z) < ex.r + pad) return false;
  }
  for (const a of AIRPORT_APRONS) {
    if (x > a.x0 - pad - 18 && x < a.x1 + pad + 18 && z > a.z0 - pad - 18 && z < a.z1 + pad + 18) {
      return false;
    }
  }
  return true;
}

function cornersOnLandAndElev(
  bx: number,
  bz: number,
  bw: number,
  bd: number,
  minLand: number,
): { ok: boolean; minY: number; maxY: number } {
  const hw = bw * 0.5;
  const hd = bd * 0.5;
  const pts: Array<[number, number]> = [
    [bx, bz],
    [bx - hw, bz - hd],
    [bx + hw, bz - hd],
    [bx - hw, bz + hd],
    [bx + hw, bz + hd],
  ];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [px, pz] of pts) {
    if (getLandFactor(px, pz) < minLand) return { ok: false, minY: 0, maxY: 0 };
    const gy = sampleTerrainHeightRaw(px, pz);
    if (gy < minY) minY = gy;
    if (gy > maxY) maxY = gy;
  }
  return { ok: true, minY, maxY };
}

/** Deterministic building layout shared 1-to-1 by the 3D city builder and 2D topographic maps. */
export const CITY_BUILDINGS: CityBuilding[] = (() => {
  const rand = seededRand(5123);
  const out: CityBuilding[] = [];
  const FACADE_COUNT = 5;
  const SIGN_COUNT = 6;
  const sfPalette = [0xc97f6a, 0xd8c8a9, 0x8ea4b5, 0xc7a372, 0xb8b2aa, 0x7b968a, 0xbd8d88];
  const lsHousePalette = [0xd4c8b4, 0xc4b09a, 0x9aa99e, 0xc9b59e, 0xb5bec4, 0xd6cfc2];

  const tryPlace = (
    bx: number,
    bz: number,
    bw: number,
    bd: number,
    bh: number,
    style: BuildingStyle,
    city: 'ls' | 'sf' | 'lv' | 'rural',
    colorHex: number,
    minLand = 0.49,
    hasSetback = false,
    signSide: -1 | 0 | 1 = 0,
  ) => {
    const halfDiag = Math.hypot(bw, bd) * 0.5;
    if (!isClearOfLandmarksAndAirports(bx, bz, halfDiag)) return;
    if (isPointNearAnyRoad(bx, bz, halfDiag + 9.5)) return;
    const check = cornersOnLandAndElev(bx, bz, bw, bd, minLand);
    if (!check.ok) return;
    for (let i = 0; i < out.length; i++) {
      const o = out[i];
      if (Math.abs(o.x - bx) < (o.w + bw) * 0.5 + 8 && Math.abs(o.z - bz) < (o.d + bd) * 0.5 + 8) {
        return;
      }
    }
    const fi = Math.floor(rand() * FACADE_COUNT);
    const si = Math.floor(rand() * SIGN_COUNT);
    out.push({
      x: Math.round(bx),
      z: Math.round(bz),
      w: Math.round(bw * 10) / 10,
      d: Math.round(bd * 10) / 10,
      h: Math.round(bh * 10) / 10,
      rotY: 0,
      style,
      city,
      facadeIdx: fi,
      colorHex,
      minCornerY: check.minY,
      maxCornerY: check.maxY,
      hasSetback,
      setbackScale: 0.62,
      setbackH: hasSetback ? Math.round(bh * 0.24 + 6) : 0,
      signSide,
      signIdx: si,
      signY: Math.round(16 + rand() * 20),
    });
  };

  // === 1. LOS SANTOS ===
  for (let x = 1155; x <= 2435; x += 64) {
    for (let z = 445; z <= 2125; z += 64) {
      if (x > 1880 && z > 1560) {
        // Ocean Docks / Willowfield warehouses
        tryPlace(x, z, 34 + rand() * 14, 26 + rand() * 14, 11 + rand() * 12, 'warehouse', 'ls', 0x626b73, 0.5);
      } else if (z < 775) {
        // Mulholland & Richman luxury villas
        const col = rand() > 0.5 ? 0xebe4d8 : 0xdccfc0;
        tryPlace(x, z, 24 + rand() * 10, 18 + rand() * 8, 8 + rand() * 7, 'mansion', 'ls', col, 0.52);
      } else if (x > 1920 && z > 1180) {
        // Ganton, Idlewood & East LS low residential homes
        const col = lsHousePalette[Math.floor(rand() * lsHousePalette.length)];
        tryPlace(x, z, 20 + rand() * 8, 16 + rand() * 6, 5.5 + rand() * 4, 'house', 'ls', col, 0.5);
      } else {
        const distDt = Math.hypot(x - 1750, z - 1150);
        const isCore = distDt < 410;
        const bw = isCore ? 28 + rand() * 14 : 24 + rand() * 12;
        const bd = isCore ? 28 + rand() * 14 : 22 + rand() * 12;
        const bh = isCore ? 56 + (1 - distDt / 410) * 140 + rand() * 48 : 18 + rand() * 32;
        tryPlace(x, z, bw, bd, bh, isCore ? 'tower' : 'midrise', 'ls', isCore ? 0x5c6d7e : 0x8a929a, 0.5, isCore && rand() > 0.45);
      }
    }
  }

  // === 2. SAN FIERRO ===
  for (let x = -2380; x <= -1260; x += 64) {
    for (let z = -60; z <= 1220; z += 64) {
      if (x > -1520 && z > 200 && z < 650) {
        // Easter Basin / Doherty warehouses
        tryPlace(x, z, 30 + rand() * 12, 26 + rand() * 12, 11 + rand() * 12, 'warehouse', 'sf', 0x5e666e, 0.5);
      } else {
        const distDt = Math.hypot(x + 1680, z - 320);
        const isCore = distDt < 360;
        const bw = 22 + rand() * 12;
        const bd = 20 + rand() * 12;
        if (isCore && rand() > 0.35) {
          tryPlace(x, z, bw, bd, 42 + rand() * 72, 'tower', 'sf', 0x627382, 0.5, rand() > 0.5);
        } else {
          const col = sfPalette[Math.floor(rand() * sfPalette.length)];
          tryPlace(x, z, bw, bd, 13 + rand() * 20, 'sf_row', 'sf', col, 0.5);
        }
      }
    }
  }

  // === 3. LAS VENTURAS ===
  for (let x = 1090; x <= 2430; x += 72) {
    for (let z = -2090; z <= -370; z += 72) {
      const nearStrip = Math.abs(x - 1750) < 280;
      const bw = nearStrip ? 34 + rand() * 16 : 24 + rand() * 12;
      const bd = nearStrip ? 32 + rand() * 16 : 22 + rand() * 12;
      const bh = nearStrip ? 42 + rand() * 92 : 12 + rand() * 24;
      const signSide: -1 | 0 | 1 = nearStrip ? (x < 1750 ? 1 : -1) : 0;
      tryPlace(
        x,
        z,
        bw,
        bd,
        bh,
        nearStrip ? 'casino' : z < -1860 ? 'house' : 'hotel',
        'lv',
        nearStrip ? 0xcab28a : z < -1860 ? 0xd9cbb6 : 0xa5927a,
        0.49,
        nearStrip && rand() > 0.5,
        signSide,
      );
    }
  }

  // === 4. RURAL TOWNS, FARMS & DESERT SETTLEMENTS ===
  const settlements: Array<[number, number, number, number, BuildingStyle, 'rural', number]> = [
    // Red County barns & towns
    [-220, 900, 26, 16, 'barn', 'rural', 0x7c2f29],
    [-340, 1020, 24, 15, 'barn', 'rural', 0x7c2f29],
    [180, 560, 24, 16, 'barn', 'rural', 0x7c2f29],
    [540, 580, 24, 15, 'barn', 'rural', 0x7c2f29],
    [-140, 480, 18, 14, 'house', 'rural', 0xc9b99e],
    [320, 1080, 22, 14, 'barn', 'rural', 0x7c2f29],
    // Flint County
    [-180, 1820, 24, 16, 'barn', 'rural', 0x7c2f29],
    [-320, 1860, 20, 14, 'house', 'rural', 0xc7bba5],
    // Whetstone · Angel Pine cabins
    [-1390, 2060, 18, 13, 'house', 'rural', 0x8f745a],
    [-1290, 2050, 20, 14, 'house', 'rural', 0x7f6853],
    // Tierra Robada · Bayside & El Quebrados
    [-1980, -1160, 20, 14, 'house', 'rural', 0xd6cab6],
    [-1620, -1900, 18, 13, 'house', 'rural', 0xc7b194],
    // Bone County · Fort Carson & Las Payasadas
    [400, -680, 18, 14, 'house', 'rural', 0xd1b994],
    [520, -690, 20, 14, 'house', 'rural', 0xc6ad86],
    [-140, -1600, 18, 14, 'house', 'rural', 0xbfa580],
  ];
  for (const [rx, rz, rw, rd, st, city, col] of settlements) {
    tryPlace(rx, rz, rw, rd, st === 'barn' ? 10.5 : 7.5, st, city, col, 0.48);
  }

  return out;
})();

// ---------- Pre-rendered Topographic World Map Canvas Cache ----------

let cachedTerrainCanvas: HTMLCanvasElement | null = null;

/** Generates (once) a crisp topographic + hillshaded biome bitmap matching the 3D world 1-to-1! */
export function getWorldMapCanvas(resolution = 768): HTMLCanvasElement {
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
        r = lerp(196, 162, tint);
        g = lerp(164, 114, tint);
        b = lerp(114, 78, tint);
      } else if (biome === 'mountain') {
        // Whetstone Mount Chiliad gets rocky grey-green + alpine cap; Tierra Robada stays warm rock
        if (z > 0) {
          const snow = smoothstep(118, 152, h);
          r = lerp(82, 206, snow);
          g = lerp(94, 212, snow);
          b = lerp(78, 218, snow);
        } else {
          r = 134;
          g = 104;
          b = 80;
        }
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
        r = 76;
        g = 114;
        b = 70;
      }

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

  const toPx = (wx: number) => ((wx + CITY_HALF_SIZE) / WORLD_SIZE) * resolution;
  const toPy = (wz: number) => ((wz + CITY_HALF_SIZE) / WORLD_SIZE) * resolution;
  const toSize = (m: number) => (m / WORLD_SIZE) * resolution;

  // Statewide railway loop (crisp dashed iron rail line)
  ctx.save();
  ctx.strokeStyle = 'rgba(22, 26, 32, 0.85)';
  ctx.lineWidth = Math.max(1.5, resolution / 384);
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  RAILWAY_POINTS.forEach((p, idx) => {
    if (idx === 0) ctx.moveTo(toPx(p.x), toPy(p.z));
    else ctx.lineTo(toPx(p.x), toPy(p.z));
  });
  ctx.stroke();
  ctx.restore();

  // Airport tarmac aprons (4 airports)
  ctx.fillStyle = '#4f565f';
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.lineWidth = Math.max(0.75, resolution / 768);
  for (const a of AIRPORT_APRONS) {
    ctx.fillRect(toPx(a.x0), toPy(a.z0), toSize(a.x1 - a.x0), toSize(a.z1 - a.z0));
    ctx.strokeRect(toPx(a.x0), toPy(a.z0), toSize(a.x1 - a.x0), toSize(a.z1 - a.z0));
  }

  // Hero themed casinos on map (Camel's Toe, Four Dragons, Caligula's)
  ctx.fillStyle = '#1f242e';
  ctx.strokeStyle = '#d4af5f';
  ctx.lineWidth = 1;
  ctx.fillRect(toPx(1580 - 54), toPy(-1380 - 54), toSize(108), toSize(108));
  ctx.strokeRect(toPx(1580 - 54), toPy(-1380 - 54), toSize(108), toSize(108));
  ctx.fillStyle = '#8b2626';
  ctx.fillRect(toPx(1920 - 38), toPy(-960 - 38), toSize(76), toSize(76));
  ctx.fillStyle = '#b99c6b';
  ctx.fillRect(toPx(1920 - 44), toPy(-1420 - 34), toSize(88), toSize(68));

  // Exact 1-to-1 building footprints matching the 3D skyline
  for (const b of CITY_BUILDINGS) {
    const px = toPx(b.x - b.w * 0.5);
    const py = toPy(b.z - b.d * 0.5);
    const pw = Math.max(1.2, toSize(b.w));
    const ph = Math.max(1.2, toSize(b.d));
    if (b.style === 'tower') ctx.fillStyle = '#303946';
    else if (b.style === 'casino') ctx.fillStyle = '#755b3f';
    else if (b.style === 'warehouse') ctx.fillStyle = '#3b4046';
    else if (b.style === 'mansion') ctx.fillStyle = '#c8bfb0';
    else if (b.style === 'barn') ctx.fillStyle = '#7a332b';
    else if (b.style === 'sf_row' || b.style === 'house') {
      ctx.fillStyle = `#${b.colorHex.toString(16).padStart(6, '0')}`;
    } else ctx.fillStyle = '#535b66';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(10, 14, 20, 0.45)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(px, py, pw, ph);
  }

  cachedTerrainCanvas = canvas;
  return canvas;
}
