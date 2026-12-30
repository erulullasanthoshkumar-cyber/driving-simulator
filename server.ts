import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  computeBotInput,
  createCarState,
  resetCarToTrack,
  resolveCarCollisions,
  stepCarPhysics,
  toCompactSnapshot,
  updateStandings,
  type PhysicsEvent,
} from './src/shared/physics.ts';
import { getTrack } from './src/shared/tracks.ts';
import {
  BOT_NAMES,
  CAR_LIVERIES,
  EMPTY_INPUT,
  type CarPhysicsState,
  type ClientMessage,
  type Difficulty,
  type InputState,
  type RaceResultEntry,
  type RoomMember,
  type RoomPhase,
  type RoomSettings,
  type RoomStatePayload,
  type ServerMessage,
  type TrackId,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICK_MS = 50; // 20 Hz network broadcast
const PHYSICS_SUBSTEP = 0.025; // 40 Hz physics accuracy
const COUNTDOWN_MS = 3400;
const POST_FIRST_FINISH_GRACE_MS = 18000;
const VALID_TRACKS = new Set<TrackId>(['coastal', 'alpine', 'canyon']);
const VALID_DIFFICULTIES = new Set<Difficulty>(['rookie', 'pro', 'ace']);
const VALID_LIVERIES = new Set<string>(CAR_LIVERIES.map((l) => l.id));

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
  lastSeq: number;
  input: InputState;
}

interface RoomPlayer {
  id: string;
  name: string;
  liveryId: string;
  ready: boolean;
  connected: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
  input: InputState;
  lastSeq: number;
}

interface Room {
  code: string;
  phase: RoomPhase;
  hostId: string;
  settings: RoomSettings;
  players: Map<string, RoomPlayer>;
  cars: CarPhysicsState[];
  countdownEndMs: number;
  raceStartMs: number;
  firstFinishAtMs: number | null;
  results: RaceResultEntry[];
  createdAt: number;
}

const rooms = new Map<string, Room>();
const clients = new Map<WebSocket, ConnectedClient>();

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.trim().replace(/[^\w\s.-]/g, '').slice(0, 16);
  return cleaned || 'Driver';
}

function sanitizeLivery(raw: unknown): string {
  if (typeof raw === 'string' && VALID_LIVERIES.has(raw)) return raw;
  return CAR_LIVERIES[0].id;
}

function pickUniqueLivery(used: Set<string>, preferred: string): string {
  if (!used.has(preferred) && VALID_LIVERIES.has(preferred)) return preferred;
  for (const l of CAR_LIVERIES) {
    if (!used.has(l.id)) return l.id;
  }
  return preferred;
}

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
}

function sanitizeSettings(
  current: RoomSettings,
  patch?: Partial<RoomSettings>,
): RoomSettings {
  if (!patch) return current;
  return {
    trackId: patch.trackId && VALID_TRACKS.has(patch.trackId) ? patch.trackId : current.trackId,
    laps:
      typeof patch.laps === 'number' && Number.isFinite(patch.laps)
        ? Math.max(1, Math.min(8, Math.round(patch.laps)))
        : current.laps,
    fillBots: typeof patch.fillBots === 'boolean' ? patch.fillBots : current.fillBots,
    difficulty:
      patch.difficulty && VALID_DIFFICULTIES.has(patch.difficulty)
        ? patch.difficulty
        : current.difficulty,
    maxCars: 6,
  };
}

function sanitizeInput(raw: unknown): InputState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_INPUT };
  const obj = raw as Record<string, unknown>;
  return {
    throttle: Boolean(obj.throttle),
    brake: Boolean(obj.brake),
    left: Boolean(obj.left),
    right: Boolean(obj.right),
    drift: Boolean(obj.drift),
    nitro: Boolean(obj.nitro),
  };
}

function buildRoomMembers(room: Room): RoomMember[] {
  const list: RoomMember[] = [];
  for (const p of room.players.values()) {
    list.push({
      id: p.id,
      name: p.name,
      liveryId: p.liveryId,
      isBot: false,
      isHost: p.id === room.hostId,
      ready: p.ready || p.id === room.hostId,
      connected: p.connected,
    });
  }
  if (room.phase !== 'lobby') {
    for (const c of room.cars) {
      if (c.isBot) {
        list.push({
          id: c.id,
          name: c.name,
          liveryId: c.liveryId,
          isBot: true,
          isHost: false,
          ready: true,
          connected: true,
        });
      }
    }
  }
  return list;
}

function buildRoomPayload(room: Room, now = Date.now()): RoomStatePayload {
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    settings: { ...room.settings },
    members: buildRoomMembers(room),
    countdownRemainingMs:
      room.phase === 'countdown' ? Math.max(0, room.countdownEndMs - now) : 0,
    raceElapsedMs:
      room.phase === 'racing' || room.phase === 'finished'
        ? Math.max(0, now - room.raceStartMs)
        : 0,
  };
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastToRoom(room: Room, msg: ServerMessage): void {
  const raw = JSON.stringify(msg);
  for (const client of clients.values()) {
    if (client.roomCode === room.code && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(raw);
    }
  }
}

function startRaceForRoom(room: Room): void {
  const track = getTrack(room.settings.trackId);
  const now = Date.now();
  room.phase = 'countdown';
  room.countdownEndMs = now + COUNTDOWN_MS;
  room.raceStartMs = room.countdownEndMs;
  room.firstFinishAtMs = null;
  room.results = [];
  room.cars = [];

  const usedLiveries = new Set<string>();
  let slot = 0;

  // Add connected human players first
  for (const p of room.players.values()) {
    const livery = pickUniqueLivery(usedLiveries, p.liveryId);
    p.liveryId = livery;
    usedLiveries.add(livery);
    p.input = { ...EMPTY_INPUT };
    const car = createCarState(track, slot++, {
      id: p.id,
      name: p.name,
      liveryId: livery,
      isBot: false,
      isHuman: true,
    });
    room.cars.push(car);
  }

  // Fill remaining grid slots with smart bots if enabled
  const desiredCount = room.settings.fillBots ? room.settings.maxCars : room.cars.length;
  let botIdx = 0;
  while (room.cars.length < desiredCount && room.cars.length < room.settings.maxCars) {
    const livery = pickUniqueLivery(usedLiveries, CAR_LIVERIES[slot % CAR_LIVERIES.length].id);
    usedLiveries.add(livery);
    const botName = BOT_NAMES[botIdx % BOT_NAMES.length];
    botIdx++;
    room.cars.push(
      createCarState(track, slot++, {
        id: `bot-${botIdx}`,
        name: botName,
        liveryId: livery,
        isBot: true,
        isHuman: false,
        difficulty: room.settings.difficulty,
      }),
    );
  }

  updateStandings(room.cars);

  const payload = buildRoomPayload(room, now);
  broadcastToRoom(room, {
    type: 'race:start',
    room: payload,
    startAtMs: room.raceStartMs,
    cars: room.cars.map(toCompactSnapshot),
    roster: payload.members,
  });
}

function finalizeRace(room: Room): void {
  if (room.phase === 'finished') return;
  room.phase = 'finished';
  updateStandings(room.cars);
  const sorted = [...room.cars].sort((a, b) => a.position - b.position);
  const leaderFinish = sorted.find((c) => c.finished && c.finishTime !== null)?.finishTime ?? null;

  room.results = sorted.map((c) => ({
    id: c.id,
    name: c.name,
    liveryId: c.liveryId,
    isBot: c.isBot,
    position: c.position,
    finished: c.finished,
    finishTimeMs: c.finishTime,
    bestLapMs: c.bestLapMs,
    gapMs:
      c.finished && c.finishTime !== null && leaderFinish !== null
        ? Math.max(0, c.finishTime - leaderFinish)
        : null,
  }));

  broadcastToRoom(room, {
    type: 'race:results',
    results: room.results,
    room: buildRoomPayload(room),
  });
}

function removePlayerFromRoom(room: Room, playerId: string, immediate: boolean): void {
  const player = room.players.get(playerId);
  if (!player) return;

  if (player.disconnectTimer) {
    clearTimeout(player.disconnectTimer);
    player.disconnectTimer = null;
  }

  const doDelete = () => {
    room.players.delete(playerId);
    // Transfer host to next connected human
    if (room.hostId === playerId) {
      const nextHost = [...room.players.values()].find((p) => p.connected) ?? [...room.players.values()][0];
      if (nextHost) {
        room.hostId = nextHost.id;
        nextHost.ready = true;
      }
    }
    if (room.players.size === 0) {
      rooms.delete(room.code);
      return;
    }
    broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
  };

  if (immediate) {
    doDelete();
  } else {
    player.connected = false;
    broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
    player.disconnectTimer = setTimeout(() => {
      if (!player.connected) {
        doDelete();
      }
    }, 15000);
  }
}

function handleMessage(client: ConnectedClient, msg: ClientMessage): void {
  switch (msg.type) {
    case 'ping': {
      send(client.ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
      return;
    }

    case 'room:create': {
      if (client.roomCode) {
        const prev = rooms.get(client.roomCode);
        if (prev) removePlayerFromRoom(prev, client.id, true);
        client.roomCode = null;
      }

      const code = generateRoomCode();
      const playerId = crypto.randomUUID();
      client.id = playerId;
      client.roomCode = code;
      client.lastSeq = 0;

      const defaultSettings: RoomSettings = {
        trackId: 'coastal',
        laps: 3,
        fillBots: true,
        difficulty: 'pro',
        maxCars: 6,
      };
      const settings = sanitizeSettings(defaultSettings, msg.settings);
      const player: RoomPlayer = {
        id: playerId,
        name: sanitizeName(msg.name),
        liveryId: sanitizeLivery(msg.liveryId),
        ready: true,
        connected: true,
        disconnectTimer: null,
        input: { ...EMPTY_INPUT },
        lastSeq: 0,
      };
      const room: Room = {
        code,
        phase: 'lobby',
        hostId: playerId,
        settings,
        players: new Map([[playerId, player]]),
        cars: [],
        countdownEndMs: 0,
        raceStartMs: 0,
        firstFinishAtMs: null,
        results: [],
        createdAt: Date.now(),
      };
      rooms.set(code, room);
      send(client.ws, {
        type: 'room:joined',
        playerId,
        room: buildRoomPayload(room),
      });
      return;
    }

    case 'room:join': {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        send(client.ws, { type: 'room:error', message: `Room "${code || '?'}" not found.` });
        return;
      }

      // Support reconnecting into an existing player slot
      if (msg.playerId && room.players.has(msg.playerId)) {
        const existing = room.players.get(msg.playerId)!;
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = null;
        }
        existing.connected = true;
        client.id = existing.id;
        client.roomCode = room.code;
        send(client.ws, {
          type: 'room:joined',
          playerId: existing.id,
          room: buildRoomPayload(room),
        });
        broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
        if (room.phase === 'countdown' || room.phase === 'racing') {
          const payload = buildRoomPayload(room);
          send(client.ws, {
            type: 'race:start',
            room: payload,
            startAtMs: room.raceStartMs,
            cars: room.cars.map(toCompactSnapshot),
            roster: payload.members,
          });
        } else if (room.phase === 'finished') {
          send(client.ws, {
            type: 'race:results',
            results: room.results,
            room: buildRoomPayload(room),
          });
        }
        return;
      }

      if (room.phase !== 'lobby') {
        send(client.ws, { type: 'room:error', message: 'Race already in progress. Try again after it finishes.' });
        return;
      }
      if (room.players.size >= room.settings.maxCars) {
        send(client.ws, { type: 'room:error', message: 'This room is full (6/6 drivers).' });
        return;
      }

      if (client.roomCode && client.roomCode !== room.code) {
        const prev = rooms.get(client.roomCode);
        if (prev) removePlayerFromRoom(prev, client.id, true);
      }

      const usedLiveries = new Set<string>([...room.players.values()].map((p) => p.liveryId));
      const playerId = crypto.randomUUID();
      client.id = playerId;
      client.roomCode = room.code;
      client.lastSeq = 0;

      const player: RoomPlayer = {
        id: playerId,
        name: sanitizeName(msg.name),
        liveryId: pickUniqueLivery(usedLiveries, sanitizeLivery(msg.liveryId)),
        ready: true,
        connected: true,
        disconnectTimer: null,
        input: { ...EMPTY_INPUT },
        lastSeq: 0,
      };
      room.players.set(playerId, player);

      const payload = buildRoomPayload(room);
      send(client.ws, { type: 'room:joined', playerId, room: payload });
      broadcastToRoom(room, { type: 'room:state', room: payload });
      return;
    }

    case 'room:leave': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      client.roomCode = null;
      if (room) removePlayerFromRoom(room, client.id, true);
      return;
    }

    case 'room:update_profile': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'lobby') return;
      const player = room.players.get(client.id);
      if (!player) return;
      if (msg.name !== undefined) player.name = sanitizeName(msg.name);
      if (msg.liveryId !== undefined) player.liveryId = sanitizeLivery(msg.liveryId);
      broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
      return;
    }

    case 'room:toggle_ready': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'lobby') return;
      const player = room.players.get(client.id);
      if (!player || player.id === room.hostId) return;
      player.ready = !player.ready;
      broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
      return;
    }

    case 'room:update_settings': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'lobby' || room.hostId !== client.id) return;
      room.settings = sanitizeSettings(room.settings, msg.settings);
      broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
      return;
    }

    case 'room:start': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id) return;
      if (room.phase !== 'lobby' && room.phase !== 'finished') return;
      startRaceForRoom(room);
      return;
    }

    case 'room:return_lobby': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.hostId !== client.id) return;
      room.phase = 'lobby';
      room.cars = [];
      room.results = [];
      room.firstFinishAtMs = null;
      broadcastToRoom(room, { type: 'room:state', room: buildRoomPayload(room) });
      return;
    }

    case 'race:input': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room) return;
      const player = room.players.get(client.id);
      if (!player) return;
      const seq = typeof msg.seq === 'number' && Number.isFinite(msg.seq) ? msg.seq : 0;
      if (seq >= player.lastSeq) {
        player.lastSeq = seq;
        player.input = sanitizeInput(msg.input);
      }
      return;
    }

    case 'race:reset_car': {
      if (!client.roomCode) return;
      const room = rooms.get(client.roomCode);
      if (!room || room.phase !== 'racing') return;
      const car = room.cars.find((c) => c.id === client.id);
      if (!car) return;
      resetCarToTrack(getTrack(room.settings.trackId), car);
      return;
    }
  }
}

// Server-authoritative 20 Hz simulation loop
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase !== 'countdown' && room.phase !== 'racing') continue;

    if (room.phase === 'countdown' && now >= room.countdownEndMs) {
      room.phase = 'racing';
      room.raceStartMs = now;
    }

    const canDrive = room.phase === 'racing';
    const track = getTrack(room.settings.trackId);
    const events: PhysicsEvent[] = [];
    const raceElapsedMs = canDrive ? Math.max(0, now - room.raceStartMs) : 0;

    // Step in 2 x 25ms substeps for crisp, stable collisions
    const totalDt = TICK_MS / 1000;
    const steps = 2;
    const subDt = totalDt / steps;
    for (let s = 0; s < steps; s++) {
      const subElapsed = raceElapsedMs + s * subDt * 1000;
      for (const car of room.cars) {
        let input: InputState = EMPTY_INPUT;
        if (canDrive) {
          if (car.isBot) {
            input = computeBotInput(track, car, room.cars, subDt, room.settings.difficulty);
          } else {
            const p = room.players.get(car.id);
            input = p && p.connected ? p.input : EMPTY_INPUT;
          }
        }
        stepCarPhysics(
          track,
          car,
          input,
          subDt,
          subElapsed,
          room.settings.laps,
          canDrive,
          events,
        );
      }
      resolveCarCollisions(room.cars, events);
      updateStandings(room.cars);
    }

    // Track finish condition
    if (canDrive) {
      const anyFinished = room.cars.some((c) => c.finished);
      if (anyFinished && room.firstFinishAtMs === null) {
        room.firstFinishAtMs = now;
      }
      const humanCars = room.cars.filter((c) => !c.isBot);
      const allHumansFinished = humanCars.length > 0 && humanCars.every((c) => c.finished);
      const graceExpired =
        room.firstFinishAtMs !== null && now - room.firstFinishAtMs >= POST_FIRST_FINISH_GRACE_MS;

      if (allHumansFinished || graceExpired) {
        finalizeRace(room);
      }
    }

    // Broadcast key events (collisions, laps, boosts, finishes)
    for (const ev of events) {
      if (ev.kind === 'collision' && ev.x !== undefined && ev.z !== undefined) {
        broadcastToRoom(room, {
          type: 'race:event',
          event: { kind: 'collision', x: ev.x, z: ev.z, intensity: ev.intensity ?? 0.5 },
        });
      } else if (ev.kind === 'lap' && ev.carId && ev.lap !== undefined && ev.lapMs !== undefined) {
        broadcastToRoom(room, {
          type: 'race:event',
          event: { kind: 'lap', carId: ev.carId, lap: ev.lap, lapMs: ev.lapMs },
        });
      } else if (ev.kind === 'boost' && ev.carId) {
        broadcastToRoom(room, {
          type: 'race:event',
          event: { kind: 'boost', carId: ev.carId },
        });
      } else if (
        ev.kind === 'finish' &&
        ev.carId &&
        ev.position !== undefined &&
        ev.finishTimeMs !== undefined
      ) {
        broadcastToRoom(room, {
          type: 'race:event',
          event: {
            kind: 'finish',
            carId: ev.carId,
            position: ev.position,
            finishTimeMs: ev.finishTimeMs,
          },
        });
      }
    }

    // Per-client snapshot with lastAckSeq
    const snapshots = room.cars.map(toCompactSnapshot);
    const countdownRemainingMs =
      room.phase === 'countdown' ? Math.max(0, room.countdownEndMs - now) : 0;

    for (const client of clients.values()) {
      if (client.roomCode !== room.code || client.ws.readyState !== WebSocket.OPEN) continue;
      const p = room.players.get(client.id);
      send(client.ws, {
        type: 'race:snapshot',
        serverTime: now,
        phase: room.phase,
        countdownRemainingMs,
        raceElapsedMs,
        cars: snapshots,
        lastAckSeq: p?.lastSeq ?? 0,
      });
    }
  }
}, TICK_MS);

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Room not found' });
      return;
    }
    res.json({
      ok: true,
      code: room.code,
      phase: room.phase,
      trackId: room.settings.trackId,
      players: room.players.size,
      maxCars: room.settings.maxCars,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const client: ConnectedClient = {
      id: crypto.randomUUID(),
      ws,
      roomCode: null,
      lastSeq: 0,
      input: { ...EMPTY_INPUT },
    };
    clients.set(ws, client);

    ws.on('message', (data) => {
      try {
        const parsed = JSON.parse(String(data)) as ClientMessage;
        if (parsed && typeof parsed.type === 'string') {
          handleMessage(client, parsed);
        }
      } catch {
        // Ignore malformed packets
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      if (client.roomCode) {
        const room = rooms.get(client.roomCode);
        if (room) {
          removePlayerFromRoom(room, client.id, false);
        }
      }
    });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex Circuit server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
