import { describe, expect, it } from 'vitest';
import type { LmsPlayer, RoomPreset } from '../src/shared/types';
import {
  buildPlayerGroups,
  computeProportionalGroupVolumes,
  getSyncedMemberIds,
  planPresetSyncOperations,
} from '../src/renderer/utils/roomGrouping';

function makePlayer(overrides: Partial<LmsPlayer> & { id: string; name: string }): LmsPlayer {
  return {
    model: 'squeezelite',
    modelName: 'Squeezelite',
    ip: '192.168.1.50',
    connected: true,
    power: true,
    isPlaying: false,
    mode: 'stop',
    volume: 50,
    muted: false,
    syncMaster: null,
    syncSlaves: [],
    isLocal: false,
    canPowerOff: true,
    ...overrides,
  };
}

describe('Multi-Room Grouping & Sync Topology', () => {
  it('merges synced players into a single group card and selects the playing leader', () => {
    const players: LmsPlayer[] = [
      makePlayer({
        id: 'aa:bb:cc:00:00:01',
        name: 'Squeezelite-JR',
        isLocal: true,
        isPlaying: true,
        mode: 'play',
        volume: 60,
        syncSlaves: ['AA:BB:CC:00:00:02', 'aa:bb:cc:00:00:03'], // mixed case MACs
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:02',
        name: 'Living Room',
        isPlaying: true,
        mode: 'play',
        volume: 40,
        syncMaster: 'aa:bb:cc:00:00:01',
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:03',
        name: 'Kitchen',
        isPlaying: true,
        mode: 'play',
        volume: 50,
        syncMaster: 'aa:bb:cc:00:00:01',
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:04',
        name: 'Bedroom',
        isPlaying: false,
        mode: 'stop',
        volume: 30,
      }),
    ];

    const groups = buildPlayerGroups(players, 'aa:bb:cc:00:00:01');
    expect(groups).toHaveLength(2);

    const merged = groups[0];
    expect(merged.isGroup).toBe(true);
    expect(merged.leader.id).toBe('aa:bb:cc:00:00:01');
    expect(merged.members.map((m) => m.name)).toEqual([
      'Squeezelite-JR',
      'Kitchen',
      'Living Room',
    ]);
    expect(merged.averageVolume).toBe(50);

    const standalone = groups[1];
    expect(standalone.isGroup).toBe(false);
    expect(standalone.leader.name).toBe('Bedroom');
  });

  it('scales group member volumes proportionally without collapsing relative balance', () => {
    const base = { roomA: 60, roomB: 30 }; // avg = 45

    // Scale down to half of base average (22.5 -> 23)
    const down = computeProportionalGroupVolumes(base, 22.5);
    expect(down.roomA).toBe(30);
    expect(down.roomB).toBe(15);

    // Scale to 0 -> both 0
    expect(computeProportionalGroupVolumes(base, 0)).toEqual({ roomA: 0, roomB: 0 });

    // Scale to 100 -> both reach 100
    expect(computeProportionalGroupVolumes(base, 100)).toEqual({ roomA: 100, roomB: 100 });

    // Scale upward partway preserves ordering (roomA > roomB)
    const up = computeProportionalGroupVolumes(base, 72.5);
    expect(up.roomA).toBeGreaterThan(60);
    expect(up.roomB).toBeGreaterThan(30);
    expect(up.roomA).toBeGreaterThan(up.roomB);
  });

  it('plans preset sync commands with leader first and joining room second (never inverted)', () => {
    const players: LmsPlayer[] = [
      makePlayer({
        id: 'p1',
        name: 'Office',
        isPlaying: true,
        mode: 'play',
        syncSlaves: ['p2'],
      }),
      makePlayer({
        id: 'p2',
        name: 'Kitchen',
        syncMaster: 'p1',
      }),
      makePlayer({
        id: 'p3',
        name: 'Living Room',
      }),
      makePlayer({
        id: 'p4',
        name: 'Patio',
        connected: false,
      }),
    ];

    const preset: RoomPreset = {
      id: 'preset-1',
      name: 'Downstairs',
      leaderId: 'p1',
      memberIds: ['p1', 'p3', 'p4'],
      createdAt: 1,
    };

    expect(Array.from(getSyncedMemberIds(players, 'p1')).sort()).toEqual(['p1', 'p2']);

    const plan = planPresetSyncOperations(players, preset);
    expect(plan.effectiveLeaderId).toBe('p1');
    // p2 was synced to p1 but not in preset -> unsync p2
    expect(plan.toUnsync).toEqual(['p2']);
    // p3 should join p1 with leaderPlayerId='p1' and joiningPlayerId='p3'
    expect(plan.toSync).toEqual([{ leaderPlayerId: 'p1', joiningPlayerId: 'p3' }]);
    // p4 is offline -> reported as missing
    expect(plan.missingIds).toEqual(['p4']);
  });
});
