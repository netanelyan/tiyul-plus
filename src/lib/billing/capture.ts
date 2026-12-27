import { authHeader } from '@/lib/auth/client';

/** What `/api/checks/capture` answered. 'unclear' also covers no answer at all. */
export type CaptureOutcome =
  | 'captured' | 'declined' | 'already-purchased' | 'included' | 'in-progress' | 'retry' | 'pending' | 'unclear';

const KNOWN = ['declined', 'already-purchased', 'included', 'in-progress', 'retry', 'pending', 'unclear'] as const;

/**
 * Takes the payment for an approved order. Two tabs that try together can both step back
 * without charging, so what may simply pass is tried again, at a random moment so that they
 * do not meet again. Repeating is safe: the same order is charged once.
 */
export async function captureApproved(purchaseId: string): Promise<CaptureOutcome> {
  let last: CaptureOutcome = 'unclear';
  /** Once a try had no clear answer, a later "try again" can no longer promise that nothing was charged. */
  let maybeCharged = false;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
    try {
      const res = await fetch('/api/checks/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
        body: JSON.stringify({ purchaseId }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (data?.ok) return 'captured';
      last = KNOWN.find((k) => k === data?.error) ?? (data?.error ? 'retry' : 'unclear');
    } catch {
      last = 'unclear';
    }
    if (last === 'unclear') maybeCharged = true;
    if (!['retry', 'in-progress', 'unclear'].includes(last)) return last;
  }
  return maybeCharged ? 'unclear' : last;
}
