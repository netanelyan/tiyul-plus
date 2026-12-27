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
export function judge(r, want, countryOf, placeOf) {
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
  if (want.kind !== 'answer') check('Short reply', r.text.replace(r.notice, '').length <= 600, `${r.text.length} characters`);
  if (want.kind === 'draft') {
    check('A trip was built', r.trip);
    if (want.cities.length) check('To the place that was named', want.cities.every((c) => slugs.includes(c)), slugs.join(', '));
    if (want.cities.length === 1) check('And nowhere else', slugs.length <= 1, slugs.join(', '));
    if (want.countries) check('Only in the country or region named', slugs.length > 0 && slugs.every((s) => want.countries.includes(countryOf(s))), slugs.join(', '));
    if (want.days) check(`${want.days} days`, r.trip?.days.length === want.days, `${r.trip?.days.length ?? 0} days`);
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
    check('One question with buttons', questions === 1 && r.replies.length >= 2, `${questions} questions, ${r.replies.length} buttons`);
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
  const cases = CASES.filter((c) => (only ? only.includes(c.id) : all || c.stage === 1));
  if (!process.argv.includes('--run')) {
    for (const c of cases) console.log(`${c.id.padEnd(16)} ${c.want.kind.padEnd(10)} ${c.say}${c.then ? `  ->  ${c.then.say}` : ''}`);
    console.log(`\n${cases.length} messages. Nothing was called. Add --run to call the real model${all || only ? '' : ', --all for the full set'}.`);
    return;
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set');
  const maxUsd = Number(arg('--max-usd') ?? (all ? 4 : recheck ? 0.9 : 1.5));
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
    if (host === apiHost && usd + (calls === 0 ? 0.7 : 0.1) > maxUsd) {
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
        headers: { 'x-forwarded-for': `10.9.0.${CASES.findIndex((c) => c.id === id) + 1}` },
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
    report(c.id, c.say, first, judge(first, c.want, (s) => cityOf(s)?.countrySlug, placeOf));
    if (!c.then || !first.trip) continue;
    const next = await say(
      [{ role: 'user', content: c.say }, { role: 'assistant', content: first.text }, { role: 'user', content: c.then.say }],
      first.trip,
      c.id,
    );
    report(`${c.id} (answer)`, `${c.say} -> ${c.then.say}`, next, [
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
