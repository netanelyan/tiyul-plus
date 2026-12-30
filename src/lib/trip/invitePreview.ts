/**
 * What somebody holding an invite link sees before they have an account.
 *
 * Types only, shared by the server that builds the preview and the page that
 * draws it. The allowlist itself lives in `lib/server/invitePreview.ts`.
 */
export interface InvitePreviewDay {
  dayNumber: number;
  /** Empty when the stored city is not in the catalog. */
  cityName: string;
  /** Catalog place names, in order. */
  stops: string[];
}

export interface InvitePreview {
  /** The trip's name, as the organizer wrote it. */
  title: string;
  /** Catalog city names, in trip order. */
  destinations: string[];
  startDate?: string;
  endDate?: string;
  /** The first city's catalog photo. */
  photo?: string;
  dayCount: number;
  days: InvitePreviewDay[];
  /** Travel warnings of the trip's countries. Ours, not the organizer's. */
  notices?: string[];
}

export type InviteProblem = 'not-found' | 'expired' | 'full' | 'rate-limited' | 'failed';
