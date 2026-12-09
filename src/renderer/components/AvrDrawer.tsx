import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Minus,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { DENON_INPUT_SOURCES, DENON_SOUND_MODES } from '@shared/types';
import { useApp } from '../context/AppContext';

export const AvrDrawer: React.FC = () => {
  const {
    avrDrawerOpen,
    setAvrDrawerOpen,
    avrState,
    settings,
    demoMode,
    setDemoMode,
    openSettingsTab,
    avrSetPower,
    avrSetVolume,
    avrVolumeStep,
    avrSetMute,
    avrSetInput,
    avrSetSoundMode,
    avrSetZone2Power,
    avrSetZone2Volume,
    avrSetZone2Mute,
    avrSetZone2Input,
    avrRefresh,
  } = useApp();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);

  const [refreshing, setRefreshing] = useState(false);
  const [activeZone, setActiveZone] = useState<'main' | 'zone2'>('main');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const [dragZone2Volume, setDragZone2Volume] = useState<number | null>(null);
  const volThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const z2VolThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Synchronize native top-layer modal <dialog> with React open state
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (avrDrawerOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      // Guarantee initial keyboard focus lands on the Close button on every open
      requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (dialog.open) {
      dialog.close();
    }
  }, [avrDrawerOpen]);

  useEffect(() => {
    const clearDrag = (): void => {
      setDragVolume(null);
      setDragZone2Volume(null);
    };
    window.addEventListener('pointerup', clearDrag);
    window.addEventListener('pointercancel', clearDrag);
    return () => {
      window.removeEventListener('pointerup', clearDrag);
      window.removeEventListener('pointercancel', clearDrag);
      if (volThrottleRef.current) clearTimeout(volThrottleRef.current);
      if (z2VolThrottleRef.current) clearTimeout(z2VolThrottleRef.current);
    };
  }, []);

  const isOutsideSheet = (e: React.PointerEvent<HTMLDialogElement>): boolean => {
    const sheet = sheetRef.current;
    if (!sheet) return false;
    const rect = sheet.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  const handleDialogPointerDown = (e: React.PointerEvent<HTMLDialogElement>): void => {
    pressedOutsideRef.current = isOutsideSheet(e);
  };

  const handleDialogPointerUp = (e: React.PointerEvent<HTMLDialogElement>): void => {
    if (pressedOutsideRef.current && isOutsideSheet(e)) {
      pressedOutsideRef.current = false;
      dialogRef.current?.close();
    } else {
      pressedOutsideRef.current = false;
    }
  };

  const handleDialogClose = (): void => {
    setAvrDrawerOpen(false);
  };

  const handleRefresh = async (): Promise<void> => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await avrRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleOpenSettings = (): void => {
    dialogRef.current?.close();
    openSettingsTab('avr');
  };

  const isConfigured = settings.avr.enabled || avrState.connected || demoMode;
  const brand = avrState.brand || settings.avr.brand;
  const brandUpper = brand === 'marantz' ? 'MARANTZ' : 'DENON';
  const hostDisplay = avrState.host || settings.avr.host || 'Not configured';
  const maxVolume = Math.max(10, Math.min(98, avrState.maxVolume || settings.avr.maxVolume || 75));
  const currentVol = Math.min(maxVolume, Math.max(0, dragVolume ?? avrState.volume));
  const currentDb = Number((currentVol - 80).toFixed(1));
  const isPowerOn = avrState.power === 'ON';
  const z2PowerOn = avrState.zone2Power === 'ON';
  const z2MaxVol = Math.floor(maxVolume);
  const currentZ2Vol = Math.min(z2MaxVol, Math.max(0, Math.round(dragZone2Volume ?? avrState.zone2Volume ?? 0)));
  const currentZ2Db = Number((currentZ2Vol - 80).toFixed(1));

  const handleVolumeSliderChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const next = Number(event.target.value);
    setDragVolume(next);
    if (volThrottleRef.current) {
      clearTimeout(volThrottleRef.current);
    }
    volThrottleRef.current = setTimeout(() => {
      void avrSetVolume(next);
    }, 45);
  };

  const handleZone2VolumeChange = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const next = Number(event.target.value);
    setDragZone2Volume(next);
    if (z2VolThrottleRef.current) {
      clearTimeout(z2VolThrottleRef.current);
    }
    z2VolThrottleRef.current = setTimeout(() => {
      void avrSetZone2Volume(next);
    }, 55);
  };

  return (
    <dialog
      ref={dialogRef}
      className="avr-drawer-dialog"
      aria-labelledby="avr-drawer-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={handleDialogClose}
      onPointerDown={handleDialogPointerDown}
      onPointerUp={handleDialogPointerUp}
    >
      <div className="h-full w-full flex justify-end">
        <div
          ref={sheetRef}
          className={`w-[380px] max-w-[92vw] h-full bg-[#121215] border-l border-white/[0.1] shadow-2xl flex flex-col ${
            avrDrawerOpen ? 'animate-slide-in-right' : ''
          }`}
        >
          {/* Drawer Header */}
          <div className="px-5 py-4 border-b border-white/[0.08] bg-[#151519] flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-widest border ${
                    brand === 'marantz'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : 'bg-[#1db954]/15 text-[#1ed760] border-[#1db954]/35'
                  }`}
                >
                  {brandUpper}
                </span>
                <h1
                  id="avr-drawer-title"
                  className="text-sm font-semibold text-white tracking-tight truncate"
                >
                  AV Receiver Control
                </h1>
              </div>

              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    avrState.connected
                      ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.7)]'
                      : 'bg-zinc-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-mono text-[11px] truncate">{hostDisplay}</span>
                {demoMode && (
                  <button
                    type="button"
                    onClick={() => setDemoMode(false)}
                    className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300 hover:bg-amber-500/25 transition-colors cursor-pointer"
                    title="Exit Demo Mode to use your real Denon/Marantz receiver"
                  >
                    Exit Demo
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleRefresh()}
                aria-label="Refresh AVR status"
                title="Refresh AVR state"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin text-[#1ed760]' : ''}`}
                  aria-hidden="true"
                />
              </button>
              <button
                ref={closeBtnRef}
                type="button"
                autoFocus
                onClick={() => dialogRef.current?.close()}
                aria-label="Close AVR control drawer"
                title="Close (Esc)"
                className="h-8 w-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto studio-scroll p-5 space-y-6">
            {!isConfigured ? (
              <div className="rounded-2xl bg-[#18181c] border border-white/[0.08] p-5 space-y-4">
                <div className="h-11 w-11 rounded-xl bg-[#1db954]/15 border border-[#1db954]/30 flex items-center justify-center text-[#1ed760]">
                  <Radio className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-base font-semibold text-white">
                    Connect your Denon or Marantz AVR
                  </h2>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    Control receiver power, half-dB master volume with a hardware safety ceiling,
                    input sources, and Pure Direct / Stereo sound modes directly over Telnet (port
                    23).
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleOpenSettings}
                    className="w-full h-9 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-black text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Configure AVR in Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDemoMode(true)}
                    className="w-full h-9 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Preview AVR in Demo Mode
                  </button>
                </div>
              </div>
            ) : (
              <>
                {avrState.lastError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-200"
                  >
                    <AlertTriangle
                      className="h-4 w-4 text-rose-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <span>{avrState.lastError}</span>
                  </div>
                )}

                {/* Zone Switcher (Main Zone / Zone 2) */}
                <div
                  role="tablist"
                  aria-label="AVR Zones"
                  className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#09090b] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeZone === 'main'}
                    onClick={() => setActiveZone('main')}
                    className={`rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                      activeZone === 'main'
                        ? 'bg-[#1db954] text-black shadow-sm'
                        : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    Main Zone
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeZone === 'zone2'}
                    onClick={() => setActiveZone('zone2')}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                      activeZone === 'zone2'
                        ? 'bg-[#1db954] text-black shadow-sm'
                        : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'
                    }`}
                  >
                    <span>Zone 2</span>
                    {z2PowerOn ? (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          activeZone === 'zone2' ? 'bg-black' : 'bg-[#1ed760]'
                        }`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                </div>

                {activeZone === 'zone2' ? (
                  <>
                    {/* Zone 2 Power */}
                    <section aria-label="Zone 2 Power Control">
                      <div className="rounded-xl bg-[#18181c] border border-white/[0.08] p-4 flex items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                            Zone 2 Power
                          </span>
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${
                                z2PowerOn
                                  ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.75)]'
                                  : 'bg-amber-400'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="text-sm font-semibold text-white">
                              {z2PowerOn
                                ? 'Zone 2 ON'
                                : avrState.zone2Power === 'STANDBY'
                                  ? 'Off / Standby'
                                  : 'Unknown'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => void avrSetZone2Power(!z2PowerOn)}
                          aria-pressed={z2PowerOn}
                          className={`h-10 px-4 rounded-xl font-semibold text-xs flex items-center gap-2 border transition-all cursor-pointer ${
                            z2PowerOn
                              ? 'bg-[#1db954]/20 hover:bg-[#1db954]/30 border-[#1db954]/50 text-[#1ed760]'
                              : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                          }`}
                        >
                          <Power className="h-4 w-4" aria-hidden="true" />
                          <span>{z2PowerOn ? 'ON' : 'OFF'}</span>
                        </button>
                      </div>
                    </section>

                    {/* Zone 2 Volume */}
                    <section aria-label="Zone 2 Volume" className="space-y-3">
                      <div className="rounded-xl bg-[#09090b] border border-white/[0.08] p-4 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                            Zone 2 Volume
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono text-zinc-300">
                            <ShieldCheck className="h-3 w-3 text-[#1ed760]" aria-hidden="true" />
                            Max {(z2MaxVol - 80) > 0 ? '+' : ''}{(z2MaxVol - 80).toFixed(1)} dB
                          </span>
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <div
                            className={`font-mono tabular-nums text-3xl font-bold tracking-tight ${
                              avrState.zone2Muted ? 'text-rose-400' : 'text-white'
                            }`}
                          >
                            {avrState.zone2Muted
                              ? 'MUTED'
                              : `${currentZ2Db > 0 ? '+' : ''}${currentZ2Db.toFixed(1)} dB`}
                          </div>
                          <div className="text-right">
                            <div className="font-mono tabular-nums text-sm font-semibold text-[#1ed760]">
                              {currentZ2Vol}
                            </div>
                            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                              Z2 Scale
                            </div>
                          </div>
                        </div>

                        <input
                          type="range"
                          className="studio-slider"
                          min={0}
                          max={z2MaxVol}
                          step={1}
                          value={currentZ2Vol}
                          aria-label="AVR Zone 2 volume"
                          onChange={handleZone2VolumeChange}
                          style={
                            {
                              '--attr-min': 0,
                              '--attr-max': z2MaxVol,
                              '--control-value': currentZ2Vol,
                            } as React.CSSProperties
                          }
                        />

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => void avrSetZone2Volume(Math.max(0, currentZ2Vol - 1))}
                            aria-label="Decrease Zone 2 volume by 1 dB"
                            className="h-9 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.08] text-xs font-mono font-medium text-zinc-200 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>1 dB</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void avrSetZone2Mute('toggle')}
                            aria-pressed={avrState.zone2Muted}
                            className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                              avrState.zone2Muted
                                ? 'bg-rose-500/20 border-rose-500/45 text-rose-300'
                                : 'bg-[#18181c] hover:bg-[#242429] border-white/[0.08] text-zinc-200'
                            }`}
                          >
                            {avrState.zone2Muted ? (
                              <>
                                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Muted</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Mute</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void avrSetZone2Volume(Math.min(z2MaxVol, currentZ2Vol + 1))
                            }
                            aria-label="Increase Zone 2 volume by 1 dB"
                            className="h-9 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.08] text-xs font-mono font-medium text-zinc-200 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>1 dB</span>
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Zone 2 Source */}
                    <section aria-label="Zone 2 Input Source" className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                          Zone 2 Source
                        </h2>
                        {avrState.zone2InputSource && (
                          <span className="text-[11px] font-mono text-[#1ed760]">
                            {avrState.zone2InputSource}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {DENON_INPUT_SOURCES.map((source) => {
                          const active = avrState.zone2InputSource === source.code;
                          return (
                            <button
                              key={`z2-${source.code}`}
                              type="button"
                              onClick={() => void avrSetZone2Input(source.code)}
                              aria-pressed={active}
                              className={`px-1.5 py-2.5 rounded-lg border text-[11px] font-medium truncate transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[#1db954]/20 border-[#1db954]/55 text-[#1ed760] font-semibold'
                                  : 'bg-[#18181c] hover:bg-[#242429] border-white/[0.07] text-zinc-300 hover:text-white'
                              }`}
                              title={`Zone 2: ${source.label} (${source.code})`}
                            >
                              {source.label}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </>
                ) : (
                  <>
                {/* Power Control */}
                <section aria-label="AVR Power Control">
                  <div className="rounded-xl bg-[#18181c] border border-white/[0.08] p-4 flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Main Zone Power
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isPowerOn
                              ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.75)]'
                              : 'bg-amber-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="text-sm font-semibold text-white">
                          {isPowerOn ? 'Power ON' : avrState.power === 'STANDBY' ? 'Standby' : 'Unknown'}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void avrSetPower(!isPowerOn)}
                      aria-pressed={isPowerOn}
                      aria-label={isPowerOn ? 'Turn AVR to standby' : 'Power on AVR'}
                      className={`h-10 px-4 rounded-xl font-semibold text-xs flex items-center gap-2 border transition-all cursor-pointer ${
                        isPowerOn
                          ? 'bg-[#1db954]/20 hover:bg-[#1db954]/30 border-[#1db954]/50 text-[#1ed760] shadow-[0_0_16px_-4px_rgba(29,185,84,0.5)]'
                          : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      <Power className="h-4 w-4" aria-hidden="true" />
                      <span>{isPowerOn ? 'ON' : 'STANDBY'}</span>
                    </button>
                  </div>
                </section>

                {/* Master Volume */}
                <section aria-label="Master Volume" className="space-y-3">
                  <div className="rounded-xl bg-[#09090b] border border-white/[0.08] p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Master Volume
                      </span>
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] font-mono text-zinc-300"
                        title={`Safety ceiling prevents volume above ${(maxVolume - 80) > 0 ? '+' : ''}${(maxVolume - 80).toFixed(1)} dB (Denon scale ${maxVolume})`}
                      >
                        <ShieldCheck className="h-3 w-3 text-[#1ed760]" aria-hidden="true" />
                        Max {(maxVolume - 80) > 0 ? '+' : ''}{(maxVolume - 80).toFixed(1)} dB
                      </span>
                    </div>

                    {/* Large Studio Digital Readout */}
                    <div className="flex items-baseline justify-between gap-2">
                      <div
                        className={`font-mono tabular-nums text-3xl font-bold tracking-tight ${
                          avrState.muted ? 'text-rose-400' : 'text-white'
                        }`}
                      >
                        {avrState.muted
                          ? 'MUTED'
                          : `${currentDb > 0 ? '+' : ''}${currentDb.toFixed(1)} dB`}
                      </div>
                      <div className="text-right">
                        <div className="font-mono tabular-nums text-sm font-semibold text-[#1ed760]">
                          {currentVol.toFixed(1)}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                          Abs Scale
                        </div>
                      </div>
                    </div>

                    {/* Native Accessible Volume Slider */}
                    <input
                      type="range"
                      className="studio-slider"
                      min={0}
                      max={maxVolume}
                      step={0.5}
                      value={currentVol}
                      aria-label="AVR master volume"
                      aria-valuetext={
                        avrState.muted
                          ? 'Muted'
                          : `${currentDb.toFixed(1)} decibels, absolute level ${currentVol.toFixed(1)}`
                      }
                      onChange={handleVolumeSliderChange}
                      style={
                        {
                          '--attr-min': 0,
                          '--attr-max': maxVolume,
                          '--control-value': currentVol,
                        } as React.CSSProperties
                      }
                    />

                    {/* Fine Step (-0.5 dB / Mute / +0.5 dB) */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => void avrVolumeStep('down')}
                        aria-label="Decrease AVR volume by 0.5 decibels"
                        className="h-9 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.08] text-xs font-mono font-medium text-zinc-200 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>0.5 dB</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void avrSetMute('toggle')}
                        aria-pressed={avrState.muted}
                        aria-label={avrState.muted ? 'Unmute AVR' : 'Mute AVR'}
                        className={`h-9 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          avrState.muted
                            ? 'bg-rose-500/20 border-rose-500/45 text-rose-300'
                            : 'bg-[#18181c] hover:bg-[#242429] border-white/[0.08] text-zinc-200'
                        }`}
                      >
                        {avrState.muted ? (
                          <>
                            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Muted</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Mute</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => void avrVolumeStep('up')}
                        aria-label="Increase AVR volume by 0.5 decibels"
                        className="h-9 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.08] text-xs font-mono font-medium text-zinc-200 flex items-center justify-center gap-1 transition-colors cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>0.5 dB</span>
                      </button>
                    </div>
                  </div>
                </section>

                {/* Input Source Grid */}
                <section aria-label="Input Source" className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Input Source
                    </h2>
                    {avrState.inputSource && (
                      <span className="text-[11px] font-mono text-[#1ed760]">
                        {avrState.inputSource}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {DENON_INPUT_SOURCES.map((source) => {
                      const active = avrState.inputSource === source.code;
                      return (
                        <button
                          key={source.code}
                          type="button"
                          onClick={() => void avrSetInput(source.code)}
                          aria-pressed={active}
                          className={`px-1.5 py-2.5 rounded-lg border text-[11px] font-medium truncate transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1db954]/20 border-[#1db954]/55 text-[#1ed760] font-semibold'
                              : 'bg-[#18181c] hover:bg-[#242429] border-white/[0.07] text-zinc-300 hover:text-white'
                          }`}
                          title={`${source.label} (${source.code})`}
                        >
                          {source.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Sound Mode Grid */}
                <section aria-label="Sound Mode" className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Sound Mode
                    </h2>
                    {avrState.soundMode && (
                      <span className="text-[11px] font-mono text-[#1ed760] truncate max-w-[180px]">
                        {avrState.soundMode}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {DENON_SOUND_MODES.map((mode) => {
                      const active = avrState.soundMode === mode.code;
                      return (
                        <button
                          key={mode.code}
                          type="button"
                          onClick={() => void avrSetSoundMode(mode.code)}
                          aria-pressed={active}
                          className={`px-3 py-2 rounded-lg border text-xs font-medium truncate text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1db954]/20 border-[#1db954]/55 text-[#1ed760] font-semibold'
                              : 'bg-[#18181c] hover:bg-[#242429] border-white/[0.07] text-zinc-300 hover:text-white'
                          }`}
                          title={mode.label}
                        >
                          {mode.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
                  </>
                )}
              </>
            )}
          </div>

          {/* Drawer Footer */}
          <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#151519] flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] font-mono text-zinc-500">
              Telnet Port {avrState.port || settings.avr.port}
            </span>
            <button
              type="button"
              onClick={handleOpenSettings}
              className="h-8 px-3 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.1] text-xs font-medium text-zinc-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
              <span>AVR Settings</span>
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
};
