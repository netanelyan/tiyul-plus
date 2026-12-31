import type { Plan, Role } from '@/lib/plans';
import type { EventRow } from '@/lib/growthMath';
import type { VisitRow } from '@/lib/visitMath';

/** What the /api/admin/* routes answer. */

export interface BreakdownRow {
  kind: 'page' | 'source';
  name: string;
  /** Hebrew name of a catalogue page */
  title?: string | null;
  d1: number;
  d7: number;
  d28: number;
}

export interface VisitsData {
  /** false = the table is missing. Not a zero. */
  stored: boolean;
  today: string;
  since: string | null;
  rows: VisitRow[];
  breakdown: BreakdownRow[];
  accounts: { day: string; count: number }[] | null;
}

export interface Overview {
  windowDays: number;
  trips: {
    total: number;
    travelers: number;
    withStops: number;
    medianDays: number;
    medianStops: number;
    perDay: { day: string; trips: number }[];
    truncated: boolean;
  };
  places: {
    cities: { slug: string; label: string; trips: number }[];
    countries: { slug: string; label: string; trips: number }[];
  };
  sharing: {
    shares: number;
    perDay: { day: string; shares: number }[];
    exports: { kind: string; count: number }[];
    exportsTracked: boolean;
  };
  scope: string;
}

export interface GrowthData {
  stored: boolean;
  rows: EventRow[];
  truncated: boolean;
  today: string;
}

export interface Stats {
  /** false = the usage_daily read failed. A real zero and a zero-for-lack-of-data are not the same thing. */
  tracked?: boolean;
  today: { identities: number; loggedIn: number; anonymous: number; units: number; nearCap: number; atCap: number };
  week: { day: string; units: number }[];
  accounts: {
    total: number;
    capped?: boolean;
    withProfile?: number;
    /** Every paying plan */
    premium: number;
    /** Of those, on the 89 plan */
    pro: number;
    admins: number;
  };
}

export interface Spend {
  budget: {
    limit: number;
    spent: number;
    ratio: number;
    exceeded: boolean;
    alertAt: number;
    anonSpent: number;
    anonLimit: number;
    userSpent: number;
    userLimit: number;
    callerLimit: number;
    stale: boolean;
    /** The anonymous share of the day, 0..1 - see anonShare() in lib/server/budget.ts */
    anonShare: number;
  };
  today: { usd: number; requests: number; trips: number };
  days: { day: string; usd: number; requests: number }[];
  perTrip: { median: number; max: number };
  topUsers: { kind: string; usd: number; requests: number }[];
  models: { model: string; usd: number; requests: number }[];
  /** The subscribers' separate wallet - the real money, admin only */
  premium: {
    month: string;
    totalUsd: number;
    subscribers: number;
    /** Per-plan personal ceilings - one number cannot describe two plans */
    caps: { premium: number; pro: number };
    top: { userId: string; usd: number; requests: number; email: string | null }[];
    truncated: boolean;
    stored: boolean;
  };
  stored: boolean | null;
}

export type PurchaseStatus = 'pending' | 'paid' | 'failed' | 'revoked';
export type PurchaseSource = 'paypal' | 'admin_grant' | 'premium_included';

export interface PurchaseInfo {
  id: string;
  status: PurchaseStatus;
  source: PurchaseSource;
  mode: 'sandbox' | 'production';
}

export interface PurchasesOverview {
  stats: {
    revenueILS: number;
    paidCount: number;
    pendingCount: number;
    /** Open for more than 15 minutes */
    stuckPending: { id: string; userId: string; tripId: string; createdAt: string; ageMinutes: number }[];
    /** A paid pass whose days are missing */
    ungranted: { id: string; userId: string; tripId: string; paidAt: string | null; ageMinutes: number }[];
    failedCount: number;
    adminGrantCount: number;
    premiumIncludedCount: number;
  };
  recent: (PurchaseInfo & {
    email: string | null;
    tripId: string;
    product: string;
    amount: number;
    currency: string;
    createdAt: string;
  })[];
}

export interface AgentLead {
  id: string;
  createdAt: string;
  name: string;
  business: string;
  contact: string;
  contactKind: 'email' | 'phone';
  tripsPerYear: string | null;
  needs: string | null;
  handledAt: string | null;
}

export interface AgentLeadsData {
  stored: boolean;
  leads: AgentLead[];
  open: number;
  truncated: boolean;
}

export interface FlagsData {
  flags: Record<string, unknown>;
}

export interface PromoCode {
  code: string;
  days: number;
  /** Absent on rows created before supabase-promo-plan.sql. */
  plan?: Plan;
  max_redemptions: number;
  redeemed: number;
  active: boolean;
  note: string | null;
}

export interface UserInfo {
  found: boolean;
  email?: string;
  displayName?: string | null;
  role?: Role;
  plan?: Plan;
  planUntil?: string | null;
  planSource?: string | null;
  trips?: number;
  tripsCapped?: boolean;
  unitsToday?: number;
  /** The subscriber's real money this month - null for anyone who is not paying */
  premiumUsdMonth?: number | null;
  premiumCapUsd?: number | null;
}

export interface TripHit {
  userId: string;
  id: string;
  name: string;
  email: string | null;
  days: number;
  stops: number;
  updatedAt: string;
}

export interface TripViewData {
  id: string;
  view: {
    name: string;
    startDate?: string;
    endDate?: string;
    days: {
      n: number;
      cityName: string;
      countryName: string | null;
      stops: { id: string; name: string; mustSee?: boolean; unknown?: boolean }[];
      notes?: string;
    }[];
    pins: { name: string; kind: string; located: boolean }[];
    preferences: { label: string; value: string }[];
  } | null;
  owner: { userId: string; email: string | null };
  updatedAt: string;
}
