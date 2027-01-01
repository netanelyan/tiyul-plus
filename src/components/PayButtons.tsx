'use client';

import { useEffect, useRef, useState, type DetailedHTMLProps, type HTMLAttributes, type ReactNode } from 'react';
import { payMethods, type PayMethods, type PaySession } from '@/lib/billing/paypalSdk';

type Tag = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { type?: string };
declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'paypal-button': Tag;
      'paypal-basic-card-container': Tag;
      'paypal-basic-card-button': Tag;
    }
  }
}

export interface StartedOrder {
  orderId: string;
  purchaseId: string;
}

/** PayPal keeps an unpaid order for three hours; ours is used again for less than that. */
const REUSE_MS = 60 * 60_000;
/** After this the plain button is shown instead of an empty space. */
const GIVE_UP_MS = 7000;

/**
 * The two ways to pay: a card, with no PayPal account, and PayPal. Both are
 * PayPal's own buttons and open PayPal's own window over the page.
 *
 * `fallback` is the plain button that sends the buyer to PayPal's page. It is
 * what everybody gets when PayPal's script is blocked, slow or refuses us, so
 * a purchase never depends on this component working.
 *
 * One order serves both buttons until it is paid: somebody who opens the card
 * form, closes it and tries PayPal is still on the same order.
 */
export default function PayButtons({
  createOrder,
  onApproved,
  onCancel,
  onFailed,
  fallback,
  disabled = false,
}: {
  /** Asks our server for an order. Null when it refused; the caller has already said why. */
  createOrder: () => Promise<StartedOrder | null>;
  onApproved: (purchaseId: string) => void;
  onCancel: () => void;
  /** PayPal's window failed after the order was made. Nothing was charged. */
  onFailed: () => void;
  fallback: ReactNode;
  disabled?: boolean;
}) {
  const [methods, setMethods] = useState<PayMethods | null | 'loading'>('loading');
  const box = useRef<HTMLDivElement>(null);
  const order = useRef<{ made: StartedOrder; at: number } | null>(null);
  const open = useRef(false);
  /** The card form is open inside the page, so nothing may float over it. */
  const [form, setForm] = useState(false);
  const calls = useRef({ createOrder, onApproved, onCancel, onFailed });
  useEffect(() => {
    calls.current = { createOrder, onApproved, onCancel, onFailed };
  });

  // PayPal's script is asked for only when the buttons are about to be seen
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        seen.disconnect();
        timer = setTimeout(() => !gone && setMethods((m) => (m === 'loading' ? null : m)), GIVE_UP_MS);
        void payMethods().then((m) => !gone && setMethods(m));
      },
      { rootMargin: '300px' },
    );
    seen.observe(el);
    return () => {
      gone = true;
      clearTimeout(timer);
      seen.disconnect();
    };
  }, []);

  const sessions = useRef<{ card?: PaySession; paypal?: PaySession }>({});
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!methods || methods === 'loading') return;
    let gone = false;
    const handlers = {
      onApprove: () => {
        open.current = false;
        setForm(false);
        const made = order.current?.made;
        order.current = null;
        if (made) calls.current.onApproved(made.purchaseId);
      },
      onCancel: () => {
        open.current = false;
        setForm(false);
        calls.current.onCancel();
      },
      onError: () => {
        open.current = false;
        setForm(false);
        // No order means that our server refused, and that was already explained
        if (order.current) calls.current.onFailed();
        order.current = null;
      },
    };
    void (async () => {
      try {
        const card = methods.card
          ? await methods.sdk.createPayPalGuestOneTimePaymentSession({ ...handlers, onComplete: () => {} })
          : undefined;
        const paypal = methods.paypal ? await methods.sdk.createPayPalOneTimePaymentSession(handlers) : undefined;
        if (gone) return;
        sessions.current = { card, paypal };
        setReady(true);
      } catch {
        if (!gone) setMethods(null);
      }
    })();
    return () => {
      gone = true;
    };
  }, [methods]);

  function pay(way: 'card' | 'paypal') {
    const session = sessions.current[way];
    if (!session || disabled || open.current) return;
    open.current = true;
    if (way === 'card') setForm(true);
    const kept = order.current && Date.now() - order.current.at < REUSE_MS ? order.current.made : null;
    const promise = (async () => {
      const made = kept ?? (await calls.current.createOrder());
      if (!made) {
        order.current = null;
        throw new Error('no order');
      }
      if (!kept) order.current = { made, at: Date.now() };
      return { orderId: made.orderId };
    })();
    // start() also rejects when the order does; what there is to say was said above
    session
      .start({ presentationMode: 'auto' }, promise)
      // It resolves while the card form is still open, so only a failed start closes `form` here
      .catch(() => setForm(false))
      .finally(() => {
        open.current = false;
      });
  }

  if (methods === null) return <>{fallback}</>;
  return (
    <div ref={box} data-form={form || undefined} className={`pay-buttons min-h-[6.5rem] space-y-2 ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
      {methods === 'loading' || !ready ? (
        <p role="status" className="py-9 text-center text-xs font-medium text-night/65">
          טוענים את אפשרויות התשלום…
        </p>
      ) : (
        <>
          {methods.card && (
            <paypal-basic-card-container>
              <paypal-basic-card-button onClick={() => pay('card')} />
            </paypal-basic-card-container>
          )}
          {methods.paypal && <paypal-button type="pay" className="paypal-gold" onClick={() => pay('paypal')} />}
        </>
      )}
    </div>
  );
}
