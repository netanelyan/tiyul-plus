/**
 * Server only - the liveness checks behind `/api/health`.
 *
 * ## What "healthy" is allowed to mean here
 *
 * Only things that can be established **cheaply and without side effects**.
 * A health check that costs money or writes a row is one nobody can afford to
 * poll, and an uptime monitor that polls once a minute is the entire point.
 *
 * So: the database is reached for real (one request, no table, no row), and
 * everything else is a configuration question answered from the environment.
 * The AI is deliberately NOT asked anything - a model call costs $0.06-$0.45
 * and a monitor would spend hundreds of dollars a month proving the key works.
 *
 * **The model ids ARE checked, for free (since 2026-12-12).** Sonnet 4.5 was
 * retired on 2026-11-30 and the agent answered every heavy turn with an error
 * for twelve days while this endpoint said `ok`, because a key that exists says
 * nothing about a model that does not. `GET /v1/models/<id>` costs nothing and
 * answers 404 for a retired id, so each id is looked up - once an hour, not per
 * poll - and a 404 is `down`. That fails the deploy's smoke run (the release is
 * not put live) and pages through the uptime monitor and the alert webhook.
 *
 * ## Degraded is not down
 *
 * `down` is reserved for the database, because without it nobody can sign in,
 * no trip syncs and no payment records, and for a model id the API no longer
 * knows, because then the agent - the product's front door - answers nobody.
 * Those are outages worth waking somebody for. A missing mail key or AI key is
 * `off` - the site still plans trips - and it must not page anyone at three in
 * the morning. An Anthropic API that does not answer the lookup is not a
 * verdict either: only an explicit 404 is.
 */
import { serviceHeaders } from '@/lib/server/supabaseAdmin';
import { anthropicHeaders } from '@/lib/server/anthropicHeaders';
import { agentModel, anthropicBase, fastModel } from '@/lib/server/models';
import { postAlert } from '@/lib/server/alert';

export type CheckState = 'ok' | 'down' | 'off';
export type HealthStatus = 'ok' | 'degraded' | 'down';

export interface HealthChecks {
  db: CheckState;
  ai: CheckState;
  mail: CheckState;
  alerts: CheckState;
}

export interface HealthResult {
  status: HealthStatus;
  checks: HealthChecks;
  /** Milliseconds the database probe took, for spotting a slow-but-up database. */
  dbMs: number | null;
}

/** How long a result is reused. A monitor polling every 30s must not add load. */
export const HEALTH_CACHE_MS = 20_000;

let cached: { at: number; result: HealthResult } | null = null;

const supabaseUrl = () => process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;

/**
 * One request to PostgREST's root, which answers with the API schema.
 *
 * Deliberately not a `select` on a table: a table can be empty, renamed or
 * closed by RLS, and any of those would report "down" for a database that is
 * perfectly alive. The root answers as long as PostgREST is serving, which is
 * the thing being asked.
 */
export async function probeDb(
  fetchImpl: typeof fetch = fetch,
): Promise<{ state: CheckState; ms: number | null }> {
  const base = supabaseUrl();
  if (!base || !process.env.SUPABASE_SERVICE_ROLE_KEY) return { state: 'off', ms: null };
  const started = Date.now();
  try {
    const res = await fetchImpl(`${base}/rest/v1/`, {
      headers: serviceHeaders(),
      signal: AbortSignal.timeout(4000),
    });
    const ms = Date.now() - started;
    /*
      A 4xx here still proves the service is answering - it is an auth or
      schema answer, not a dead host. Only a 5xx or a thrown fetch is "down".
      Reporting a bad key as an outage would wake somebody for a config
      problem, and reporting an outage as fine is worse; this splits them.
    */
    return { state: res.status >= 500 ? 'down' : 'ok', ms };
  } catch {
    return { state: 'down', ms: Date.now() - started };
  }
}

export function configChecks(): Omit<HealthChecks, 'db'> {
  return {
    ai: process.env.ANTHROPIC_API_KEY ? 'ok' : 'off',
    mail: process.env.RESEND_API_KEY ? 'ok' : 'off',
    alerts:
      process.env.PURCHASE_ALERT_WEBHOOK || process.env.AI_BUDGET_ALERT_WEBHOOK ? 'ok' : 'off',
  };
}

/** How long a model lookup is trusted. A monitor polls every 30 s; ids retire a few times a year. */
export const MODEL_PROBE_MS = 60 * 60_000;

let modelProbe: { at: number; state: CheckState } | null = null;

/**
 * Whether the API still knows every model id the site calls. `off` without a
 * key, `down` when any id answers 404, `ok` otherwise - including when the
 * lookup itself fails, which says nothing about the ids.
 */
export async function probeModels(fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<CheckState> {
  if (!process.env.ANTHROPIC_API_KEY) return 'off';
  if (modelProbe && now - modelProbe.at < MODEL_PROBE_MS) return modelProbe.state;
  const missing: string[] = [];
  for (const id of new Set([agentModel(), fastModel()])) {
    try {
      const res = await fetchImpl(`${anthropicBase()}/v1/models/${encodeURIComponent(id)}`, {
        headers: anthropicHeaders(),
        signal: AbortSignal.timeout(4000),
      });
      if (res.status === 404) missing.push(id);
    } catch {
      // Unreachable is not a verdict about the id.
    }
  }
  const state: CheckState = missing.length > 0 ? 'down' : 'ok';
  if (missing.length > 0) {
    postAlert(`🔴 מודל שה-API כבר לא מכיר: ${missing.join(', ')} - הסוכן לא עונה. להחליף ב-src/lib/server/models.ts`);
  }
  modelProbe = { at: now, state };
  return state;
}

export function statusFrom(checks: HealthChecks): HealthStatus {
  if (checks.db === 'down' || checks.ai === 'down') return 'down';
  /*
    `off` on the database means no key is configured at all. That is a real
    misconfiguration in production and should not read as healthy - but it is
    not an outage either, because it is the documented state of a deployment
    that has not been given its keys yet.
  */
  if (Object.values(checks).some((c) => c !== 'ok')) return 'degraded';
  return 'ok';
}

export async function runHealth(now = Date.now(), fetchImpl?: typeof fetch): Promise<HealthResult> {
  if (cached && now - cached.at < HEALTH_CACHE_MS) return cached.result;
  const db = await probeDb(fetchImpl);
  const ai = await probeModels(fetchImpl, now);
  const checks: HealthChecks = { db: db.state, ...configChecks(), ai };
  const result: HealthResult = { status: statusFrom(checks), checks, dbMs: db.ms };
  cached = { at: now, result };
  return result;
}

/** Test seam. */
export function resetHealthCacheForTest(): void {
  cached = null;
  modelProbe = null;
}
