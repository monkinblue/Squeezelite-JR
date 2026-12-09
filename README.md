# Squeezelite-JR

A modern, Spotify-style Windows desktop **Lyrion Music Server (LMS)** player, controller, and **Denon / Marantz AVR** companion built with Electron, React, TypeScript, Vite, and Tailwind CSS.

## Key Features

### Backend Audio & Network Engine
- **SlimProto UDP (3483) Auto-Discovery**: Broadcasts standard LMS `eIPAD` TLV discovery probes across `255.255.255.255` and every local IPv4 subnet to find LMS servers automatically.
- **Manual LMS Configuration & Authentication**: Full support for custom Host/IP, HTTP/JSON-RPC port (`9000`), Telnet CLI port (`9090`), HTTPS, and HTTP Basic / CLI username & password authentication (passwords encrypted at rest with Electron `safeStorage`).
- **LMS JSON-RPC + Telnet CLI (`9090`)**: Combines typed JSON-RPC library/playback calls with a persistent `listen 1` Telnet event socket for instant track, volume, and sync updates, plus an interactive Telnet CLI diagnostics console in Settings.
- **Managed `./bin/squeezelite-win.exe` Engine**: Automatically enumerates PortAudio output devices (`squeezelite-win.exe -l`), filters out **WDM-KS** devices by default (toggleable), supports WASAPI Exclusive mode, latency & buffer tuning, stable virtual MAC persistence, live process log streaming, and auto-restart with backoff.

### Spotify-Style Modern UI
- **Frameless Dark Desktop Window**: Custom Windows title bar with live LMS connection indicator, zoom badge, quick AVR panel toggle, and native caption controls.
- **Left Navigation Rail**: Instant switching between **Library** (Albums grid, Artists, Genres, Favorites, Unified Search), **Playlists**, **Rooms & Players** (multi-room sync & per-room volume), **Settings**, and a **one-click toggle to Embedded Material Skin / Legacy LMS Webview** (`Ctrl+M`).
- **Persistent Now Playing Bar with Dynamic Ambient Glow**: Samples dominant album art colors in real time to illuminate the Now Playing bar and hero surfaces, paired with hi-res codec/sample-rate badges, native accessible seek & volume sliders, and a slide-out Play Queue drawer.
- **Browser Zoom & Keyboard Shortcuts**:
  - `F5` — Reload active view or embedded LMS webview
  - `F10` — Toggle Settings
  - `F11` — Toggle Fullscreen
  - `F12` — Toggle Developer Tools
  - `Ctrl +` / `Ctrl -` / `Ctrl 0` — Browser Zoom In / Out / Reset (synced with embedded webview)
  - `Ctrl + M` — One-click toggle between Modern Spotify UI and Material / Legacy LMS Webview
  - `Ctrl + Shift + A` — Toggle slide-out Denon / Marantz AVR control drawer
  - `Space` — Play / Pause

### Native Windows & Hardware Control
- **System Tray**: Supports *Run in Background* (close to tray), *Start Minimized*, *Launch with Windows*, dynamic Now Playing tooltip & context menu, and Windows Taskbar Thumbar playback buttons.
- **Global Media Keys**: Hardware `MediaPlayPause`, `MediaPreviousTrack`, `MediaNextTrack`, `MediaStop`, and `Ctrl + Volume` (`Ctrl+VolumeUp/Down` + `Ctrl+Alt+Up/Down` fallback).
- **Wake-on-LAN (WoL)**: 102-byte UDP magic packet sender with configurable MAC, broadcast IP, port, and optional auto-wake on startup.
- **Prevent Monitor Sleep**: Configurable `Off`, `Only While Playing`, or `Always` display sleep blocker.
- **New Track Notifications**: Native Windows toast notifications with cached album artwork thumbnails.
- **Slide-Out Denon / Marantz AVR Panel**: Direct TCP Port 23 network control for Power (ON/Standby), Master Volume (0.5 dB precision with configurable safety Max Volume limit), Mute, Input Source selection, Sound Modes, and optional Auto-Power + Input Switch when LMS playback begins.

## Development & Build Scripts

```powershell
# Install dependencies
npm.cmd install

# Launch Electron + Vite dev environment
npm.cmd run dev

# Strict TypeScript typechecks (renderer + Electron main/preload)
npm.cmd run typecheck

# Run Vitest backend protocol & device test suite
npm.cmd test

# Production build (dist-electron/ + dist/)
npm.cmd run build

# Build Windows NSIS one-click installer + portable executable in release/
npm.cmd run dist:win
```
