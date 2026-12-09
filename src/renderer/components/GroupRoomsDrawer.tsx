import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Crown,
  Laptop,
  Layers,
  Link2,
  Loader2,
  Plus,
  Speaker,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { RoomPreset } from '@shared/types';
import { useApp } from '../context/AppContext';
import { getSyncedMemberIds } from '../utils/roomGrouping';

const CLOSED_BY_ANY = { closedby: 'any' } as Record<string, string>;

export const GroupRoomsDrawer: React.FC = () => {
  const {
    groupDrawerOpen,
    setGroupDrawerOpen,
    groupRoomsLeaderId,
    players,
    activePlayerId,
    settings,
    syncPlayers,
    unsyncPlayer,
    groupAllRooms,
    ungroupAllRooms,
    saveRoomPreset,
    deleteRoomPreset,
    applyRoomPreset,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const pointerDownOutsideRef = useRef(false);

  const headingId = useId();
  const leaderSelectId = useId();
  const presetInputId = useId();

  const connectedPlayers = useMemo(
    () => players.filter((p) => p.connected),
    [players],
  );
  const offlinePlayers = useMemo(
    () => players.filter((p) => !p.connected),
    [players],
  );

  const [selectedLeaderId, setSelectedLeaderId] = useState<string>('');
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'groupAll' | 'ungroupAll' | null>(null);
  const [presetName, setPresetName] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [applyingPresetId, setApplyingPresetId] = useState<string | null>(null);

  // Resolve active leader when drawer opens or player list changes
  useEffect(() => {
    if (!groupDrawerOpen) return;
    const preferred =
      groupRoomsLeaderId ?? activePlayerId ?? connectedPlayers[0]?.id ?? players[0]?.id ?? '';
    if (preferred && players.some((p) => p.id === preferred)) {
      setSelectedLeaderId(preferred);
    } else if (connectedPlayers[0]) {
      setSelectedLeaderId(connectedPlayers[0].id);
    } else {
      setSelectedLeaderId('');
    }
  }, [groupDrawerOpen, groupRoomsLeaderId, activePlayerId, connectedPlayers, players]);

  // Sync top-layer modal <dialog> open/close state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (groupDrawerOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [groupDrawerOpen]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setGroupDrawerOpen(false);
  };

  const handleDialogPointerDown = (event: React.PointerEvent<HTMLDialogElement>) => {
    const sheet = sheetRef.current;
    pointerDownOutsideRef.current = Boolean(sheet && !sheet.contains(event.target as Node));
  };

  const handleDialogPointerUp = (event: React.PointerEvent<HTMLDialogElement>) => {
    const sheet = sheetRef.current;
    if (
      pointerDownOutsideRef.current &&
      sheet &&
      !sheet.contains(event.target as Node)
    ) {
      handleClose();
    }
    pointerDownOutsideRef.current = false;
  };

  const leaderPlayer = useMemo(
    () => players.find((p) => p.id === selectedLeaderId) ?? connectedPlayers[0] ?? null,
    [players, selectedLeaderId, connectedPlayers],
  );

  const syncedMemberIds = useMemo(
    () => getSyncedMemberIds(players, leaderPlayer?.id ?? null),
    [players, leaderPlayer?.id],
  );

  const otherConnectedPlayers = useMemo(
    () =>
      connectedPlayers
        .filter((p) => p.id !== leaderPlayer?.id)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [connectedPlayers, leaderPlayer?.id],
  );

  const syncedCount = syncedMemberIds.size;
  const allConnectedGrouped =
    connectedPlayers.length > 1 &&
    connectedPlayers.every((p) => syncedMemberIds.has(p.id));
  const hasFollowers = syncedCount > 1;
  const presets = settings.roomPresets ?? [];

  const handleToggleRoom = async (roomId: string, currentlySynced: boolean) => {
    if (!leaderPlayer || busyRoomId || bulkBusy) return;
    setBusyRoomId(roomId);
    try {
      if (currentlySynced) {
        // LMS spec: [roomId, ['sync', '-']]
        await unsyncPlayer(roomId);
      } else {
        // LMS spec: [leaderPlayerId, ['sync', joiningPlayerId]]
        await syncPlayers(leaderPlayer.id, roomId);
      }
    } finally {
      setBusyRoomId(null);
    }
  };

  const handleGroupAll = async () => {
    if (!leaderPlayer || bulkBusy || busyRoomId) return;
    setBulkBusy('groupAll');
    try {
      await groupAllRooms(leaderPlayer.id);
    } finally {
      setBulkBusy(null);
    }
  };

  const handleUngroupAll = async () => {
    if (!leaderPlayer || bulkBusy || busyRoomId) return;
    setBulkBusy('ungroupAll');
    try {
      await ungroupAllRooms(leaderPlayer.id);
    } finally {
      setBulkBusy(null);
    }
  };

  const handleSavePreset = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = presetName.trim();
    if (!trimmed || !leaderPlayer || savingPreset) return;
    setSavingPreset(true);
    try {
      const members = Array.from(syncedMemberIds);
      await saveRoomPreset(trimmed, leaderPlayer.id, members);
      setPresetName('');
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = async (preset: RoomPreset) => {
    if (applyingPresetId || bulkBusy || busyRoomId) return;
    setApplyingPresetId(preset.id);
    try {
      await applyRoomPreset(preset);
      setSelectedLeaderId(preset.leaderId);
    } finally {
      setApplyingPresetId(null);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-labelledby={headingId}
      onClose={() => setGroupDrawerOpen(false)}
      onPointerDown={handleDialogPointerDown}
      onPointerUp={handleDialogPointerUp}
      {...CLOSED_BY_ANY}
    >
      {groupDrawerOpen ? (
        <aside
          ref={sheetRef}
          className="animate-slide-in-right ml-auto flex h-full w-full max-w-[430px] flex-col border-l border-white/[0.1] bg-[#121215] shadow-[-16px_0_48px_rgba(0,0,0,0.65)]"
        >
          {/* Header */}
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
            <div className="min-w-0">
              <h2 id={headingId} className="flex items-center gap-2 text-base font-bold text-white">
                <Layers className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                Group Rooms
              </h2>
              <p className="mt-0.5 truncate text-xs text-zinc-400">
                {leaderPlayer
                  ? `${syncedCount} of ${connectedPlayers.length} connected room${
                      connectedPlayers.length === 1 ? '' : 's'
                    } in group`
                  : 'Connect players to build multi-room groups'}
              </p>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              autoFocus
              onClick={handleClose}
              aria-label="Close group rooms drawer"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.12] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </header>

          {/* Body */}
          <div className="studio-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {connectedPlayers.length === 0 ? (
              <div className="rounded-xl border border-white/[0.08] bg-[#18181c] p-6 text-center">
                <Speaker className="mx-auto mb-2.5 h-8 w-8 text-zinc-600" aria-hidden="true" />
                <p className="text-sm font-semibold text-zinc-200">No connected rooms</p>
                <p className="mt-1 text-xs text-zinc-400">
                  Start the local Squeezelite engine or power on players on your LMS network.
                </p>
              </div>
            ) : (
              <>
                {/* Active Leader Selector */}
                <section aria-label="Sync Group Leader" className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={leaderSelectId}
                      className="text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400"
                    >
                      Playback Leader
                    </label>
                    <span className="text-[11px] text-[#1ed760]">Preserves queue</span>
                  </div>

                  <select
                    id={leaderSelectId}
                    value={leaderPlayer?.id ?? ''}
                    onChange={(e) => setSelectedLeaderId(e.target.value)}
                    disabled={Boolean(busyRoomId || bulkBusy)}
                    className="w-full rounded-xl border border-white/[0.1] bg-[#18181c] px-3 py-2.5 text-sm font-semibold text-white focus:border-[#1db954] focus:outline-none disabled:opacity-50"
                  >
                    {connectedPlayers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.isPlaying ? ' (Playing)' : ''}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Rooms switched on below join{' '}
                    <span className="font-semibold text-zinc-200">{leaderPlayer?.name}</span>{' '}
                    without interrupting its current playback or queue.
                  </p>
                </section>

                {/* Quick Actions: Group All / Ungroup All */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={
                      !leaderPlayer ||
                      connectedPlayers.length <= 1 ||
                      allConnectedGrouped ||
                      Boolean(bulkBusy || busyRoomId)
                    }
                    onClick={() => void handleGroupAll()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1db954] px-3 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-500 cursor-pointer"
                  >
                    {bulkBusy === 'groupAll' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Group All
                  </button>

                  <button
                    type="button"
                    disabled={!leaderPlayer || !hasFollowers || Boolean(bulkBusy || busyRoomId)}
                    onClick={() => void handleUngroupAll()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-white/[0.12] hover:text-white disabled:cursor-not-allowed disabled:bg-zinc-800/70 disabled:text-zinc-500 cursor-pointer"
                  >
                    {bulkBusy === 'ungroupAll' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Ungroup All
                  </button>
                </div>

                {/* Connected Rooms Checklist */}
                <section aria-label="Rooms checklist" className="space-y-2">
                  <h3 className="text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">
                    Connected Rooms
                  </h3>

                  <ul className="space-y-2">
                    {/* Pinned Leader Row */}
                    {leaderPlayer ? (
                      <li className="flex items-center justify-between gap-3 rounded-xl border border-[#1db954]/40 bg-[#1db954]/[0.09] px-3.5 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <Crown className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" aria-hidden="true" />
                            <span className="truncate text-sm font-semibold text-white">
                              {leaderPlayer.name}
                            </span>
                            {leaderPlayer.isLocal ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full border border-[#1db954]/40 bg-[#1db954]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#1ed760]">
                                <Laptop className="h-2.5 w-2.5" aria-hidden="true" />
                                PC
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">
                            Group Leader · Volume {leaderPlayer.muted ? 'Muted' : `${leaderPlayer.volume}%`}
                          </p>
                        </div>

                        <span className="inline-flex items-center gap-1 rounded-full bg-[#1db954]/20 px-2.5 py-1 text-[11px] font-bold text-[#1ed760]">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          Leader
                        </span>
                      </li>
                    ) : null}

                    {/* Toggleable Rooms */}
                    {otherConnectedPlayers.map((room) => {
                      const isSynced = syncedMemberIds.has(room.id);
                      const isBusy = busyRoomId === room.id;
                      const inOtherGroup =
                        !isSynced &&
                        (Boolean(room.syncMaster) || room.syncSlaves.length > 0);

                      return (
                        <li
                          key={room.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition ${
                            isSynced
                              ? 'border-[#1db954]/30 bg-[#181c1a]'
                              : 'border-white/[0.08] bg-[#18181c] hover:border-white/[0.15]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <Speaker
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isSynced ? 'text-[#1ed760]' : 'text-zinc-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="truncate text-sm font-medium text-white">
                                {room.name}
                              </span>
                              {room.isLocal ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full border border-[#1db954]/30 bg-[#1db954]/10 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#1ed760]">
                                  PC
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                              {isSynced
                                ? `Synced · Vol ${room.muted ? 'Muted' : `${room.volume}%`}`
                                : inOtherGroup
                                  ? 'In another group — toggle to move here'
                                  : `Standalone · Vol ${room.muted ? 'Muted' : `${room.volume}%`}`}
                            </p>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isSynced}
                            aria-label={`${isSynced ? 'Remove' : 'Add'} ${room.name} ${
                              isSynced ? 'from' : 'to'
                            } ${leaderPlayer?.name ?? 'group'}`}
                            disabled={Boolean(busyRoomId || bulkBusy)}
                            onClick={() => void handleToggleRoom(room.id, isSynced)}
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                              isSynced
                                ? 'border-[#1ed760] bg-[#1db954]'
                                : 'border-white/[0.12] bg-zinc-800 hover:bg-zinc-700'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2
                                className="mx-auto h-3.5 w-3.5 animate-spin text-white"
                                aria-hidden="true"
                              />
                            ) : (
                              <span
                                aria-hidden="true"
                                className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                  isSynced ? 'translate-x-5.5' : 'translate-x-1'
                                }`}
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  {offlinePlayers.length > 0 ? (
                    <div className="pt-2">
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        Offline ({offlinePlayers.length})
                      </p>
                      <ul className="space-y-1.5">
                        {offlinePlayers.map((room) => (
                          <li
                            key={room.id}
                            className="flex items-center justify-between rounded-xl border border-white/[0.05] bg-[#141418] px-3.5 py-2 text-xs text-zinc-500"
                          >
                            <span className="truncate">{room.name}</span>
                            <span className="text-[10px] uppercase tracking-wider">Offline</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>

                {/* Saved Room Presets */}
                <section
                  aria-label="Saved Room Presets"
                  className="space-y-3 border-t border-white/[0.08] pt-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.1em] text-zinc-400">
                      <Bookmark className="h-3.5 w-3.5 text-[#1db954]" aria-hidden="true" />
                      Saved Room Presets
                    </h3>
                    <span className="text-[11px] text-zinc-500">{presets.length} saved</span>
                  </div>

                  {/* Save Current Group Form */}
                  <form onSubmit={(e) => void handleSavePreset(e)} className="flex items-center gap-2">
                    <label htmlFor={presetInputId} className="visually-hidden">
                      Save current room group as preset
                    </label>
                    <input
                      id={presetInputId}
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="e.g. Downstairs, Whole House..."
                      disabled={!leaderPlayer || savingPreset}
                      className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#18181c] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-[#1db954] focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={!presetName.trim() || !leaderPlayer || savingPreset}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1db954] px-3 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:cursor-not-allowed disabled:bg-zinc-800 disabled:text-zinc-400 cursor-pointer"
                    >
                      {savingPreset ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Save
                    </button>
                  </form>

                  {/* Preset List */}
                  {presets.length === 0 ? (
                    <p className="text-[11px] text-zinc-500">
                      Toggle your favorite rooms above and save them for one-click multi-room recall.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {presets.map((preset) => {
                        const isApplying = applyingPresetId === preset.id;
                        const memberNames = preset.memberIds
                          .map((id) => players.find((p) => p.id === id)?.name)
                          .filter((n): n is string => Boolean(n));

                        return (
                          <li
                            key={preset.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#18181c] px-3 py-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-white">
                                {preset.name}
                              </p>
                              <p className="truncate text-[11px] text-zinc-400">
                                {memberNames.length > 0
                                  ? memberNames.join(' + ')
                                  : `${preset.memberIds.length} rooms`}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                disabled={Boolean(applyingPresetId || bulkBusy || busyRoomId)}
                                onClick={() => void handleApplyPreset(preset)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#1db954]/35 bg-[#1db954]/15 px-2.5 py-1 text-[11px] font-semibold text-[#1ed760] transition hover:bg-[#1db954]/25 disabled:opacity-50 cursor-pointer"
                              >
                                {isApplying ? (
                                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                ) : null}
                                Apply
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteRoomPreset(preset.id)}
                                aria-label={`Delete preset ${preset.name}`}
                                title="Delete preset"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-white/[0.08] hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
        </aside>
      ) : null}
    </dialog>
  );
};

export default GroupRoomsDrawer;
