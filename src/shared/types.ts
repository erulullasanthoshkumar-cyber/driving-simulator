export type TrackId = 'coastal' | 'alpine' | 'canyon';
export type Difficulty = 'rookie' | 'pro' | 'ace';
export type CameraMode = 'chase' | 'hood' | 'overhead';
export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface CarLivery {
  id: string;
  name: string;
  body: string;
  accent: string;
  stripe: string;
}

export const CAR_LIVERIES: CarLivery[] = [
  { id: 'crimson', name: 'Crimson', body: '#c8282b', accent: '#1e1f24', stripe: '#f4f4f1' },
  { id: 'cobalt', name: 'Cobalt', body: '#1f5bbf', accent: '#0f172a', stripe: '#f8fafc' },
  { id: 'amber', name: 'Amber', body: '#d97706', accent: '#1f2329', stripe: '#fff7ed' },
  { id: 'emerald', name: 'Emerald', body: '#16794f', accent: '#102119', stripe: '#ecfdf5' },
  { id: 'ivory', name: 'Ivory', body: '#e8e6df', accent: '#1c1d21', stripe: '#c8282b' },
  { id: 'graphite', name: 'Graphite', body: '#2c3038', accent: '#111317', stripe: '#e5a00d' },
];

export const BOT_NAMES = [
  'V. Rossi',
  'K. Sato',
  'M. Novak',
  'L. Meyer',
  'A. Duarte',
  'N. Patel',
  'C. Moreau',
  'T. Lindqvist',
];

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  nitro: boolean;
}

export const EMPTY_INPUT: InputState = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  drift: false,
  nitro: false,
};

export interface CarPhysicsState {
  id: string;
  name: string;
  liveryId: string;
  isBot: boolean;
  isHuman: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number; // radians, 0 = +Z, +PI/2 = +X
  speed: number; // signed forward speed (m/s)
  steerAngle: number; // visual wheel angle (rad)
  driftAngle: number; // visual slip/yaw offset
  drifting: boolean;
  nitro: number; // 0..100
  nitroActive: boolean;
  onOffroad: boolean;
  braking: boolean;
  wrongWay: boolean;
  lap: number; // 1-indexed active lap
  checkpoint: number; // 0..3 sector progress
  trackS: number; // arc length from start (0..totalLength)
  lateralOffset: number; // signed distance from centerline
  totalProgress: number; // monotonic race progress score
  finished: boolean;
  finishTime: number | null; // ms from race GO
  lapStartTime: number; // ms from race GO
  bestLapMs: number | null;
  lastLapMs: number | null;
  boostTimer: number; // seconds remaining from pad
  hitFlash: number; // 0..1 impact feedback
  position: number; // 1..N
  // AI fields (not sent over wire)
  aiTargetOffset?: number;
  aiLaneTimer?: number;
  aiSkill?: number;
}

export interface CompactCarSnapshot {
  id: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  h: number; // heading
  s: number; // speed
  st: number; // steerAngle
  da: number; // driftAngle
  dr: number; // drifting 0/1
  ni: number; // nitro 0..100
  na: number; // nitroActive 0/1
  br: number; // braking 0/1
  of: number; // offroad 0/1
  ww: number; // wrongWay 0/1
  la: number; // lap
  tp: number; // totalProgress
  po: number; // position
  fn: number; // finished 0/1
  ft: number | null; // finishTime
  bl: number | null; // bestLapMs
  ll: number | null; // lastLapMs
  bt: number; // boostTimer
  hf: number; // hitFlash
  ts: number; // trackS
}

export interface RoomMember {
  id: string;
  name: string;
  liveryId: string;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
}

export interface RoomSettings {
  trackId: TrackId;
  laps: number;
  fillBots: boolean;
  difficulty: Difficulty;
  maxCars: number;
}

export interface RoomStatePayload {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  members: RoomMember[];
  countdownRemainingMs: number;
  raceElapsedMs: number;
}

export interface RaceResultEntry {
  id: string;
  name: string;
  liveryId: string;
  isBot: boolean;
  position: number;
  finished: boolean;
  finishTimeMs: number | null;
  bestLapMs: number | null;
  gapMs: number | null;
}

export interface TrackSummary {
  id: TrackId;
  name: string;
  region: string;
  lengthLabel: string;
  surface: string;
  accentHex: string;
}

// Client -> Server WebSocket messages
export type ClientMessage =
  | { type: 'room:create'; name: string; liveryId: string; settings?: Partial<RoomSettings> }
  | { type: 'room:join'; code: string; name: string; liveryId: string; playerId?: string }
  | { type: 'room:leave' }
  | { type: 'room:update_profile'; name?: string; liveryId?: string }
  | { type: 'room:toggle_ready' }
  | { type: 'room:update_settings'; settings: Partial<RoomSettings> }
  | { type: 'room:start' }
  | { type: 'room:return_lobby' }
  | { type: 'race:input'; input: InputState; seq: number }
  | { type: 'race:reset_car' }
  | { type: 'ping'; t: number };

// Server -> Client WebSocket messages
export type ServerMessage =
  | { type: 'room:joined'; playerId: string; room: RoomStatePayload }
  | { type: 'room:state'; room: RoomStatePayload }
  | { type: 'room:error'; message: string }
  | {
      type: 'race:start';
      room: RoomStatePayload;
      startAtMs: number; // server wall time when countdown finishes
      cars: CompactCarSnapshot[];
      roster: RoomMember[];
    }
  | {
      type: 'race:snapshot';
      serverTime: number;
      phase: RoomPhase;
      countdownRemainingMs: number;
      raceElapsedMs: number;
      cars: CompactCarSnapshot[];
      lastAckSeq: number;
    }
  | {
      type: 'race:event';
      event:
        | { kind: 'collision'; x: number; z: number; intensity: number }
        | { kind: 'lap'; carId: string; lap: number; lapMs: number }
        | { kind: 'finish'; carId: string; position: number; finishTimeMs: number }
        | { kind: 'boost'; carId: string };
    }
  | { type: 'race:results'; results: RaceResultEntry[]; room: RoomStatePayload }
  | { type: 'pong'; t: number; serverTime: number };
