import type { ReactNode } from 'react';
import CardPhoto from '@/components/CardPhoto';

/** The top of every page that shows a finished plan: the city's photo, the name, one line of facts */
export default function PlanHero({
  photo,
  above,
  title,
  facts,
}: {
  photo?: string;
  /** Breadcrumb, or where the plan came from */
  above: ReactNode;
  title: string;
  facts: ReactNode;
}) {
  return (
    <header className="photo-bg relative -mx-4 -mt-8 flex h-72 items-end overflow-hidden sm:mx-0 sm:mt-0 sm:h-[26rem] sm:rounded-2xl">
      <CardPhoto
        photo={photo}
        priority
        className="absolute inset-0"
        sizes="(min-width: 1152px) 1120px, 100vw"
        overlay={null}
      />
      <div className="absolute inset-x-0 bottom-0 h-3/4 bg-gradient-to-t from-night/90 via-night/45 to-transparent" />
      <div className="relative p-5 sm:p-8">
        <div className="text-sm font-medium text-cream/90">{above}</div>
        <h1 className="display mt-2 text-4xl text-cream sm:text-5xl">{title}</h1>
        <p className="mt-2 text-base font-medium text-cream/90">{facts}</p>
      </div>
    </header>
  );
}
