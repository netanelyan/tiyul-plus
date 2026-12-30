import type { Place } from '@/lib/types';
import { categoryMeta } from '@/lib/categories';
import MoreText from '@/components/MoreText';
import { ZoomablePhoto } from '@/components/PhotoLightbox';

/**
 * The stops of one day, for reading: the same row as the trip page (`StopRow`) without the
 * actions. Shared by every page that shows somebody a finished plan, so an itinerary, a trip a
 * friend sent and a published one look like the trip they turn into.
 */
export default function ReadStops({ places }: { places: Place[] }) {
  return (
    <ol className="mt-3">
      {places.map((p) => (
        <li key={p.id} className="flex gap-4 border-t border-night/10 py-3.5 first:border-t-0">
          <ZoomablePhoto place={p} className="h-16 w-16 shrink-0 sm:h-[4.5rem] sm:w-[4.5rem]" />
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-snug text-night">{p.name}</p>
            <p className="mt-0.5 text-xs font-medium text-night/65">
              {categoryMeta[p.category].label}
              {p.mustSee && ' · חובה לראות'}
            </p>
            {p.description && (
              <MoreText
                text={p.description}
                about={p.name}
                cutOnDesktop
                className="mt-1 text-sm leading-relaxed text-night/70"
              />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
