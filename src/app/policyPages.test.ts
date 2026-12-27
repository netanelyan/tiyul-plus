/**
 * The policy pages - **four claims about what must not happen.**
 *
 * These pages are legal documents, and three ways of breaking them are
 * invisible to the eye and fail no existing check:
 *
 * 1. A page linked from the footer whose content is still empty.
 * 2. A page with content that stays blocked from indexing - a policy
 *    nobody will find.
 * 3. A known gap written as ordinary text and therefore reading as content.
 * 4. A page without a `description`, so Google shows the generic site
 *    description on it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const APP = import.meta.dirname;

/** The pages the footer links to under the "info and policies" section, plus the about page */
const POLICY_PAGES = [
  'about',
  'contact',
  'terms',
  'privacy',
  'cookies',
  'affiliate-disclosure',
  'refunds',
  'accessibility',
];

const src = (slug: string) => readFileSync(join(APP, slug, 'page.tsx'), 'utf8');

test('כל עמוד שהפוטר מקשר אליו קיים', () => {
  const missing = POLICY_PAGES.filter((p) => !existsSync(join(APP, p, 'page.tsx')));
  assert.deepEqual(missing, []);
});

/**
 * `PageShell` without children renders the "not yet written" state. That
 * is a legitimate state for a new page, not for a page already linked from
 * every page on the site.
 */
test('**אף עמוד מדיניות לא נשאר על מצב ״עדיין לא נכתב״**', () => {
  const empty: string[] = [];
  for (const p of POLICY_PAGES) {
    const s = src(p);
    // <PageShell title="..." /> without children = the empty skeleton
    if (/<PageShell[^>]*\/>/.test(s)) empty.push(p);
  }
  assert.deepEqual(empty, [], `עמודים ריקים: ${empty.join(', ')}`);
});

/**
 * `robots: { index: false }` was added deliberately when the pages were
 * empty, so Google would not index a policy page with no policy. The
 * moment there is content it becomes the opposite bug - and terms of use
 * that cannot be found are worth less than nothing.
 */
test('עמוד מדיניות עם תוכן אינו חסום מאינדוקס', () => {
  const blocked = POLICY_PAGES.filter((p) => /robots:\s*\{[^}]*index:\s*false/.test(src(p)));
  assert.deepEqual(blocked, [], `להסיר את robots.index:false מ: ${blocked.join(', ')}`);
});

test('לכל עמוד מדיניות יש description משלו', () => {
  const without = POLICY_PAGES.filter((p) => !/description:/.test(src(p)));
  assert.deepEqual(without, []);
});

/**
 * **The important claim here.** A known gap must go through `Gap`, which
 * renders it framed and yellow. A gap written as an ordinary paragraph
 * reads as content, and that is exactly the situation these pages were
 * written to prevent: text that sounds like policy where there is no
 * policy.
 */
test('**כל [למילוי] ו-[לבירור] עובר דרך רכיב Gap**', () => {
  const offenders: string[] = [];
  for (const p of POLICY_PAGES) {
    const lines = src(p).split('\n');
    lines.forEach((line, i) => {
      if (!/\[(למילוי|לבירור)\]/.test(line)) return;
      // Allowed inside the component itself (the label) and inside a comment explaining the rule
      if (line.includes('//') || line.includes('*')) return;
      offenders.push(`${p}/page.tsx:${i + 1}: ${line.trim().slice(0, 70)}`);
    });
  }
  assert.deepEqual(
    offenders,
    [],
    `להעביר דרך <Gap>, אחרת הפער נקרא כמו תוכן:\n${offenders.join('\n')}`,
  );
});

/**
 * Three factual claims written out of a code audit, which a code change
 * would make false without anyone noticing. The test ties the text to its
 * source.
 */
test('הטענה ״אין עוגיות״ עדיין נכונה', () => {
  const files: string[] = [];
  (function walk(dir: string) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.test.ts')) files.push(p);
    }
  })(join(APP, '..'));

  /*
    The one disclosed exception, and it is an allowlist rather than a weaker
    rule on purpose: /tiktok is an internal screen that connects OUR TikTok
    account to our publishing tool, and its OAuth flow needs a CSRF cookie -
    there is no way to bind the callback to the browser that started it
    without one.

    It is named on /cookies and in the privacy policy, in those words, so the
    claim stays true: ordinary browsing sets nothing. Adding a file here means
    adding it to those pages too - which is the point of listing paths instead
    of relaxing the pattern.
  */
  const DISCLOSED = [join('tiktok', 'connect'), join('tiktok', 'callback')];

  const hits: string[] = [];
  for (const f of files) {
    if (DISCLOSED.some((d) => f.includes(d))) continue;
    const s = readFileSync(f, 'utf8');
    // Setting a cookie in the browser, or Set-Cookie from the server
    if (/document\.cookie\s*=/.test(s) || /['"]Set-Cookie['"]/i.test(s)) hits.push(f);
    // cookies() from next/headers
    if (/from\s+['"]next\/headers['"]/.test(s) && /\bcookies\b/.test(s)) hits.push(f);
  }
  assert.deepEqual(
    [...new Set(hits)],
    [],
    'עמוד /cookies מצהיר שהאתר לא מציב אף עוגייה. הקבצים האלה סותרים זאת',
  );
});

/**
 * This guard used to assert "there is no analytics at all", and it **kept
 * passing** when Google Analytics was added - because GA arrives as a script
 * tag and adds no dependency. A guard that cannot see the thing it exists to
 * catch is worse than none, so it now asserts what is actually true:
 *
 *   GA4 is the ONE measurement tool, it is the only one, and nothing else
 *   sneaks in beside it.
 *
 * The rule the pages actually make - that GA only writes a cookie after a
 * yes - is asserted separately below, where it can be seen.
 */
test('Google Analytics הוא כלי המדידה היחיד - שום כלי מעקב אחר לא נוסף', () => {
  const pkg = JSON.parse(readFileSync(join(APP, '../../package.json'), 'utf8'));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const TRACKERS = /posthog|mixpanel|amplitude|segment|hotjar|clarity|sentry|datadog|logrocket|fullstory|@vercel\/analytics/i;
  const found = deps.filter((d) => TRACKERS.test(d));
  assert.deepEqual(found, [], `נוספה תלות מעקב שלא מוזכרת במדיניות: ${found.join(', ')}`);

  // A third-party script host that is not Google's is a tracker nobody disclosed.
  const csp = readFileSync(join(APP, '../../next.config.ts'), 'utf8');
  const scriptSrc = /"script-src[^"]*"/.exec(csp)?.[0] ?? '';
  const hosts = [...scriptSrc.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
  /*
    accounts.google.com is Google sign-in, not measurement. It is allowed only
    while both policy pages disclose it, which the loop below checks.
  */
  const ALLOWED = new Set(['www.paypal.com', 'www.paypalobjects.com', 'www.googletagmanager.com', 'accounts.google.com']);
  const unexpected = hosts.filter((h) => !ALLOWED.has(h));
  assert.deepEqual(unexpected, [], `script-src מתיר מארח לא מתועד: ${unexpected.join(', ')}`);
  for (const page of ['privacy', 'cookies']) {
    assert.ok(src(page).includes('ההתחברות עם Google'), `/${page} חייב לגלות את ההתחברות עם Google`);
  }
});

/**
 * The claim both policy pages now rest on, in one assertion: **denied is the
 * default**, everywhere it is written down.
 *
 * Three copies of that default exist and they must agree - the module, the
 * inline script that has to run before gtag.js, and the banner's own
 * behaviour. They are separate on purpose (the inline one executes as a string
 * in the page and cannot import anything), which is exactly why they need a
 * test rather than care.
 */
test('מדידה מתחילה במצב סירוב, ופרסום כבוי תמיד', () => {
  const mod = readFileSync(join(APP, '../lib/analytics.ts'), 'utf8');
  const loader = readFileSync(join(APP, '../components/Analytics.tsx'), 'utf8');

  for (const [name, src] of [
    ['lib/analytics.ts', mod],
    ['components/Analytics.tsx', loader],
  ] as const) {
    assert.ok(
      /ad_storage:\s*'denied'/.test(src),
      `${name}: ad_storage חייב להיות denied - מדיניות הפרטיות מבטיחה שאין פרסום`,
    );
    assert.ok(/ad_user_data:\s*'denied'/.test(src), `${name}: ad_user_data חייב להיות denied`);
    assert.ok(
      /ad_personalization:\s*'denied'/.test(src),
      `${name}: ad_personalization חייב להיות denied`,
    );
  }

  // The banner may never pre-select "accept".
  assert.ok(
    !/analytics_storage:\s*'granted'/.test(loader),
    'סקריפט הטעינה לא יכול להתחיל במצב granted - ברירת המחדל היא סירוב',
  );

  // The key is written in two places (the module, and the inline script that
  // cannot import it). If they drift, consent is stored under one name and read
  // under another - which silently re-asks everybody, forever.
  const key = /CONSENT_KEY = '([^']+)'/.exec(mod)?.[1];
  assert.ok(key, 'CONSENT_KEY לא נמצא');
  assert.ok(
    loader.includes(key!),
    `סקריפט הטעינה קורא מפתח אחר מזה שהמודול כותב (${key})`,
  );

  assert.ok(/anonymize_ip:\s*true/.test(loader));

  // Without consent the tag still reports, so neither page may say that measuring needs it.
  for (const page of ['privacy', 'cookies'])
    assert.doesNotMatch(src(page), /Google Analytics, ורק אם אישרתם - בלי|המדידה מותנית באישור|בלי שום\s+מזהה|מקוצ/);
});

test('הטענה ״המסך הניהולי לקריאה בלבד״ עדיין נכונה', () => {
  const trips = readFileSync(join(APP, 'api/admin/trips/route.ts'), 'utf8');
  for (const verb of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    assert.ok(
      !new RegExp(`export\\s+(async\\s+)?function\\s+${verb}\\b`).test(trips),
      `נוסף ${verb} ל-/api/admin/trips - מדיניות הפרטיות מצהירה שאין דרך לערוך או למחוק טיול של מישהו אחר`,
    );
  }
});

/**
 * The mailing-list signup is built and deliberately NOT rendered (Netanel,
 * 2026-09-22 - the list is not being run yet). That makes it the most likely
 * thing on the site to be switched back on one day by somebody who was not
 * here for the reasoning, so what has to survive is not the wiring but the
 * compliance the wiring depended on.
 *
 * Three claims about the dormant component, each of which was a real gap in it
 * at some point today.
 */
test('**טופס רשימת התפוצה נשאר תקין גם כשהוא לא מחובר**', () => {
  const form = readFileSync(join(APP, '../components/NewsletterSignup.tsx'), 'utf8');

  assert.ok(
    !/\[למילוי\]/.test(form),
    'הטופס חזר לשאת טקסט ממלא-מקום. הוא נראה כמו תוכן ברגע שהוא מרונדר',
  );
  assert.match(
    form,
    /הסרה בלחיצה אחת|אפשר להסיר/,
    'לפי סעיף 30א ההסכמה ניתנת אחרי שנאמר מה יישלח ושאפשר לסרב - השורה הזאת היא ההסכמה',
  );
  assert.ok(
    !/נרשמתם\.\s*תודה/.test(form),
    'הטופס שולח קישור אישור ואינו רושם אף אחד. הודעת הצלחה שאומרת ״נרשמתם״ היא שקר על מה שקרה',
  );
});

/**
 * The route it posts to must keep refusing when it cannot actually deliver.
 * Confirmed opt-in cannot complete without a mailer, so a missing key is an
 * unavailable feature - not a send that failed and might work on a retry.
 */
test('הרשמה לרשימת תפוצה נדחית בכנות כשאין דואר מוגדר', () => {
  const route = readFileSync(join(APP, 'api/newsletter/route.ts'), 'utf8');
  assert.match(
    route,
    /!mailConfigured\(\)/,
    'בלי הבדיקה הזאת הטופס עונה ״לא הצלחנו לשלוח, נסו שוב״ על מצב שבו ניסיון נוסף לא יצליח לעולם',
  );
});

/**
 * /cookies promises a live list of what is stored on the device. A key added
 * somewhere else and forgotten here makes that promise false without anything
 * failing, which is how the visit dates went missing.
 */
test('every key the site stores on the device is in the list on /cookies', () => {
  const controls = readFileSync(join(APP, '../components/StorageControls.tsx'), 'utf8');
  const listed = [...controls.matchAll(/key: '(tiyul-plus:[^']+)'/g)].map((m) => m[1]);
  /** Has its own buttons on the same page */
  const ELSEWHERE = new Set(['tiyul-plus:analytics-consent']);

  const missing = new Set<string>();
  (function walk(dir: string) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !e.name.endsWith('.test.ts')) {
        const code = readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const m of code.matchAll(/['"`](tiyul-plus:[a-z0-9:-]+)/g)) {
          if (!listed.includes(m[1]) && !ELSEWHERE.has(m[1])) missing.add(m[1]);
        }
        // A key that does not start with our prefix would slip past the check above
        for (const m of code.matchAll(/(?:local|session)Storage\.setItem\(\s*['"`]([^'"`$]+)/g)) {
          assert.ok(m[1].startsWith('tiyul-plus:'), `${p}: ${m[1]} has no tiyul-plus: prefix`);
        }
      }
    }
  })(join(APP, '..'));
  assert.deepEqual([...missing], []);
  assert.match(src('cookies'), /name="תאריכי ביקור"/);
});
