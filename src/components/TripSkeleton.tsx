import { Skeleton, SkeletonScreen } from './Skeleton';

/**
 * A skeleton shaped like the trip screen, for the first load of the cities.
 *
 * Until now this wait showed one small box with a "loading your trips"
 * message - a whole screen swapping to nothing, then jumping to the full
 * view. The skeleton draws the **structure** of what is about to appear - a
 * title row, the three parts, the plan with the map beside it - so the screen
 * "exists" from the first moment and the content merely fills into it.
 *
 * No fake text here and no invented data - only shapes. The shapes come from
 * the shared primitives in Skeleton.tsx, which own the shimmer and the
 * prefers-reduced-motion fallback.
 */
export default function TripSkeleton() {
  return (
    <SkeletonScreen label="טוען את הטיול" className="space-y-4">
      {/* The title and its facts, and the send button */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <Skeleton className="h-10 w-72 rounded-xl" />
          <Skeleton className="h-5 w-52 rounded-lg" />
        </div>
        <Skeleton className="h-12 w-full rounded-full sm:w-56" />
      </div>

      {/* The three parts */}
      <div className="flex gap-6 border-b border-night/15 pb-3 pt-2">
        <Skeleton className="h-6 w-16 rounded-lg" />
        <Skeleton className="h-6 w-24 rounded-lg" />
        <Skeleton className="h-6 w-28 rounded-lg" />
      </div>

      {/* The plan, and the map beside it: the same split as the real screen */}
      <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:gap-x-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
        <Skeleton className="h-60 rounded-2xl sm:h-80 lg:col-start-2 lg:row-start-1 lg:h-[34rem]" />
        <div className="space-y-5 lg:col-start-1 lg:row-start-1">
          <Skeleton className="h-10 w-64 rounded-full" />
          <Skeleton className="h-8 w-40 rounded-lg" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-40 rounded-lg" />
                <Skeleton className="h-4 w-full rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </SkeletonScreen>
  );
}
