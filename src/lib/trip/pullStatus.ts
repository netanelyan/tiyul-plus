'use client';

import { useSyncExternalStore } from 'react';

/**
 * Whether the signed-in account's trips have arrived from the server yet.
 *
 * `AccountSync` pulls them once per page load and renders nothing, so until
 * 2026-12-12 no other component could tell "this trip is not in the account"
 * from "the account has not answered yet". The missing-trip screen in
 * `AgentWorkspace` is the one that needs it: on a new device a signed-in
 * traveller opening their own link saw "not found on this device" until the pull
 * landed, and a tap on "new trip" in that window lost the trip they came for.
 *
 * `idle` = no account (or none yet), `pulling` = in flight, `done` = answered,
 * including a failed pull - waiting forever on a network error is worse.
 */
export type PullStatus = 'idle' | 'pulling' | 'done';

let status: PullStatus = 'idle';
const listeners = new Set<() => void>();

export function setPullStatus(next: PullStatus): void {
  if (status === next) return;
  status = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePullStatus(): PullStatus {
  return useSyncExternalStore(
    subscribe,
    () => status,
    () => 'idle',
  );
}
