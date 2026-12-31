import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, tasksOf } from './tasks';
import type { AgentLeadsData, FlagsData, PurchasesOverview, Spend, Stats } from './types';

const row = (ageMinutes: number) => ({ id: 'p', userId: 'u', tripId: 't', createdAt: '', paidAt: null, ageMinutes });
const purchases = (stuck: number[], ungranted: number[]) =>
  ({ stats: { stuckPending: stuck.map(row), ungranted: ungranted.map(row) } }) as unknown as PurchasesOverview;
const spend = (b: object) =>
  ({ budget: { ratio: 0.2, alertAt: 0.8, exceeded: false, stale: false, ...b } }) as unknown as Spend;
const none = { purchases: null, leads: null, spend: null, flags: null, stats: null };
const keys = (x: Partial<Parameters<typeof tasksOf>[0]>) => tasksOf({ ...none, ...x }).map((t) => t.key);

test('a quiet day asks for nothing', () => {
  assert.deepEqual(keys({}), []);
  assert.deepEqual(
    keys({
      purchases: purchases([], []),
      leads: { open: 0 } as AgentLeadsData,
      spend: spend({}),
      flags: { flags: {} } as FlagsData,
      stats: { today: { atCap: 0 } } as Stats,
    }),
    [],
  );
});

test('money taken with nothing given comes first', () => {
  assert.deepEqual(
    keys({
      purchases: purchases([48], [20]),
      leads: { open: 2 } as AgentLeadsData,
      flags: { flags: { agent_enabled: false } } as FlagsData,
      stats: { today: { atCap: 1 } } as Stats,
    }),
    ['ungranted', 'stuck', 'leads', 'off', 'cap'],
  );
});

test('the oldest one sets the wait that is shown', () => {
  assert.match(tasksOf({ ...none, purchases: purchases([20, 190], []) })[0].why, /3 שעות/);
});

test('the budget says one thing at a time', () => {
  assert.deepEqual(keys({ spend: spend({ ratio: 0.85 }) }), ['budget']);
  assert.deepEqual(keys({ spend: spend({ ratio: 1.1, exceeded: true }) }), ['budget']);
  assert.deepEqual(keys({ spend: spend({ ratio: 1.1, exceeded: true, stale: true }) }), ['stale']);
});

test('age reads as Hebrew', () => {
  assert.deepEqual([1, 48, 60, 125, 300, 2880].map(age), ['דקה', '48 דקות', 'שעה', 'שעתיים', '5 שעות', '2 ימים']);
});
