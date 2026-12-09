import React from 'react';
import {
  Copy,
  Loader2,
  Minimize2,
  Minus,
  Search,
  SlidersHorizontal,
  Square,
  X,
  ZoomIn,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export const TitleBar: React.FC = () => {
  const {
    connection,
    settings,
    avrState,
    avrDrawerOpen,
    setAvrDrawerOpen,
    setCommandPaletteOpen,
    windowState,
    setZoom,
    toggleMiniPlayer,
    openSettingsTab,
    connectLms,
    demoMode,
    setDemoMode,
  } = useApp();

  const zoomPercent = Math.round(windowState.zoomFactor * 100);
  const showZoomBadge = zoomPercent !== 100;

  const isConnecting =
    connection.status === 'discovering' || connection.status === 'connecting';
  const isConnected = connection.status === 'connected';
  const isError = connection.status === 'error';

  const statusDotClass = isConnected
    ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.75)]'
    : isConnecting
      ? 'bg-amber-400 animate-pulse'
      : isError
        ? 'bg-rose-500'
        : 'bg-zinc-500';

  const statusLabel = isConnected
    ? connection.serverName || connection.host || 'LMS Connected'
    : connection.status === 'discovering'
      ? 'Discovering LMS…'
      : connection.status === 'connecting'
        ? 'Connecting…'
        : isError
          ? 'LMS Error'
          : 'Connect LMS';

  const handleLmsPillClick = (): void => {
    if (!isConnected && !isConnecting && settings.lms.host && !demoMode) {
      void connectLms();
      return;
    }
    openSettingsTab('lms');
  };

  const avrLive = avrState.connected || demoMode;
  const avrBrandLabel = avrState.brand === 'marantz' ? 'Marantz' : 'Denon';
  const avrPowerOn = avrState.power === 'ON';
  const avrBadgeText = avrState.muted
    ? 'MUTE'
    : `${avrState.volumeDb > 0 ? '+' : ''}${avrState.volumeDb.toFixed(1)} dB`;

  return (
    <header className="app-drag h-10 shrink-0 bg-[#09090b]/95 border-b border-white/[0.08] flex items-center justify-between pl-3 select-none z-30">
      {/* Left: Brand Identity */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="h-6 w-6 rounded-md bg-[#1db954]/15 border border-[#1db954]/35 flex items-center justify-center shrink-0">
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <rect x="1.5" y="6" width="2" height="4" rx="1" fill="#1ed760" />
            <rect x="5" y="3" width="2" height="10" rx="1" fill="#1ed760" />
            <rect x="8.5" y="1.5" width="2" height="13" rx="1" fill="#1db954" />
            <rect x="12" y="4.5" width="2" height="7" rx="1" fill="#1ed760" />
          </svg>
        </div>
        <span className="text-[13px] font-semibold tracking-tight text-zinc-100 truncate">
          Squeezelite-JR
        </span>
        {demoMode && (
          <button
            type="button"
            onClick={() => setDemoMode(false)}
            className="app-no-drag px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer"
            title="Demo Mode active — click to exit Demo Mode and return to live LMS"
          >
            DEMO · Exit
          </button>
        )}
      </div>

      {/* Right: Status Pills + AVR + Windows Caption Buttons */}
      <div className="app-no-drag flex items-center h-full">
        <div className="flex items-center gap-1.5 pr-2">
          {/* Live LMS Scan Progress Indicator */}
          {connection.libraryStats?.scanning && (
            <button
              type="button"
              onClick={() => openSettingsTab('lms')}
              className="h-7 px-2.5 rounded-full bg-[#1db954]/15 border border-[#1db954]/35 flex items-center gap-1.5 text-[11px] font-semibold text-[#1ed760] transition-colors hover:bg-[#1db954]/25 cursor-pointer max-w-[180px]"
              title={connection.libraryStats.scanProgress || 'LMS Library scan in progress'}
            >
              <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
              <span className="truncate">
                {connection.libraryStats.scanProgress || 'Scanning…'}
              </span>
            </button>
          )}

          {/* Ctrl+K Command Palette Quick Launcher */}
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="hidden sm:flex h-7 px-2.5 rounded-full bg-[#121215] hover:bg-[#1c1c21] border border-white/[0.08] items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
            title="Command Palette (Ctrl+K)"
            aria-label="Open command palette (Ctrl+K)"
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span className="text-[11px]">Jump…</span>
            <kbd className="rounded bg-white/[0.07] px-1 py-0.5 font-mono text-[9px] text-zinc-400">
              Ctrl+K
            </kbd>
          </button>

          {/* LMS Status Pill */}
          <button
            type="button"
            onClick={handleLmsPillClick}
            className="h-7 px-2.5 rounded-full bg-[#121215] hover:bg-[#1c1c21] border border-white/[0.08] flex items-center gap-2 text-xs text-zinc-200 transition-colors cursor-pointer max-w-[200px]"
            title={
              isConnected
                ? `Connected to ${statusLabel} (${connection.host}:${connection.httpPort})`
                : 'Open LMS connection settings'
            }
            aria-label={`Lyrion Music Server status: ${statusLabel}`}
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${statusDotClass}`}
              aria-hidden="true"
            />
            <span className="truncate font-medium">{statusLabel}</span>
          </button>

          {/* Zoom Reset Pill */}
          {showZoomBadge && (
            <button
              type="button"
              onClick={() => void setZoom(1.0)}
              className="h-7 px-2 rounded-full bg-[#18181c] hover:bg-[#242429] border border-white/[0.1] flex items-center gap-1 text-[11px] font-mono tabular-nums text-zinc-200 transition-colors cursor-pointer"
              title="Reset window zoom to 100% (Ctrl+0)"
              aria-label={`Window zoom ${zoomPercent}%. Click to reset to 100%`}
            >
              <ZoomIn className="h-3 w-3 text-[#1ed760]" aria-hidden="true" />
              <span>{zoomPercent}%</span>
            </button>
          )}

          {/* Denon / Marantz AVR Quick Drawer Button */}
          <button
            type="button"
            onClick={() => setAvrDrawerOpen(!avrDrawerOpen)}
            aria-expanded={avrDrawerOpen}
            aria-label={`Toggle ${avrBrandLabel} AVR control drawer`}
            title={`${avrBrandLabel} AVR Control (Ctrl+Shift+A)`}
            className={`h-7 px-2.5 rounded-full border flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
              avrDrawerOpen
                ? 'bg-[#1db954]/20 border-[#1db954]/50 text-[#1ed760]'
                : 'bg-[#121215] hover:bg-[#1c1c21] border-white/[0.08] text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>AVR</span>
            {avrLive && (
              <>
                <span
                  className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                    avrPowerOn ? 'bg-[#1ed760]' : 'bg-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    avrState.muted ? 'text-rose-400' : 'text-zinc-300'
                  }`}
                >
                  {avrPowerOn ? avrBadgeText : 'STBY'}
                </span>
              </>
            )}
          </button>

          {/* Mini-Player Floating Mode Toggle */}
          <button
            type="button"
            onClick={() => void toggleMiniPlayer(true)}
            aria-label="Switch to Mini-Player mode"
            title="Mini-Player Mode (Ctrl+Shift+M)"
            className="h-7 w-7 rounded-full bg-[#121215] hover:bg-[#1c1c21] border border-white/[0.08] flex items-center justify-center text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Native-Style Windows Caption Buttons */}
        <div
          className="flex items-center h-full border-l border-white/[0.06]"
          role="group"
          aria-label="Window controls"
        >
          <button
            type="button"
            onClick={() => void window.squeezeliteJr?.window.minimize()}
            aria-label="Minimize window"
            title="Minimize"
            className="h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void window.squeezeliteJr?.window.toggleMaximize()}
            aria-label={windowState.isMaximized ? 'Restore window' : 'Maximize window'}
            title={windowState.isMaximized ? 'Restore' : 'Maximize'}
            className="h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            {windowState.isMaximized ? (
              <Copy className="h-3 w-3 -scale-x-100" aria-hidden="true" />
            ) : (
              <Square className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void window.squeezeliteJr?.window.close()}
            aria-label="Close window"
            title="Close"
            className="h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-white hover:bg-[#e81123] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
};
