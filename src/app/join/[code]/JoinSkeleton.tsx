import { Skeleton, SkeletonScreen } from '@/components/Skeleton';

/**
 * The wait a friend sees on /join/<code>, in the shape of the screen that is
 * coming: the photo header, "who is coming", the suggest button, and days with
 * stops and their vote buttons.
 *
 * This wait is a real one - it is two sequential requests (join, then read
 * the trip), each of which goes to Supabase - and it is opened by someone who
 * has just tapped a link from a friend and has never seen this site.
 *
 * It is deliberately shown only once we know the visitor is signed in. Before
 * that the screen could still turn out to be "you have been invited, please
 * sign in", and drawing a trip that then does not appear would be a promise
 * broken half a second later.
 */
export default function JoinSkeleton() {
  return (
    <SkeletonScreen label="טוען את הטיול המשותף">
      <div className="photo-bg relative -mx-4 -mt-8 flex h-72 items-end sm:mx-0 sm:mt-0 sm:h-[26rem] sm:rounded-2xl">
        <div className="w-full p-5 sm:p-8">
          <Skeleton invert className="h-4 w-32 rounded-full" />
          <Skeleton invert className="mt-3 h-10 w-64 max-w-full rounded-xl" />
          <Skeleton invert className="mt-3 h-4 w-52 rounded-full" />
        </div>
      </div>
      <div className="mt-8 grid gap-10 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
        <div className="space-y-8 lg:order-last">
          <div>
            <Skeleton className="h-4 w-24 rounded-full" />
            <div className="mt-3 flex gap-2">
              <Skeleton className="h-11 w-24 rounded-full" />
              <Skeleton className="h-11 w-24 rounded-full" />
              <Skeleton className="h-11 w-24 rounded-full" />
            </div>
          </div>
          <Skeleton className="h-12 w-44 rounded-full" />
        </div>
        <div className="space-y-10">
          {[0, 1].map((d) => (
            <section key={d}>
              <Skeleton className="h-7 w-44 rounded-xl" />
              <div className="mt-5 space-y-8">
                {[0, 1].map((s) => (
                  <div key={s} className="flex gap-4">
                    <Skeleton className="h-16 w-16 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <Skeleton className="h-4 w-40 max-w-full rounded-full" />
                      <Skeleton className="mt-2 h-3 w-full rounded-full" />
                      <Skeleton className="mt-1.5 h-3 w-2/3 rounded-full" />
                      <div className="mt-3 flex gap-2">
                        <Skeleton className="h-11 w-16 rounded-full" />
                        <Skeleton className="h-11 w-16 rounded-full" />
                      </div>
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
