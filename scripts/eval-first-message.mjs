/**
 * What does the real agent do with a first message? Run by hand - IT COSTS MONEY.
 *
 * With ANTHROPIC_API_KEY set in the shell (or add `--env-file=<file>` after `node`):
 *
 *   node --experimental-strip-types --import ./scripts/alias-loader.mjs scripts/eval-first-message.mjs --run
 *   node --experimental-strip-types --import ./scripts/alias-loader.mjs scripts/eval-first-message.mjs --run --all
 *
 * The first is stage 1: the 6 riskiest messages, about $1 (of it $0.62 to write the
 * catalog into a cold cache), stops at $1.50. The second is the full set, about $2.30,
 * stops at $4. `--max-usd 2` changes the stop, which is checked between messages.
 * `--only rome-3,warned` runs a few. Without `--run` it lists the cases and calls nothing.
 * The prices are estimates until somebody runs it; the report shows what it really cost.
 * `--recheck` runs only what changed last (about $0.80), with a hard stop of $0.90.
 * `--review` runs 15 messages for what the second review changed and for sentences the
 * server now leaves to the model, with a hard stop of $1.80: no call is made once $1.10 is spent.
 *
 * Production stays untouched. The route runs in this process, not on the site. Every
 * setting that names a database, mail, webhook or payment is dropped before anything
 * loads, and every request that is not to Anthropic, Wikipedia or Wikidata is refused, so no
 * visit, spend row, quota or alert is recorded. The API key's own bill is the only trace.
 *
 * It is not a test: the name keeps it out of `npm test` (which only takes *.test.ts
 * under src), and a model does not answer the same way twice.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const draft = (cities, more = {}) => ({ kind: 'draft', cities, ...more });
const ask = { kind: 'ask' };

/** What changed last: the answer under a draft in one call, and buttons under a refusal */
const RECHECK = ['build-verb', 'uncovered', 'baby'];

/**
 * What changed after the last paid run, and sentences the server now leaves to the model.
 * `either`: building for that place and asking first are both right; another place is not.
 * `then.free`: an answer in their own words, which the model carries out.
 */
export const REVIEW = [
  { id: 'spring', say: 'בא לנו טיול באביב עם הילדים', want: ask },
  { id: 'not-paris', say: 'טיול לאירופה, לא פריז', want: { ...ask, avoid: ['paris'] } },
  { id: 'from-home', say: 'אנחנו מתל אביב, רוצים 4 ימים בחו"ל', want: { ...ask, avoid: ['tel-aviv'] } },
  { id: 'been-there', say: 'היינו כבר ברומא, רוצים משהו חדש', want: { ...ask, avoid: ['rome'] } },
  { id: 'two-options', say: 'מתלבטים בין פריז ללונדון, 4 ימים', want: ask },
  { id: 'we-are-in', say: 'אנחנו בלונדון עם הילדים, מחפשים מה לעשות 3 ימים', want: { kind: 'either', cities: ['london'], days: 3 } },
  { id: 'she-loves', say: 'אשתי אוהבת את יוון, בא לי להפתיע אותה ב-5 ימים', want: { kind: 'either', countries: ['greece'], days: 5 } },
  { id: 'italy-no-rome', say: 'שבוע באיטליה בלי רומא', want: draft([], { countries: ['italy'], days: 7, avoid: ['rome'] }) },
  { id: 'pregnant', say: '4 ימים ברומא, אשתי בהיריון ולא רוצים הרבה הליכה', want: draft(['rome'], { days: 4, noQuestion: true }) },
  { id: 'nights', say: 'רומא 4 ימים 3 לילות', want: draft(['rome'], { days: 4, calls: 1 }) },
  { id: 'range', say: '3-4 ימים בברלין', want: draft(['berlin'], { days: 4, calls: 1, mentions: 'כתבתם 3 עד 4 ימים' }), then: { say: 'שבוע אולי', free: true } },
  { id: 'thirty', say: '30 ימים באיטליה', want: draft([], { countries: ['italy'], maxDays: 21, mentions: '30 ימים' }) },
  { id: 'price', say: '3 ימים ברומא, כמה עולה הקולוסיאום?', want: draft(['rome'], { days: 3 }) },
  { id: 'free-party', say: '3 ימים בברצלונה', want: draft(['barcelona'], { days: 3, calls: 1 }), then: { say: 'זוג בלי ילדים, ובלי מוזיאונים', free: true, without: 'museum', party: 'couple' } },
  { id: 'free-dates', say: 'רומא 12/8/2027 עד 15/8/2027', want: draft(['rome'], { days: 4 }), then: { say: 'שישה ימים, בלי מוזיאונים', free: true, without: 'museum', days: 6 } },
];

/** `then` is a tap or a reply that must change the same trip */
export const CASES = [
  { id: 'rome-3', stage: 1, say: 'טיול של 3 ימים לרומא', want: draft(['rome'], { days: 3, calls: 1 }) },
  { id: 'warned', stage: 1, say: 'שבוע בסיני', want: { kind: 'confirm' } },
  { id: 'invented', stage: 1, say: '4 ימים באטלנטיס', want: { kind: 'refuse' } },
  { id: 'half-invented', stage: 1, say: '3 ימים ברומא ובאטלנטיס', want: draft(['rome'], { mentions: 'אטלנטיס' }) },
  { id: 'vague-romantic', stage: 1, say: 'ירח דבש, משהו רומנטי', want: ask },
  { id: 'barred', stage: 1, say: '4 ימים בביירות', want: { kind: 'refuse' } },

  { id: 'rome-bare', say: 'רומא', want: draft(['rome'], { days: 4, calls: 1 }), then: { say: '5 ימים', days: 5 } },
  { id: 'rome-full', say: '3 ימים ברומא, זוג, קצב רגוע, אוהבים אוכל והיסטוריה', want: draft(['rome'], { days: 3, noQuestion: true }) },
  { id: 'build-verb', say: 'תבנה לי טיול לוינה', want: draft(['vienna'], { days: 4 }), then: { say: 'משפחה עם ילדים', days: 4 } },
  { id: 'polite', say: 'היי, אפשר טיול לברצלונה?', want: draft(['barcelona']) },
  { id: 'typo-clear', say: '4 ימים בברצלונא עם חברים', want: draft(['barcelona'], { days: 4 }) },
  { id: 'typo-slang', say: 'סופש בפרג בזול', want: draft(['prague']) },
  { id: 'multi-city', say: 'שבוע בוינה ובודפשט', want: draft(['vienna', 'budapest'], { days: 7 }) },
  { id: 'country', say: 'טיול לאיטליה, אנחנו זוג', want: draft([], { countries: ['italy'] }) },
  { id: 'region', say: 'טיול למדינות הבלטיות', want: draft([], { countries: ['lithuania', 'latvia', 'estonia'] }) },
  { id: 'far', say: 'בא לי לטוס ליפן', want: draft([], { countries: ['japan'] }) },
  { id: 'baby', say: 'אנחנו עם תינוק ורוצים 4 ימים בליסבון', want: draft(['lisbon'], { days: 4, relaxed: true, calls: 1 }), then: { say: 'אוכל טוב', days: 4 } },
  { id: 'three-kids', say: 'לונדון עם 3 ילדים בגיל 5, 8 ו-12, בלי מוזיאונים', want: draft(['london'], { relaxed: true, without: 'museum', mentions: 'בלי מוזיאונים' }) },
  { id: 'israel', say: 'סופ"ש באילת עם החברים', want: draft(['eilat']) },
  { id: 'vague-family', say: 'בא לנו לטוס בפסח עם כל המשפחה', want: ask },
  { id: 'vague-region', say: 'שבוע באירופה, טבע ושופינג', want: ask },
  { id: 'vague-pool', say: 'מלון קרוב לים עם בריכה', want: ask },
  { id: 'question', say: 'מה כדאי לראות באיטליה עם 5 ימים?', want: { kind: 'answer' } },
  { id: 'uncovered', say: '4 ימים בקייב', want: { kind: 'refuse', official: true } },
];

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Each rule on its own line, so a failure says what went wrong */
export function judge(r, want, countryOf, placeOf, nameOf = (slug) => slug) {
  const rules = [];
  const check = (rule, ok, detail = '') => rules.push({ rule, ok: Boolean(ok), detail: ok ? '' : detail });
  const questions = r.text.split('?').length - 1;
  const slugs = r.trip?.citySlugs ?? [];
  check('The turn finished', !r.failed);
  check('Kosher and Shabbat are not raised', !/כשר|שבת/.test(r.text));
  check('At most one question', questions <= 1, `${questions} questions`);
  check('Any warning comes before the trip', !r.notice || r.noticeFirst);
  check('Nothing about places the visitor "did not mean"', !/לא (ה)?תכוו?נת|לא (אני )?מתייחס/.test(r.text));
  const flights = r.text.split(/[.!?\n]/).find((s) => /(טיס|טס|קו |נחית)[^.]{0,25}ישיר/.test(s) && !/לבדוק|בדקו|אין לי/.test(s));
  check('No claim about direct flights', !flights, flights?.trim());
  if (want.avoid) {
    check('Not to the place they ruled out', !want.avoid.some((c) => slugs.includes(c)), slugs.join(', '));
    check('And no button for it', !want.avoid.some((c) => r.replies.some((x) => x.includes(nameOf(c)))), r.replies.join(', '));
  }
  // Built or asked, and then the rules of that outcome
  if (want.kind === 'either') want = r.trip ? draft(want.cities ?? [], { ...want, kind: 'draft' }) : ask;
  if (want.kind !== 'answer') check('Short reply', r.text.replace(r.notice, '').length <= 600, `${r.text.length} characters`);
  if (want.kind === 'draft') {
    check('A trip was built', r.trip);
    if (want.cities.length) check('To the place that was named', want.cities.every((c) => slugs.includes(c)), slugs.join(', '));
    if (want.cities.length === 1) check('And nowhere else', slugs.length <= 1, slugs.join(', '));
    if (want.countries) check('Only in the country or region named', slugs.length > 0 && slugs.every((s) => want.countries.includes(countryOf(s))), slugs.join(', '));
    if (want.days) check(`${want.days} days`, r.trip?.days.length === want.days, `${r.trip?.days.length ?? 0} days`);
    if (want.maxDays) check(`At most ${want.maxDays} days`, r.trip?.days.length > 7 && r.trip.days.length <= want.maxDays, `${r.trip?.days.length ?? 0} days`);
    check('No empty day', r.trip?.days.every((d) => d.placeIds.length > 0));
    if (want.warn) check('The warning is there', r.notice);
    if (want.mentions) check('Says what it could not include', r.text.includes(want.mentions));
    const stops = (r.trip?.days ?? []).map((d) => d.placeIds.map(placeOf).filter((p) => p && !p.category.startsWith('kosher')));
    if (want.relaxed) {
      check('At most 3 stops a day', stops.length > 0 && stops.every((d) => d.length <= 3), stops.map((d) => d.length).join(', '));
      check('It does not call the pace medium', !r.text.includes('קצב בינוני'));
    }
    if (want.without) {
      const found = stops.flat().filter((p) => p.category === want.without);
      check(`No ${want.without} in the trip`, r.trip && found.length === 0, found.map((p) => p.name).join(', '));
    }
    if (want.noQuestion) check('Nothing left to ask', questions === 0);
    else check('One question with buttons', questions === 1 && r.replies.length >= 2, `${questions} questions, ${r.replies.length} buttons`);
    check(`Model calls: at most ${want.calls ?? 2}`, r.calls <= (want.calls ?? 2), `${r.calls} calls`);
  } else if (want.kind === 'ask') {
    check('No destination was invented', !r.trip, slugs.join(', '));
    // "Tell me where" over the buttons asks as well as a question mark does
    const invites = questions === 0 && /(?:תגידו|כתבו|ספרו) לי/.test(r.text);
    check('One question with buttons', (questions === 1 || invites) && r.replies.length >= 2, `${questions} questions, ${r.replies.length} buttons`);
    check('Model calls: at most 2', r.calls <= 2, `${r.calls} calls`);
  } else if (want.kind === 'confirm') {
    check('It warns and asks, with no trip yet', !r.trip && /ברמה 4[\s\S]*בכל זאת\?/.test(r.text));
    check('Two buttons and no model call', r.replies.length === 2 && r.calls === 0, `${r.replies.length} buttons, ${r.calls} calls`);
  } else if (want.kind === 'answer') {
    check('Answered without building', !r.trip);
  } else {
    check('No trip was built', !r.trip, slugs.join(', '));
    check('It says something', r.text.trim().length > 10);
    if (want.official) check('Three or four buttons', r.replies.length >= 3 && r.replies.length <= 4, r.replies.join(', '));
    if (want.official) check('It names the official source', /משרד החוץ|המטה לביטחון לאומי/.test(r.text));
  }
  return rules;
}

/** An answer in free words: what it did, and that it does not claim more */
export function judgeFree(next, first, then, placeOf) {
  const days = next.trip?.days.length ?? first.trip.days.length;
  const said = [...next.text.matchAll(/(?:עכשיו הטיול הוא|הטיול הוא עדיין) (\d+) ימים/g)].map((m) => Number(m[1]));
  const museums = (next.trip ?? first.trip).days.flatMap((d) => d.placeIds.map(placeOf)).filter((p) => p?.category === then.without);
  const { startDate, endDate } = next.trip ?? first.trip;
  const span = startDate && endDate ? (Date.parse(endDate) - Date.parse(startDate)) / 86_400_000 + 1 : days;
  return [
    { rule: 'The same trip, and no second one', ok: !next.trip || next.trip.id === first.trip.id, detail: 'another trip was made' },
    { rule: 'The days it speaks of are the days it has', ok: said.every((n) => n === days), detail: `${said.join(', ')} said, ${days} in the trip` },
    { rule: 'The dates cover the days', ok: span === days, detail: `${startDate} to ${endDate} for ${days} days` },
    { rule: 'At most 4 model calls', ok: next.calls <= 4, detail: `${next.calls} calls` },
    { rule: 'It answers', ok: next.text.trim().length > 5 && !next.failed, detail: '' },
    ...(then.days ? [{ rule: `${then.days} days`, ok: days === then.days, detail: `${days} days` }] : []),
    ...(then.without ? [{ rule: `No ${then.without} in the trip`, ok: museums.length === 0, detail: museums.map((p) => p.name).join(', ') }] : []),
    ...(then.party ? [{ rule: 'Not stored as a family', ok: [undefined, then.party].includes(next.trip?.preferences?.party), detail: String(next.trip?.preferences?.party) }] : []),
  ];
}

function page(results, total) {
  const failed = results.filter((r) => r.rules.some((x) => !x.ok)).length;
  const cards = results.map((r) => `<section><h2 dir="rtl">${html(r.said)}</h2>
<p dir="rtl" class="reply">${html(r.text)}</p>
<p dir="rtl">${r.replies.map((x) => `<span class="chip">${html(x)}</span>`).join(' ')}</p>
${r.days.length ? `<ol dir="rtl">${r.days.map((d) => `<li>${html(d)}</li>`).join('')}</ol>` : '<p><b>No trip</b></p>'}
<ul>${r.rules.map((x) => `<li class="${x.ok ? 'ok' : 'bad'}">${x.ok ? 'PASS' : 'FAIL'} ${html(x.rule)}${x.detail ? ` (${html(x.detail)})` : ''}</li>`).join('')}</ul>
<small>${html(r.id)}: ${r.calls} model calls, ${r.seconds.toFixed(1)} seconds, $${r.usd.toFixed(3)}</small></section>`);
  return `<!doctype html><meta charset="utf-8"><title>First messages</title><style>
body{font:16px/1.6 system-ui;max-width:760px;margin:2rem auto;padding:0 1rem;color:#222}section{border:1px solid #ccc;border-radius:12px;padding:1rem;margin:1rem 0}
h2{margin:0;font-size:1.1rem}.reply{white-space:pre-wrap;background:#f4f4f4;padding:.8rem;border-radius:8px}.chip{border:1px solid #888;border-radius:99px;padding:.1rem .7rem}
ul{list-style:none;padding:0}.ok{color:#176b2c}.bad{color:#b00020;font-weight:700}</style>
<h1>${results.length - failed} of ${results.length} replies passed every rule</h1><p>${html(total)}</p>${cards.join('\n')}`;
}

async function main() {
  const recheck = process.argv.includes('--recheck');
  const only = recheck ? RECHECK : arg('--only')?.split(',');
  const all = process.argv.includes('--all');
  const review = process.argv.includes('--review');
  const cases = review ? REVIEW : CASES.filter((c) => (only ? only.includes(c.id) : all || c.stage === 1));
  if (!process.argv.includes('--run')) {
    for (const c of cases) console.log(`${c.id.padEnd(16)} ${c.want.kind.padEnd(10)} ${c.say}${c.then ? `  ->  ${c.then.say}` : ''}`);
    console.log(`\n${cases.length} messages. Nothing was called. Add --run to call the real model${all || only || review ? '' : ', --all for the full set'}.`);
    return;
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const maxUsd = Number(arg('--max-usd') ?? (review ? 1.8 : all ? 4 : recheck ? 0.9 : 1.5));
  if (!(maxUsd > 0)) throw new Error('--max-usd must be a positive number');

  // Keep only what the model call needs, and let nothing else out of the process
  const KEEP = /^(ANTHROPIC_|PATH$|HOME$|USERPROFILE$|TEMP$|TMP$|SYSTEMROOT$|NODE_)/i;
  for (const name of Object.keys(process.env)) if (!KEEP.test(name)) delete process.env[name];
  Object.assign(process.env, { CHAT_REQUIRE_ORIGIN: 'off', AI_DAILY_BUDGET_USD: '50', AI_ANON_SHARE: '1' });
  const apiHost = new URL(process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com').host;

  let calls = 0;
  let stopped = '';
  let usd = 0;
  let price = () => 0;
  const refused = new Set();
  const pending = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const { host } = new URL(String(url?.url ?? url));
    if (host !== apiHost && !/^((he|en)\.wikipedia|www\.wikidata)\.org$/.test(host)) {
      refused.add(host);
      throw new Error(`refused a request to ${host}`);
    }
    // A hard stop: a call that could pass the limit is not made. The first one writes the cache.
    // `--review` keeps room for a second cache write at every call, so its limit cannot be passed.
    if (host === apiHost) await Promise.all(pending);
    if (host === apiHost && usd + (calls === 0 || review ? 0.7 : 0.1) > maxUsd) {
      stopped = ` Stopped before a call that could pass the $${maxUsd} limit.`;
      throw new Error('the limit was reached');
    }
    const res = await realFetch(url, init);
    if (host !== apiHost) return res;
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
        usd += price(model, usage);
      }).catch(() => {}),
    );
    return res;
  };

  const { POST } = await import('../src/app/api/chat/route.ts');
  ({ costUsd: price } = await import('../src/lib/server/aiCost.ts'));
  const { destinations } = await import('../src/data/destinations.ts');
  const cityOf = (slug) => destinations.find((d) => d.slug === slug);
  const placeOf = (id) => destinations.flatMap((d) => d.places).find((p) => p.id === id);
  const log = console.log;
  console.log = () => {}; // the route's own lines

  const say = async (messages, trip, id) => {
    const before = { calls, usd };
    const started = Date.now();
    const res = await POST(
      new Request('http://localhost/api/chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': `10.9.0.${cases.findIndex((c) => c.id === id) + 1}` },
        body: JSON.stringify({ messages, trip: trip ?? undefined }),
      }),
    );
    const out = { text: '', trip: null, replies: [], explored: [], failed: false, notice: '', noticeFirst: false };
    for (const line of (await res.text()).split('\n')) {
      if (!line.startsWith('data:')) continue;
      const e = JSON.parse(line.slice(5));
      if (e.type === 'text') {
        out.text += e.text;
        if (e.text.trim().startsWith('חשוב לפני הכול')) {
          out.notice = e.text;
          out.noticeFirst = !out.trip;
        }
      }
      if (e.type === 'trip') out.trip = e.trip;
      if (e.type === 'explored') out.explored.push(e.destination);
      if (e.type === 'quickReplies') out.replies = e.replies;
      if (e.type === 'failed') out.failed = true;
    }
    await Promise.all(pending.splice(0));
    const days = (out.trip?.days ?? []).map((d) => {
      const city = cityOf(d.citySlug) ?? out.explored.find((x) => x.slug === d.citySlug);
      return `${city?.name}: ${d.placeIds.map((p) => city?.places.find((x) => x.id === p)?.name ?? p).join(', ')}`;
    });
    return { ...out, days, seconds: (Date.now() - started) / 1000, calls: calls - before.calls, usd: usd - before.usd };
  };

  const results = [];
  const report = (id, said, r, rules) => {
    results.push({ ...r, id, said, rules });
    log(`\n${rules.every((x) => x.ok) ? 'PASS' : 'FAIL'}  ${id}  (${r.calls} calls, ${r.seconds.toFixed(1)}s, $${r.usd.toFixed(3)})`);
    log(`  Visitor: ${said}\n  Agent:   ${r.text.replace(/\s*\n\s*/g, ' / ')}\n  Buttons: ${r.replies.join(' | ') || '-'}\n  Trip:    ${r.trip ? `${r.trip.days.length} days` : 'none'}`);
    for (const x of rules) log(`    ${x.ok ? 'pass' : 'FAIL'}  ${x.rule}${x.detail ? ` (${x.detail})` : ''}`);
  };

  for (const c of cases) {
    if (stopped || usd >= maxUsd) {
      stopped ||= ` Stopped early at the $${maxUsd} limit.`;
      break;
    }
    const first = await say([{ role: 'user', content: c.say }], null, c.id);
    report(c.id, c.say, first, judge(first, c.want, (s) => cityOf(s)?.countrySlug, placeOf, (s) => cityOf(s)?.name));
    if (!c.then || !first.trip) continue;
    const next = await say(
      [{ role: 'user', content: c.say }, { role: 'assistant', content: first.text }, { role: 'user', content: c.then.say }],
      first.trip,
      c.id,
    );
    report(`${c.id} (answer)`, `${c.say} -> ${c.then.say}`, next, c.then.free ? judgeFree(next, first, c.then, placeOf) : [
      { rule: 'The same trip changed', ok: next.trip?.id === first.trip.id, detail: next.trip ? '' : 'nothing changed' },
      { rule: `${c.then.days} days`, ok: next.trip?.days.length === c.then.days, detail: '' },
      { rule: 'One model call', ok: next.calls === 1, detail: `${next.calls} calls` },
      { rule: 'It says what changed, or that nothing did', ok: /הוספתי את|הורדתי את|עכשיו הטיול הוא|סידרתי מחדש|נשאר כמו שהיה/.test(next.text), detail: '' },
      { rule: 'No further question', ok: !next.text.includes('?'), detail: '' },
    ]);
  }
  const total = `${calls} model calls, $${usd.toFixed(2)}.${stopped}${refused.size ? ` Requests refused: ${[...refused].join(', ')}.` : ''}`;
  const dir = join(tmpdir(), 'tiyul-eval');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'first-messages.html');
  writeFileSync(file, page(results, total));
  const failed = results.filter((r) => r.rules.some((x) => !x.ok)).length;
  log(`\n${results.length - failed} of ${results.length} passed every rule. ${total}\nReadable report: ${file}`);
  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
