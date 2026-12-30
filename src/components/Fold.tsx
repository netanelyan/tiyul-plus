import { ChevronIcon } from '@/components/trip/icons';

/**
 * One line that opens: a question, or a title with the detail behind it. A native
 * `details`, so it works before any script has run and the text is in the served HTML.
 * Lines sit under each other between hairlines; the caller supplies the `border-t` list.
 */
export default function Fold({
  title,
  id,
  className = '',
  children,
}: {
  title: string;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <details id={id} className={`group border-b border-night/15 ${className}`}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-bold text-night transition hover:text-sunset-deep [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronIcon className="h-5 w-5 text-night/65 transition group-open:rotate-180" />
      </summary>
      <div className="pb-5 text-sm leading-relaxed text-night/75">{children}</div>
    </details>
  );
}
