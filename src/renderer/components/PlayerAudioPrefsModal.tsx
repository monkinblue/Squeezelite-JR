import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Loader2, Save, Sliders, X } from 'lucide-react';
import type { PlayerAudioPrefs } from '@shared/types';
import { useApp } from '../context/AppContext';

const CLOSED_BY_ANY = {
  closedby: 'any',
} as unknown as React.DialogHTMLAttributes<HTMLDialogElement>;

const TRANSITION_OPTIONS: ReadonlyArray<{ value: 0 | 1 | 2 | 3 | 4; label: string }> = [
  { value: 0, label: 'None (Gapless / Direct)' },
  { value: 1, label: 'Crossfade' },
  { value: 2, label: 'Fade In' },
  { value: 3, label: 'Fade Out' },
  { value: 4, label: 'Fade In & Fade Out' },
];

const REPLAY_GAIN_OPTIONS: ReadonlyArray<{ value: 0 | 1 | 2 | 3; label: string }> = [
  { value: 0, label: 'Off (Bit-Perfect)' },
  { value: 1, label: 'Track Gain' },
  { value: 2, label: 'Album Gain' },
  { value: 3, label: 'Smart Gain (Album for sequential tracks)' },
];

export function PlayerAudioPrefsModal(): React.JSX.Element {
  const {
    audioPrefsPlayerId,
    closeAudioPrefs,
    players,
    getPlayerAudioPrefs,
    setPlayerAudioPrefs,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const headingId = useId();
  const transitionId = useId();
  const durationId = useId();
  const replayGainId = useId();
  const syncVolId = useId();
  const digitalVolId = useId();

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [prefs, setPrefs] = useState<PlayerAudioPrefs>({
    transitionType: 0,
    transitionDuration: 10,
    replayGainMode: 0,
    syncVolume: false,
    digitalVolumeControl: true,
  });

  const targetPlayer = players.find((p) => p.id === audioPrefsPlayerId) ?? null;
  const isOpen = Boolean(audioPrefsPlayerId);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      requestAnimationFrame(() => closeBtnRef.current?.focus());
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!audioPrefsPlayerId) return;
    let cancelled = false;
    setLoading(true);
    void getPlayerAudioPrefs(audioPrefsPlayerId)
      .then((res) => {
        if (!cancelled) setPrefs(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [audioPrefsPlayerId, getPlayerAudioPrefs]);

  const handleClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    closeAudioPrefs();
  }, [closeAudioPrefs]);

  const isOutsideSheet = (event: React.PointerEvent<HTMLDialogElement>): boolean => {
    const sheet = sheetRef.current;
    if (!sheet) return false;
    const rect = sheet.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!audioPrefsPlayerId || saving) return;
    setSaving(true);
    try {
      const updated = await setPlayerAudioPrefs(prefs, audioPrefsPlayerId);
      setPrefs(updated);
      handleClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-labelledby={headingId}
      onClose={closeAudioPrefs}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutsideSheet(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutsideSheet(e)) {
          pressedOutsideRef.current = false;
          handleClose();
        } else {
          pressedOutsideRef.current = false;
        }
      }}
      {...CLOSED_BY_ANY}
    >
      {isOpen ? (
        <div className="flex h-full w-full items-center justify-center p-4">
          <section
            ref={sheetRef}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-white/[0.12] bg-[#121215] text-zinc-100 shadow-2xl shadow-black/70"
          >
            <header className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
              <div className="min-w-0">
                <h2 id={headingId} className="flex items-center gap-2 text-base font-bold text-white">
                  <Sliders className="h-4 w-4 text-[#1db954]" aria-hidden="true" />
                  Player Audio Preferences
                </h2>
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  {targetPlayer?.name ?? audioPrefsPlayerId} · LMS Server Preferences
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                onClick={handleClose}
                aria-label="Close audio preferences"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.04] text-zinc-300 transition hover:bg-white/[0.12] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </header>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin text-[#1db954]" aria-hidden="true" />
                Loading player preferences from LMS...
              </div>
            ) : (
              <form onSubmit={(e) => void handleSave(e)} className="space-y-4 p-5">
                {/* Crossfade / Transition Type */}
                <div className="space-y-1.5">
                  <label htmlFor={transitionId} className="block text-xs font-semibold text-zinc-200">
                    Track Transition / Crossfade
                  </label>
                  <select
                    id={transitionId}
                    value={prefs.transitionType}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        transitionType: Number(e.target.value) as PlayerAudioPrefs['transitionType'],
                      }))
                    }
                    className="w-full rounded-xl border border-white/[0.1] bg-[#18181c] px-3 py-2 text-xs text-zinc-100 focus:border-[#1db954] focus:outline-none"
                  >
                    {TRANSITION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Transition Duration */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor={durationId} className="text-xs font-semibold text-zinc-200">
                      Transition Duration
                    </label>
                    <span className="text-xs font-bold tabular-nums text-[#1ed760]">
                      {prefs.transitionDuration}s
                    </span>
                  </div>
                  <input
                    id={durationId}
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    disabled={prefs.transitionType === 0}
                    value={prefs.transitionDuration}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        transitionDuration: Number(e.target.value),
                      }))
                    }
                    className="studio-slider w-full disabled:opacity-40"
                    style={
                      {
                        '--attr-min': 0,
                        '--attr-max': 30,
                        '--control-value': prefs.transitionDuration,
                      } as React.CSSProperties
                    }
                  />
                </div>

                {/* ReplayGain Mode */}
                <div className="space-y-1.5">
                  <label htmlFor={replayGainId} className="block text-xs font-semibold text-zinc-200">
                    Volume Adjustment (ReplayGain)
                  </label>
                  <select
                    id={replayGainId}
                    value={prefs.replayGainMode}
                    onChange={(e) =>
                      setPrefs((prev) => ({
                        ...prev,
                        replayGainMode: Number(e.target.value) as PlayerAudioPrefs['replayGainMode'],
                      }))
                    }
                    className="w-full rounded-xl border border-white/[0.1] bg-[#18181c] px-3 py-2 text-xs text-zinc-100 focus:border-[#1db954] focus:outline-none"
                  >
                    {REPLAY_GAIN_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sync Volume Toggle */}
                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#18181c]/60 px-4 py-3">
                  <div>
                    <label htmlFor={syncVolId} className="block cursor-pointer text-xs font-semibold text-zinc-100">
                      Synchronize Volume with Group
                    </label>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Mirror LMS volume adjustments across synced rooms.
                    </p>
                  </div>
                  <input
                    id={syncVolId}
                    type="checkbox"
                    checked={prefs.syncVolume}
                    onChange={(e) =>
                      setPrefs((prev) => ({ ...prev, syncVolume: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#1db954] cursor-pointer"
                  />
                </div>

                {/* Digital Volume Control Toggle */}
                <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] bg-[#18181c]/60 px-4 py-3">
                  <div>
                    <label htmlFor={digitalVolId} className="block cursor-pointer text-xs font-semibold text-zinc-100">
                      Variable Digital Volume Control
                    </label>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Uncheck to lock LMS output at 100% (recommended when controlling volume via Denon/Marantz AVR).
                    </p>
                  </div>
                  <input
                    id={digitalVolId}
                    type="checkbox"
                    checked={prefs.digitalVolumeControl}
                    onChange={(e) =>
                      setPrefs((prev) => ({ ...prev, digitalVolumeControl: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#1db954] cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-zinc-300 transition hover:bg-white/[0.1] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1db954] px-4 py-2 text-xs font-bold text-black transition hover:bg-[#1ed760] disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Save Preferences
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      ) : null}
    </dialog>
  );
}

export default PlayerAudioPrefsModal;
