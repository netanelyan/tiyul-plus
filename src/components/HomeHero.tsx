'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import HeroPrompt from '@/components/HeroPrompt';
import SampleTrips from '@/components/home/SampleTrips';
import type { SamplePreview } from '@/lib/server/homeSections';

/**
 * The homepage hero - a portal, not a workspace: submitting navigates to /chat with the
 * text (and the kashrut preference if it was turned on) in the query.
 *
 * One full-width photograph with the question on it, and the input on a panel that
 * overlaps its lower edge. The two files in public/home are crops of the Santorini
 * catalogue photo (HERO_PHOTO in homeSections, credited with the rest of the page): a
 * wide one, and a tall one for phones, so a phone does not download the wide picture.
 */
export default function HomeHero({ preview }: { preview: SamplePreview | null }) {
  const router = useRouter();

  return (
    <div className="relative -mt-8 flex flex-col items-center pb-10">
      <div className="full-bleed relative h-[25rem] overflow-hidden bg-night-soft sm:h-[31rem]">
        <picture>
          <source media="(min-width: 640px)" srcSet="/home/hero-1920.webp" />
          <img
            src="/home/hero-828.webp"
            alt=""
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-top"
          />
        </picture>
        {/* Dark only behind the words; the sky and most of the village stay as shot. */}
        <div className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-night/85 via-night/50 to-transparent" />
        <div className="absolute inset-x-0 bottom-20 mx-auto max-w-3xl px-6 text-center sm:bottom-24">
          <h1 className="display text-5xl text-cream sm:text-7xl">לאן טסים הפעם?</h1>
          <p className="mx-auto mt-3 max-w-[20rem] leading-relaxed text-cream sm:max-w-xl sm:text-lg">
            ספרו לי מה בא לכם, ואבנה לכם מסלול יום אחרי יום, על מפה ובעברית.
          </p>
        </div>
      </div>

      <div className="relative z-10 -mt-14 w-full max-w-3xl rounded-2xl bg-shell p-4 shadow-[var(--shadow-pop)] ring-1 ring-night/10 sm:p-6">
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
      </div>

      {/*
        The three sample trips sit BELOW the input, not above it.

        Above, they would compete with the one thing the hero is for - the text box is
        the product, and the samples are the proof that pressing it is worth it. Below,
        they answer the question a visitor has after reading the promise ("fine, show
        me"), which is exactly the order those two thoughts arrive in.

        Wider than the input: the sample is the page's second act, laid out as a spread
        with the pictures on one side and the days on the other.
      */}
      <div className="mt-6 w-full max-w-5xl">
        <SampleTrips preview={preview} />
      </div>
    </div>
  );
}
