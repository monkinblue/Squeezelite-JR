import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { useAmbientColor } from './hooks/useAmbientColor';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { NowPlayingBar } from './components/NowPlayingBar';
import { EmbeddedWebview } from './components/EmbeddedWebview';
import { AvrDrawer } from './components/AvrDrawer';
import { QueueDrawer } from './components/QueueDrawer';
import { AlbumDetailModal } from './components/AlbumDetailModal';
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
  const { activeView, playerStatus, webviewSkin } = useApp();
  const [webviewMounted, setWebviewMounted] = useState(false);

  // Global keyboard shortcuts (F5, F10, F11, F12, Zoom, Space, Ctrl+M, Ctrl+Shift+A)
  useKeyboardShortcuts();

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

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#09090b] text-zinc-100">
      <a href="#main-content" className="visually-hidden fixed top-2 left-2 z-50 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black">
        Skip to main content
      </a>

      {/* Frameless Dark Windows TitleBar */}
      <TitleBar />

      {/* Center Workspace: Sidebar + Main Content */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        <main
          id="main-content"
          tabIndex={-1}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0e0e11]"
        >
          {/* Modern Spotify-Style Views */}
          {activeView === 'library' && (
            <div className="studio-scroll h-full w-full overflow-y-auto">
              <LibraryView />
            </div>
          )}
          {activeView === 'playlists' && (
            <div className="h-full w-full overflow-hidden">
              <PlaylistsView />
            </div>
          )}
          {activeView === 'rooms' && (
            <div className="studio-scroll h-full w-full overflow-y-auto">
              <RoomsView />
            </div>
          )}
          {activeView === 'settings' && (
            <div className="studio-scroll h-full w-full overflow-y-auto">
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
      <AlbumDetailModal />
      <ToastStack />
    </div>
  );
};

export const App: React.FC = () => {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
};

export default App;
