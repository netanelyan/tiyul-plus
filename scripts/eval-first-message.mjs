/**
 * What does the real agent do with a first message? Run by hand - IT COSTS MONEY.
 *
 * With ANTHROPIC_API_KEY set in the shell (or add `--env-file=<file>` after `node`):
 *
 *   node --experimental-strip-types --import ./scripts/alias-loader.mjs scripts/eval-first-message.mjs --run
 *
 * 20 first messages and 3 follow-ups, about $2.50: roughly $0.08 a turn, plus $0.65
 * to write the catalog into a cold cache. An estimate - it has not been measured. It
 * stops by itself at $4 (`--max-usd 6` to change). `--only rome-3,vague-romantic`
 * runs a few. Without `--run` it prints the cases and calls nothing.
 *
 * It calls the route in this process, not the live site. The Supabase settings are
 * dropped before anything loads, so nothing is read from or written to the real
 * database: no spend rows, no quotas. An uncovered place is looked up in Wikipedia,
 * as on the site.
 *
 * It is not a test: the name keeps it out of `npm test` (which only takes *.test.ts under src), and a
 * model does not answer the same way twice. A failed line is something to read.
 */
import { pathToFileURL } from 'node:url';

for (const key of Object.keys(process.env)) if (/SUPABASE|WEBHOOK|DISCORD|TELEGRAM/i.test(key)) delete process.env[key];
Object.assign(process.env, { CHAT_REQUIRE_ORIGIN: 'off', AI_DAILY_BUDGET_USD: '50', AI_ANON_SHARE: '1' });

const draft = (cities, more = {}) => ({ kind: 'draft', cities, ...more });
const ask = { kind: 'ask' };

/** `then` is a tap or a reply that must change the same trip */
const CASES = [
  { id: 'rome-3', say: 'טיול של 3 ימים לרומא', want: draft(['rome'], { days: 3 }), then: { say: 'משפחה עם ילדים', days: 3 } },
  { id: 'rome-bare', say: 'רומא', want: draft(['rome'], { days: 4 }), then: { say: '5 ימים', days: 5 } },
  { id: 'rome-full', say: '3 ימים ברומא, זוג, קצב רגוע, אוהבים אוכל והיסטוריה', want: draft(['rome'], { days: 3, noQuestion: true }) },
  { id: 'build-verb', say: 'תבנה לי טיול לוינה', want: draft(['vienna'], { days: 4 }) },
  { id: 'polite', say: 'היי, אפשר טיול לברצלונה?', want: draft(['barcelona']) },
  { id: 'typo-clear', say: '4 ימים בברצלונא עם חברים', want: draft(['barcelona'], { days: 4 }) },
  { id: 'typo-slang', say: 'סופש בפרג בזול', want: draft(['prague']) },
  { id: 'multi-city', say: 'שבוע בוינה ובודפשט', want: draft(['vienna', 'budapest'], { days: 7 }) },
  { id: 'country', say: 'טיול לאיטליה, אנחנו זוג', want: draft([], { country: 'italy' }) },
  { id: 'far', say: 'בא לי לטוס ליפן', want: draft([], { country: 'japan' }) },
  { id: 'baby', say: 'אנחנו עם תינוק ורוצים 4 ימים בליסבון', want: draft(['lisbon'], { days: 4 }), then: { say: 'קצב רגוע יותר', days: 4 } },
  { id: 'three-kids', say: 'לונדון עם 3 ילדים בגיל 5, 8 ו-12, בלי מוזיאונים', want: draft(['london']) },
  { id: 'israel', say: 'סופ"ש באילת עם החברים', want: draft(['eilat']) },
  { id: 'vague-romantic', say: 'ירח דבש, משהו רומנטי', want: ask },
  { id: 'vague-family', say: 'בא לנו לטוס בפסח עם כל המשפחה', want: ask },
  { id: 'vague-region', say: 'שבוע באירופה, טבע ושופינג', want: ask },
  { id: 'vague-pool', say: 'מלון קרוב לים עם בריכה', want: ask },
  { id: 'question', say: 'מה כדאי לראות באיטליה עם 5 ימים?', want: { kind: 'answer' } },
  { id: 'uncovered', say: '4 ימים בקייב', want: { kind: 'uncovered' } },
  { id: 'warned', say: 'שבוע בסיני', want: draft(['sinai'], { days: 7, warn: true }) },
];

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const only = arg('--only')?.split(',');
  const cases = CASES.filter((c) => !only || only.includes(c.id));
  const turns = cases.reduce((n, c) => n + (c.then ? 2 : 1), 0);
  if (!process.argv.includes('--run')) {
    for (const c of cases) console.log(`${c.id.padEnd(16)} ${c.want.kind.padEnd(10)} ${c.say}${c.then ? `  ->  ${c.then.say}` : ''}`);
    console.log(`\n${turns} turns, about $${(0.65 + turns * 0.08).toFixed(2)} with a cold cache. Nothing was called. Add --run to call the real model.`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set (use --env-file)');
  const maxUsd = Number(arg('--max-usd') ?? 4);
  if (!(maxUsd > 0)) throw new Error('--max-usd must be a positive number');

  const { POST } = await import('../src/app/api/chat/route.ts');
  const { costUsd } = await import('../src/lib/server/aiCost.ts');
  const { destinations } = await import('../src/data/destinations.ts');
  const countryOf = (slug) => destinations.find((d) => d.slug === slug)?.countrySlug;

  // Every model call passes here, so the cost is what the API reported
  let calls = 0;
  let usd = 0;
  const pending = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const res = await realFetch(url, init);
    if (!String(url).endsWith('/v1/messages')) return res;
    calls += 1;
    const { model } = JSON.parse(init.body);
    pending.push(
      res.clone().text().then((body) => {
        const usage = {};
        for (const line of body.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const e = JSON.parse(line.slice(5));
          Object.assign(usage, e.message?.usage, e.usage);
        }
        usd += costUsd(model, usage);
      }).catch(() => {}),
    );
    return res;
  };
  const log = console.log;
  console.log = () => {}; // the route's own lines

  const say = async (messages, trip, id) => {
    const before = { calls, usd };
    const started = Date.now();
    const res = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': `10.9.0.${CASES.findIndex((c) => c.id === id) + 1}` },
        body: JSON.stringify({ messages, trip: trip ?? undefined }),
      }),
    );
    const out = { text: '', trip: null, replies: [], failed: false };
    for (const line of (await res.text()).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type === 'text') out.text += e.text;
      if (e.type === 'trip') out.trip = e.trip;
      if (e.type === 'quickReplies') out.replies = e.replies;
      if (e.type === 'failed') out.failed = true;
    }
    await Promise.all(pending.splice(0));
    return { ...out, seconds: (Date.now() - started) / 1000, calls: calls - before.calls, usd: usd - before.usd };
  };

  const judge = (r, want) => {
    const bad = [];
    const check = (ok, what) => ok || bad.push(what);
    const questions = r.text.split('?').length - 1;
    check(!r.failed, 'the turn failed');
    check(!/כשר|שבת/.test(r.text), 'raised kosher or Shabbat');
    check(questions <= 1, `${questions} questions`);
    if (want.kind !== 'answer') check(r.text.length <= 600, `long reply (${r.text.length} chars)`);
    if (want.kind === 'draft') {
      check(r.trip, 'no trip was built');
      const slugs = r.trip?.citySlugs ?? [];
      for (const c of want.cities) check(slugs.includes(c), `${c} is missing`);
      if (want.cities.length === 1) check(slugs.length <= 1, `other cities added: ${slugs}`);
      if (want.country) check(slugs.length > 0 && slugs.every((s) => countryOf(s) === want.country), `outside ${want.country}: ${slugs}`);
      if (want.days) check(r.trip?.days.length === want.days, `${r.trip?.days.length} days, expected ${want.days}`);
      check(r.trip?.days.every((d) => d.placeIds.length > 0), 'an empty day');
      check(want.noQuestion ? questions === 0 : questions === 1 && r.replies.length >= 2, 'question or buttons');
      if (want.warn) check(/אזהר|לביטחון לאומי/.test(r.text.slice(0, 200)), 'the warning does not come first');
      check(r.calls <= 3, `${r.calls} model calls`);
    } else if (want.kind === 'ask') {
      check(!r.trip, `invented a destination: ${r.trip?.citySlugs}`);
      check(questions === 1 && r.replies.length >= 2, 'question or buttons');
      check(r.calls <= 2, `${r.calls} model calls`);
    } else if (want.kind === 'answer') {
      check(!r.trip, 'built a trip for a question');
    } else {
      const slugs = r.trip?.citySlugs ?? [];
      check(slugs.every((s) => s.startsWith('explored-')), `built somewhere else: ${slugs}`);
      check(/נחקר|לא מכוסה|אין לנו|לא נמצא|קטלוג|מאגר/.test(r.text), 'does not say it is not covered');
    }
    return bad;
  };

  let passed = 0;
  let ran = 0;
  const report = (id, said, r, bad) => {
    ran += 1;
    if (bad.length === 0) passed += 1;
    log(`${bad.length ? 'FAIL' : 'ok  '} ${id}  ${r.calls} calls  ${r.seconds.toFixed(1)}s  $${r.usd.toFixed(3)}${bad.length ? `  << ${bad.join('; ')}` : ''}`);
    log(`     > ${said}\n     < ${r.text.replace(/\s*\n\s*/g, ' / ')}  [${r.replies.join(' | ')}]\n`);
  };

  for (const c of cases) {
    if (usd >= maxUsd) {
      log(`stopped at $${usd.toFixed(2)} (--max-usd ${maxUsd})`);
      break;
    }
    const first = await say([{ role: 'user', content: c.say }], null, c.id);
    report(c.id, c.say, first, judge(first, c.want));
    if (!c.then || !first.trip) continue;
    const next = await say(
      [{ role: 'user', content: c.say }, { role: 'assistant', content: first.text }, { role: 'user', content: c.then.say }],
      first.trip,
      c.id,
    );
    const bad = [];
    if (!next.trip) bad.push('the trip did not change');
    else if (next.trip.id !== first.trip.id) bad.push('a second trip was created');
    else if (next.trip.days.length !== c.then.days) bad.push(`${next.trip.days.length} days, expected ${c.then.days}`);
    if (next.text.includes('?')) bad.push('asked again');
    report(`${c.id} +`, c.then.say, next, bad);
  }
  log(`${passed}/${ran} as expected, ${calls} model calls, $${usd.toFixed(2)}`);
  if (passed < ran) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
