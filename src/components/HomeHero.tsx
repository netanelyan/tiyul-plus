'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import HeroPrompt from '@/components/HeroPrompt';
import { FLIGHT_TRAILS } from '@/components/home/flightTrails';
import SampleTrips from '@/components/home/SampleTrips';
import type { SamplePreview } from '@/lib/server/homeSections';

/**
 * The homepage hero - a portal, not a workspace: submitting navigates to /chat with the
 * text (and the kashrut preference if it was turned on) in the query. A clean, typographic
 * hero - cream with only a subtle gradient wash; the page's colour is the destination grid
 * below it.
 */
export default function HomeHero({ preview }: { preview: SamplePreview | null }) {
  const router = useRouter();

  return (
    <div className="relative flex flex-col items-center px-2 pb-8 pt-10 sm:pb-10 sm:pt-14">
      {/* A full-bleed background texture: subtle flight paths, fading to full transparency
          before the popular-destinations band - the margin technique for the breakout (not
          left-1/2 + translate, which causes horizontal scrolling when nested inside the
          centred main) */}
      <div
        aria-hidden
        className="pointer-events-none absolute top-0 -z-20 ml-[calc(50%-50vw)] mr-[calc(50%-50vw)] h-[460px] w-screen overflow-hidden opacity-[0.12] sm:h-[560px]"
        style={{
          backgroundImage: FLIGHT_TRAILS,
          backgroundSize: 'cover',
          backgroundPosition: 'top center',
          backgroundRepeat: 'no-repeat',
          maskImage: 'linear-gradient(to bottom, black 0%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, black 0%, transparent 100%)',
        }}
      />
      {/* The warm radial wash and the emoji pill that sat here were removed on
          2026-12-09, when the owner asked for a classier look: a quiet line of
          type does the same job without reading as a template. */}
      <span className="eyebrow rise-in">סוכן נסיעות בעברית</span>
      <h1 className="display rise-in mt-4 text-center text-4xl text-night sm:text-6xl">
        לאן טסים הפעם?
      </h1>
      {/* The phone width makes this three lines in the fallback font and in Heebo alike.
          At full width it was two, then three when Heebo arrived, and the input below
          jumped down a line. */}
      <p className="rise-in mt-4 max-w-[19rem] sm:max-w-xl text-center leading-relaxed text-night/70">
        במקום לגלול עוד מדריך, פשוט ספרו לי מה בא לכם. אני אבנה מסלול אמיתי,
        יום-אחרי-יום, על מפה ובעברית.
      </p>

      <HeroPrompt
        onSubmit={(text, kosher) =>
          router.push(`/chat?q=${encodeURIComponent(text)}${kosher ? '&kosher=1' : ''}`)
        }
        // A sibling pill in the same row: the guided questionnaire (homepage only - the
        // /chat landing stays minimal per CLAUDE.md). The explanation goes in a tooltip,
        // not in the text.
        extraChips={
          <Link
            href="/start"
            title="מילוי שאלון במקום התכתבות עם ה-AI - עונים על כמה שאלות והטיול נבנה לבד"
            className="badge whitespace-nowrap rounded-full bg-shell px-4 py-2.5 text-sm font-semibold text-night/70 ring-1 ring-night/10 transition hover:bg-sunset/5 hover:text-night hover:ring-sunset/30"
          >
            שאלון במקום צ׳אט
          </Link>
        }
      />

      {/*
        The three sample trips sit BELOW the input, not above it.

        Above, they would compete with the one thing the hero is for - the text box is
        the product, and the samples are the proof that pressing it is worth it. Below,
        they answer the question a visitor has after reading the promise ("fine, show
        me"), which is exactly the order those two thoughts arrive in.

        Constrained to the same width as the input so the hero stays one column rather
        than becoming a hero plus a grid.
      */}
      <div className="w-full max-w-2xl">
        <SampleTrips preview={preview} />
      </div>
    </div>
  );
}
