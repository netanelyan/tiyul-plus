import { permanentRedirect } from 'next/navigation';

/**
 * `/start` was a second new-trip form: five steps asking what `/planner` asks on one screen, plus
 * tabs for the chat and for importing a map. All three are on `/planner` now, so an old link or
 * bookmark goes there.
 */
export default function StartPage() {
  permanentRedirect('/planner');
}
