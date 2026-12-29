'use client';

import type { GearItem, GearPlace } from '@/data/gear';
import { trackGearClick } from '@/lib/events';
import { outboundAttrs } from '@/lib/outbound';

/** The link out to one product. A client component only so that it can count the click. */
export default function GearLink({ item, place }: { item: GearItem; place: GearPlace }) {
  const count = () => trackGearClick(item.kind, place);
  return (
    <a
      href={item.url}
      {...outboundAttrs({ affiliate: item.affiliate })}
      onClick={count}
      // A middle click opens a tab too
      onAuxClick={(e) => e.button === 1 && count()}
      className="mt-2 inline-block text-sm font-bold text-sunset-deep underline-offset-4 hover:underline"
    >
      לצפייה באליאקספרס ↗︎
    </a>
  );
}
