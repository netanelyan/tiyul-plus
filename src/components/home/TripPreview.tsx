import CatalogImage from '@/components/CatalogImage';
import { daysHe } from '@/lib/duration';
import type { SamplePreview } from '@/lib/server/homeSections';

/**
 * A real trip, shown before anybody asks for one: a photo from it, its route drawn day
 * by day, and what the first days hold.
 *
 * Every word and number comes from `samplePreview()`, which reads the same trip the
 * press opens. The map is one still picture we serve, with the route drawn over it as
 * SVG - Leaflet on the homepage would cost every visitor a map library and a page of
 * tiles in order to look at something this small.
 *
 * The whole card is the target, but only the button is a button: its `::after` covers
 * the card, so a tap anywhere works while a screen reader hears a heading, a list and
 * one short control instead of a paragraph-long button name.
 */
export default function TripPreview({
  preview,
  busy,
  disabled,
  onOpen,
}: {
  preview: SamplePreview;
  busy: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const { map, route } = preview;

  return (
    <article
      data-sample={preview.key}
      className="card-pop relative overflow-hidden rounded-2xl bg-shell ring-1 ring-night/10 lg:grid lg:grid-cols-[1.15fr_1fr]"
    >
      {/* Fixed height: the photo arrives after the text and must not move it. */}
      <div className="grid h-44 grid-cols-2 sm:h-60 lg:h-full lg:min-h-[23rem]">
        <div className="photo-bg relative">
          <CatalogImage
            src={preview.photo.url}
            alt={preview.photo.alt}
            sizes="(min-width: 1024px) 560px, 70vw"
          />
        </div>
        {/* The map is on the right on a phone. On a short one the first screen ends inside
            the card, and the accessibility button at the bottom left covered a day's pin;
            over there it now covers a bit of the photo. */}
        <div className="relative order-first sm:order-none">
          {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed */}
          <img
            src={map.src}
            alt=""
            // Not lazy: it is on the first screen at every width, and on a desktop it is
            // the largest thing there, so waiting for layout doubled the time to paint it.
            className="absolute inset-0 h-full w-full object-cover"
          />
          {/* `slice` crops the drawing exactly as `object-cover` crops the picture under it. */}
          <svg
            viewBox={`0 0 ${map.width} ${map.height}`}
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 h-full w-full"
            role="img"
            aria-label={`מפת המסלול, ${daysHe(preview.days)} ו-${preview.stops} עצירות`}
          >
            {route.map(({ color, points }, i) => (
              <g key={i} stroke={color}>
                <polyline
                  points={points.map((p) => p.join(',')).join(' ')}
                  fill="none"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {points.slice(1).map(([x, y], j) => (
                  <circle key={j} cx={x} cy={y} r="2.5" fill="#fffdf8" strokeWidth="1.5" />
                ))}
              </g>
            ))}
            {/* Day numbers last, so no line crosses one. */}
            {route.map(
              ({ color, points: [start] }, i) =>
                start && (
                  <g key={i}>
                    <circle
                      cx={start[0]}
                      cy={start[1]}
                      r="7"
                      fill="#fffdf8"
                      stroke={color}
                      strokeWidth="2"
                    />
                    <text
                      x={start[0]}
                      y={start[1] + 3.2}
                      textAnchor="middle"
                      className="fill-night text-[9px] font-bold"
                    >
                      {i + 1}
                    </text>
                  </g>
                ),
            )}
          </svg>
          {/*
            The map data's licence asks for this credit on the picture itself. In the
            one corner no stop reaches; the extra phone padding clears the card's own
            rounded corner.
          */}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            dir="ltr"
            className="absolute right-0 top-0 z-10 rounded-bl bg-shell/85 py-0.5 pl-1.5 pr-3 text-[10px] text-night/75 sm:pr-1.5"
          >
            © OpenStreetMap
          </a>
        </div>
      </div>

      <div className="p-4 sm:p-6">
        <h2 className="display text-2xl text-night sm:text-3xl">{preview.title}</h2>
        <p className="mt-0.5 text-sm text-night/70">
          {preview.country} · {preview.stops} עצירות על המפה
        </p>
        <ol className="mt-3 grid gap-x-5 sm:grid-cols-3 lg:grid-cols-1">
          {preview.outline.map((day, i) => (
            <li key={i} className="border-t border-night/10 py-2 text-sm text-night/75">
              <span className="flex items-center gap-1.5 font-bold text-night">
                <span
                  aria-hidden
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: day.color }}
                />
                יום {i + 1}
              </span>
              {day.stops.join(', ')}
              {day.more > 0 && (day.more === 1 ? ' ועוד עצירה' : ` ועוד ${day.more} עצירות`)}
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={onOpen}
          disabled={disabled}
          className="mt-2 w-full rounded-xl px-4 py-3 text-sm font-bold text-night ring-1 ring-night/25 transition after:absolute after:inset-0 hover:bg-cream disabled:opacity-60"
        >
          {busy ? 'פותח…' : 'לפתוח את המסלול המלא'}
        </button>
      </div>
    </article>
  );
}
