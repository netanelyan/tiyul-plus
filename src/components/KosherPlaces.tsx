import type { ReactNode } from 'react';
import KosherBadge from '@/components/KosherBadge';
import KosherNote from '@/components/KosherNote';
import MoreText from '@/components/MoreText';
import PlaceThumb from '@/components/PlaceThumb';
import { groupByKashrut } from '@/lib/kashrutGroups';
import type { Place } from '@/lib/types';

/**
 * A city's kosher places, with each kashrut record printed once.
 *
 * Places whose records read word for word the same share one badge above them. Vienna's
 * nine listed places all carried the same 60-word notice, and what differed between them
 * was lost in it. The badge itself is unchanged: body, source, date and caveat all show.
 */
export default function KosherPlaces({
  places,
  focusId,
  actions,
}: {
  places: Place[];
  focusId: string | null;
  actions: (place: Place) => ReactNode;
}) {
  return (
    <div className="mt-6 space-y-8">
      {groupByKashrut(places).map((group) => (
        <div key={group[0].id}>
          {group.length > 1 && (
            <p className="mb-2 text-sm font-bold text-night">נכון לכל {group.length} המקומות שכאן:</p>
          )}
          <KosherBadge kashrut={group[0].kashrut} className="max-w-3xl" />
          <ul className="mt-2 grid sm:grid-cols-2 sm:gap-x-10">
            {group.map((p) => (
              <li
                key={p.id}
                data-place-id={p.id}
                tabIndex={-1}
                className={`flex gap-3 border-b border-night/10 py-4 outline-none ${
                  p.id === focusId ? 'rounded-lg ring-2 ring-sunset' : ''
                }`}
              >
                {p.photo && <PlaceThumb place={p} className="h-20 w-20 shrink-0" rounded="rounded-lg" sizePx={130} />}
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold text-night">{p.name}</h3>
                  <p className="text-xs font-medium text-night/65">{p.nameLocal}</p>
                  <MoreText text={p.description} about={p.name} className="mt-1.5 text-sm leading-relaxed text-night/75" />
                  <KosherNote note={p.kosherNote} className="mt-2" />
                  {actions(p)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
