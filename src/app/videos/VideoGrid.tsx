'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { PostedVideo } from '@/lib/server/videoFeed';

const STEP = 12;

export default function VideoGrid({ videos }: { videos: PostedVideo[] }) {
  const [shown, setShown] = useState(STEP);
  return (
    <>
      <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
        {videos.slice(0, shown).map((v, i) => (
          <li key={v.id}>
            <Link href={v.href} className="group block">
              <span className="block aspect-square overflow-hidden rounded-lg bg-night/10">
                {v.poster && (
                  // The cover is a small file made for this size
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={v.poster}
                    alt=""
                    width={480}
                    height={854}
                    loading={i < 4 ? 'eager' : 'lazy'}
                    // High in the frame: lower down is the subtitle, cut mid-sentence
                    className="h-full w-full object-cover object-[50%_18%] transition duration-300 group-hover:scale-[1.03]"
                  />
                )}
              </span>
              <span className="mt-2 block font-bold leading-snug text-night">{v.title}</span>
              <span className="mt-1 block text-sm font-bold text-sunset-deep group-hover:underline">
                {v.place && v.href !== '/planner' ? `למסלול: ${v.place}` : 'לתכנון טיול'}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {shown < videos.length && (
        <button
          type="button"
          onClick={() => setShown((n) => n + STEP)}
          className="mt-8 w-full rounded-xl py-3 font-bold text-night ring-1 ring-night/15 transition hover:bg-shell sm:w-auto sm:px-8"
        >
          סרטונים קודמים
        </button>
      )}
    </>
  );
}
