/**
 * PayPal's own browser buttons (JavaScript SDK v6): one for a card, with no
 * PayPal account, and one for PayPal.
 *
 * The browser only opens PayPal's window for an order that our server created
 * and priced. Nothing here takes the money or grants anything: after the
 * approval the caller goes through `captureApproved`, like a return from
 * PayPal's own page.
 */

const SCRIPT = {
  production: 'https://www.paypal.com/web-sdk/v6/core',
  sandbox: 'https://www.sandbox.paypal.com/web-sdk/v6/core',
} as const;
const CURRENCY = 'ILS';

export interface PaySession {
  /** The promise goes in unresolved: a browser opens a window only inside the press itself. */
  start(options: { presentationMode: 'auto' }, order: Promise<{ orderId: string }>): Promise<unknown>;
}

export interface SessionHandlers {
  onApprove: (data: { orderId?: string }) => void | Promise<void>;
  onCancel: () => void;
  onError: (e: unknown) => void;
  /** Required by the card session; it follows onApprove. */
  onComplete?: () => void;
}

interface Sdk {
  findEligibleMethods(q: { currencyCode: string }): Promise<{ isEligible(method: string): boolean }>;
  createPayPalOneTimePaymentSession(h: SessionHandlers): PaySession | Promise<PaySession>;
  createPayPalGuestOneTimePaymentSession(h: SessionHandlers): PaySession | Promise<PaySession>;
}

interface PayPalGlobal {
  createInstance(o: { clientId: string; components: string[]; pageType: string; locale: string }): Promise<Sdk>;
}

export interface PayMethods {
  sdk: Sdk;
  card: boolean;
  paypal: boolean;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      el.remove();
      reject(new Error('paypal script'));
    };
    document.head.appendChild(el);
  });
}

async function load(): Promise<PayMethods | null> {
  const res = await fetch('/api/checks/mode');
  const { mode, clientId } = (await res.json()) as { mode?: string; clientId?: string };
  if (!clientId || (mode !== 'production' && mode !== 'sandbox')) return null;
  const w = window as unknown as { paypal?: PayPalGlobal };
  if (!w.paypal?.createInstance) await loadScript(SCRIPT[mode]);
  if (!w.paypal?.createInstance) return null;
  const sdk = await w.paypal.createInstance({
    clientId,
    components: ['paypal-payments', 'paypal-guest-payments'],
    pageType: 'checkout',
    locale: 'he-IL',
  });
  const methods = await sdk.findEligibleMethods({ currencyCode: CURRENCY });
  const card = methods.isEligible('card');
  const paypal = methods.isEligible('paypal');
  return card || paypal ? { sdk, card, paypal } : null;
}

let once: Promise<PayMethods | null> | null = null;

/** `null` when PayPal's buttons cannot be shown. A failure is not remembered, so the next screen tries again. */
export function payMethods(): Promise<PayMethods | null> {
  once ??= load().catch(() => null).then((m) => {
    if (!m) once = null;
    return m;
  });
  return once;
}
