import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { useAmbientColor } from './hooks/useAmbientColor';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useMediaSession } from './hooks/useMediaSession';
import { TitleBar } from './components/TitleBar';
import { ReconnectBanner } from './components/ReconnectBanner';
import { Sidebar } from './components/Sidebar';
import { NowPlayingBar } from './components/NowPlayingBar';
import { MiniPlayerView } from './components/MiniPlayerView';
import { EmbeddedWebview } from './components/EmbeddedWebview';
import { AvrDrawer } from './components/AvrDrawer';
import { QueueDrawer } from './components/QueueDrawer';
import { GroupRoomsDrawer } from './components/GroupRoomsDrawer';
import { AlbumDetailModal } from './components/AlbumDetailModal';
import { PlayerAudioPrefsModal } from './components/PlayerAudioPrefsModal';
import { CommandPalette } from './components/CommandPalette';
import { ContextMenuProvider } from './components/ContextMenu';
import { ToastStack } from './components/ToastStack';
import { LibraryView } from './views/LibraryView';
import { PlaylistsView } from './views/PlaylistsView';
import { RoomsView } from './views/RoomsView';
import { SettingsView } from './views/SettingsView';

const VIEW_TITLES: Record<string, string> = {
  library: 'Library',
  playlists: 'Playlists',
  rooms: 'Rooms & Players',
  settings: 'Settings',
  webview: 'LMS Web UI',
};

const AppShell: React.FC = () => {
  const { activeView, playerStatus, webviewSkin, windowState } = useApp();
  const [webviewMounted, setWebviewMounted] = useState(false);

  // Global keyboard shortcuts (F5, F10, F11, F12, Zoom, Space, Ctrl+K, Ctrl+M, Ctrl+Shift+M, Ctrl+Shift+A)
  useKeyboardShortcuts();

  // Windows 11 Media Overlay (SMTC) via navigator.mediaSession
  useMediaSession();

  // Dynamic ambient glow synced to current track artwork
  const currentTrack = playerStatus?.currentTrack ?? null;
  useAmbientColor(
    currentTrack?.artworkUrl,
    currentTrack ? `${currentTrack.album}-${currentTrack.title}` : undefined,
  );

  useEffect(() => {
    if (activeView === 'webview' && !webviewMounted) {
      setWebviewMounted(true);
    }
  }, [activeView, webviewMounted]);

  // Keep document title informative per active view & playback state
  useEffect(() => {
    const viewLabel =
      activeView === 'webview'
        ? webviewSkin === 'material'
          ? 'Material Skin'
          : 'Legacy LMS'
        : VIEW_TITLES[activeView] ?? 'Library';

    if (currentTrack && playerStatus?.mode === 'play') {
      document.title = `${currentTrack.title} — ${currentTrack.artist} | Squeezelite-JR`;
    } else {
      document.title = `${viewLabel} | Squeezelite-JR`;
    }
  }, [activeView, webviewSkin, currentTrack, playerStatus?.mode]);

  // Compact Always-on-Top Mini-Player Mode (420x112)
  if (windowState.isMiniPlayer) {
    return <MiniPlayerView />;
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#09090b] text-zinc-100">
      <a href="#main-content" className="visually-hidden fixed top-2 left-2 z-50 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black">
        Skip to main content
      </a>

      {/* Frameless Dark Windows TitleBar */}
      <TitleBar />

      {/* Automatic LMS Reconnect + Wake-on-LAN Banner */}
      <ReconnectBanner />

      {/* Center Workspace: Sidebar + Main Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        <main
          id="main-content"
          tabIndex={-1}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0e0e11]"
        >
          {/* Keep LibraryView mounted so scroll position, filters & loaded pages survive tab switches */}
          <div
            className={
              activeView === 'library'
                ? 'h-full w-full overflow-hidden'
                : 'hidden'
            }
          >
            <LibraryView />
          </div>
          {activeView === 'playlists' && (
            <div className="h-full w-full overflow-hidden">
              <PlaylistsView />
            </div>
          )}
          {activeView === 'rooms' && (
            <div className="h-full w-full overflow-hidden">
              <RoomsView />
            </div>
          )}
          {activeView === 'settings' && (
            <div className="h-full w-full overflow-hidden">
              <SettingsView />
            </div>
          )}

          {/* Embedded Material Skin / Legacy LMS Webview (kept warm once opened) */}
          {webviewMounted && (
            <div
              className={
                activeView === 'webview'
                  ? 'flex h-full w-full flex-col overflow-hidden'
                  : 'hidden'
              }
            >
              <EmbeddedWebview />
            </div>
          )}
        </main>
      </div>

      {/* Persistent Bottom Now Playing Bar with Dynamic Ambient Glow */}
      <NowPlayingBar />

      {/* Top-Layer Drawers & Modals */}
      <AvrDrawer />
      <QueueDrawer />
      <GroupRoomsDrawer />
      <AlbumDetailModal />
      <PlayerAudioPrefsModal />
      <CommandPalette />
      <ToastStack />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <ContextMenuProvider>
        <AppShell />
      </ContextMenuProvider>
    </AppProvider>
  );
};

export default App;
