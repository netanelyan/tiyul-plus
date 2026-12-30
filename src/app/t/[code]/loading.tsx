import { Skeleton, SkeletonScreen } from '@/components/Skeleton';

/**
 * The wait on /t/<code>, drawn as the page that is coming.
 *
 * This route is the one page here that really does wait on the network
 * before it can render anything: a short code is a row in Supabase, fetched
 * on the server, and until it answers Next has nothing to stream. It is also
 * the link people send on WhatsApp - so it is opened cold, by someone who
 * has never seen this site, often on a phone on mobile data. A blank screen
 * there reads as a broken link, which is exactly the moment we cannot afford
 * to look broken.
 *
 * The shape is the real one: the city's photo with the name on it, the save button,
 * the map, days with their stops. A code that turns out to be invalid falls to the honest error page
 * instead - the skeleton is a promise about the common case, not a
 * guarantee, and that is the trade a route-level loading state always makes.
 */
export default function LoadingSharedTrip() {
  return (
    <SkeletonScreen label="טוען את הטיול המשותף">
      <div className="photo-bg relative -mx-4 -mt-8 flex h-72 items-end sm:mx-0 sm:mt-0 sm:h-[26rem] sm:rounded-2xl">
        <div className="w-full p-5 sm:p-8">
          <Skeleton invert className="h-4 w-32 rounded-full" />
          <Skeleton invert className="mt-3 h-10 w-64 max-w-full rounded-xl" />
          <Skeleton invert className="mt-3 h-4 w-52 rounded-full" />
        </div>
      </div>
      <Skeleton className="mt-6 h-12 w-52 rounded-full" />

      <div className="mt-10 grid gap-8 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
        <Skeleton className="h-72 rounded-2xl sm:h-96 lg:order-last lg:h-[36rem]" />
        {/* Two days - enough to say "a list of days follows", without claiming how many */}
        <div className="space-y-10">
          {[0, 1].map((d) => (
            <section key={d}>
              <Skeleton className="h-7 w-44 rounded-xl" />
              <div className="mt-5 space-y-6">
                {[0, 1, 2].map((s) => (
                  <div key={s} className="flex gap-4">
                    <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-4 w-44 max-w-full rounded-full" />
                      <Skeleton className="h-3 w-full rounded-full" />
                      <Skeleton className="h-3 w-2/3 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </SkeletonScreen>
  );
}
