import type { BiomeId, TrafficKind } from './types.ts';

export type DriverPersonalityId = 'cautious' | 'normal' | 'confident' | 'commercial';

export interface DriverPersonality {
  id: DriverPersonalityId;
  accelMult: number;
  speedMult: number;
  timeGapSec: number; // following distance time headway
  minGapM: number;
}

export const DRIVER_PERSONALITIES: Record<DriverPersonalityId, DriverPersonality> = {
  cautious: { id: 'cautious', accelMult: 0.75, speedMult: 0.88, timeGapSec: 2.4, minGapM: 3.5 },
  normal: { id: 'normal', accelMult: 1.0, speedMult: 1.0, timeGapSec: 1.65, minGapM: 2.5 },
  confident: { id: 'confident', accelMult: 1.2, speedMult: 1.12, timeGapSec: 1.3, minGapM: 2.2 },
  commercial: { id: 'commercial', accelMult: 0.82, speedMult: 0.92, timeGapSec: 2.2, minGapM: 4.5 },
};

export interface NpcVehicleData {
  kind: TrafficKind;
  name: string;
  halfWidth: number;
  halfLength: number;
  height: number;
  massKg: number;
  wheelRadius: number;
  citySpeedMs: number;
  highwaySpeedMs: number;
  maxSpeedMs: number;
  accelMs2: number; // comfortable acceleration
  brakeMs2: number; // comfortable deceleration
  isEmergency?: boolean;
  isArticulated?: boolean;
  isTwoWheeler?: boolean;
  colorPalette: number[];
}

export const NPC_VEHICLE_DATA: Record<TrafficKind, NpcVehicleData> = {
  hatchback: {
    kind: 'hatchback',
    name: 'Hatchback',
    halfWidth: 0.9,
    halfLength: 2.0,
    height: 1.48,
    massKg: 1180,
    wheelRadius: 0.31,
    citySpeedMs: 12.5,
    highwaySpeedMs: 25,
    maxSpeedMs: 46,
    accelMs2: 2.4,
    brakeMs2: 3.2,
    colorPalette: [0x2f5a8c, 0xa83b3b, 0xc7ccd1, 0x3b4148, 0x4b745d, 0xd4c38d],
  },
  sedan: {
    kind: 'sedan',
    name: 'Sedan',
    halfWidth: 0.96,
    halfLength: 2.36,
    height: 1.46,
    massKg: 1480,
    wheelRadius: 0.33,
    citySpeedMs: 13.5,
    highwaySpeedMs: 28,
    maxSpeedMs: 56,
    accelMs2: 2.5,
    brakeMs2: 3.2,
    colorPalette: [0x2a313a, 0x7b828b, 0x454c54, 0x5c262a, 0x223244, 0xb8bdc4, 0x3b3f3d],
  },
  coupe: {
    kind: 'coupe',
    name: 'Coupe',
    halfWidth: 0.98,
    halfLength: 2.2,
    height: 1.32,
    massKg: 1420,
    wheelRadius: 0.33,
    citySpeedMs: 14.5,
    highwaySpeedMs: 31,
    maxSpeedMs: 64,
    accelMs2: 3.4,
    brakeMs2: 3.6,
    colorPalette: [0x6e2026, 0x1e40af, 0x2b3036, 0x9fa6b0, 0x3f4f44],
  },
  convertible: {
    kind: 'convertible',
    name: 'Convertible',
    halfWidth: 0.98,
    halfLength: 2.22,
    height: 1.28,
    massKg: 1490,
    wheelRadius: 0.33,
    citySpeedMs: 14,
    highwaySpeedMs: 29,
    maxSpeedMs: 62,
    accelMs2: 3.2,
    brakeMs2: 3.5,
    colorPalette: [0x99242d, 0xd8dce0, 0x1d4e6e, 0x8f7a53, 0x22262b],
  },
  wagon: {
    kind: 'wagon',
    name: 'Station Wagon',
    halfWidth: 0.97,
    halfLength: 2.48,
    height: 1.54,
    massKg: 1620,
    wheelRadius: 0.34,
    citySpeedMs: 13,
    highwaySpeedMs: 27,
    maxSpeedMs: 52,
    accelMs2: 2.2,
    brakeMs2: 3.0,
    colorPalette: [0x3d4f49, 0x5c636b, 0x2c3645, 0x725949, 0xb2b8bf],
  },
  suv: {
    kind: 'suv',
    name: 'SUV',
    halfWidth: 1.1,
    halfLength: 2.58,
    height: 1.88,
    massKg: 2220,
    wheelRadius: 0.39,
    citySpeedMs: 12.5,
    highwaySpeedMs: 26,
    maxSpeedMs: 52,
    accelMs2: 2.1,
    brakeMs2: 2.8,
    colorPalette: [0x1c2229, 0x565d66, 0x343d46, 0x4a4640, 0x283530, 0x8c929a],
  },
  offroad_suv: {
    kind: 'offroad_suv',
    name: 'Off-Road SUV',
    halfWidth: 1.14,
    halfLength: 2.55,
    height: 2.04,
    massKg: 2450,
    wheelRadius: 0.44,
    citySpeedMs: 11.8,
    highwaySpeedMs: 24,
    maxSpeedMs: 46,
    accelMs2: 2.0,
    brakeMs2: 2.6,
    colorPalette: [0x5b634b, 0x8f734c, 0x35393c, 0x6b352c, 0xb4aa95],
  },
  sports: {
    kind: 'sports',
    name: 'Sports Car',
    halfWidth: 1.04,
    halfLength: 2.28,
    height: 1.28,
    massKg: 1410,
    wheelRadius: 0.34,
    citySpeedMs: 15.5,
    highwaySpeedMs: 34,
    maxSpeedMs: 78,
    accelMs2: 4.1,
    brakeMs2: 4.0,
    colorPalette: [0x9e1b24, 0x1d4ed8, 0x33363b, 0xcbd5e1, 0xd97706],
  },
  supercar: {
    kind: 'supercar',
    name: 'Supercar',
    halfWidth: 1.08,
    halfLength: 2.38,
    height: 1.16,
    massKg: 1360,
    wheelRadius: 0.35,
    citySpeedMs: 16,
    highwaySpeedMs: 37,
    maxSpeedMs: 92,
    accelMs2: 5.0,
    brakeMs2: 4.6,
    colorPalette: [0xb91c1c, 0xeab308, 0x0284c7, 0x111827, 0xe5e7eb],
  },
  pickup: {
    kind: 'pickup',
    name: 'Pickup Truck',
    halfWidth: 1.08,
    halfLength: 2.86,
    height: 1.92,
    massKg: 2380,
    wheelRadius: 0.41,
    citySpeedMs: 12.2,
    highwaySpeedMs: 25,
    maxSpeedMs: 48,
    accelMs2: 1.9,
    brakeMs2: 2.6,
    colorPalette: [0x7a2b28, 0x263f5c, 0x626a73, 0xc8ccd0, 0x3d483a],
  },
  van: {
    kind: 'van',
    name: 'Delivery Van',
    halfWidth: 1.06,
    halfLength: 2.82,
    height: 2.42,
    massKg: 2650,
    wheelRadius: 0.37,
    citySpeedMs: 11.4,
    highwaySpeedMs: 23,
    maxSpeedMs: 40,
    accelMs2: 1.5,
    brakeMs2: 2.3,
    colorPalette: [0xd4d8dc, 0x8b939c, 0x2d4866, 0xa8b0b8],
  },
  taxi: {
    kind: 'taxi',
    name: 'Taxi',
    halfWidth: 0.98,
    halfLength: 2.38,
    height: 1.54,
    massKg: 1580,
    wheelRadius: 0.33,
    citySpeedMs: 13.8,
    highwaySpeedMs: 27,
    maxSpeedMs: 52,
    accelMs2: 2.4,
    brakeMs2: 3.1,
    colorPalette: [0xc79d38, 0xb88f30],
  },
  bus: {
    kind: 'bus',
    name: 'City Bus',
    halfWidth: 1.28,
    halfLength: 5.4,
    height: 3.15,
    massKg: 14200,
    wheelRadius: 0.48,
    citySpeedMs: 10.5,
    highwaySpeedMs: 20,
    maxSpeedMs: 26,
    accelMs2: 1.1,
    brakeMs2: 1.8,
    colorPalette: [0x2a5782, 0x38664e, 0x8a4236, 0xb4b8be],
  },
  school_bus: {
    kind: 'school_bus',
    name: 'School Bus',
    halfWidth: 1.25,
    halfLength: 4.9,
    height: 3.05,
    massKg: 10800,
    wheelRadius: 0.46,
    citySpeedMs: 10.2,
    highwaySpeedMs: 19,
    maxSpeedMs: 24,
    accelMs2: 1.15,
    brakeMs2: 1.8,
    colorPalette: [0xd9a124],
  },
  coach: {
    kind: 'coach',
    name: 'Intercity Coach',
    halfWidth: 1.28,
    halfLength: 6.1,
    height: 3.55,
    massKg: 16800,
    wheelRadius: 0.5,
    citySpeedMs: 11.5,
    highwaySpeedMs: 24,
    maxSpeedMs: 30,
    accelMs2: 1.1,
    brakeMs2: 1.8,
    colorPalette: [0xd2d7dd, 0x2f435a, 0x6b2833],
  },
  truck: {
    kind: 'truck',
    name: 'Box Truck',
    halfWidth: 1.36,
    halfLength: 4.18,
    height: 3.3,
    massKg: 9800,
    wheelRadius: 0.48,
    citySpeedMs: 10.8,
    highwaySpeedMs: 21,
    maxSpeedMs: 30,
    accelMs2: 1.0,
    brakeMs2: 1.9,
    colorPalette: [0x9da3aa, 0x676f78, 0x404750, 0x2e3b47],
  },
  semi_truck: {
    kind: 'semi_truck',
    name: 'Semi Truck',
    halfWidth: 1.38,
    halfLength: 7.4,
    height: 3.85,
    massKg: 28000,
    wheelRadius: 0.5,
    citySpeedMs: 9.8,
    highwaySpeedMs: 22,
    maxSpeedMs: 29,
    accelMs2: 0.78,
    brakeMs2: 1.65,
    isArticulated: true,
    colorPalette: [0x263547, 0x70262a, 0x2f3b35, 0x5c646d],
  },
  tanker: {
    kind: 'tanker',
    name: 'Fuel Tanker',
    halfWidth: 1.36,
    halfLength: 5.2,
    height: 3.35,
    massKg: 22000,
    wheelRadius: 0.5,
    citySpeedMs: 9.6,
    highwaySpeedMs: 20,
    maxSpeedMs: 27,
    accelMs2: 0.85,
    brakeMs2: 1.6,
    colorPalette: [0xb4bcc4, 0x8f98a2],
  },
  mixer: {
    kind: 'mixer',
    name: 'Concrete Mixer',
    halfWidth: 1.34,
    halfLength: 4.35,
    height: 3.45,
    massKg: 18500,
    wheelRadius: 0.49,
    citySpeedMs: 9.2,
    highwaySpeedMs: 18,
    maxSpeedMs: 24,
    accelMs2: 0.85,
    brakeMs2: 1.65,
    colorPalette: [0xc48b2d, 0x9aa2ab],
  },
  police: {
    kind: 'police',
    name: 'Police Cruiser',
    halfWidth: 0.99,
    halfLength: 2.4,
    height: 1.56,
    massKg: 1780,
    wheelRadius: 0.34,
    citySpeedMs: 16.5,
    highwaySpeedMs: 32,
    maxSpeedMs: 62,
    accelMs2: 3.4,
    brakeMs2: 3.8,
    isEmergency: true,
    colorPalette: [0x141920],
  },
  ambulance: {
    kind: 'ambulance',
    name: 'Ambulance',
    halfWidth: 1.18,
    halfLength: 3.05,
    height: 2.75,
    massKg: 4200,
    wheelRadius: 0.4,
    citySpeedMs: 14.5,
    highwaySpeedMs: 27,
    maxSpeedMs: 44,
    accelMs2: 2.1,
    brakeMs2: 2.7,
    isEmergency: true,
    colorPalette: [0xdce0e5],
  },
  fire_engine: {
    kind: 'fire_engine',
    name: 'Fire Engine',
    halfWidth: 1.32,
    halfLength: 4.5,
    height: 3.25,
    massKg: 15500,
    wheelRadius: 0.48,
    citySpeedMs: 13.5,
    highwaySpeedMs: 24,
    maxSpeedMs: 34,
    accelMs2: 1.45,
    brakeMs2: 2.2,
    isEmergency: true,
    colorPalette: [0xa61e26],
  },
  motorcycle: {
    kind: 'motorcycle',
    name: 'Motorcycle',
    halfWidth: 0.45,
    halfLength: 1.08,
    height: 1.35,
    massKg: 260,
    wheelRadius: 0.31,
    citySpeedMs: 14.5,
    highwaySpeedMs: 30,
    maxSpeedMs: 68,
    accelMs2: 4.2,
    brakeMs2: 3.8,
    isTwoWheeler: true,
    colorPalette: [0x9e1b24, 0x1d4ed8, 0x1f2937, 0xd97706],
  },
  bicycle: {
    kind: 'bicycle',
    name: 'Bicycle',
    halfWidth: 0.38,
    halfLength: 0.92,
    height: 1.45,
    massKg: 95,
    wheelRadius: 0.34,
    citySpeedMs: 5.5,
    highwaySpeedMs: 6.5,
    maxSpeedMs: 8.5,
    accelMs2: 1.1,
    brakeMs2: 2.2,
    isTwoWheeler: true,
    colorPalette: [0x2a6f97, 0xa83b3b, 0x4b745d, 0x565d66],
  },
  tractor: {
    kind: 'tractor',
    name: 'Farm Tractor',
    halfWidth: 1.16,
    halfLength: 2.15,
    height: 2.75,
    massKg: 5400,
    wheelRadius: 0.56,
    citySpeedMs: 7.2,
    highwaySpeedMs: 10.5,
    maxSpeedMs: 12.5,
    accelMs2: 1.0,
    brakeMs2: 2.0,
    colorPalette: [0x2f6b3c, 0xa62626, 0x26528f],
  },
};

export const TRAFFIC_WEIGHTS_BY_BIOME: Record<string, Array<[TrafficKind, number]>> = {
  city: [
    ['sedan', 20],
    ['hatchback', 14],
    ['suv', 12],
    ['taxi', 9],
    ['van', 7],
    ['coupe', 5],
    ['convertible', 4],
    ['wagon', 4],
    ['bus', 5],
    ['school_bus', 2],
    ['motorcycle', 5],
    ['bicycle', 2],
    ['pickup', 4],
    ['sports', 2],
    ['supercar', 1],
    ['police', 2],
    ['ambulance', 1],
    ['fire_engine', 1],
  ],
  industrial: [
    ['truck', 18],
    ['semi_truck', 14],
    ['tanker', 8],
    ['mixer', 7],
    ['van', 14],
    ['pickup', 12],
    ['sedan', 12],
    ['suv', 8],
    ['police', 2],
    ['fire_engine', 2],
    ['bus', 3],
  ],
  rural: [
    ['pickup', 22],
    ['offroad_suv', 16],
    ['suv', 14],
    ['sedan', 14],
    ['wagon', 8],
    ['tractor', 8],
    ['truck', 6],
    ['coach', 4],
    ['van', 4],
    ['motorcycle', 4],
  ],
  highway: [
    ['sedan', 22],
    ['suv', 18],
    ['hatchback', 8],
    ['semi_truck', 12],
    ['truck', 9],
    ['tanker', 4],
    ['coach', 5],
    ['van', 6],
    ['pickup', 6],
    ['sports', 4],
    ['supercar', 1],
    ['motorcycle', 3],
    ['police', 2],
  ],
};

export function pickTrafficKindForBiome(biome: BiomeId): TrafficKind {
  const bucketKey =
    biome === 'los_santos' || biome === 'san_fierro' || biome === 'las_venturas' || biome === 'airport'
      ? 'city'
      : biome === 'industrial'
        ? 'industrial'
        : biome === 'countryside' || biome === 'forest' || biome === 'mountain' || biome === 'desert' || biome === 'lakebed'
          ? 'rural'
          : 'highway';
  const weights = TRAFFIC_WEIGHTS_BY_BIOME[bucketKey];
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i][1];
  let r = Math.random() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i][1];
    if (r <= 0) return weights[i][0];
  }
  return 'sedan';
}

export function pickPersonalityForKind(kind: TrafficKind): DriverPersonality {
  if (
    kind === 'bus' ||
    kind === 'school_bus' ||
    kind === 'coach' ||
    kind === 'truck' ||
    kind === 'semi_truck' ||
    kind === 'tanker' ||
    kind === 'mixer' ||
    kind === 'tractor'
  ) {
    return DRIVER_PERSONALITIES.commercial;
  }
  if (kind === 'sports' || kind === 'supercar' || kind === 'police' || kind === 'ambulance' || kind === 'motorcycle') {
    return DRIVER_PERSONALITIES.confident;
  }
  if (kind === 'bicycle' || kind === 'wagon') {
    return DRIVER_PERSONALITIES.cautious;
  }
  const roll = Math.random();
  if (roll < 0.22) return DRIVER_PERSONALITIES.cautious;
  if (roll > 0.78) return DRIVER_PERSONALITIES.confident;
  return DRIVER_PERSONALITIES.normal;
}
