import React, { useState } from 'react';
import {
  Cpu,
  Globe,
  LayoutGrid,
  Library,
  ListMusic,
  Play,
  Settings,
  Speaker,
  Square,
} from 'lucide-react';
import type { UiView, WebviewSkin } from '@shared/types';
import { useApp } from '../context/AppContext';

interface NavItem {
  id: Exclude<UiView, 'webview'>;
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const PRIMARY_NAV_ITEMS: readonly NavItem[] = [
  { id: 'library', label: 'Library', icon: Library },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'rooms', label: 'Rooms & Players', icon: Speaker },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC = () => {
  const {
    activeView,
    setActiveView,
    webviewSkin,
    setWebviewSkin,
    players,
    settings,
    squeezeliteStatus,
    demoMode,
    isElectron,
    pushToast,
  } = useApp();

  const [engineBusy, setEngineBusy] = useState(false);
  const [demoEngineRunning, setDemoEngineRunning] = useState(true);

  const isWebviewActive = activeView === 'webview';
  const anyPlayerPlaying = players.some((p) => p.isPlaying);

  const effectiveEngineState = demoMode
    ? demoEngineRunning
      ? 'running'
      : 'stopped'
    : squeezeliteStatus.state;

  const isEngineRunning = effectiveEngineState === 'running';
  const isEngineStarting = effectiveEngineState === 'starting';
  const isEngineError = effectiveEngineState === 'error';

  const engineDotClass = isEngineRunning
    ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.7)]'
    : isEngineStarting
      ? 'bg-amber-400 animate-pulse'
      : isEngineError
        ? 'bg-rose-500'
        : 'bg-zinc-500';

  const engineLabel = isEngineRunning
    ? 'Running'
    : isEngineStarting
      ? 'Starting…'
      : isEngineError
        ? 'Error'
        : 'Stopped';

  const handleSkinJump = (skin: WebviewSkin): void => {
    setWebviewSkin(skin);
    setActiveView('webview');
  };

  const handleEngineToggle = async (): Promise<void> => {
    if (engineBusy || isEngineStarting) return;

    if (demoMode || !isElectron) {
      const next = !demoEngineRunning;
      setDemoEngineRunning(next);
      pushToast({
        tone: 'info',
        title: next ? 'Squeezelite-Win started (Demo)' : 'Squeezelite-Win stopped (Demo)',
      });
      return;
    }

    setEngineBusy(true);
    try {
      if (isEngineRunning) {
        await window.squeezeliteJr?.squeezelite.stop();
        pushToast({ tone: 'info', title: 'Squeezelite-Win stopped' });
      } else {
        const res = await window.squeezeliteJr?.squeezelite.start();
        if (res?.state === 'error' && res.lastError) {
          pushToast({
            tone: 'error',
            title: 'Failed to start Squeezelite-Win',
            detail: res.lastError,
          });
        } else {
          pushToast({ tone: 'success', title: 'Squeezelite-Win started' });
        }
      }
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Local engine command failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setEngineBusy(false);
    }
  };

  const outputLabel =
    settings.squeezelite.outputDevice && settings.squeezelite.outputDevice !== 'default'
      ? settings.squeezelite.outputDevice
      : settings.squeezelite.playerName || 'Squeezelite-JR';

  return (
    <aside className="w-[240px] shrink-0 bg-[#121215] border-r border-white/[0.08] flex flex-col justify-between select-none overflow-hidden">
      {/* Top: Navigation + LMS Web Interface Card */}
      <div className="flex flex-col gap-3 p-3 overflow-y-auto studio-scroll">
        <nav aria-label="Primary" className="space-y-1">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#18181c] text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[#1db954]"
                    aria-hidden="true"
                  />
                )}
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      isActive
                        ? 'text-[#1ed760]'
                        : 'text-zinc-400 group-hover:text-zinc-200'
                    }`}
                    aria-hidden={true}
                  />
                  <span className="truncate">{item.label}</span>
                </span>

                {item.id === 'rooms' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums shrink-0 ${
                      anyPlayerPlaying
                        ? 'bg-[#1db954]/20 text-[#1ed760] border border-[#1db954]/35'
                        : 'bg-white/[0.06] text-zinc-400 border border-white/[0.06]'
                    }`}
                  >
                    {players.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.06]" />

        {/* LMS Web Interface Toggle Card */}
        <section
          aria-label="LMS Web Interface"
          className={`rounded-xl p-2.5 border transition-colors ${
            isWebviewActive
              ? 'bg-[#1db954]/10 border-[#1db954]/40'
              : 'bg-[#18181c] border-white/[0.08]'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveView(isWebviewActive ? 'library' : 'webview')}
            aria-pressed={isWebviewActive}
            className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                  isWebviewActive
                    ? 'bg-[#1db954] text-black'
                    : 'bg-white/[0.06] text-zinc-200 group-hover:bg-white/[0.12]'
                }`}
              >
                {isWebviewActive ? (
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Globe className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-100 truncate">
                  {isWebviewActive ? 'Modern Spotify UI' : 'LMS Web Interface'}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {isWebviewActive
                    ? 'Back to Spotify studio view'
                    : webviewSkin === 'material'
                      ? 'Material Skin ready'
                      : 'Legacy LMS ready'}
                </div>
              </div>
            </div>
            <kbd className="px-1.5 py-0.5 rounded bg-black/40 border border-white/[0.08] text-[10px] font-mono text-zinc-400 shrink-0">
              ^M
            </kbd>
          </button>

          {/* Quick-Switch Skin Pill (Material | Legacy) */}
          <div
            role="group"
            aria-label="Quick switch LMS skin"
            className="mt-2.5 grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#09090b]/80 border border-white/[0.06]"
          >
            <button
              type="button"
              onClick={() => handleSkinJump('material')}
              aria-pressed={isWebviewActive && webviewSkin === 'material'}
              className={`py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                webviewSkin === 'material'
                  ? isWebviewActive
                    ? 'bg-[#1db954] text-black font-semibold'
                    : 'bg-[#242429] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Material
            </button>
            <button
              type="button"
              onClick={() => handleSkinJump('classic')}
              aria-pressed={isWebviewActive && webviewSkin === 'classic'}
              className={`py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                webviewSkin === 'classic'
                  ? isWebviewActive
                    ? 'bg-[#1db954] text-black font-semibold'
                    : 'bg-[#242429] text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Legacy
            </button>
          </div>
        </section>
      </div>

      {/* Bottom: Local Squeezelite-Win Engine Card */}
      <div className="p-3 border-t border-white/[0.06]">
        <section
          aria-label="Local Squeezelite-Win engine"
          className="rounded-xl bg-[#18181c] border border-white/[0.08] p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Cpu className="h-3.5 w-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 truncate">
                Squeezelite-Win
              </span>
            </div>
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-200 shrink-0">
              <span
                className={`h-2 w-2 rounded-full ${engineDotClass}`}
                aria-hidden="true"
              />
              {engineLabel}
            </span>
          </div>

          <div className="text-xs text-zinc-300 truncate" title={outputLabel}>
            {outputLabel}
          </div>

          <button
            type="button"
            onClick={() => void handleEngineToggle()}
            disabled={engineBusy || isEngineStarting}
            className={`w-full h-8 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              isEngineRunning
                ? 'bg-white/[0.04] hover:bg-rose-500/15 border-white/[0.1] hover:border-rose-500/35 text-zinc-200 hover:text-rose-200'
                : 'bg-[#1db954] hover:bg-[#1ed760] border-transparent text-black'
            }`}
          >
            {isEngineRunning ? (
              <>
                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Stop Engine</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                <span>Start Engine</span>
              </>
            )}
          </button>
        </section>
      </div>
    </aside>
  );
};
