/** The growth card has to add up every day, also when the table is longer than one answer of PostgREST. */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { adminSelectAll } from '@/lib/server/supabaseAdmin';
import { pgOrderBy, pgQuery, pgSelect } from '@/lib/server/pgrest';

const realFetch = globalThis.fetch;
const saved = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const [k, v] of [['SUPABASE_URL', saved.url], ['SUPABASE_SERVICE_ROLE_KEY', saved.key]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const query = pgQuery(pgSelect(['day', 'kind', 'count']), pgOrderBy(['day', 'desc'], ['kind', 'asc']));

/** A PostgREST that never returns more than `cap` rows, whatever the limit asks */
function serve(total: number, cap = 1000, failAt = Infinity) {
  process.env.SUPABASE_URL = 'https://db.example';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_x';
  let asked = 0;
  globalThis.fetch = (async (input: string | URL | Request) => {
    if (++asked >= failAt) return new Response('', { status: 500 });
    const q = new URL(String(input)).searchParams;
    assert.equal(q.get('order'), 'day.desc,kind.asc');
    const from = Number(q.get('offset'));
    const n = Math.max(0, Math.min(cap, Number(q.get('limit')), total - from));
    return Response.json(Array.from({ length: n }, (_, i) => ({ id: from + i })));
  }) as typeof fetch;
}

test('every row arrives once, past the 1,000-row ceiling', async () => {
  for (const [total, cap] of [[0, 1000], [999, 1000], [1000, 1000], [2345, 1000], [700, 250]]) {
    serve(total, cap);
    const got = await adminSelectAll<{ id: number }>('app_events', query, 20_000);
    assert.equal(got?.truncated, false);
    assert.deepEqual(got?.rows.map((r) => r.id), Array.from({ length: total }, (_, i) => i));
  }
});

test('a page that fails is no answer, and a table past the ceiling says so', async () => {
  serve(2500, 1000, 2);
  assert.equal(await adminSelectAll('app_events', query, 20_000), null);
  serve(5000);
  assert.equal((await adminSelectAll('app_events', query, 3000))?.truncated, true);
});
