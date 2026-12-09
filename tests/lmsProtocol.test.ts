import http from 'node:http';
import type net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../src/shared/types';
import { LmsJsonRpcClient, computeQueueWindowStart } from '../electron/services/lmsJsonRpc';
import {
  LmsManager,
  computeReconnectDelayMs,
  type LmsNewTrackEvent,
} from '../electron/services/lmsManager';
import { parseTelnetLine } from '../electron/services/lmsTelnet';

describe('LMS JSON-RPC, Telnet CLI & LmsManager', () => {
  let server: http.Server | null = null;
  let manager: LmsManager | null = null;

  afterEach(async () => {
    if (manager) {
      manager.dispose();
      manager = null;
    }
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
      server = null;
    }
  });

  it('parses percent-encoded LMS Telnet CLI events with player MAC addresses', () => {
    const parsed = parseTelnetLine(
      '02%3Aaa%3Abb%3Acc%3Add%3Aee playlist newsong Blue%20in%20Green 3',
    );
    expect(parsed).not.toBeNull();
    expect(parsed?.playerId).toBe('02:aa:bb:cc:dd:ee');
    expect(parsed?.command).toBe('playlist');
    expect(parsed?.args).toEqual(['newsong', 'Blue in Green', '3']);
  });

  it('communicates with LMS JSON-RPC with Basic Auth, parses players/status/albums, and emits deduplicated newTrack', async () => {
    let lastAuthHeader: string | undefined;
    let currentTitle = 'So What';

    server = http.createServer((req, res) => {
      lastAuthHeader = req.headers.authorization;
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          id: number;
          params: [string, (string | number)[]];
        };
        const [playerId, cmd] = body.params;
        let result: Record<string, unknown> = {};

        if (cmd[0] === 'serverstatus') {
          result = {
            version: '9.0.2',
            uuid: 'lms-test-uuid',
            'info total songs': 1200,
            'info total albums': 110,
            'info total artists': 48,
            'info total genres': 12,
            'info total duration': 280000,
            players_loop: [
              {
                playerid: '02:11:22:33:44:55',
                name: 'Squeezelite-JR',
                model: 'squeezelite',
                modelname: 'Squeezelite-JR',
                ip: '127.0.0.1:45123',
                connected: 1,
                power: 1,
                isplaying: 1,
                canpoweroff: 1,
              },
            ],
          };
        } else if (cmd[0] === 'status') {
          result = {
            player_name: 'Squeezelite-JR',
            player_connected: 1,
            power: 1,
            mode: 'play',
            time: 42.5,
            duration: 562,
            'mixer volume': -38, // Negative indicates muted at volume 38
            'playlist shuffle': 1,
            'playlist repeat': 2,
            playlist_tracks: 1,
            playlist_cur_index: 0,
            rate: 1,
            playlist_loop: [
              {
                'playlist index': 0,
                id: 'trk-1',
                title: currentTitle,
                artist: 'Miles Davis',
                album: 'Kind of Blue',
                album_id: 'alb-1',
                duration: 562,
                coverid: 'cov123',
                bitrate: '2840kbps',
                samplerate: '96000',
                samplesize: '24',
                type: 'flc',
              },
            ],
          };
        } else if (cmd[0] === 'albums') {
          result = {
            count: 1,
            albums_loop: [
              {
                id: 'alb-1',
                album: 'Kind of Blue',
                artist: 'Miles Davis',
                artist_id: 'art-1',
                year: 1959,
                artwork_track_id: 'cov123',
              },
            ],
          };
        } else {
          result = { ok: true, playerId, cmd };
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: body.id, method: 'slim.request', result }));
      });
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as net.AddressInfo;

    const rpc = new LmsJsonRpcClient({
      ...DEFAULT_APP_SETTINGS.lms,
      host: '127.0.0.1',
      httpPort: address.port,
      username: 'audiophile',
      password: 'secret',
    });

    const albums = await rpc.getAlbums({ limit: 10 });
    expect(albums.total).toBe(1);
    expect(albums.items[0].title).toBe('Kind of Blue');
    expect(albums.items[0].artworkUrl).toContain('/music/cov123/cover_');
    expect(lastAuthHeader).toBe(`Basic ${Buffer.from('audiophile:secret').toString('base64')}`);

    const status = await rpc.getPlayerStatus('02:11:22:33:44:55');
    expect(status.muted).toBe(true);
    expect(status.volume).toBe(38);
    expect(status.currentTrack?.title).toBe('So What');

    // Verify LmsManager detects local player & deduplicates newTrack events
    manager = new LmsManager({
      autoDiscover: false,
      host: '127.0.0.1',
      httpPort: address.port,
      cliPort: 65500, // unused port, telnet reconnect stays quiet
      username: 'audiophile',
      password: 'secret',
    });
    manager.setLocalPlayerMac('02:11:22:33:44:55');

    const newTracks: LmsNewTrackEvent[] = [];
    manager.on('newTrack', (evt: LmsNewTrackEvent) => newTracks.push(evt));

    const conn = await manager.connect();
    expect(conn.status).toBe('connected');
    expect(manager.getPlayers()[0].isLocal).toBe(true);
    expect(newTracks).toHaveLength(1);
    expect(newTracks[0].track.title).toBe('So What');

    // Refresh again with same track -> should NOT emit duplicate notification
    await manager.refreshActiveStatus();
    expect(newTracks).toHaveLength(1);

    // Change track -> SHOULD emit once
    currentTitle = 'Freddie Freeloader';
    await manager.refreshActiveStatus();
    expect(newTracks).toHaveLength(2);
    expect(newTracks[1].track.title).toBe('Freddie Freeloader');
  });

  it('sends LMS sync with [leaderPlayerId, ["sync", joiningPlayerId]] and unsync with [roomId, ["sync", "-"]]', async () => {
    const recordedCalls: Array<[string, (string | number)[]]> = [];

    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          id: number;
          params: [string, (string | number)[]];
        };
        recordedCalls.push(body.params);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: body.id, method: 'slim.request', result: {} }));
      });
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as net.AddressInfo;

    const rpc = new LmsJsonRpcClient({
      ...DEFAULT_APP_SETTINGS.lms,
      host: '127.0.0.1',
      httpPort: address.port,
    });

    await rpc.syncPlayers('aa:bb:cc:00:00:01', 'aa:bb:cc:00:00:02');
    await rpc.unsyncPlayer('aa:bb:cc:00:00:02');

    expect(recordedCalls).toEqual([
      ['aa:bb:cc:00:00:01', ['sync', 'aa:bb:cc:00:00:02']],
      ['aa:bb:cc:00:00:02', ['sync', '-']],
    ]);
  });

  it('centers queue window around playlistCurIndex for large queues (>100 tracks)', () => {
    expect(computeQueueWindowStart(5, 50, 100)).toBe(0);
    expect(computeQueueWindowStart(40, 300, 100)).toBe(0);
    expect(computeQueueWindowStart(120, 300, 100)).toBe(100);
    expect(computeQueueWindowStart(295, 300, 100)).toBe(200);
  });

  it('computes exponential reconnect backoff capped at 30s and wraps artwork URLs for lms-art proxy', () => {
    expect(computeReconnectDelayMs(1)).toBe(3000);
    expect(computeReconnectDelayMs(2)).toBe(6000);
    expect(computeReconnectDelayMs(3)).toBe(12000);
    expect(computeReconnectDelayMs(4)).toBe(24000);
    expect(computeReconnectDelayMs(5)).toBe(30000);
    expect(computeReconnectDelayMs(10)).toBe(30000);

    const rpc = new LmsJsonRpcClient({
      ...DEFAULT_APP_SETTINGS.lms,
      host: '192.168.1.50',
      httpPort: 9000,
      username: 'admin',
      password: 'pw',
    });
    rpc.setUseArtworkProxy(true);
    const proxied = rpc.buildArtworkUrl({ artworkTrackId: '42' });
    expect(proxied).toBe(
      `lms-art://proxy?url=${encodeURIComponent('http://192.168.1.50:9000/music/42/cover_500x500_o')}`,
    );
    expect(rpc.getArtworkRequestHeaders('http://192.168.1.50:9000/music/42/cover_500x500_o')).toEqual({
      Authorization: `Basic ${Buffer.from('admin:pw').toString('base64')}`,
    });
    expect(rpc.getArtworkRequestHeaders('https://external.cdn/image.jpg')).toEqual({});
  });

  it('sends album-context playback, queue reorder, sleep timer, rescan, and playerpref JSON-RPC commands', async () => {
    const recordedCalls: Array<[string, (string | number)[]]> = [];

    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          id: number;
          params: [string, (string | number)[]];
        };
        recordedCalls.push(body.params);
        const [, cmd] = body.params;
        let result: Record<string, unknown> = {};
        if (cmd[0] === 'playerpref' && cmd[2] === '?') {
          const map: Record<string, unknown> = {
            transitionType: '1',
            transitionDuration: '8',
            replayGainMode: '3',
            syncVolume: '1',
            digitalVolumeControl: '0',
          };
          result = { _p2: map[String(cmd[1])] };
        } else if (cmd[0] === 'status') {
          result = {
            player_name: 'Studio',
            mode: 'play',
            power: 1,
            time: 10,
            duration: 200,
            'mixer volume': 60,
            playlist_tracks: 0,
            playlist_cur_index: -1,
            will_sleep_in: 1740.4,
            playlist_loop: [],
          };
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: body.id, method: 'slim.request', result }));
      });
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as net.AddressInfo;

    const rpc = new LmsJsonRpcClient({
      ...DEFAULT_APP_SETTINGS.lms,
      host: '127.0.0.1',
      httpPort: address.port,
    });

    await rpc.playAlbumFromTrack('02:aa:bb:cc:dd:ee', 'alb-42', 3);
    await rpc.moveQueueItem('02:aa:bb:cc:dd:ee', 4, 1);
    await rpc.setSleepTimer('02:aa:bb:cc:dd:ee', 1800);
    await rpc.triggerRescan('rescan');
    await rpc.triggerRescan('wipecache');

    const prefs = await rpc.getPlayerAudioPrefs('02:aa:bb:cc:dd:ee');
    expect(prefs).toEqual({
      transitionType: 1,
      transitionDuration: 8,
      replayGainMode: 3,
      syncVolume: true,
      digitalVolumeControl: false,
    });

    const st = await rpc.getPlayerStatus('02:aa:bb:cc:dd:ee');
    expect(st.sleepRemainingSec).toBe(1740);

    expect(recordedCalls.slice(0, 6)).toEqual([
      ['02:aa:bb:cc:dd:ee', ['playlistcontrol', 'cmd:load', 'album_id:alb-42']],
      ['02:aa:bb:cc:dd:ee', ['playlist', 'index', 3]],
      ['02:aa:bb:cc:dd:ee', ['playlist', 'move', 4, 1]],
      ['02:aa:bb:cc:dd:ee', ['sleep', 1800]],
      ['', ['rescan']],
      ['', ['wipecache']],
    ]);
  });
});
