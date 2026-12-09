import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Cpu,
  Crown,
  Disc3,
  Laptop,
  Layers,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCw,
  Settings,
  Sliders,
  Speaker,
  Sparkles,
  Trash2,
  Unlink,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LmsPlayer, LmsTrack, RoomPreset } from '@shared/types';
import { useApp } from '../context/AppContext';
import {
  buildPlayerGroups,
  computeProportionalGroupVolumes,
  type PlayerGroup,
} from '../utils/roomGrouping';

function sliderStyle(value: number, min = 0, max = 100): React.CSSProperties {
  return {
    '--attr-min': min,
    '--attr-max': max,
    '--control-value': value,
  } as React.CSSProperties;
}

// ============================================================================
// Compact Individual Member Volume Row (Inside a Merged Group Card)
// ============================================================================

interface GroupMemberRowProps {
  member: LmsPlayer;
  isLeader: boolean;
  overrideVolume?: number;
  onSetVolume: (volume: number, playerId: string) => Promise<void>;
  onToggleMute: (playerId: string) => Promise<void>;
  onUnsync: (playerId: string) => Promise<void>;
}

const GroupMemberRow: React.FC<GroupMemberRowProps> = ({
  member,
  isLeader,
  overrideVolume,
  onSetVolume,
  onToggleMute,
  onUnsync,
}) => {
  const sliderId = useId();
  const [localVol, setLocalVol] = useState(member.volume);
  const [isDragging, setIsDragging] = useState(false);
  const [unsyncBusy, setUnsyncBusy] = useState(false);

  useEffect(() => {
    if (!isDragging) {
      setLocalVol(overrideVolume ?? member.volume);
    }
  }, [member.volume, overrideVolume, isDragging]);

  const displayVol = member.muted ? 0 : localVol;
  const VolumeIcon =
    member.muted || displayVol === 0 ? VolumeX : displayVol < 50 ? Volume1 : Volume2;

  const handleUnsync = async () => {
    if (unsyncBusy) return;
    setUnsyncBusy(true);
    try {
      await onUnsync(member.id);
    } finally {
      setUnsyncBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#111215]/90 px-3 py-2.5">
      {/* Room Name + Role Pills */}
      <div className="flex min-w-0 w-40 shrink-0 items-center gap-1.5 sm:w-48">
        {isLeader ? (
          <Crown className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" aria-hidden="true" />
        ) : (
          <Speaker className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
        )}
        <span className="truncate text-xs font-semibold text-zinc-100" title={member.name}>
          {member.name}
        </span>
        {member.isLocal ? (
          <span className="shrink-0 rounded bg-[#1db954]/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#1ed760]">
            PC
          </span>
        ) : null}
      </div>

      {/* Mute Button */}
      <button
        type="button"
        onClick={() => void onToggleMute(member.id)}
        aria-label={member.muted ? `Unmute ${member.name}` : `Mute ${member.name}`}
        aria-pressed={member.muted}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition cursor-pointer ${
          member.muted
            ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
            : 'text-zinc-400 hover:bg-white/[0.08] hover:text-white'
        }`}
      >
        <VolumeIcon className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {/* Individual Room Volume Slider */}
      <div className="min-w-0 flex-1">
        <label htmlFor={sliderId} className="visually-hidden">
          Volume for {member.name}
        </label>
        <input
          id={sliderId}
          type="range"
          min={0}
          max={100}
          step={1}
          value={displayVol}
          style={sliderStyle(displayVol)}
          aria-valuetext={member.muted ? 'Muted' : `${displayVol}%`}
          onPointerDown={() => setIsDragging(true)}
          onChange={(e) => {
            const val = Number(e.target.value);
            setLocalVol(val);
            if (!isDragging) {
              void onSetVolume(val, member.id);
            }
          }}
          onPointerUp={(e) => {
            setIsDragging(false);
            void onSetVolume(Number(e.currentTarget.value), member.id);
          }}
          onBlur={() => setIsDragging(false)}
          className="studio-slider"
        />
      </div>

      <span className="w-8 shrink-0 text-right font-mono text-[11px] tabular-nums text-zinc-400">
        {displayVol}%
      </span>

      {/* Quick Unsync (×) Button */}
      <button
        type="button"
        disabled={unsyncBusy}
        onClick={() => void handleUnsync()}
        title={`Unsync ${member.name} from group`}
        aria-label={`Unsync ${member.name} from group`}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-zinc-400 transition hover:border-amber-500/35 hover:bg-amber-500/15 hover:text-amber-200 disabled:opacity-50 cursor-pointer"
      >
        {unsyncBusy ? (
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        ) : (
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        )}
      </button>
    </li>
  );
};

// ============================================================================
// Merged Group Card (2+ Synced Rooms — Sonos / AirPlay Style)
// ============================================================================

interface MergedGroupCardProps {
  group: PlayerGroup;
  isActiveGroup: boolean;
  nowPlayingTrack: LmsTrack | null;
  onSelect: (playerId: string) => Promise<void>;
  onTogglePlayback: (playerId: string) => Promise<void>;
  onTogglePower: (power: boolean, playerId: string) => Promise<void>;
  onSetVolume: (volume: number, playerId: string) => Promise<void>;
  onSetGroupVolumes: (volumes: Record<string, number>) => Promise<void>;
  onToggleMute: (playerId: string) => Promise<void>;
  onUnsync: (playerId: string) => Promise<void>;
  onUngroupAll: (leaderId: string) => Promise<void>;
  onEditGroup: (leaderId: string) => void;
  onOpenAudioPrefs: (playerId: string) => void;
}

const MergedGroupCard: React.FC<MergedGroupCardProps> = ({
  group,
  isActiveGroup,
  nowPlayingTrack,
  onSelect,
  onTogglePlayback,
  onTogglePower,
  onSetVolume,
  onSetGroupVolumes,
  onToggleMute,
  onUnsync,
  onUngroupAll,
  onEditGroup,
  onOpenAudioPrefs,
}) => {
  const masterSliderId = useId();
  const [masterVol, setMasterVol] = useState(group.averageVolume);
  const [isDraggingMaster, setIsDraggingMaster] = useState(false);
  const [previewMemberVols, setPreviewMemberVols] = useState<Record<string, number> | null>(null);
  const [ungroupBusy, setUngroupBusy] = useState(false);

  const dragBaseVolumesRef = useRef<Record<string, number>>({});
  const lastDispatchMsRef = useRef(0);

  useEffect(() => {
    if (!isDraggingMaster) {
      setMasterVol(group.averageVolume);
      setPreviewMemberVols(null);
    }
  }, [group.averageVolume, isDraggingMaster]);

  const followerCount = group.members.length - 1;
  const groupTitle = `${group.leader.name} + ${followerCount} ${
    followerCount === 1 ? 'Room' : 'Rooms'
  }`;

  const captureBaseVolumes = (): Record<string, number> => {
    const base: Record<string, number> = {};
    for (const member of group.members) {
      base[member.id] = member.muted ? 0 : member.volume;
    }
    return base;
  };

  const applyMasterTarget = (target: number, forceCommit: boolean) => {
    const base =
      Object.keys(dragBaseVolumesRef.current).length > 0
        ? dragBaseVolumesRef.current
        : captureBaseVolumes();
    const scaled = computeProportionalGroupVolumes(base, target);
    setMasterVol(target);
    setPreviewMemberVols(scaled);

    const now = Date.now();
    if (forceCommit || now - lastDispatchMsRef.current >= 120) {
      lastDispatchMsRef.current = now;
      void onSetGroupVolumes(scaled);
    }
  };

  const handleToggleMuteAll = async () => {
    const targetMute = !group.allMuted;
    await Promise.allSettled(
      group.members.map((m) =>
        m.muted !== targetMute ? onToggleMute(m.id) : Promise.resolve(),
      ),
    );
  };

  const handleUngroupAll = async () => {
    if (ungroupBusy) return;
    setUngroupBusy(true);
    try {
      await onUngroupAll(group.leader.id);
    } finally {
      setUngroupBusy(false);
    }
  };

  const MasterVolIcon =
    group.allMuted || masterVol === 0 ? VolumeX : masterVol < 50 ? Volume1 : Volume2;

  return (
    <article
      className={`col-span-1 lg:col-span-2 rounded-2xl border p-5 transition ${
        isActiveGroup
          ? 'border-[#1db954]/50 bg-gradient-to-br from-[#131a16] via-[#121417] to-[#121215] shadow-xl shadow-[#1db954]/[0.07]'
          : 'border-[#1db954]/30 bg-gradient-to-br from-[#141716] to-[#121215] hover:border-[#1db954]/45'
      }`}
    >
      {/* Top Row: Group Identity + Shared Transport + Group Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#1db954]/20 text-[#1ed760] ring-1 ring-[#1db954]/35">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="truncate text-lg font-extrabold tracking-tight text-white">
              {groupTitle}
            </h2>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#1db954]/40 bg-[#1db954]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1ed760]">
              Sync Group · {group.members.length} Rooms
            </span>
            {isActiveGroup ? (
              <span className="inline-flex items-center rounded-full bg-[#1db954] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black">
                Active
              </span>
            ) : null}
            {group.isPlaying ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760] animate-pulse" aria-hidden="true" />
                Playing in Sync
              </span>
            ) : null}
          </div>
        </div>

        {/* Shared Playback & Grouping Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!isActiveGroup ? (
            <button
              type="button"
              onClick={() => void onSelect(group.leader.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <Speaker className="h-3.5 w-3.5" aria-hidden="true" />
              Control Group
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void onTogglePlayback(group.leader.id)}
            aria-label={group.isPlaying ? `Pause ${groupTitle}` : `Play ${groupTitle}`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
              group.isPlaying
                ? 'bg-[#1db954] text-black hover:bg-[#1ed760]'
                : 'border border-white/[0.12] bg-[#18181c] text-zinc-100 hover:bg-[#242429]'
            }`}
          >
            {group.isPlaying ? (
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

          <button
            type="button"
            onClick={() => onEditGroup(group.leader.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#1db954]/35 bg-[#1db954]/12 px-3 py-2 text-xs font-semibold text-[#1ed760] transition hover:bg-[#1db954]/22 cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Edit Group
          </button>

          <button
            type="button"
            disabled={ungroupBusy}
            onClick={() => void handleUngroupAll()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50 cursor-pointer"
          >
            {ungroupBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Ungroup All
          </button>

          <button
            type="button"
            onClick={() => onOpenAudioPrefs(group.leader.id)}
            aria-label={`Audio preferences for ${group.leader.name}`}
            title="Player Audio Preferences (Crossfade / ReplayGain)"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <Sliders className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => void onTogglePower(!group.anyPowerOn, group.leader.id)}
            aria-label={group.anyPowerOn ? `Power off ${groupTitle}` : `Power on ${groupTitle}`}
            title={group.anyPowerOn ? 'Standby group leader' : 'Power on group'}
            className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition cursor-pointer ${
              group.anyPowerOn
                ? 'border-[#1db954]/40 bg-[#1db954]/15 text-[#1ed760] hover:bg-[#1db954]/25'
                : 'border-white/[0.08] bg-white/[0.04] text-zinc-400 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Shared Now Playing Strip (when active group has a track) */}
      {isActiveGroup && nowPlayingTrack ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/[0.07] bg-black/25 px-3.5 py-2.5">
          <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-white/10">
            {nowPlayingTrack.artworkUrl ? (
              <img
                src={nowPlayingTrack.artworkUrl}
                alt=""
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                <Disc3 className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">{nowPlayingTrack.title}</p>
            <p className="truncate text-[11px] text-zinc-400">
              {nowPlayingTrack.artist}
              {nowPlayingTrack.album ? ` · ${nowPlayingTrack.album}` : ''}
            </p>
          </div>
        </div>
      ) : null}

      {/* Master Volume (Proportional Scaling Across All Synced Members) */}
      <div className="mt-4 rounded-xl border border-[#1db954]/25 bg-[#181c1a]/80 p-3.5">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <label
            htmlFor={masterSliderId}
            className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#1ed760]"
          >
            Group Master Volume
          </label>
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-200">
            {group.allMuted ? 'Muted' : `${masterVol}%`}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleToggleMuteAll()}
            aria-label={group.allMuted ? 'Unmute all rooms in group' : 'Mute all rooms in group'}
            aria-pressed={group.allMuted}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition cursor-pointer ${
              group.allMuted
                ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                : 'text-zinc-200 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <MasterVolIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <input
            id={masterSliderId}
            type="range"
            min={0}
            max={100}
            step={1}
            value={group.allMuted ? 0 : masterVol}
            style={sliderStyle(group.allMuted ? 0 : masterVol)}
            aria-valuetext={group.allMuted ? 'Group Muted' : `Group master volume ${masterVol}%`}
            onPointerDown={() => {
              dragBaseVolumesRef.current = captureBaseVolumes();
              setIsDraggingMaster(true);
            }}
            onChange={(e) => {
              const target = Number(e.target.value);
              if (!isDraggingMaster) {
                dragBaseVolumesRef.current = captureBaseVolumes();
                applyMasterTarget(target, true);
              } else {
                applyMasterTarget(target, false);
              }
            }}
            onPointerUp={(e) => {
              const target = Number(e.currentTarget.value);
              applyMasterTarget(target, true);
              setIsDraggingMaster(false);
              dragBaseVolumesRef.current = {};
            }}
            onBlur={() => {
              setIsDraggingMaster(false);
              dragBaseVolumesRef.current = {};
            }}
            className="studio-slider"
          />
        </div>
      </div>

      {/* Individual Room Sliders + Quick Unsync (×) */}
      <div className="mt-3.5 space-y-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">
          Individual Room Levels
        </p>
        <ul className="space-y-1.5">
          {group.members.map((member) => (
            <GroupMemberRow
              key={member.id}
              member={member}
              isLeader={member.id === group.leader.id}
              overrideVolume={previewMemberVols?.[member.id]}
              onSetVolume={onSetVolume}
              onToggleMute={onToggleMute}
              onUnsync={onUnsync}
            />
          ))}
        </ul>
      </div>
    </article>
  );
};

// ============================================================================
// Standalone Room Card (Single Unsynced Player)
// ============================================================================

interface StandaloneRoomCardProps {
  player: LmsPlayer;
  isActive: boolean;
  canGroup: boolean;
  onSelect: (playerId: string) => Promise<void>;
  onTogglePower: (power: boolean, playerId: string) => Promise<void>;
  onTogglePlayback: (playerId: string) => Promise<void>;
  onSetVolume: (volume: number, playerId: string) => Promise<void>;
  onToggleMute: (playerId: string) => Promise<void>;
  onRename: (playerId: string, name: string) => Promise<void>;
  onOpenGroupRooms: (leaderId: string) => void;
  onOpenAudioPrefs: (playerId: string) => void;
}

const StandaloneRoomCard: React.FC<StandaloneRoomCardProps> = ({
  player,
  isActive,
  canGroup,
  onSelect,
  onTogglePower,
  onTogglePlayback,
  onSetVolume,
  onToggleMute,
  onRename,
  onOpenGroupRooms,
  onOpenAudioPrefs,
}) => {
  const renameInputId = useId();
  const volumeSliderId = useId();

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(player.name);
  const [savingName, setSavingName] = useState(false);

  const [localVolume, setLocalVolume] = useState(player.volume);
  const [isDraggingVol, setIsDraggingVol] = useState(false);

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

  const displayVol = player.muted ? 0 : localVolume;
  const VolumeIcon =
    player.muted || displayVol === 0 ? VolumeX : displayVol < 50 ? Volume1 : Volume2;

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
        isActive
          ? 'border-[#1db954]/45 bg-[#151719] shadow-lg shadow-[#1db954]/[0.06]'
          : 'border-white/[0.08] bg-[#121215] hover:border-white/[0.15]'
      }`}
    >
      <div>
        {/* Card Header: Name + Badges + Power */}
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
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-500 transition hover:bg-white/[0.08] hover:text-zinc-200 cursor-pointer"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
              </div>
            )}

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

          <button
            type="button"
            disabled={!player.canPowerOff && player.power}
            onClick={() => void onTogglePower(!player.power, player.id)}
            aria-label={player.power ? `Power off ${player.name}` : `Power on ${player.name}`}
            title={player.power ? 'Turn off / Standby' : 'Power on'}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
              player.power
                ? 'border-[#1db954]/40 bg-[#1db954]/15 text-[#1ed760] hover:bg-[#1db954]/25'
                : 'border-white/[0.08] bg-white/[0.04] text-zinc-400 hover:bg-white/[0.1] hover:text-white'
            } disabled:cursor-not-allowed disabled:opacity-40`}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Playback, Active Select & Group Rooms Trigger */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void onSelect(player.id)}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
              isActive
                ? 'border border-[#1db954]/35 bg-[#1db954]/15 text-[#1ed760]'
                : 'border border-white/[0.1] bg-white/[0.05] text-zinc-200 hover:bg-white/[0.1] hover:text-white'
            }`}
          >
            <Speaker className="h-3.5 w-3.5" aria-hidden="true" />
            {isActive ? 'Active Controller' : 'Select Active'}
          </button>

          <button
            type="button"
            onClick={() => void onTogglePlayback(player.id)}
            aria-label={player.isPlaying ? `Pause ${player.name}` : `Play ${player.name}`}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition cursor-pointer ${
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

          {canGroup && player.connected ? (
            <button
              type="button"
              onClick={() => onOpenGroupRooms(player.id)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-[#1db954]/40 hover:bg-[#1db954]/12 hover:text-[#1ed760] cursor-pointer"
              title={`Group other rooms with ${player.name}`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              Group
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => onOpenAudioPrefs(player.id)}
            aria-label={`Audio preferences for ${player.name}`}
            title="Player Audio Preferences (Crossfade / ReplayGain)"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.1] hover:text-white cursor-pointer"
          >
            <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Individual Volume Slider */}
        <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#18181c]/70 px-3 py-2">
          <button
            type="button"
            onClick={() => void onToggleMute(player.id)}
            aria-label={player.muted ? `Unmute ${player.name}` : `Mute ${player.name}`}
            aria-pressed={player.muted}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition cursor-pointer ${
              player.muted
                ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                : 'text-zinc-300 hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            <VolumeIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex-1">
            <label htmlFor={volumeSliderId} className="visually-hidden">
              Volume for {player.name}
            </label>
            <input
              id={volumeSliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={displayVol}
              style={sliderStyle(displayVol)}
              aria-valuetext={player.muted ? 'Muted' : `${displayVol}%`}
              onPointerDown={() => setIsDraggingVol(true)}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                setLocalVolume(nextVol);
                if (!isDraggingVol) {
                  void onSetVolume(nextVol, player.id);
                }
              }}
              onPointerUp={(e) => {
                setIsDraggingVol(false);
                void onSetVolume(Number(e.currentTarget.value), player.id);
              }}
              onBlur={() => setIsDraggingVol(false)}
              className="studio-slider"
            />
          </div>

          <span className="w-9 shrink-0 text-right font-mono text-xs tabular-nums text-zinc-400">
            {displayVol}%
          </span>
        </div>
      </div>
    </article>
  );
};

// ============================================================================
// Main Rooms & Multi-Room Grouping View
// ============================================================================

export function RoomsView(): React.JSX.Element {
  const {
    connection,
    demoMode,
    setDemoMode,
    players,
    activePlayerId,
    playerStatus,
    squeezeliteStatus,
    settings,
    selectPlayer,
    playbackControl,
    setVolume,
    setGroupVolumes,
    setMute,
    setPower,
    unsyncPlayer,
    ungroupAllRooms,
    renamePlayer,
    openGroupRooms,
    openAudioPrefs,
    applyRoomPreset,
    deleteRoomPreset,
    setActiveView,
    openSettingsTab,
    pushToast,
    isElectron,
  } = useApp();

  const [refreshing, setRefreshing] = useState(false);
  const [sqBusy, setSqBusy] = useState(false);
  const [applyingPresetId, setApplyingPresetId] = useState<string | null>(null);

  const connectedCount = useMemo(
    () => players.filter((p) => p.connected).length,
    [players],
  );

  const playerGroups = useMemo(
    () => buildPlayerGroups(players, activePlayerId),
    [players, activePlayerId],
  );

  const syncedGroupCount = useMemo(
    () => playerGroups.filter((g) => g.isGroup).length,
    [playerGroups],
  );

  const presets = settings.roomPresets ?? [];

  const isPresetCurrentlyActive = useCallback(
    (preset: RoomPreset): boolean => {
      const targetIds = new Set(preset.memberIds.map((id) => id.toLowerCase()));
      if (targetIds.size === 0) return false;
      return playerGroups.some((g) => {
        if (g.members.length !== targetIds.size) return false;
        return g.members.every((m) => targetIds.has(m.id.toLowerCase()));
      });
    },
    [playerGroups],
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      let refreshedCount = players.length;
      if (window.squeezeliteJr) {
        const fresh = await window.squeezeliteJr.lms.getPlayers(true);
        refreshedCount = fresh.length;
      }
      pushToast({
        tone: 'info',
        title: 'Rooms refreshed',
        detail: `${refreshedCount} room${refreshedCount === 1 ? '' : 's'} detected.`,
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

  const handleApplyPreset = async (preset: RoomPreset) => {
    if (applyingPresetId) return;
    setApplyingPresetId(preset.id);
    try {
      await applyRoomPreset(preset);
    } finally {
      setApplyingPresetId(null);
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
              {syncedGroupCount > 0
                ? ` · ${syncedGroupCount} active sync ${
                    syncedGroupCount === 1 ? 'group' : 'groups'
                  }`
                : ''}
              {demoMode ? ' · Interactive Demo Rooms' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connectedCount >= 2 ? (
              <button
                type="button"
                onClick={() => openGroupRooms(activePlayerId ?? undefined)}
                className="inline-flex items-center gap-2 rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                Group Rooms
              </button>
            ) : null}

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
              className="inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#18181c] px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:border-white/[0.22] hover:bg-[#242429] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh Rooms
            </button>
          </div>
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.05] px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.1] disabled:opacity-50 cursor-pointer"
                >
                  <RotateCw className={`h-3.5 w-3.5 ${sqBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Restart
                </button>
              ) : (
                <button
                  type="button"
                  disabled={sqBusy}
                  onClick={() => void handleLocalEngineAction('start')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1db954] px-3 py-1.5 text-xs font-bold text-black hover:bg-[#1ed760] disabled:opacity-50 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Start Engine
                </button>
              )
            ) : null}

            <button
              type="button"
              onClick={() => openSettingsTab('player')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-white/[0.1] hover:text-white cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Audio Settings
            </button>
          </div>
        </div>
      </header>

      {/* Main Content: Saved Presets Bar + Merged Groups & Standalone Rooms */}
      <div className="flex-1 space-y-6 px-6 py-6 sm:px-8">
        {/* Saved Room Presets Strip */}
        {players.length > 0 ? (
          <section
            aria-label="Saved Room Presets"
            className="rounded-2xl border border-white/[0.08] bg-[#121215] px-4 py-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bookmark className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                <h2 className="text-xs font-bold uppercase tracking-[0.1em] text-zinc-300">
                  Saved Room Presets
                </h2>
              </div>

              <button
                type="button"
                onClick={() => openGroupRooms(activePlayerId ?? undefined)}
                className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-[11px] font-semibold text-zinc-300 transition hover:border-[#1db954]/40 hover:text-white cursor-pointer"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                Save / Manage Presets
              </button>
            </div>

            {presets.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500">
                Save named multi-room combinations (e.g., &ldquo;Downstairs&rdquo; or &ldquo;Whole House&rdquo;) in{' '}
                <button
                  type="button"
                  onClick={() => openGroupRooms(activePlayerId ?? undefined)}
                  className="text-zinc-300 underline underline-offset-2 hover:text-white cursor-pointer"
                >
                  Group Rooms
                </button>{' '}
                for one-click grouping.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {presets.map((preset) => {
                  const isActivePreset = isPresetCurrentlyActive(preset);
                  const isApplying = applyingPresetId === preset.id;
                  return (
                    <div
                      key={preset.id}
                      className={`inline-flex items-center rounded-full border transition ${
                        isActivePreset
                          ? 'border-[#1db954]/50 bg-[#1db954]/15 text-[#1ed760]'
                          : 'border-white/[0.1] bg-[#18181c] text-zinc-200 hover:border-white/[0.2]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={Boolean(applyingPresetId)}
                        onClick={() => void handleApplyPreset(preset)}
                        className="inline-flex items-center gap-2 py-1.5 pl-3.5 pr-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {isApplying ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : null}
                        <span>{preset.name}</span>
                        <span className="rounded-full bg-black/30 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300">
                          {preset.memberIds.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteRoomPreset(preset.id)}
                        aria-label={`Delete preset ${preset.name}`}
                        title="Delete preset"
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-zinc-500 transition hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Empty State or Unified Group + Standalone Room Grid */}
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
                    className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760] cursor-pointer"
                  >
                    Connect to LMS
                  </button>
                  <button
                    type="button"
                    onClick={() => setDemoMode(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white hover:bg-white/[0.12] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" aria-hidden="true" />
                    Demo Mode
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRefresh()}
                  className="rounded-full bg-[#1db954] px-4 py-2 text-xs font-bold text-black hover:bg-[#1ed760] cursor-pointer"
                >
                  Scan for Players
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {playerGroups.map((group) => {
              const isActiveGroup = Boolean(
                activePlayerId &&
                  group.members.some(
                    (m) => m.id.toLowerCase() === activePlayerId.toLowerCase(),
                  ),
              );

              if (group.isGroup) {
                return (
                  <MergedGroupCard
                    key={group.id}
                    group={group}
                    isActiveGroup={isActiveGroup}
                    nowPlayingTrack={isActiveGroup ? playerStatus?.currentTrack ?? null : null}
                    onSelect={selectPlayer}
                    onTogglePlayback={(id) => playbackControl('toggle', id)}
                    onTogglePower={(power, id) => setPower(power, id)}
                    onSetVolume={(vol, id) => setVolume(vol, id)}
                    onSetGroupVolumes={setGroupVolumes}
                    onToggleMute={(id) => setMute('toggle', id)}
                    onUnsync={unsyncPlayer}
                    onUngroupAll={ungroupAllRooms}
                    onEditGroup={(leaderId) => openGroupRooms(leaderId)}
                    onOpenAudioPrefs={openAudioPrefs}
                  />
                );
              }

              return (
                <StandaloneRoomCard
                  key={group.leader.id}
                  player={group.leader}
                  isActive={isActiveGroup}
                  canGroup={connectedCount >= 2}
                  onSelect={selectPlayer}
                  onTogglePower={(power, id) => setPower(power, id)}
                  onTogglePlayback={(id) => playbackControl('toggle', id)}
                  onSetVolume={(vol, id) => setVolume(vol, id)}
                  onToggleMute={(id) => setMute('toggle', id)}
                  onRename={renamePlayer}
                  onOpenGroupRooms={(leaderId) => openGroupRooms(leaderId)}
                  onOpenAudioPrefs={openAudioPrefs}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export default RoomsView;
