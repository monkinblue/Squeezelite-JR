import { useEffect, useRef } from 'react';
import type { ShortcutAction } from '@shared/types';
import { useApp } from '../context/AppContext';

const IGNORED_SPACE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A']);
const DEDUPE_WINDOW_MS = 80;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (IGNORED_SPACE_TAGS.has(target.tagName)) return true;
  return Boolean(target.closest('button, a, input, textarea, select, [contenteditable="true"]'));
}

export function useKeyboardShortcuts(): void {
  const {
    activeView,
    setActiveView,
    avrDrawerOpen,
    setAvrDrawerOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    windowState,
    setZoom,
    toggleMiniPlayer,
    triggerReload,
    playbackControl,
  } = useApp();

  const latestRef = useRef({
    activeView,
    setActiveView,
    avrDrawerOpen,
    setAvrDrawerOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    zoomFactor: windowState.zoomFactor,
    setZoom,
    toggleMiniPlayer,
    triggerReload,
    playbackControl,
  });

  latestRef.current = {
    activeView,
    setActiveView,
    avrDrawerOpen,
    setAvrDrawerOpen,
    commandPaletteOpen,
    setCommandPaletteOpen,
    zoomFactor: windowState.zoomFactor,
    setZoom,
    toggleMiniPlayer,
    triggerReload,
    playbackControl,
  };

  const lastHandledRef = useRef<{ action: string; timestamp: number }>({
    action: '',
    timestamp: 0,
  });

  useEffect(() => {
    const dispatchShortcut = (action: ShortcutAction): void => {
      const now = Date.now();
      if (
        lastHandledRef.current.action === action &&
        now - lastHandledRef.current.timestamp < DEDUPE_WINDOW_MS
      ) {
        return;
      }
      lastHandledRef.current = { action, timestamp: now };

      const cur = latestRef.current;

      switch (action) {
        case 'reload':
          cur.triggerReload();
          break;
        case 'open-settings':
          cur.setActiveView(cur.activeView === 'settings' ? 'library' : 'settings');
          break;
        case 'toggle-fullscreen':
          if (window.squeezeliteJr?.window.setFullScreen) {
            void window.squeezeliteJr.window.setFullScreen();
          } else if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          } else {
            void document.documentElement.requestFullscreen?.().catch(() => {});
          }
          break;
        case 'toggle-devtools':
          void window.squeezeliteJr?.window.toggleDevTools();
          break;
        case 'zoom-in': {
          const next = Math.min(2.0, Math.round((cur.zoomFactor + 0.1) * 100) / 100);
          void cur.setZoom(next);
          break;
        }
        case 'zoom-out': {
          const next = Math.max(0.5, Math.round((cur.zoomFactor - 0.1) * 100) / 100);
          void cur.setZoom(next);
          break;
        }
        case 'zoom-reset':
          void cur.setZoom(1.0);
          break;
        case 'toggle-webview':
          cur.setActiveView(cur.activeView === 'webview' ? 'library' : 'webview');
          break;
        case 'toggle-avr':
          cur.setAvrDrawerOpen(!cur.avrDrawerOpen);
          break;
        case 'toggle-mini-player':
          void cur.toggleMiniPlayer();
          break;
        case 'command-palette':
          cur.setCommandPaletteOpen(!cur.commandPaletteOpen);
          break;
      }
    };

    const unsubShortcut = window.squeezeliteJr?.window.onShortcut(dispatchShortcut);

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;

      const key = event.key;
      const ctrl = event.ctrlKey || event.metaKey;

      if (key === 'F5') {
        event.preventDefault();
        dispatchShortcut('reload');
        return;
      }
      if (key === 'F10') {
        event.preventDefault();
        dispatchShortcut('open-settings');
        return;
      }
      if (key === 'F11') {
        // In Electron, main.ts handles F11 directly via before-input-event to avoid double-toggling
        if (!window.squeezeliteJr) {
          event.preventDefault();
          dispatchShortcut('toggle-fullscreen');
        }
        return;
      }
      if (key === 'F12') {
        // In Electron, main.ts handles F12 directly via before-input-event to avoid double-toggling
        if (!window.squeezeliteJr) {
          event.preventDefault();
          dispatchShortcut('toggle-devtools');
        }
        return;
      }

      if (ctrl && !event.altKey) {
        if (!event.shiftKey && (key === '=' || key === '+' || event.code === 'NumpadAdd')) {
          event.preventDefault();
          dispatchShortcut('zoom-in');
          return;
        }
        if (!event.shiftKey && (key === '-' || key === '_' || event.code === 'NumpadSubtract')) {
          event.preventDefault();
          dispatchShortcut('zoom-out');
          return;
        }
        if (!event.shiftKey && (key === '0' || event.code === 'Numpad0')) {
          event.preventDefault();
          dispatchShortcut('zoom-reset');
          return;
        }
        if (!event.shiftKey && key.toLowerCase() === 'm') {
          event.preventDefault();
          dispatchShortcut('toggle-webview');
          return;
        }
        if (event.shiftKey && key.toLowerCase() === 'm') {
          // In Electron, main.ts handles Ctrl+Shift+M directly via before-input-event
          if (!window.squeezeliteJr) {
            event.preventDefault();
            dispatchShortcut('toggle-mini-player');
          }
          return;
        }
        if (!event.shiftKey && key.toLowerCase() === 'k') {
          event.preventDefault();
          dispatchShortcut('command-palette');
          return;
        }
        if (event.shiftKey && key.toLowerCase() === 'a') {
          event.preventDefault();
          dispatchShortcut('toggle-avr');
          return;
        }
      }

      if (
        event.code === 'Space' &&
        !ctrl &&
        !event.altKey &&
        !event.shiftKey &&
        !isInteractiveTarget(event.target)
      ) {
        event.preventDefault();
        void latestRef.current.playbackControl('toggle');
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      unsubShortcut?.();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
