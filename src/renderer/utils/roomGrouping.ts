import type { LmsPlayer, RoomPreset } from '@shared/types';

export interface PlayerGroup {
  id: string;
  leader: LmsPlayer;
  members: LmsPlayer[];
  isGroup: boolean;
  averageVolume: number;
  allMuted: boolean;
  isPlaying: boolean;
  anyPowerOn: boolean;
}

export interface PresetSyncPlan {
  effectiveLeaderId: string | null;
  toUnsync: string[];
  toSync: Array<{ leaderPlayerId: string; joiningPlayerId: string }>;
  missingIds: string[];
}

function normId(id: string | null | undefined): string {
  return (id ?? '').trim().toLowerCase();
}

/**
 * Builds connected multi-room sync clusters from LMS `syncMaster` & `syncSlaves` metadata
 * using case-insensitive MAC/playerId matching.
 */
export function buildPlayerGroups(
  players: LmsPlayer[],
  activePlayerId: string | null,
): PlayerGroup[] {
  if (players.length === 0) {
    return [];
  }

  const byNorm = new Map<string, LmsPlayer>();
  for (const player of players) {
    byNorm.set(normId(player.id), player);
  }

  // Build undirected adjacency map + track which IDs are referenced as syncMaster
  const adj = new Map<string, Set<string>>();
  const masterVotes = new Map<string, number>();

  for (const player of players) {
    const key = normId(player.id);
    if (!adj.has(key)) adj.set(key, new Set());
  }

  const link = (a: string, b: string) => {
    if (!a || !b || a === b) return;
    if (!byNorm.has(a) || !byNorm.has(b)) return;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };

  for (const player of players) {
    const key = normId(player.id);
    const masterKey = normId(player.syncMaster);
    if (masterKey && masterKey !== key && byNorm.has(masterKey)) {
      link(key, masterKey);
      masterVotes.set(masterKey, (masterVotes.get(masterKey) ?? 0) + 1);
    }
    for (const slave of player.syncSlaves) {
      const slaveKey = normId(slave);
      if (slaveKey && slaveKey !== key && byNorm.has(slaveKey)) {
        link(key, slaveKey);
        masterVotes.set(key, (masterVotes.get(key) ?? 0) + 1);
      }
    }
  }

  const visited = new Set<string>();
  const activeNorm = normId(activePlayerId);
  const groups: PlayerGroup[] = [];

  for (const player of players) {
    const startKey = normId(player.id);
    if (visited.has(startKey)) continue;

    // BFS connected component
    const componentKeys: string[] = [];
    const queue: string[] = [startKey];
    visited.add(startKey);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      componentKeys.push(curr);
      const neighbors = adj.get(curr);
      if (neighbors) {
        for (const next of neighbors) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
    }

    const componentPlayers = componentKeys
      .map((k) => byNorm.get(k)!)
      .filter(Boolean);

    // Choose group leader deterministically:
    // 1. LMS sync_master (most votes) — preferring playing if tied
    // 2. Playing player (preferring activePlayerId or local)
    // 3. Active player
    // 4. Local Squeezelite player
    // 5. Connected player, then alphabetical
    const ranked = [...componentPlayers].sort((a, b) => {
      const aNorm = normId(a.id);
      const bNorm = normId(b.id);
      const aMasterVotes = masterVotes.get(aNorm) ?? 0;
      const bMasterVotes = masterVotes.get(bNorm) ?? 0;

      // Prefer players with no external syncMaster (true master)
      const aIsRootMaster = !a.syncMaster || normId(a.syncMaster) === aNorm;
      const bIsRootMaster = !b.syncMaster || normId(b.syncMaster) === bNorm;
      if (aIsRootMaster !== bIsRootMaster) return aIsRootMaster ? -1 : 1;

      if (aMasterVotes !== bMasterVotes) return bMasterVotes - aMasterVotes;
      if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
      if ((aNorm === activeNorm) !== (bNorm === activeNorm)) {
        return aNorm === activeNorm ? -1 : 1;
      }
      if (a.isLocal !== b.isLocal) return a.isLocal ? -1 : 1;
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const leader = ranked[0];
    const followers = ranked.slice(1).sort((a, b) => a.name.localeCompare(b.name));
    const members = [leader, ...followers];

    const avgVol = Math.round(
      members.reduce((sum, m) => sum + (m.muted ? 0 : m.volume), 0) / members.length,
    );
    const allMuted = members.every((m) => m.muted || m.volume === 0);
    const isPlaying = members.some((m) => m.isPlaying || m.mode === 'play');
    const anyPowerOn = members.some((m) => m.power);

    groups.push({
      id: members.map((m) => normId(m.id)).sort().join('|'),
      leader,
      members,
      isGroup: members.length > 1,
      averageVolume: avgVol,
      allMuted,
      isPlaying,
      anyPowerOn,
    });
  }

  // Sort groups: contains active player -> playing -> multi-room groups -> connected -> alphabetical
  return groups.sort((a, b) => {
    const aHasActive = a.members.some((m) => normId(m.id) === activeNorm);
    const bHasActive = b.members.some((m) => normId(m.id) === activeNorm);
    if (aHasActive !== bHasActive) return aHasActive ? -1 : 1;
    if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
    if (a.isGroup !== b.isGroup) return a.isGroup ? -1 : 1;
    if (a.leader.connected !== b.leader.connected) return a.leader.connected ? -1 : 1;
    return a.leader.name.localeCompare(b.leader.name);
  });
}

/**
 * Returns the set of canonical player IDs currently synced with `leaderId` (always includes `leaderId`).
 */
export function getSyncedMemberIds(players: LmsPlayer[], leaderId: string | null): Set<string> {
  const result = new Set<string>();
  if (!leaderId) return result;
  const targetNorm = normId(leaderId);
  const groups = buildPlayerGroups(players, leaderId);
  const matching = groups.find((g) => g.members.some((m) => normId(m.id) === targetNorm));
  if (matching) {
    for (const member of matching.members) {
      result.add(member.id);
    }
  } else {
    const direct = players.find((p) => normId(p.id) === targetNorm);
    if (direct) result.add(direct.id);
  }
  return result;
}

/**
 * Computes proportional individual member volumes for a Sonos/AirPlay-style Master Volume slider.
 * Preserves relative volume balance across rooms while remaining monotonic from 0 to 100.
 */
export function computeProportionalGroupVolumes(
  baseVolumes: Record<string, number>,
  targetMasterVolume: number,
): Record<string, number> {
  const entries = Object.entries(baseVolumes);
  if (entries.length === 0) return {};

  const target = Math.max(0, Math.min(100, targetMasterVolume));
  const clampedBase = entries.map(([id, vol]) => [
    id,
    Math.max(0, Math.min(100, Number.isFinite(vol) ? vol : 0)),
  ] as const);

  const baseAvg =
    clampedBase.reduce((sum, [, vol]) => sum + vol, 0) / clampedBase.length;

  const next: Record<string, number> = {};

  if (target <= 0) {
    for (const [id] of clampedBase) {
      next[id] = 0;
    }
    return next;
  }

  if (baseAvg <= 0) {
    const flat = Math.round(target);
    for (const [id] of clampedBase) {
      next[id] = flat;
    }
    return next;
  }

  if (target <= baseAvg) {
    const ratio = target / baseAvg;
    for (const [id, vol] of clampedBase) {
      next[id] = Math.max(0, Math.min(100, Math.round(vol * ratio)));
    }
    return next;
  }

  // Scaling upward toward 100 while preserving proportional headroom
  const headroom = Math.max(1, 100 - baseAvg);
  const factor = (target - baseAvg) / headroom;
  for (const [id, vol] of clampedBase) {
    next[id] = Math.max(0, Math.min(100, Math.round(vol + (100 - vol) * factor)));
  }
  return next;
}

/**
 * Plans the minimal LMS sync/unsync commands to apply a saved RoomPreset while preserving
 * the preset leader's playback queue (`[leaderPlayerId, ['sync', joiningPlayerId]]`).
 */
export function planPresetSyncOperations(
  players: LmsPlayer[],
  preset: RoomPreset,
): PresetSyncPlan {
  const byNorm = new Map<string, LmsPlayer>();
  for (const player of players) {
    byNorm.set(normId(player.id), player);
  }

  const desiredConnected: LmsPlayer[] = [];
  const missingIds: string[] = [];

  for (const rawId of preset.memberIds) {
    const found = byNorm.get(normId(rawId));
    if (found && found.connected) {
      if (!desiredConnected.some((p) => normId(p.id) === normId(found.id))) {
        desiredConnected.push(found);
      }
    } else {
      missingIds.push(rawId);
    }
  }

  if (desiredConnected.length === 0) {
    return { effectiveLeaderId: null, toUnsync: [], toSync: [], missingIds };
  }

  const preferredLeader = desiredConnected.find(
    (p) => normId(p.id) === normId(preset.leaderId),
  );
  const effectiveLeader = preferredLeader ?? desiredConnected[0];
  const effectiveLeaderNorm = normId(effectiveLeader.id);

  const desiredNormSet = new Set(desiredConnected.map((p) => normId(p.id)));
  const currentGroupIds = getSyncedMemberIds(players, effectiveLeader.id);
  const currentGroupNorms = new Set(Array.from(currentGroupIds).map(normId));

  // Unsync any room currently in the leader's group that isn't part of the preset
  const toUnsync: string[] = [];
  for (const memberId of currentGroupIds) {
    const mNorm = normId(memberId);
    if (mNorm !== effectiveLeaderNorm && !desiredNormSet.has(mNorm)) {
      toUnsync.push(memberId);
    }
  }

  // Sync every desired member (except leader) that isn't already in the leader's group
  const toSync: Array<{ leaderPlayerId: string; joiningPlayerId: string }> = [];
  for (const member of desiredConnected) {
    const mNorm = normId(member.id);
    if (mNorm === effectiveLeaderNorm) continue;
    if (!currentGroupNorms.has(mNorm)) {
      toSync.push({
        leaderPlayerId: effectiveLeader.id,
        joiningPlayerId: member.id,
      });
    }
  }

  return {
    effectiveLeaderId: effectiveLeader.id,
    toUnsync,
    toSync,
    missingIds,
  };
}
