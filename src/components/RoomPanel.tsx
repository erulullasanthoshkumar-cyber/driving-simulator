import { useState } from 'react';
import { Check, Copy, Link2, LogOut, Play, Users, X } from 'lucide-react';
import { TRACK_LIST } from '../shared/tracks.ts';
import {
  CAR_LIVERIES,
  type Difficulty,
  type RoomSettings,
  type RoomStatePayload,
  type TrackId,
} from '../shared/types.ts';

interface RoomEntryModalProps {
  initialCode?: string;
  playerName: string;
  liveryId: string;
  error: string | null;
  connected: boolean;
  onNameChange: (name: string) => void;
  onLiveryChange: (id: string) => void;
  onCreate: () => void;
  onJoin: (code: string) => void;
  onClose: () => void;
}

export function RoomEntryModal({
  initialCode = '',
  playerName,
  liveryId,
  error,
  connected,
  onNameChange,
  onLiveryChange,
  onCreate,
  onJoin,
  onClose,
}: RoomEntryModalProps) {
  const [joinCode, setJoinCode] = useState(initialCode.toUpperCase());

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(10, 14, 20, 0.72)' }}
    >
      <div
        className="w-full max-w-md rounded-xl p-6 text-slate-100"
        style={{
          background: '#151a22',
          border: '1px solid rgba(255,255,255,0.12)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.48)',
        }}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-3xl font-bold tracking-wide leading-none text-white">
              Multiplayer Room
            </h2>
            <p className="text-xs text-slate-400 mt-1.5">
              Race live with friends in a private room, with optional AI bots to fill the grid.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close room dialog"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Your driver name
            </label>
            <input
              type="text"
              value={playerName}
              maxLength={16}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="Enter name"
              className="w-full rounded-lg px-3 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:ring-2 focus:ring-red-500"
              style={{
                background: '#0e1218',
                border: '1px solid rgba(255,255,255,0.14)',
              }}
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Car livery
            </span>
            <div className="flex items-center gap-2">
              {CAR_LIVERIES.map((liv) => {
                const active = liv.id === liveryId;
                return (
                  <button
                    key={liv.id}
                    type="button"
                    onClick={() => onLiveryChange(liv.id)}
                    title={liv.name}
                    aria-label={liv.name}
                    className={`w-9 h-9 rounded-lg transition-transform cursor-pointer ${
                      active ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#151a22]' : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ background: liv.body }}
                  />
                );
              })}
            </div>
          </div>

          {error && (
            <div
              className="rounded-lg px-3 py-2 text-xs text-red-200"
              style={{ background: 'rgba(185, 28, 28, 0.25)', border: '1px solid rgba(248, 113, 113, 0.4)' }}
            >
              {error}
            </div>
          )}

          <div className="pt-1">
            <button
              type="button"
              onClick={onCreate}
              className="w-full flex items-center justify-center gap-2 rounded-lg py-3 px-4 text-sm font-semibold text-white bg-[#c8282b] hover:bg-[#b02225] transition-colors cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Create private room
            </button>
          </div>

          <div className="flex items-center gap-3 py-1">
            <div className="flex-1 h-px bg-white/10" />
            <span className="text-xs text-slate-500">or join with code</span>
            <div className="flex-1 h-px bg-white/10" />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (joinCode.trim().length >= 4) {
                onJoin(joinCode.trim().toUpperCase());
              }
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={joinCode}
              maxLength={6}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              placeholder="APX4K"
              className="flex-1 rounded-lg px-3 py-2.5 text-sm font-mono-num tracking-[0.2em] uppercase text-white placeholder-slate-500 outline-none focus:ring-2 focus:ring-red-500"
              style={{
                background: '#0e1218',
                border: '1px solid rgba(255,255,255,0.14)',
              }}
            />
            <button
              type="submit"
              disabled={joinCode.trim().length < 4}
              className="px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-slate-700 hover:bg-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Join room
            </button>
          </form>

          {!connected && (
            <p className="text-xs text-amber-300 text-center pt-1">
              Connecting to race server…
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

interface RoomLobbyModalProps {
  room: RoomStatePayload;
  playerId: string;
  myLiveryId: string;
  onUpdateSettings: (patch: Partial<RoomSettings>) => void;
  onChangeLivery: (liveryId: string) => void;
  onToggleReady: () => void;
  onStartRace: () => void;
  onLeave: () => void;
}

export function RoomLobbyModal({
  room,
  playerId,
  myLiveryId,
  onUpdateSettings,
  onChangeLivery,
  onToggleReady,
  onStartRace,
  onLeave,
}: RoomLobbyModalProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const isHost = room.hostId === playerId;
  const humans = room.members.filter((m) => !m.isBot);
  const myMember = humans.find((m) => m.id === playerId);
  const botSlots = room.settings.fillBots
    ? Math.max(0, room.settings.maxCars - humans.length)
    : 0;

  const copyCode = () => {
    navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied('code');
    window.setTimeout(() => setCopied(null), 1600);
  };

  const copyInviteLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', room.code);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopied('link');
    window.setTimeout(() => setCopied(null), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ background: 'rgba(10, 14, 20, 0.72)' }}
    >
      <div
        className="w-full max-w-2xl rounded-xl p-6 text-slate-100 max-h-[92vh] overflow-y-auto"
        style={{
          background: '#151a22',
          border: '1px solid rgba(255,255,255,0.12)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.48)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <div className="text-xs text-slate-400">
              Private room · {humans.length} / {room.settings.maxCars} drivers
            </div>
            <div className="flex items-center gap-3 mt-1">
              <span className="font-mono-num text-3xl font-bold tracking-[0.18em] text-white">
                {room.code}
              </span>
              <button
                type="button"
                onClick={copyCode}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
              >
                {copied === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied === 'code' ? 'Copied' : 'Code'}
              </button>
              <button
                type="button"
                onClick={copyInviteLink}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-200 bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
              >
                {copied === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
                {copied === 'link' ? 'Link copied' : 'Invite link'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onLeave}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>

        <div className="grid md:grid-cols-[1.15fr_1fr] gap-6 pt-5">
          {/* Drivers list */}
          <div>
            <h3 className="text-xs font-semibold text-slate-400 mb-3">Starting grid</h3>
            <div className="space-y-1.5">
              {humans.map((m) => {
                const liv = CAR_LIVERIES.find((l) => l.id === m.liveryId) ?? CAR_LIVERIES[0];
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg"
                    style={{ background: '#0f131a', border: '1px solid rgba(255,255,255,0.06)' }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-sm shrink-0"
                        style={{ background: liv.body }}
                      />
                      <span className="text-sm font-medium text-white truncate">
                        {m.name}
                        {m.id === playerId && (
                          <span className="text-xs text-slate-400 ml-1.5">(you)</span>
                        )}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 shrink-0">
                      {!m.connected
                        ? 'Reconnecting'
                        : m.isHost
                          ? 'Host'
                          : m.ready
                            ? 'Ready'
                            : 'Waiting'}
                    </span>
                  </div>
                );
              })}

              {botSlots > 0 && (
                <div
                  className="flex items-center justify-between px-3 py-2.5 rounded-lg text-xs text-slate-400"
                  style={{ background: 'rgba(255,255,255,0.03)', border: '1px dashed rgba(255,255,255,0.12)' }}
                >
                  <span>+{botSlots} AI {botSlots === 1 ? 'bot' : 'bots'} will fill empty slots</span>
                  <span className="capitalize">{room.settings.difficulty}</span>
                </div>
              )}
            </div>

            <div className="mt-4">
              <span className="block text-xs font-medium text-slate-400 mb-2">Your livery</span>
              <div className="flex items-center gap-2">
                {CAR_LIVERIES.map((liv) => (
                  <button
                    key={liv.id}
                    type="button"
                    onClick={() => onChangeLivery(liv.id)}
                    title={liv.name}
                    aria-label={liv.name}
                    className={`w-8 h-8 rounded-md transition-transform cursor-pointer ${
                      liv.id === myLiveryId
                        ? 'scale-105 ring-2 ring-white ring-offset-2 ring-offset-[#151a22]'
                        : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ background: liv.body }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Room race settings */}
          <div className="space-y-4">
            <h3 className="text-xs font-semibold text-slate-400">
              Race settings {isHost ? '' : '(host controls)'}
            </h3>

            <div>
              <span className="block text-xs text-slate-400 mb-1.5">Circuit</span>
              <div className="space-y-1.5">
                {TRACK_LIST.map((t) => {
                  const active = room.settings.trackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ trackId: t.id as TrackId })}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                        isHost ? 'cursor-pointer' : 'cursor-default opacity-80'
                      } ${active ? 'bg-white/15 text-white font-semibold' : 'bg-[#0f131a] text-slate-300 hover:bg-white/10'}`}
                    >
                      <span>{t.name}</span>
                      <span className="text-slate-400">{t.lengthLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-xs text-slate-400 mb-1.5">Laps</span>
                <div className="flex gap-1 p-1 rounded-lg bg-[#0f131a]">
                  {[2, 3, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ laps: n })}
                      className={`flex-1 py-1.5 text-xs font-mono-num rounded-md transition-colors ${
                        isHost ? 'cursor-pointer' : 'cursor-default'
                      } ${room.settings.laps === n ? 'bg-white text-slate-900 font-bold' : 'text-slate-400 hover:text-white'}`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs text-slate-400 mb-1.5">Bots</span>
                <div className="flex gap-1 p-1 rounded-lg bg-[#0f131a]">
                  {(['rookie', 'pro', 'ace'] as Difficulty[]).map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ difficulty: d })}
                      className={`flex-1 py-1.5 text-xs capitalize rounded-md transition-colors ${
                        isHost ? 'cursor-pointer' : 'cursor-default'
                      } ${room.settings.difficulty === d ? 'bg-white text-slate-900 font-semibold' : 'text-slate-400 hover:text-white'}`}
                    >
                      {d === 'rookie' ? 'Easy' : d === 'pro' ? 'Pro' : 'Ace'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg bg-[#0f131a] cursor-pointer">
              <span className="text-xs text-slate-200">Fill empty slots with AI bots</span>
              <input
                type="checkbox"
                checked={room.settings.fillBots}
                disabled={!isHost}
                onChange={(e) => onUpdateSettings({ fillBots: e.target.checked })}
                className="w-4 h-4 accent-[#c8282b]"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-white/10">
          {!isHost ? (
            <>
              <span className="text-xs text-slate-400 mr-auto">Waiting for host to start</span>
              <button
                type="button"
                onClick={onToggleReady}
                className={`px-5 py-2.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                  myMember?.ready
                    ? 'bg-emerald-700 text-white hover:bg-emerald-600'
                    : 'bg-slate-700 text-white hover:bg-slate-600'
                }`}
              >
                {myMember?.ready ? 'Ready' : 'Mark ready'}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onStartRace}
              className="flex items-center gap-2 px-6 py-3 rounded-lg text-sm font-semibold text-white bg-[#c8282b] hover:bg-[#b02225] transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Start race
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
