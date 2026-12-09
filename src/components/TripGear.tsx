'use client';

import { useMemo, useState } from 'react';
import type { Trip } from '@/lib/trip/types';
import type { Destination } from '@/lib/types';
import PanelSection from '@/components/PanelSection';
import GearList from '@/components/GearList';
import { isDomestic } from '@/lib/domestic';
import { countryPower } from '@/data/plugs';
import { gearForCountries, powerSentence } from '@/data/gear';

/**
 * "Before you fly": whether an Israeli charger fits the sockets in each of the
 * trip's countries, and the gear worth ordering for it (2026-12-09).
 *
 * The plug line is the useful part on its own - a traveller to Cyprus or
 * London finds out here, not at the hotel, that the charger does not go in.
 * The list under it links to AliExpress with tiyul+'s affiliate id; GearList
 * carries the disclosure. A trip inside Israel shows nothing.
 */
export default function TripGear({ trip, destinations }: { trip: Trip; destinations: Destination[] }) {
  const [open, setOpen] = useState(false);

  const countries = useMemo(() => {
    const seen = new Map<string, string>();
    for (const slug of trip.citySlugs) {
      const d = destinations.find((x) => x.slug === slug);
      if (!d || isDomestic(d) || !d.countrySlug || seen.has(d.countrySlug)) continue;
      // The first city in each country names it: the client has no country
      // names without loading all of countries.ts, and "London:" reads fine.
      seen.set(d.countrySlug, d.name);
    }
    return [...seen.entries()].map(([slug, name]) => ({ slug, name, power: countryPower[slug] }));
  }, [trip.citySlugs, destinations]);

  const items = useMemo(() => gearForCountries(countries.map((c) => c.slug)), [countries]);

  if (countries.length === 0) return null;
  const needAdapter = countries.some((c) => c.power && c.power.fit !== 'fits');

  return (
    <PanelSection
      panelKey="gear"
      icon="🔌"
      title="לפני שטסים"
      className="print:hidden"
      open={open}
      onToggle={() => setOpen((v) => !v)}
      badge={
        needAdapter ? (
          <span className="rounded-full bg-sunset/15 px-2 py-0.5 text-xs font-bold text-sunset-deep">צריך מתאם</span>
        ) : undefined
      }
    >
      <>
        <ul className="space-y-1.5 text-sm leading-relaxed text-night">
          {countries.map((c) => {
            const line = powerSentence(c.slug);
            return line ? (
              <li key={c.slug}>
                <span className="font-bold">{c.name}:</span> {line}
              </li>
            ) : null;
          })}
        </ul>
        <div className="mt-4">
          <GearList items={items} />
        </div>
      </>
    </PanelSection>
  );
}
