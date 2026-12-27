/**
 * Refresh the National Security Council part of src/data/travelWarnings.json.
 *
 *   node scripts/fetch-travel-warnings.mjs [path to Edge or Chrome]
 *
 * The government table is drawn by a script, so it is read with a headless browser that is
 * already on the computer; nothing is installed. It takes about two and a half minutes
 * and writes the file only when all the rows were read. The Foreign Ministry's notices are free text and are read by
 * a person: go over `foreignMinistry.avoid`, open each url, and correct it by hand first,
 * because this also moves the "checked" date that the site shows.
 *
 * Past 30 days (`MAX_WARNING_AGE_DAYS`) the site stops building trips to places outside the catalog.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILE = new URL('../src/data/travelWarnings.json', import.meta.url);
const PORT = 9337;
const browser = process.argv[2] ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const data = JSON.parse(readFileSync(FILE, 'utf8'));
const child = spawn(
  browser,
  ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'warnings-'))}`, 'about:blank'],
  { stdio: 'ignore' },
);
try {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    await wait(500);
    page = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === 'page')).catch(() => undefined);
  }
  if (!page) throw new Error('the browser did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d.result);
  };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const read = async () => (await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true })).result?.value ?? '';

  const rows = new Map();
  let total = Infinity;
  let updated = '';
  for (let skip = 0; skip < total; skip += 10) {
    await send('Page.navigate', { url: `${data.nsc.url}?skip=${skip}` });
    await wait(6500);
    const text = await read();
    total = Math.min(total, Number(/(\d+)\s*תוצאות/.exec(text)?.[1] ?? Infinity));
    if (total === Infinity) throw new Error(`page ${skip} has no result count`);
    updated ||= /עודכן לאחרונה בתאריך (\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(text)?.slice(1).reverse().map((x) => x.padStart(2, '0')).join('-') ?? '';
    for (const m of text.matchAll(/רמת איום\nרמה ([\d/]+) - [^\n]*\nמדינה\n([^\n]*)\nהמלצה\n([\s\S]*?)\nלפרטים/g)) {
      rows.set(m[2].trim(), { level: m[1].split('/').map(Number), text: m[3].split(/\s+/).join(' ') });
    }
  }
  ws.close();
  if (rows.size < total) throw new Error(`read ${rows.size} of ${total} rows, nothing was written`);

  const codes = new Map(Object.entries(data.nsc.countries).map(([iso, c]) => [c.name, iso]));
  // Parts of a country that have a row of their own; the country's row covers them
  const PARTS = new Set(['מצרים (חצי האי סיני)', "צ'צניה (רוסיה)", 'סומלילנד']);
  const severe = [...rows].filter(([name, r]) => Math.max(...r.level) >= 3 && !PARTS.has(name));
  const unknown = severe.filter(([name]) => !codes.has(name)).map(([name]) => name);
  if (unknown.length > 0) throw new Error(`new on levels 3-4, add each to the file with its ISO code first: ${unknown.join(', ')}`);
  const before = JSON.stringify(data.nsc.countries);
  data.nsc.countries = Object.fromEntries(
    severe.map(([name, r]) => [codes.get(name), { name, ...r }]).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  data.nsc.pageUpdated = updated || data.nsc.pageUpdated;
  data.checked = new Date().toISOString().slice(0, 10);
  writeFileSync(FILE, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`${rows.size} rows, ${severe.length} on levels 3-4, ${before === JSON.stringify(data.nsc.countries) ? 'nothing changed' : 'levels or texts changed, look at the diff'}`);
} finally {
  child.kill();
}
