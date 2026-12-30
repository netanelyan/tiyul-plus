'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/AuthContext';
import { authHeader } from '@/lib/auth/client';
import { getSupabase } from '@/lib/auth/client';
import { imageToAvatar, searchPublicProfiles, type PublicProfile } from '@/lib/auth/profile';
import { useTrip } from '@/lib/trip/TripContext';
import { tripLabel, type CityNames } from '@/lib/trip/label';
import {
  CONTINENTS,
  WORLD_COUNTRIES,
  codeToFlagEmoji,
  travelerLevel,
} from '@/data/worldCountries';
import { countries as catalogCountries } from '@/data/countries';
import Flag from '@/components/Flag';
import { requestLogin } from '@/components/LoginGate';
import ThinkingIndicator from '@/components/ThinkingIndicator';
import AccountSkeleton from './AccountSkeleton';
import { daysHe } from '@/lib/duration';
import { daysIn } from '@/lib/tripPass';
import { formatHebrewDate } from '@/lib/trip/dates';
import { PRO_TRIPS_PER_MONTH } from '@/lib/plans';

/**
 * The personal area - the signed-in user's home:
 * profile (avatar, name, phone) · the countries passport ("where you have
 * already been" - light gamification with tiers) · the synced trips ·
 * account settings.
 * Every change saves automatically (debounce for text fields, immediate for
 * selections).
 */
export default function AccountClient({ cityNames }: { cityNames: CityNames }) {
  const auth = useAuth();
  const trip = useTrip();
  const router = useRouter();

  if (!auth.enabled) {
    return (
      <Shell>
        <p className="text-night/70">החשבונות אינם מוגדרים בסביבה הזו.</p>
      </Shell>
    );
  }
  /*
    Two different waits. While the session is still resolving, this screen may
    still turn out to be the "sign in" invitation, so nothing is promised. Once
    the visitor is known to be signed in, the personal area IS what is coming,
    and it can be drawn in advance.
  */
  if (!auth.ready) {
    return (
      <Shell>
        <div className="rounded-2xl bg-shell p-10 text-center ring-1 ring-night/10">
          <ThinkingIndicator label="רגע" className="justify-center text-night/65" />
        </div>
      </Shell>
    );
  }
  if (auth.user && !auth.profile) {
    return (
      <Shell>
        <AccountSkeleton />
      </Shell>
    );
  }
  if (!auth.user) {
    return (
      <Shell>
        <div className="max-w-xl">
          <p className="text-lg leading-relaxed text-night/85">
            מתחברים עם המייל, והטיולים והמדינות שכבר ביקרתם בהן נשמרים ומופיעים בכל מכשיר.
          </p>
          <button
            type="button"
            onClick={() => requestLogin('save-trips')}
            className="mt-5 min-h-12 rounded-full bg-sunset px-7 font-bold text-cream transition hover:bg-sunset-deep"
          >
            התחברות
          </button>
          <p className="mt-3 text-sm text-night/70">שולחים לכם קוד למייל, ואין סיסמה לזכור.</p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className="space-y-6">
          <ProfileCard />
          <SettingsCard onDeletedAll={() => router.push('/')} />
        </div>
        <div className="space-y-6">
          <PassportCard />
          <CommunityCard />
          <TripsCard
            cityNames={cityNames}
            onOpen={(id) => {
              trip.setCurrentId(id);
              // With the id: a bare /chat clears the current trip (AgentWorkspace)
              router.push(`/chat?trip=${encodeURIComponent(id)}`);
            }}
          />
        </div>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="rise-in">
      <h1 className="display text-3xl text-night sm:text-4xl">האזור האישי</h1>
      <div className="mt-6">{children}</div>
    </div>
  );
}

/* ============================ Profile card ============================ */

function ProfileCard() {
  const auth = useAuth();
  const profile = auth.profile!;
  const [name, setName] = useState(profile.displayName);
  const [phone, setPhone] = useState(profile.phone);
  const [saved, setSaved] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-save of the text fields - one second after typing stops
  function queueSave(nextName: string, nextPhone: string) {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      const ok = await auth.saveProfile({ displayName: nextName.trim(), phone: nextPhone.trim() });
      if (ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1800);
      }
    }, 900);
  }

  async function pickAvatar(file: File | undefined) {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    const avatar = await imageToAvatar(file);
    if (avatar) await auth.saveProfile({ avatar });
    setAvatarBusy(false);
  }

  const email = auth.user?.email ?? '';
  const initial = (name.trim()[0] ?? email[0] ?? 'א').toUpperCase();

  return (
    <section className="overflow-hidden rounded-3xl bg-shell ring-1 ring-night/10">
      {/* Night-colored band with the avatar sitting on it */}
      <div className="relative h-20 bg-night">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(120% 120% at 15% 120%, rgba(255,89,65,0.4) 0%, rgba(255,197,49,0.15) 45%, transparent 70%)',
          }}
        />
      </div>
      <div className="px-5 pb-5">
        <div className="-mt-10 flex items-end gap-3">
          <button
            onClick={() => fileRef.current?.click()}
            className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-sunset ring-4 ring-shell"
            aria-label="החלפת תמונת פרופיל"
            title="החלפת תמונת פרופיל"
          >
            {profile.avatar ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-3xl font-black text-cream">
                {initial}
              </span>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-night/50 opacity-0 transition group-hover:opacity-100">
              {avatarBusy ? (
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-cream/40 border-t-cream" />
              ) : (
                <CameraIcon />
              )}
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="בחירת קובץ תמונה"
            onChange={(e) => void pickAvatar(e.target.files?.[0])}
          />
          <div className="min-w-0 pb-1">
            <p className="truncate text-sm font-medium text-night/65" dir="ltr">
              {email}
            </p>
            <p className="text-[11px] font-semibold text-lagoon-deep" aria-live="polite">
              {saved ? '✓ נשמר' : ' '}
            </p>
          </div>
        </div>

        <label htmlFor="pf-name" className="mt-4 block text-xs font-bold text-night/65">
          איך קוראים לך?
        </label>
        <input
          id="pf-name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            queueSave(e.target.value, phone);
          }}
          placeholder="השם שיוצג בטיולים משותפים"
          className="mt-1.5 w-full rounded-xl border border-night/15 bg-cream px-4 py-2.5 text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
        />

        <label htmlFor="pf-phone" className="mt-3 block text-xs font-bold text-night/65">
          טלפון <span className="font-medium text-night/65">(לעדכוני טיול עתידיים, לא חובה)</span>
        </label>
        <input
          id="pf-phone"
          value={phone}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d+\-\s]/g, '').slice(0, 20);
            setPhone(v);
            queueSave(name, v);
          }}
          placeholder="050-0000000"
          dir="ltr"
          inputMode="tel"
          className="mt-1.5 w-full rounded-xl border border-night/15 bg-cream px-4 py-2.5 text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
        />
      </div>
    </section>
  );
}

/* ========================== Countries passport ========================== */

function PassportCard() {
  const auth = useAuth();
  const profile = auth.profile!;
  const [query, setQuery] = useState('');
  const visited = useMemo(() => new Set(profile.visited), [profile.visited]);

  const { current, next } = travelerLevel(visited.size);
  const catalogSlugsByCode = useMemo(() => {
    // Countries we have in the catalog - to link the "we have itineraries there" hint
    const map = new Map<string, string>();
    for (const c of catalogCountries) {
      const code = flagToCode(c.flag);
      if (code) map.set(code, c.slug);
    }
    return map;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter((c) => c.name.includes(q) || c.code.includes(q.toLowerCase()));
  }, [query]);

  function toggle(code: string) {
    const next = visited.has(code)
      ? profile.visited.filter((c) => c !== code)
      : [...profile.visited, code];
    void auth.saveProfile({ visited: next });
  }

  const progress =
    next === null ? 100 : Math.min(100, Math.round((visited.size / next.min) * 100));

  return (
    <section className="rounded-3xl bg-shell p-5 ring-1 ring-night/10 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="display text-xl text-night">דרכון המדינות שלך</h2>
          <p className="mt-0.5 text-sm text-night/70">סמנו איפה כבר הייתם, ותראו כמה עולם נשאר</p>
        </div>
        <div className="rounded-2xl bg-night px-4 py-2.5 text-center">
          <p className="text-2xl font-black leading-none text-cream">{visited.size}</p>
          <p className="mt-0.5 text-[10px] font-semibold text-cream/60">מתוך 195 מדינות בעולם</p>
        </div>
      </div>

      {/* Tier + progress */}
      <div className="mt-4 rounded-2xl bg-cream p-4 ring-1 ring-night/10">
        <div className="flex items-center justify-between gap-2">
          <p className="font-bold text-night">
            <span className="me-1.5">{current.emoji}</span>
            {current.title}
          </p>
          {next && (
            <p className="text-xs font-semibold text-night/65">
              עוד {next.min - visited.size} לדרגת ״{next.title}״
            </p>
          )}
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-night/10">
          <div
            className="h-full rounded-full bg-gradient-to-l from-sunset to-zest transition-all duration-500"
            style={{ width: `${progress}%` }}
          />
        </div>
        {/* Per-continent breakdown - only when there is something to show */}
        {visited.size > 0 && (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-semibold text-night/70">
            {CONTINENTS.map((cont) => {
              const total = WORLD_COUNTRIES.filter((c) => c.continent === cont).length;
              const got = WORLD_COUNTRIES.filter(
                (c) => c.continent === cont && visited.has(c.code),
              ).length;
              if (got === 0) return null;
              return (
                <span key={cont}>
                  {cont}: {got}/{total}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Search */}
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="חיפוש מדינה…"
        aria-label="חיפוש מדינה"
        className="mt-4 w-full rounded-xl border border-night/15 bg-cream px-4 py-2.5 text-base sm:text-sm text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
      />

      {/* The countries grid */}
      <div className="mt-3 grid max-h-[430px] grid-cols-2 gap-2 overflow-y-auto pe-1 sm:grid-cols-3">
        {filtered.map((c) => {
          const on = visited.has(c.code);
          const inCatalog = catalogSlugsByCode.get(c.code);
          return (
            <button
              key={c.code}
              onClick={() => toggle(c.code)}
              aria-pressed={on}
              className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-semibold transition ${
                on
                  ? 'bg-sunset/10 text-night ring-2 ring-sunset'
                  : 'bg-night/[0.03] text-night/70 ring-1 ring-night/10 hover:ring-night/30'
              }`}
            >
              <Flag flag={codeToFlagEmoji(c.code)} label={c.name} size="sm" />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              {on ? (
                <span className="shrink-0 text-xs text-sunset-deep">✓</span>
              ) : inCatalog ? (
                <span
                  className="shrink-0 rounded-full bg-zest/25 px-1.5 text-[9px] font-bold text-night/70"
                  title="יש לנו מסלולים במדינה הזו"
                >
                  בקטלוג
                </span>
              ) : null}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="col-span-full py-6 text-center text-sm text-night/65">
            לא מצאנו את &quot;{query.trim()}&quot; ברשימה
          </p>
        )}
      </div>

      {/* A gentle call to action - the link back into the product */}
      {visited.size > 0 && (
        <p className="mt-4 rounded-xl bg-night/[0.04] px-4 py-2.5 text-sm text-night/70">
          מחפשים את החותמת הבאה?{' '}
          <Link href="/countries" className="font-bold text-sunset-deep hover:underline">
            יש לנו מסלולים מוכנים ב-{catalogCountries.length} מדינות ←
          </Link>
        </p>
      )}
    </section>
  );
}

/** Flag emoji → ISO2 code (the catalog stores flags as emoji) */
function flagToCode(flag: string): string | null {
  const points = [...flag].map((c) => c.codePointAt(0) ?? 0);
  if (points.length < 2) return null;
  const chars = points
    .filter((p) => p >= 0x1f1e6 && p <= 0x1f1ff)
    .map((p) => String.fromCharCode(97 + p - 0x1f1e6));
  return chars.length === 2 ? chars.join('') : null;
}

/* ========================== My trips ========================== */

function TripsCard({ onOpen, cityNames }: { onOpen: (id: string) => void; cityNames: CityNames }) {
  const trip = useTrip();
  if (!trip.hydrated) return null;

  return (
    <section className="rounded-3xl bg-shell p-5 ring-1 ring-night/10 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="display text-xl text-night">הטיולים שלי</h2>
        <span className="rounded-full bg-lagoon/10 px-3 py-1 text-xs font-bold text-lagoon-deep">
          ✓ מסונכרנים לחשבון
        </span>
      </div>
      {trip.trips.length === 0 ? (
        <div className="mt-4 rounded-2xl bg-cream p-6 text-center ring-1 ring-night/10">
          <p className="font-bold text-night">עוד אין טיולים</p>
          <p className="mt-1 text-sm text-night/70">מספרים לסוכן לאן חולמים לנסוע, והוא בונה</p>
          <Link
            href="/chat"
            className="mt-3 inline-block rounded-xl bg-sunset px-5 py-2.5 text-sm font-bold text-cream transition hover:bg-sunset-deep"
          >
            לתכנון טיול ראשון
          </Link>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {trip.trips.map((t) => {
            const stops = t.days.reduce((n, d) => n + d.placeIds.length, 0);
            return (
              <button
                key={t.id}
                onClick={() => onOpen(t.id)}
                className="card-pop flex w-full items-center gap-3 rounded-2xl bg-cream px-4 py-3 text-start ring-1 ring-night/10"
              >
                <span className="text-xl" aria-hidden>
                  🧳
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-night">{t.name}</span>
                  <span className="block text-xs font-medium text-night/65">
                    {tripLabel(t, cityNames)} · {daysHe(t.days.length)} · {stops} עצירות
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold text-sunset-deep">פתיחה ←</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ============================ Settings ============================ */

function SettingsCard({ onDeletedAll }: { onDeletedAll: () => void }) {
  const auth = useAuth();
  const trip = useTrip();
  const profile = auth.profile!;
  const kosherDefault = profile.prefs.kosher === true;

  // The kosher default is also synced to the homepage toggle (localStorage)
  useEffect(() => {
    try {
      localStorage.setItem('tiyul-plus:kosher-pref', JSON.stringify(kosherDefault));
    } catch {
      /* not critical */
    }
  }, [kosherDefault]);

  function deleteAllTrips() {
    if (!confirm('למחוק את כל הטיולים מהחשבון ומהמכשיר הזה? אי אפשר לבטל.')) return;
    for (const t of [...trip.trips]) trip.deleteTrip(t.id);
    onDeletedAll();
  }

  return (
    <section className="rounded-3xl bg-shell p-5 ring-1 ring-night/10 sm:p-6">
      <h2 className="display text-xl text-night">הגדרות</h2>

      <PromoRedeem />

      {/* The subscription plan - read-only; changes via payment (currently: PayPal live, Stripe in code but unconfigured), a grant or a promo code */}
      <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-cream px-4 py-3 ring-1 ring-night/10">
        <div>
          <p className="text-sm font-bold text-night">התוכנית שלי</p>
          <p className="text-xs text-night/65">
            {profile.plan === 'pro'
              ? `טיול+ ${profile.planUntil ? `פרו עד ${formatHebrewDate(profile.planUntil.slice(0, 10), { year: true })}` : 'פרו'} · עד ${PRO_TRIPS_PER_MONTH} טיולים מלאים בחודש, ובדיקה לפני הנסיעה כלולה`
              : profile.plan === 'premium'
                ? `טיול+ פרימיום${profile.planUntil ? ` עד ${formatHebrewDate(profile.planUntil.slice(0, 10), { year: true })}` : ''} · מסלול אישי מובטח, והבדיקה לפני הנסיעה כלולה לכל טיול`
                : 'תוכנית חינם · מספיקה לטיול מלא ועשרות עריכות ביום'}
          </p>
          {(profile.plan === 'pro' || profile.planSource === 'paypal') && profile.passHeldMs > 0 && (
            <p className="mt-1 text-xs font-semibold text-night/70">
              אחרי המנוי ימשיכו הימים ששמרנו לכם: עוד {daysHe(daysIn(profile.passHeldMs))}.
            </p>
          )}
        </div>
        {/* Display, so equality is right here - the badge has to name the plan
            they actually hold, not "at least premium". */}
        {profile.plan === 'pro' ? (
          <span className="shrink-0 rounded-full bg-night px-3 py-1 text-xs font-black text-cream">★ פרו</span>
        ) : profile.plan === 'premium' ? (
          <span className="shrink-0 rounded-full bg-zest px-3 py-1 text-xs font-black text-night">★ פרימיום</span>
        ) : (
          <a
            href="/premium"
            className="shrink-0 rounded-full bg-sunset px-3.5 py-1.5 text-xs font-bold text-cream transition hover:bg-sunset-deep"
          >
            שדרוג
          </a>
        )}
      </div>

      {/*
        Cancelling, in the same place the plan is shown. The refunds page has
        promised "cancel at any time" since the subscription existed and the
        only route was PayPal's own dashboard, which it never named - so the
        promise was true and unreachable. A plan with an end date (a trip pass, a
        grant, a code) has no recurring charge, so there is nothing to cancel.
      */}
      {profile.plan !== 'free' && !profile.planUntil && <CancelSubscription />}

      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-cream px-4 py-3 ring-1 ring-night/10">
        <div>
          <p className="text-sm font-bold text-night">פרופיל ציבורי</p>
          <p className="text-xs text-night/65">
            מטיילים יוכלו למצוא אותך בחיפוש ולראות שם, תמונה ודרכון. לא מייל, לא טלפון ולא
            טיולים
          </p>
          {profile.isPublic && !profile.displayName.trim() && (
            <p className="mt-1 text-xs font-semibold text-sunset-deep">
              כדי להופיע בחיפוש צריך למלא שם תצוגה למעלה
            </p>
          )}
        </div>
        <Toggle
          on={profile.isPublic}
          onChange={() => void auth.saveProfile({ isPublic: !profile.isPublic })}
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-cream px-4 py-3 ring-1 ring-night/10">
        <div>
          <p className="text-sm font-bold text-night">כשרות כברירת מחדל</p>
          <p className="text-xs text-night/65">טיולים חדשים ייבנו עם אוכל כשר, בלי לשאול</p>
        </div>
        <Toggle
          on={kosherDefault}
          onChange={() => void auth.saveProfile({ prefs: { ...profile.prefs, kosher: !kosherDefault } })}
        />
      </div>

      <button
        onClick={() => void auth.signOut()}
        className="mt-3 w-full rounded-2xl bg-night/5 px-4 py-3 text-start text-sm font-semibold text-night/70 ring-1 ring-night/10 transition hover:bg-night/10"
      >
        התנתקות מהמכשיר הזה
      </button>

      <button
        onClick={deleteAllTrips}
        className="mt-2 w-full rounded-2xl px-4 py-3 text-start text-sm font-semibold text-sunset-deep ring-1 ring-sunset/25 transition hover:bg-sunset/10"
      >
        מחיקת כל הטיולים שלי
      </button>
    </section>
  );
}

function Toggle({ on, onChange }: { on: boolean; onChange: () => void }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={onChange}
      className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? 'bg-sunset' : 'bg-night/15'}`}
    >
      <span
        className={`absolute top-1 h-5 w-5 rounded-full bg-shell shadow transition-all ${
          on ? 'start-6' : 'start-1'
        }`}
      />
    </button>
  );
}

/* ======================== Traveler community ======================== */

function CommunityCard() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicProfile[] | null>(null);
  const [busy, setBusy] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Live search with a debounce - a query against public_profiles (public rows only)
  useEffect(() => {
    const q = query.trim();
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.length < 2) {
      setResults(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    debounceRef.current = setTimeout(async () => {
      const supabase = getSupabase();
      const found = supabase ? await searchPublicProfiles(supabase, q) : [];
      setResults(found);
      setBusy(false);
    }, 450);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  return (
    <section className="rounded-3xl bg-shell p-5 ring-1 ring-night/10 sm:p-6">
      <h2 className="display text-xl text-night">קהילת המטיילים</h2>
      <p className="mt-0.5 text-sm text-night/70">
        מחפשים חברים לפי שם או כתובת מייל מדויקת, ורואים איפה הם כבר היו ומה
        משותף לכם
      </p>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="שם או מייל מדויק…"
        aria-label="חיפוש מטייל"
        className="mt-4 w-full rounded-xl border border-night/15 bg-cream px-4 py-2.5 text-base sm:text-sm text-night outline-none transition placeholder:text-night/65 focus:border-sunset/50 focus:ring-4 focus:ring-sunset/15"
      />
      {busy && (
        <div className="mt-3">
          <ThinkingIndicator label="מחפש" />
        </div>
      )}
      {!busy && results !== null && results.length === 0 && (
        <p className="mt-3 rounded-xl bg-night/[0.04] px-4 py-2.5 text-sm text-night/70">
          לא נמצא מטייל כזה. מופיעים כאן רק מי שהדליקו &quot;פרופיל ציבורי&quot;
          בהגדרות; חיפוש מייל דורש כתובת מלאה ומדויקת.
        </p>
      )}
      {!busy && results !== null && results.length > 0 && (
        <div className="mt-3 space-y-2">
          {results.map((r) => {
            const level = travelerLevel(r.visited.length).current;
            return (
              <Link
                key={r.userId}
                href={`/u/${r.userId}`}
                className="card-pop flex w-full items-center gap-3 rounded-2xl bg-cream px-4 py-2.5 ring-1 ring-night/10"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-sunset text-base font-black text-cream">
                  {r.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={r.avatar}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (r.displayName[0] ?? 'א').toUpperCase()
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold text-night">{r.displayName}</span>
                  <span className="block text-xs font-medium text-night/65">
                    {level.emoji} {level.title} · {r.visited.length} מדינות
                  </span>
                </span>
                <span className="shrink-0 text-sm font-bold text-sunset-deep">לפרופיל ←</span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function CameraIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="#FDF6EC"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5"
      aria-hidden
    >
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

/* ============================ Promo code ============================ */
/**
 * Redeeming a code. Shown to everyone - including someone who is already premium,
 * because a code extends an existing expiry rather than overwriting it. The messages are
 * deliberately precise: "you have already redeemed this code" is a different state from
 * "the code is not valid", and the traveller needs to know which.
 */
function PromoRedeem() {
  const auth = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const redeem = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const headers = await authHeader();
      const res = await fetch('/api/promo/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ code }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        days?: number;
        plan?: string;
        waits?: boolean;
        error?: string;
        retryAfterSec?: number;
      };
      if (data.ok) {
        const days = daysHe(data.days ?? 0);
        setMsg({
          ok: true,
          text: data.waits
            ? `הקוד נפדה. קיבלתם ${days}, והם יתחילו אחרי שהמנוי שלכם ייגמר.`
            : `הקוד נפדה. קיבלתם ${days} של ${data.plan === 'pro' ? 'פרו' : 'פרימיום'}.`,
        });
        setCode('');
        await auth.reloadProfile();
      } else {
        const minutes = Math.max(1, Math.ceil((data.retryAfterSec ?? 3600) / 60));
        const byError: Record<string, string> = {
          too_many_attempts: `ניסינו כמה קודים ברצף 🙏 אפשר לנסות שוב בעוד ${minutes} דקות. אם הקוד הגיע במייל, כדאי להעתיק אותו משם במקום להקליד.`,
          already_unlimited: 'לחשבון שלכם כבר יש גישה מלאה בלי תאריך סיום, ולכן הקוד לא נוצל.',
          already_redeemed: 'כבר פדיתם את הקוד הזה.',
          not_signed_in: 'צריך להתחבר כדי לפדות קוד.',
          unavailable: 'הפדיון לא זמין כרגע. כדאי לנסות שוב בהמשך.',
        };
        setMsg({
          ok: false,
          text: byError[data.error ?? ''] ?? 'הקוד לא תקף, פג או נגמרו הפדיונות שלו.',
        });
      }
    } catch {
      setMsg({ ok: false, text: 'הפדיון נכשל. כדאי לנסות שוב.' });
    }
    setBusy(false);
  };

  return (
    <div className="mt-4 rounded-2xl bg-cream px-4 py-3 ring-1 ring-night/10">
      <p className="text-sm font-bold text-night">🎁 יש לי קוד הטבה</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && code.length >= 3) void redeem();
          }}
          dir="ltr"
          placeholder="ARMY30"
          aria-label="קוד הטבה"
          className="min-w-0 flex-1 rounded-xl bg-shell px-3 py-2 text-base sm:text-sm font-bold text-night ring-1 ring-night/10 focus:ring-2 focus:ring-sunset"
        />
        <button
          onClick={() => void redeem()}
          disabled={busy || code.length < 3}
          className="rounded-xl bg-night px-4 py-2 text-sm font-bold text-cream transition hover:bg-night-soft disabled:opacity-50"
        >
          פדיון
        </button>
      </div>
      {msg && (
        <p className={`mt-2 text-xs font-semibold ${msg.ok ? 'text-night/70' : 'text-sunset-deep'}`}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

/**
 * Cancelling the recurring charge, without leaving the site.
 *
 * Two things it is careful about.
 *
 * **It does not claim the plan has changed.** The route asks PayPal to stop the
 * billing; the end date is written by the verified
 * BILLING.SUBSCRIPTION.CANCELLED webhook, which may land seconds later. So the
 * success message says what actually happened - the charge is stopped, and
 * access continues to the end of the paid period, which is what the refunds
 * page says too.
 *
 * **It confirms first, and the confirmation is a real question rather than a
 * scare.** The opposite pattern - a cancel button that opens an offer, a
 * discount and a survey - is the dark pattern this whole flow exists to avoid.
 * One question, two plain answers, and "keep my subscription" is not styled to
 * be the only visible option.
 */
function CancelSubscription() {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const ERRORS: Record<string, string> = {
    'auth-required': 'צריך להתחבר מחדש.',
    'no-subscription': 'לא נמצא מנוי פעיל לחשבון הזה.',
    'not-recurring': 'התוכנית שלכם לא הגיעה ממנוי בתשלום, ולכן אין חיוב חוזר לעצור.',
    'not-configured': 'הביטול אינו זמין כרגע. אפשר לפנות אלינו ונבטל ידנית.',
    'paypal-refused': 'PayPal לא אישר את הביטול. אפשר לנסות שוב, או לפנות אלינו ונטפל בזה.',
    'rate-limited': 'יותר מדי ניסיונות. כדאי לנסות שוב בעוד כמה דקות.',
  };

  async function cancel() {
    setBusy(true);
    setMsg(null);
    try {
      const headers = await authHeader();
      const res = await fetch('/api/billing/cancel', { method: 'POST', headers });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        setAsking(false);
        setMsg({
          ok: true,
          text: 'החיוב החוזר נעצר. המנוי ימשיך לעבוד עד סוף התקופה ששולמה, ואז יעבור לתוכנית החינם.',
        });
      } else {
        setMsg({ ok: false, text: ERRORS[data.error ?? ''] ?? 'משהו השתבש. אפשר לפנות אלינו.' });
      }
    } catch {
      setMsg({ ok: false, text: 'אין חיבור לאינטרנט כרגע.' });
    }
    setBusy(false);
  }

  return (
    <div className="mt-3 rounded-2xl bg-cream px-4 py-3 ring-1 ring-night/10">
      {!asking ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-night">ביטול המנוי</p>
            <p className="text-xs text-night/65">
              עוצר את החיוב הבא. הטיולים שלכם נשארים שלכם.
            </p>
          </div>
          <button
            onClick={() => {
              setAsking(true);
              setMsg(null);
            }}
            className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-night/70 underline transition hover:text-night"
          >
            ביטול המנוי
          </button>
        </div>
      ) : (
        <div>
          <p className="text-sm font-bold text-night">לבטל את המנוי?</p>
          <p className="mt-1 text-xs leading-relaxed text-night/70">
            החיוב הבא ייעצר. עד סוף התקופה ששולמה המנוי ממשיך לעבוד במלואו, ואין החזר על אותה
            תקופה.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              onClick={() => void cancel()}
              disabled={busy}
              className="min-h-9 rounded-xl bg-night px-4 text-sm font-bold text-cream transition hover:bg-night-soft disabled:opacity-50"
            >
              {busy ? 'מבטלים…' : 'כן, לבטל'}
            </button>
            <button
              onClick={() => setAsking(false)}
              disabled={busy}
              className="min-h-9 rounded-xl px-4 text-sm font-bold text-night/70 underline"
            >
              להשאיר את המנוי
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p
          role="status"
          className={`mt-2 text-xs font-semibold leading-relaxed ${msg.ok ? 'text-night/70' : 'text-sunset-deep'}`}
        >
          {msg.text}
        </p>
      )}
    </div>
  );
}
