/**
 * The three parts of the trip screen: the plan, what still has to be arranged, and sharing it.
 *
 * Nine closed bars used to be stacked under the plan. Each part has its own place now, so
 * something that has to be seen (a panel resuming after a login, a return from PayPal) must be
 * able to bring its part forward. It asks through an event, because the panels do not know
 * which screen they sit on.
 */
export type TripTab = 'plan' | 'prep' | 'share';

export const TRIP_TAB_EVENT = 'tiyul:trip-tab';

export function openTripTab(tab: TripTab) {
  // Effects run child-first: on a first mount the screen is not listening yet when a panel asks
  setTimeout(() => window.dispatchEvent(new CustomEvent<TripTab>(TRIP_TAB_EVENT, { detail: tab })), 0);
}

/** A page load that comes back from a payment: the paid section has to be in view. */
export function returnsFromPayment(search: string): boolean {
  const q = new URLSearchParams(search);
  return ['checkReturn', 'checkCancel', 'passReturn', 'passCancel'].some((k) => q.get(k) === '1');
}
