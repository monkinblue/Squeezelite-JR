import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Globe,
  LayoutGrid,
  Loader2,
  Lock,
  Minus,
  Plus,
  Radar,
  RotateCw,
  Settings,
} from 'lucide-react';
import type { WebviewSkin } from '@shared/types';
import { useApp } from '../context/AppContext';

function buildFallbackWebviewUrl(
  host: string,
  port: number,
  useHttps: boolean,
  skin: WebviewSkin,
  activePlayerId?: string | null,
): string | null {
  const trimmed = host.trim();
  if (!trimmed) return null;
  const protocol = useHttps ? 'https' : 'http';
  if (skin === 'classic') {
    return `${protocol}://${trimmed}:${port || 9000}/`;
  }
  const playerParam = activePlayerId ? `?player=${encodeURIComponent(activePlayerId)}` : '';
  return `${protocol}://${trimmed}:${port || 9000}/material/${playerParam}`;
}

export const EmbeddedWebview: React.FC = () => {
  const {
    connection,
    activePlayerId,
    settings,
    webviewSkin,
    setWebviewSkin,
    webviewReloadToken,
    triggerReload,
    windowState,
    setZoom,
    setActiveView,
    discoverServers,
    discoveredServers,
    isDiscovering,
    connectLms,
    demoMode,
    isElectron,
  } = useApp();

  const webviewRef = useRef<ElectronWebViewElement | null>(null);
  const domReadyRef = useRef(false);
  const lastReloadTokenRef = useRef(webviewReloadToken);

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const [displayUrl, setDisplayUrl] = useState<string>('');
  const [isLoading, setIsLoading] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [iframeKey, setIframeKey] = useState(0);

  // Resolve live LMS Webview URL (never attempt unreachable demo IP)
  useEffect(() => {
    if (demoMode) {
      setResolvedUrl(null);
      setDisplayUrl('');
      setLoadError(null);
      return;
    }

    let cancelled = false;

    async function loadUrl(): Promise<void> {
      if (isElectron && window.squeezeliteJr?.lms.getWebviewUrl) {
        try {
          const url = await window.squeezeliteJr.lms.getWebviewUrl(webviewSkin);
          if (!cancelled && url) {
            setResolvedUrl(url);
            setDisplayUrl(url);
            setLoadError(null);
            return;
          }
        } catch {
          // Fall back to direct URL synthesis below
        }
      }

      const activeHost =
        connection.status === 'connected' ? connection.host : settings.lms.host;
      const activePort =
        connection.status === 'connected' ? connection.httpPort : settings.lms.httpPort;
      const activeHttps =
        connection.status === 'connected' ? connection.useHttps : settings.lms.useHttps;

      const fallback = buildFallbackWebviewUrl(
        activeHost,
        activePort,
        activeHttps,
        webviewSkin,
        activePlayerId,
      );
      if (!cancelled) {
        setResolvedUrl(fallback);
        setDisplayUrl(fallback ?? '');
        setLoadError(null);
      }
    }

    void loadUrl();
    return () => {
      cancelled = true;
    };
  }, [
    demoMode,
    isElectron,
    webviewSkin,
    activePlayerId,
    connection.status,
    connection.host,
    connection.httpPort,
    connection.useHttps,
    settings.lms.host,
    settings.lms.httpPort,
    settings.lms.useHttps,
  ]);

  const syncZoomToWebview = useCallback((factor: number) => {
    const view = webviewRef.current;
    if (!view || !domReadyRef.current) return;
    try {
      view.setZoomFactor(factor);
    } catch {
      // Guest webContents may not be attached yet
    }
  }, []);

  // Wire Electron <webview> lifecycle events
  useEffect(() => {
    const view = webviewRef.current;
    if (!isElectron || !view || !resolvedUrl) return;

    domReadyRef.current = false;

    const updateNav = (): void => {
      try {
        setCanGoBack(view.canGoBack());
        setCanGoForward(view.canGoForward());
        const current = view.getURL();
        if (current) setDisplayUrl(current);
      } catch {
        // Ignore while webview is initializing
      }
    };

    const onStartLoading = (): void => {
      setIsLoading(true);
      setLoadError(null);
    };

    const onStopLoading = (): void => {
      setIsLoading(false);
      updateNav();
    };

    const onDomReady = (): void => {
      domReadyRef.current = true;
      syncZoomToWebview(windowState.zoomFactor);
      updateNav();
    };

    const onNavigate = (): void => {
      updateNav();
    };

    const onFailLoad = (event: Event): void => {
      const failEvent = event as Event & {
        errorCode?: number;
        errorDescription?: string;
        isMainFrame?: boolean;
      };
      if (failEvent.errorCode === -3 || failEvent.isMainFrame === false) return;
      setIsLoading(false);
      setLoadError(failEvent.errorDescription || 'Unable to load LMS web interface');
    };

    view.addEventListener('did-start-loading', onStartLoading);
    view.addEventListener('did-stop-loading', onStopLoading);
    view.addEventListener('dom-ready', onDomReady);
    view.addEventListener('did-navigate', onNavigate);
    view.addEventListener('did-navigate-in-page', onNavigate);
    view.addEventListener('did-fail-load', onFailLoad);

    return () => {
      view.removeEventListener('did-start-loading', onStartLoading);
      view.removeEventListener('did-stop-loading', onStopLoading);
      view.removeEventListener('dom-ready', onDomReady);
      view.removeEventListener('did-navigate', onNavigate);
      view.removeEventListener('did-navigate-in-page', onNavigate);
      view.removeEventListener('did-fail-load', onFailLoad);
    };
  }, [isElectron, resolvedUrl, syncZoomToWebview, windowState.zoomFactor]);

  // Keep <webview> zoom synchronized with window zoom factor
  useEffect(() => {
    syncZoomToWebview(windowState.zoomFactor);
  }, [windowState.zoomFactor, syncZoomToWebview]);

  // Reload webview whenever global reload token increments (e.g. F5)
  useEffect(() => {
    if (webviewReloadToken === lastReloadTokenRef.current) return;
    lastReloadTokenRef.current = webviewReloadToken;

    if (!resolvedUrl) return;
    if (isElectron && webviewRef.current) {
      try {
        setLoadError(null);
        webviewRef.current.reload();
      } catch {
        // Ignore if not yet ready
      }
    } else {
      setIframeKey((k) => k + 1);
    }
  }, [webviewReloadToken, isElectron, resolvedUrl]);

  const zoomPercent = Math.round(windowState.zoomFactor * 100);
  const isSecure = displayUrl.startsWith('https://');

  const handleBack = (): void => {
    try {
      if (webviewRef.current?.canGoBack()) {
        webviewRef.current.goBack();
      }
    } catch {
      // Ignore
    }
  };

  const handleForward = (): void => {
    try {
      if (webviewRef.current?.canGoForward()) {
        webviewRef.current.goForward();
      }
    } catch {
      // Ignore
    }
  };

  const handleZoomStep = (delta: number): void => {
    const next = Math.min(2.0, Math.max(0.5, Math.round((windowState.zoomFactor + delta) * 100) / 100));
    void setZoom(next);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#09090b]">
      {/* Compact 42px Webview Toolbar */}
      <div
        role="toolbar"
        aria-label="Embedded LMS Web Interface controls"
        className="h-[42px] shrink-0 bg-[#121215] border-b border-white/[0.08] px-3 flex items-center justify-between gap-2 select-none"
      >
        {/* Left: Navigation + Skin Switcher */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={handleBack}
              disabled={!resolvedUrl || !canGoBack}
              aria-label="Go back"
              title="Back"
              className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleForward}
              disabled={!resolvedUrl || !canGoForward}
              aria-label="Go forward"
              title="Forward"
              className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={triggerReload}
              disabled={!resolvedUrl}
              aria-label="Reload LMS web interface"
              title="Reload (F5)"
              className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <RotateCw
                className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin text-[#1ed760]' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div className="h-4 w-px bg-white/[0.08]" aria-hidden="true" />

          {/* Segmented Skin Switcher */}
          <div
            role="group"
            aria-label="LMS Web UI Skin"
            className="flex items-center p-0.5 rounded-lg bg-[#09090b] border border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => setWebviewSkin('material')}
              aria-pressed={webviewSkin === 'material'}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                webviewSkin === 'material'
                  ? 'bg-[#1db954] text-black font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Material Skin
            </button>
            <button
              type="button"
              onClick={() => setWebviewSkin('classic')}
              aria-pressed={webviewSkin === 'classic'}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                webviewSkin === 'classic'
                  ? 'bg-[#1db954] text-black font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Legacy LMS
            </button>
          </div>
        </div>

        {/* Center: Read-Only URL Pill */}
        <div
          className="flex-1 min-w-0 max-w-md h-7 px-2.5 rounded-md bg-[#09090b] border border-white/[0.08] flex items-center gap-1.5 text-[11px] font-mono text-zinc-400"
          title={displayUrl || 'Not connected to Lyrion Music Server'}
        >
          {isSecure ? (
            <Lock className="h-3 w-3 text-[#1ed760] shrink-0" aria-hidden="true" />
          ) : (
            <Globe className="h-3 w-3 text-zinc-500 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {displayUrl || 'No live Lyrion Music Server connected'}
          </span>
        </div>

        {/* Right: Zoom Controls + Modern UI Return Button */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Zoom controls"
            className="flex items-center rounded-lg bg-[#09090b] border border-white/[0.08] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => handleZoomStep(-0.1)}
              aria-label="Zoom out"
              title="Zoom Out (Ctrl+-)"
              className="h-7 w-7 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Minus className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void setZoom(1.0)}
              aria-label={`Zoom ${zoomPercent}%. Click to reset to 100%`}
              title="Reset Zoom to 100% (Ctrl+0)"
              className="h-7 px-2 text-[11px] font-mono tabular-nums text-zinc-200 hover:bg-white/[0.08] transition-colors cursor-pointer border-x border-white/[0.06]"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => handleZoomStep(0.1)}
              aria-label="Zoom in"
              title="Zoom In (Ctrl+=)"
              className="h-7 w-7 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveView('library')}
            title="Return to Modern UI (Ctrl+M)"
            className="h-7 px-3 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-black text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Modern UI</span>
          </button>
        </div>
      </div>

      {/* Main Webview Content or Disconnected Studio Card */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        {resolvedUrl ? (
          <>
            {isElectron ? (
              <webview
                ref={webviewRef}
                src={resolvedUrl}
                partition="persist:lms"
                className="w-full h-full flex-1 bg-[#09090b]"
                {...({ allowpopups: 'true' } as Record<string, string>)}
              />
            ) : (
              <iframe
                key={`${resolvedUrl}-${iframeKey}`}
                src={resolvedUrl}
                title="Lyrion Music Server Web Interface"
                className="w-full h-full flex-1 border-0 bg-[#09090b]"
              />
            )}

            {loadError && (
              <div className="absolute inset-0 bg-[#09090b]/95 flex items-center justify-center p-6">
                <div className="max-w-md w-full rounded-2xl bg-[#121215] border border-white/[0.1] p-6 text-center space-y-4 shadow-2xl">
                  <div className="mx-auto h-12 w-12 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
                    <AlertCircle className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-white">
                      Could not load LMS Web UI
                    </h2>
                    <p className="text-xs text-zinc-400">{loadError}</p>
                    <p className="text-[11px] font-mono text-zinc-500 break-all pt-1">
                      {resolvedUrl}
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={triggerReload}
                      className="h-9 px-4 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-black text-xs font-semibold transition-colors cursor-pointer"
                    >
                      Retry
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveView('settings')}
                      className="h-9 px-4 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.1] text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
                    >
                      Server Settings
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-lg w-full rounded-2xl bg-[#121215] border border-white/[0.08] p-7 space-y-5 shadow-2xl">
              <div className="flex items-start gap-4">
                <div className="h-12 w-12 rounded-xl bg-[#1db954]/15 border border-[#1db954]/30 flex items-center justify-center text-[#1ed760] shrink-0">
                  <Globe className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-white tracking-tight">
                    {demoMode
                      ? 'Embedded LMS Web UI requires a live server'
                      : 'Connect to Lyrion Music Server'}
                  </h2>
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    {demoMode
                      ? 'You are currently in offline Demo Mode. Connect to a live Lyrion Music Server on your local network to embed Material Skin or the classic Legacy LMS web interface right inside Squeezelite-JR.'
                      : 'Auto-discover a Lyrion Music Server on your LAN or enter its IP address in Settings to open Material Skin or Legacy LMS here.'}
                  </p>
                </div>
              </div>

              {discoveredServers.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Discovered Servers
                  </p>
                  <div className="space-y-1.5">
                    {discoveredServers.map((srv) => (
                      <button
                        key={`${srv.ip}:${srv.httpPort}`}
                        type="button"
                        onClick={() =>
                          void connectLms({
                            host: srv.ip,
                            httpPort: srv.httpPort,
                            cliPort: srv.cliPort,
                          })
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#18181c] hover:bg-[#242429] border border-white/[0.08] flex items-center justify-between text-left transition-colors cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-medium text-white">{srv.name}</div>
                          <div className="text-xs font-mono text-zinc-400">
                            {srv.ip}:{srv.httpPort} · v{srv.version}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[#1ed760]">Connect</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void discoverServers()}
                  disabled={isDiscovering}
                  className="h-9 px-4 rounded-lg bg-[#1db954] hover:bg-[#1ed760] text-black text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isDiscovering ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isDiscovering ? 'Scanning LAN…' : 'Auto-Discover LMS'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView('settings')}
                  className="h-9 px-4 rounded-lg bg-[#18181c] hover:bg-[#242429] border border-white/[0.1] text-zinc-200 text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open LMS Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveView('library')}
                  className="h-9 px-4 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.06] text-xs font-medium transition-colors cursor-pointer"
                >
                  Return to Modern UI
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
