/**
 * Server only - which Claude models the site calls, in one small module.
 *
 * It is separate from `agentPrefix.ts` because the health check needs the ids,
 * and importing them from there would pull the whole catalog index into
 * `/api/health`.
 *
 * **A retired id is a dead agent, not a slow one.** Sonnet 4.5 was retired on
 * 2026-11-30, and from that evening every heavy chat turn - including every
 * first message typed into the homepage box - answered with the error text,
 * until the default changed on 2026-12-12. Nothing reported it: the failure was
 * caught, logged and shown to the traveller. `health.ts` now probes both ids
 * (so a retirement fails the deploy's smoke run and the uptime check), and the
 * chat reports a non-transient failure as an alert.
 */

/** The API base. In production it is unset; the harness points it at a mock. */
export const anthropicBase = () => process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';

/** The chat's agent loop (the heavy route). */
export const agentModel = () => process.env.ANTHROPIC_MODEL_AGENT ?? 'claude-sonnet-5-5';

/** One-shot structured work: /api/generate-trip and the chat's light route. */
export const fastModel = () => process.env.ANTHROPIC_MODEL_FAST ?? 'claude-haiku-4-5';
