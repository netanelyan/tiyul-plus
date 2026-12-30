'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { Trip } from '@/lib/trip/types';
import type { Destination } from '@/lib/types';
import PanelSection from '@/components/PanelSection';
import GearList from '@/components/GearList';
import { isDomestic } from '@/lib/domestic';
import { countryPower } from '@/data/plugs';
import { bundledGear, parseGearCatalog, powerSentence } from '@/data/gear';
import { orderTiming, pickGear, type GearTrip } from '@/lib/gear/engine';

/**
 * "Before you fly": whether an Israeli charger fits the sockets in each of the
 * trip's countries, and the gear worth ordering for this trip (2026-12-09,
 * chosen per trip by `lib/gear/engine.ts` since 2026-12-29).
 *
 * The plug line is the useful part on its own - a traveller to Cyprus or
 * London finds out here, not at the hotel, that the charger does not go in.
 * The list under it links to AliExpress with tiyul+'s affiliate id; GearList
 * carries the disclosure. When an order can no longer arrive in time there is
 * no list at all, only that fact. A trip inside Israel shows nothing.
 */
export default function TripGear({ trip, destinations }: { trip: Trip; destinations: Destination[] }) {
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState(bundledGear);

  // Today's prices and products, asked for only by somebody who opens the panel
  useEffect(() => {
    if (!open) return;
    const stop = new AbortController();
    fetch('/api/gear', { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => {
        const live = parseGearCatalog(raw);
        if (live) setCatalog(live);
      })
      .catch(() => {
        /* offline: the list that came with the page is good enough */
      });
    return () => stop.abort();
  }, [open]);

  const gearTrip = useMemo<GearTrip>(() => {
    const bySlug = new Map(destinations.map((d) => [d.slug, d]));
    const cities = trip.citySlugs.flatMap((slug) => {
      const d = bySlug.get(slug);
      return d && !isDomestic(d) && d.countrySlug ? [d] : [];
    });
    return {
      cities,
      days: trip.days.length,
      startDate: trip.startDate,
      party: trip.preferences?.party,
      stops: trip.days.flatMap((day) => {
        const places = bySlug.get(day.citySlug)?.places ?? [];
        return day.placeIds.flatMap((id) => {
          const p = places.find((x) => x.id === id);
          return p ? [{ name: p.name, category: p.category, citySlug: day.citySlug }] : [];
        });
      }),
    };
  }, [trip.citySlugs, trip.days, trip.startDate, trip.preferences?.party, destinations]);

  // The first city in each country names it: the client has no country
  // names without loading all of countries.ts, and "London:" reads fine.
  const countries = gearTrip.cities.filter((c, i, all) => all.findIndex((x) => x.countrySlug === c.countrySlug) === i);
  const picks = useMemo(() => pickGear(gearTrip, catalog), [gearTrip, catalog]);

  if (countries.length === 0) return null;
  const needAdapter = countries.some((c) => (countryPower[c.countrySlug]?.fit ?? 'fits') !== 'fits');
  const timing = orderTiming(trip.startDate, new Date());

  return (
    <PanelSection
      panelKey="gear"
      icon="gear"
      title="לפני שטסים"
      meta="שקעים, מתאמים וציוד"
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
            const line = powerSentence(c.countrySlug);
            return line ? (
              <li key={c.countrySlug}>
                <span className="font-bold">{c.name}:</span> {line}
              </li>
            ) : null;
          })}
        </ul>
        {timing === 'late' ? (
          needAdapter && (
            <p className="mt-3 text-sm leading-relaxed text-night/70">
              הזמנה מחו״ל כבר כנראה לא תגיע בזמן, אז את המתאם כדאי לקנות בארץ לפני הטיסה.
            </p>
          )
        ) : (
          <div className="mt-4">
            {timing === 'tight' && (
              <p className="mb-3 text-sm font-semibold leading-relaxed text-night">
                הטיול קרוב. לפני שמזמינים, בודקים בעמוד המוצר מתי המשלוח אמור להגיע.
              </p>
            )}
            <GearList sections={[{ rows: picks }]} checked={catalog.checked} place="trip" />
            <Link href="/gear" className="mt-3 inline-block text-sm font-bold text-night underline underline-offset-4">
              לכל הציוד
            </Link>
          </div>
        )}
      </>
    </PanelSection>
  );
}
