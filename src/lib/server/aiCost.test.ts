/**
 * Pricing a request that writes to two cache TTLs at once.
 *
 * The chat now sends the catalog prefix with a one-hour marker and the
 * conversation behind it with five-minute markers (agentRequest.ts). The API
 * reports the split in `usage.cache_creation`, and the two are priced 2x and
 * 1.25x the input rate. Pricing both at the one-hour rate would overstate every
 * turn; pricing both at the five-minute rate would understate a cold one, which
 * is the dangerous direction on a spending ceiling.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_PRICES, WEB_SEARCH_COST_USD, costUsd } from './aiCost.ts';

const M = 1_000_000;

test('every price is the one on the pricing page', () => {
  /*
    Source: platform.claude.com/docs/en/about-claude/pricing, read 2026-12-27.
    Columns: input, output, 5-minute write, 1-hour write, cache read.
    Typed out rather than derived: cache reads are 0.05x the input rate on Sonnet 5.5
    and 0.1x on the older two, and assuming one multiplier is what made this wrong.
  */
  const page: Record<string, number[]> = {
    'claude-sonnet-5-5': [2, 10, 2.5, 4, 0.1],
    'claude-sonnet-4-5': [3, 15, 3.75, 6, 0.3],
    'claude-haiku-4-5': [1, 5, 1.25, 2, 0.1],
  };
  const ours = Object.fromEntries(
    Object.entries(MODEL_PRICES).map(([m, p]) => [m, [p.input, p.output, p.cacheWrite, p.cacheWrite1h, p.cacheRead]]),
  );
  assert.deepEqual(ours, page);
  assert.equal(WEB_SEARCH_COST_USD, 10 / 1000);
  assert.equal(Number(costUsd('claude-sonnet-5-5', { cache_read_input_tokens: M }).toFixed(4)), 0.1);
});

test('writes are priced per TTL when the response says which is which', () => {
  delete process.env.ANTHROPIC_CACHE_TTL;
  const c = costUsd('claude-sonnet-4-5', {
    cache_creation_input_tokens: 2 * M,
    cache_creation: { ephemeral_5m_input_tokens: M, ephemeral_1h_input_tokens: M },
  });
  assert.equal(Number(c.toFixed(2)), 3.75 + 6);
});

test('a write the breakdown does not account for is priced at the one-hour rate', () => {
  delete process.env.ANTHROPIC_CACHE_TTL;
  // Old-shaped usage (no breakdown) is priced exactly as before
  assert.equal(Number(costUsd('claude-sonnet-4-5', { cache_creation_input_tokens: M }).toFixed(2)), 6);
  // A breakdown that covers part of the total: the rest errs upward
  const c = costUsd('claude-sonnet-4-5', {
    cache_creation_input_tokens: 2 * M,
    cache_creation: { ephemeral_5m_input_tokens: M },
  });
  assert.equal(Number(c.toFixed(2)), 3.75 + 6);
});
