import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  Cpu,
  Laptop,
  Link2,
  Loader2,
  Pause,
  Pencil,
  Play,
  Power,
  Radio,
  RefreshCw,
  RotateCw,
  Settings,
  Speaker,
  Sparkles,
  Unlink,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LmsPlayer } from '@shared/types';
import { useApp } from '../context/AppContext';

function sliderStyle(value: number, min = 0, max = 100): React.CSSProperties {
  return {
    '--attr-min': min,
    '--attr-max': max,
    '--control-value': value,
  } as React.CSSProperties;
}

interface RoomCardProps {
  player: LmsPlayer;
  allPlayers: LmsPlayer[];
  isActive: boolean;
  onSelect: (playerId: string) => Promise<void>;
  onTogglePower: (power: boolean, playerId: string) => Promise<void>;
  onTogglePlayback: (playerId: string) => Promise<void>;
  onSetVolume: (volume: number, playerId: string) => Promise<void>;
  onToggleMute: (playerId: string) => Promise<void>;
  onRename: (playerId: string, name: string) => Promise<void>;
  onSync: (masterId: string, targetId: string) => Promise<void>;
  onUnsync: (playerId: string) => Promise<void>;
}

function RoomCard({
  player,
  allPlayers,
  isActive,
  onSelect,
  onTogglePower,
  onTogglePlayback,
  onSetVolume,
  onToggleMute,
  onRename,
  onSync,
  onUnsync,
}: RoomCardProps): React.JSX.Element {
  const renameInputId = useId();
  const volumeSliderId = useId();
  const syncSelectId = useId();

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(player.name);
  const [savingName, setSavingName] = useState(false);

  const [localVolume, setLocalVolume] = useState(player.volume);
  const [isDraggingVol, setIsDraggingVol] = useState(false);

  const [syncTargetId, setSyncTargetId] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  useEffect(() => {
    if (!isDraggingVol) {
      setLocalVolume(player.volume);
    }
  }, [player.volume, isDraggingVol]);

  useEffect(() => {
    if (!editingName) {
      setNameDraft(player.name);
    }
  }, [player.name, editingName]);

  // Determine synced group peers (both master & slave relationships)
  const syncedPeers = useMemo(() => {
    const peerIds = new Set<string>();
    if (player.syncMaster && player.syncMaster !== player.id) {
      peerIds.add(player.syncMaster);
    }
    for (const slaveId of player.syncSlaves) {
      if (slaveId && slaveId !== player.id) {
        peerIds.add(slaveId);
      }
    }
    for (const other of allPlayers) {
      if (other.id === player.id) continue;
      if (other.syncMaster === player.id || other.syncSlaves.includes(player.id)) {
        peerIds.add(other.id);
      }
    }
    return Array.from(peerIds)
      .map((id) => allPlayers.find((p) => p.id === id))
      .filter((p): p is LmsPlayer => Boolean(p));
  }, [player, allPlayers]);

  const isSynced =
    Boolean(player.syncMaster) || player.syncSlaves.length > 0 || syncedPeers.length > 0;

  const syncCandidates = useMemo(() => {
    const syncedIds = new Set(syncedPeers.map((p) => p.id));
    return allPlayers.filter(
      (other) => other.id !== player.id && other.connected && !syncedIds.has(other.id)
    );
  }, [allPlayers, player.id, syncedPeers]);

  useEffect(() => {
    if (syncTargetId && !syncCandidates.some((c) => c.id === syncTargetId)) {
      setSyncTargetId('');
    }
  }, [syncCandidates, syncTargetId]);

  const handleRenameSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === player.name) {
      setEditingName(false);
      return;
    }
    setSavingName(true);
    try {
      await onRename(player.id, trimmed);
      setEditingName(false);
    } finally {
      setSavingName(false);
    }
  };

  const handleSyncWith = async (targetId: string) => {
    if (!targetId || syncBusy) return;
    setSyncBusy(true);
    try {
      await onSync(player.id, targetId);
      setSyncTargetId('');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleUnsync = async () => {
    if (syncBusy) return;
    setSyncBusy(true);
    try {
      await onUnsync(player.id);
    } finally {
      setSyncBusy(false);
    }
  };

  const displayVol = player.muted ? 0 : localVolume;
  const VolumeIcon = player.muted || displayVol === 0 ? VolumeX : displayVol < 50 ? Volume1 : Volume2;

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
        isActive
          ? 'border-[#1db954]/45 bg-[#151719] shadow-lg shadow-[#1db954]/[0.06]'
          : 'border-white/[0.08] bg-[#121215] hover:border-white/[0.15]'
      }`}
    >
      <div>
        {/* Card Header: Name + Badges + Metadata */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {editingName ? (
              <form
                onSubmit={(e) => void handleRenameSubmit(e)}
                className="flex items-center gap-1.5"
              >
                <label htmlFor={renameInputId} className="visually-hidden">
                  Rename room {player.name}
                </label>
                <input
                  id={renameInputId}
                  type="text"
                  autoFocus
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setNameDraft(player.name);
                      setEditingName(false);
                    }
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-[#1db954] bg-[#18181c] px-2.5 py-1 text-sm font-semibold text-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName || !nameDraft.trim()}
                  aria-label="Save room name"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#1db954] text-black hover:bg-[#1ed760] disabled:opacity-50"
                >
                  {savingName ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(player.name);
                    setEditingName(false);
                  }}
                  aria-label="Cancel rename"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:bg-white/[0.1]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-bold text-white">{player.name}</h2>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  aria-label={`Rename ${player.name}`}
                  title="Rename room"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/[0.08] hover:text-zinc-200"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Status Badges */}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {player.isLocal ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#1db954]/40 bg-[#1db954]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">
                  <Laptop className="h-2.5 w-2.5" aria-hidden="true" />
                  This PC
                </span>
              ) : null}

              {isActive ? (
                <span className="inline-flex items-center rounded-full bg-[#1db954] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
                  Active
                </span>
              ) : null}

              {player.isPlaying ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760] animate-pulse" aria-hidden="true" />
                  Playing
                </span>
              ) : !player.power ? (
                <span className="inline-flex items-center rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-zinc-400">
                  Standby
                </span>
              ) : null}

              {!player.connected ? (
                <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Offline
                </span>
              ) : null}
            </div>

            <p className="mt-2 truncate text-xs text-zinc-400">
              <span>{player.modelName || player.model || 'Squeezebox Player'}</span>
              <span className="mx-1.5 text-zinc-600" aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-zinc-500">{player.ip || player.id}</span>
            </p>
          </div>

          {/* Power Toggle Button */}
          <button
            type="button"
            disabled={!player.canPowerOff && player.power}
            onClick={() => void onTogglePower(!player.power, player.id)}
            aria-label={player.power ? `Power off ${player.name}` : `Power on ${player.name}`}
            title={player.power ? 'Turn off / Standby' : 'Power on'}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              player.power
                ? 'border-[#1db954]/40 bg-[#1db954]/15 text-[#1ed760] hover:bg-[#1db954]/25'
                : 'border-white/[0.08] bg-white/[0.04] text-zinc-400 hover:bg-white/[0.1] hover:text-white'
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Primary Playback & Active Selector Row */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onSelect(player.id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              isActive
                ? 'border border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
                : 'border border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <Speaker className="h-3.5 w-3.5" aria-hidden="true" />
            {isActive ? 'Active Controller' : 'Select as Active'}
          </button>

          <button
            type="button"
            onClick={() => void onTogglePlayback(player.id)}
            aria-label={player.isPlaying ? `Pause ${player.name}` : `Play ${player.name}`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              player.isPlaying
                ? 'bg-[#1db954] text-black hover:bg-[#1ed760]'
                : 'border border-white/[0.1] bg-[#18181c] text-zinc-100 hover:bg-[#242429]'
            }`}
          >
            {player.isPlaying ? (
              <>
                <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                Play
              </>
            )}
          </button>
        </div>

        {/* Accessible Volume Slider + Mute */}
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#18181c]/70 px-3 py-2">
          <button
            type="button"
            onClick={() => void onToggleMute(player.id)}
            aria-label={player.muted ? `Unmute ${player.name}` : `Mute ${player.name}`}
            title={player.muted ? 'Unmute' : 'Mute'}
            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
              player.muted
                ? 'bg-red-500/15 text-red-400 hover:bg-red-500/25'
                : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <VolumeIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex flex-1 items-center">
            <label htmlFor={volumeSliderId} className="visually-hidden">
              {player.name} volume
            </label>
            <input
              id={volumeSliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={displayVol}
              aria-valuetext={player.muted ? 'Muted' : `${displayVol}%`}
              style={sliderStyle(displayVol, 0, 100)}
              onPointerDown={() => setIsDraggingVol(true)}
              onPointerUp={() => setIsDraggingVol(false)}
              onBlur={() => setIsDraggingVol(false)}
              onChange={(e) => {
                const next = Number(e.target.value);
                setLocalVolume(next);
                void onSetVolume(next, player.id);
              }}
              className="studio-slider"
            />
          </div>

          <span className="w-9 shrink-0 text-right text-xs font-semibold tabular-nums text-zinc-300">
            {player.muted ? 'Mute' : `${displayVol}%`}
          </span>
        </div>
      </div>

      {/* Multi-Room Sync Section */}
      <div className="mt-4 space-y-2.5 border-t border-white/[0.08] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">
            <Link2 className="h-3.5 w-3.5 text-[#1db954]" aria-hidden="true" />
            Multi-Room Sync
          </span>

          {isSynced ? (
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => void handleUnsync()}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
            >
              {syncBusy ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Unlink className="h-3 w-3" aria-hidden="true" />
              )}
              Unsync
            </button>
          ) : null}
        </div>

        {/* Synced Group Members */}
        {isSynced ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-zinc-400">Synced with:</span>
            {syncedPeers.length > 0 ? (
              syncedPeers.map((peer) => (
                <span
                  key={peer.id}
                  className="inline-flex items-center gap-1 rounded-full border border-[#1db954]/30 bg-[#1db954]/10 px-2.5 py-0.5 text-xs font-medium text-[#1ed760]"
                >
                  {peer.name}
                </span>
              ))
            ) : (
              <span className="text-xs font-medium text-[#1ed760]">Active Sync Group</span>
            )}
          </div>
        ) : null}

        {/* Sync With Another Room Dropdown */}
        {syncCandidates.length > 0 ? (
          <div className="flex items-center gap-2">
            <label htmlFor={syncSelectId} className="visually-hidden">
              Sync {player.name} with another room
            </label>
            <select
              id={syncSelectId}
              value={syncTargetId}
              disabled={syncBusy}
              onChange={(e) => setSyncTargetId(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#18181c] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[#1db954] focus:outline-none disabled:opacity-50"
            >
              <option value="">Sync with...</option>
              {syncCandidates.map((cand) => (
                <option key={cand.id} value={cand.id}>
                  {cand.name}
                  {cand.isLocal && !cand.name.includes('(This PC)') ? ' (This PC)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!syncTargetId || syncBusy}
              onClick={() => void handleSyncWith(syncTargetId)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1db954] px-3 py-1.5 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400"
            >
              {syncBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Sync
            </button>
          </div>
        ) : !isSynced ? (
          <p className="text-xs text-zinc-500">
            No other connected rooms available to sync with right now.
          </p>
        ) : null}
      </div>
    </article>
  );
}

export function RoomsView(): React.JSX.Element {
  const {
    connection,
    demoMode,
    setDemoMode,
    players,
    activePlayerId,
    squeezeliteStatus,
    settings,
    selectPlayer,
    playbackControl,
    setVolume,
    setMute,
    setPower,
    syncPlayers,
    unsyncPlayer,
    renamePlayer,
    setActiveView,
    pushToast,
    isElectron,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [sqBusy, setSqBusy] = useState(false);

  const connectedCount = useMemo(
    () => players.filter((p) => p.connected).length,
    [players]
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (window.squeezeliteJr) {
        await window.squeezeliteJr.lms.getPlayers();
      }
      pushToast({
        tone: 'info',
        title: 'Rooms refreshed',
        detail: `${players.length} room${players.length === 1 ? '' : 's'} detected.`,
      });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to refresh rooms',
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setRefreshing(false);
    }
  }, [players.length, pushToast]);

  const handleLocalEngineAction = async (action: 'start' | 'restart') => {
    if (!window.squeezeliteJr || sqBusy) return;
    setSqBusy(true);
    try {
      if (action === 'start') {
        await window.squeezeliteJr.squeezelite.start();
        pushToast({ tone: 'success', title: 'Local Squeezelite started' });
      } else {
        await window.squeezeliteJr.squeezelite.restart();
        pushToast({ tone: 'success', title: 'Local Squeezelite restarted' });
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: `Could not ${action} local Squeezelite`,
        detail: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSqBusy(false);
    }
  };

  const sqBadgeClass =
    squeezeliteStatus.state === 'running'
      ? 'border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
      : squeezeliteStatus.state === 'starting'
      ? 'border-amber-400/35 bg-amber-400/15 text-amber-300'
      : squeezeliteStatus.state === 'error'
      ? 'border-red-500/35 bg-red-500/15 text-red-300'
      : 'border-white/[0.1] bg-white/[0.05] text-zinc-400';

  return (
    <section className="studio-scroll flex h-full flex-col overflow-y-auto bg-[#09090b]">
      {/* Hero Header */}
      <header className="ambient-hero-wash shrink-0 border-b border-white/[0.08] px-6 py-6 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Rooms &amp; Multi-Room Sync
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              <span className="font-semibold tabular-nums text-zinc-200">
                {connectedCount} connected
              </span>{' '}
              of <span className="tabular-nums">{players.length}</span>{' '}
              {players.length === 1 ? 'player' : 'players'}
              {demoMode ? ' · Interactive Demo Rooms' : ''}
            </p>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#18181c] px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:border-white/[0.22] hover:bg-[#242429] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh Rooms
          </button>
        </div>

        {/* Local Squeezelite Engine Quick Status Banner */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#121215]/90 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#18181c] text-[#1db954] ring-1 ring-white/[0.08]">
              <Cpu className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">Local Squeezelite Engine</span>
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${sqBadgeClass}`}
                >
                  {squeezeliteStatus.state}
                </span>
                {squeezeliteStatus.pid ? (
                  <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                    PID {squeezeliteStatus.pid}
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-xs text-zinc-400">
                Player:{' '}
                <span className="font-medium text-zinc-200">
                  {settings.squeezelite.playerName || 'Squeezelite-JR'}
                </span>
                {!squeezeliteStatus.binaryExists && isElectron ? (
                  <span className="ml-2 text-amber-300">
                    · Binary missing at {squeezeliteStatus.binaryPath}
                  </span>
                ) : null}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isElectron ? (
              squeezeliteStatus.state === 'running' ? (
                <button
                  type="button"
                  disabled={sqBusy}
                  onClick={() => void handleLocalEngineAction('restart')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50"
                >
                  <RotateCw className={`h-3.5 w-3.5 ${sqBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Restart
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sqBusy}
                  onClick={() => void handleLocalEngineAction('start')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1db954] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Start Engine
                </button>
              )
            ) : null}

            <button
              type="button"
              onClick={() => setActiveView('settings')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/[0.1] hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Audio Settings
            </button>
          </div>
        </div>
      </header>

      {/* Rooms Grid */}
      <div className="flex-1 px-6 py-6 sm:px-8">
        {players.length === 0 ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-white/[0.08] bg-[#121215] px-6 py-14 text-center">
            <Radio className="mx-auto mb-3 h-10 w-10 text-zinc-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-white">No Players Found</h2>
            <p className="mt-1.5 text-xs text-zinc-400">
              {connection.status === 'connected'
                ? 'Start the local Squeezelite engine or power on a Squeezebox / piCorePlayer on your network.'
                : 'Connect to a Lyrion Music Server to control rooms, or explore multi-room sync in Demo Mode.'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              {connection.status !== 'connected' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveView('library')}
                    className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760]"
                  >
                    Connect to LMS
                  </button>
                  <button
                    type="button"
                    onClick={() => setDemoMode(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                    Demo Mode
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760]"
                >
                  Scan for Players
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {players.map((player) => (
              <RoomCard
                key={player.id}
                player={player}
                allPlayers={players}
                isActive={player.id === activePlayerId}
                onSelect={selectPlayer}
                onTogglePower={(power, id) => setPower(power, id)}
                onTogglePlayback={(id) => playbackControl('toggle', id)}
                onSetVolume={(vol, id) => setVolume(vol, id)}
                onToggleMute={(id) => setMute('toggle', id)}
                onRename={renamePlayer}
                onSync={syncPlayers}
                onUnsync={unsyncPlayer}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default RoomsView;
