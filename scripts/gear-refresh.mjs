/**
 * The travel gear on AliExpress that the trip view, the country pages and /gear
 * recommend: `node scripts/gear-refresh.mjs [--env <file>] [--pick] [--out <file>]`
 *
 * ## Where it runs
 *
 * The AliExpress affiliate API needs an app key and secret. They live in the
 * BrickDeal automation's .env on the VPS (one AliExpress account, two tracking
 * ids: BrickDeal's "default" and tiyul+'s "tiyulplus"), and they never go into
 * this repo. So `tiyulplus-gear.timer` runs this there once a day and writes
 * /opt/tiyulplus-web/shared/gear/gear.json, which the site reads while it runs
 * (src/lib/server/gearCatalog.ts). `src/data/gear.json` is the same file as it
 * was at some release: what the site shows if the live one is missing or broken.
 *
 * ## What it may change by itself
 *
 * Prices, ratings and photos, and which of a kind's `ids` is shown: the first
 * one that ships to Israel, still pays, and still has good ratings. Every id was
 * looked at by a person first. It never searches for a new product, and nothing
 * about commission is written to the file, so nothing on the site can rank by it.
 *
 * Without `--pick` it lists candidates for every kind, for choosing ids.
 * It never prints a key.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const TRACKING_ID = 'tiyulplus';
/** Below this share of positive reviews a product is replaced by its backup */
const MIN_RATING = 95;
/** The only photo host the site's content policy lets through (next.config.ts) */
const IMAGE_HOST = 'https://ae-pic-a1.aliexpress-media.com/';

function readKeys(file) {
  const env = Object.fromEntries(
    fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .map((l) => /^(ALI_[A-Z0-9_]*)=(.*)$/.exec(l.trim()))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
  for (const k of ['ALI_APP_KEY', 'ALI_APP_SECRET']) if (!env[k]) throw new Error(`${k} is not in ${file}`);
  return env;
}

async function callOnce(env, method, params) {
  const all = {
    app_key: env.ALI_APP_KEY,
    method,
    sign_method: 'sha256',
    timestamp: String(Date.now()),
    v: '2.0',
    format: 'json',
    ...params,
  };
  const base = Object.keys(all)
    .sort()
    .map((k) => `${k}${all[k]}`)
    .join('');
  all.sign = crypto.createHmac('sha256', env.ALI_APP_SECRET).update(base).digest('hex').toUpperCase();
  const res = await fetch('https://api-sg.aliexpress.com/sync', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: new URLSearchParams(all),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json();
  if (json.error_response) throw new Error(`${method}: ${json.error_response.code} ${json.error_response.msg || ''}`);
  return json;
}

/** Three tries: one dropped connection should not cost a day. */
async function call(env, method, params) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await callOnce(env, method, params);
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, attempt * 3000));
    }
  }
}

const products = (json) => {
  const r = Object.values(json)[0]?.resp_result?.result;
  return r?.products?.product || r?.products?.traffic_product_d_t_o || [];
};

// What we recommend. `query` finds candidates; `ids` are the chosen products,
// best first. Photos, ratings (95%+) and shipping to Israel were checked by eye
// for each id on 9 and 29 Dec 2026. A backup has to fit the same Hebrew text in
// src/data/gear.ts; where nothing did, there is none and the kind disappears.
export const GEAR = [
  { kind: 'adapter-G', query: 'UK travel adapter type G EU to UK converter', ids: ['1005006425597525', '1005008830764208'] },
  // The US/Japan (A/B) and Australia (I) searches return chargers, not adapters;
  // one universal adapter covers every socket an Israeli plug does not fit.
  { kind: 'adapter-universal', query: 'universal travel adapter usb c', ids: ['1005008660136838', '1005012521195389'] },
  { kind: 'power-bank', query: 'power bank 10000mah slim', ids: ['1005010606760672', '1005010775263810'] },
  // Several ports and a European plug in the listing's own photos.
  { kind: 'charger', query: 'gan charger 65w eu plug usb c multi port', ids: ['1005011999799292', '1005006579895295'] },
  { kind: 'packing-cubes', query: 'packing cubes travel organizer set', ids: ['1005010089213264', '1005013266302236'] },
  { kind: 'luggage-scale', query: 'digital luggage scale', ids: ['1005010044045778', '1005010572789333'] },
  { kind: 'travel-bottles', query: 'silicone travel bottles set', ids: ['1005008830727207', '1005008814996927'] },
  // Sold as 40x30x20 cm, and the text says that size.
  { kind: 'backpack', query: 'cabin backpack 40x30x20', ids: ['1005007557251436'] },
  { kind: 'sling-bag', query: 'anti theft sling bag', ids: ['1005008884181384', '1005013266286234'] },
  { kind: 'neck-pillow', query: 'memory foam neck pillow travel', ids: ['1005010759390915', '1005006994948963'] },
  // One magnetic tripod from two shops, the maker's own first.
  { kind: 'tripod', query: 'ulanzi magsafe phone tripod', ids: ['1005010157874815', '1005010427029525'] },
  { kind: 'phone-pouch', query: 'waterproof phone pouch', ids: ['1005010706852363'] },
  { kind: 'thermal', query: 'thermal underwear set ski', ids: ['1005007137634101', '1005004878034818'] },
  { kind: 'gloves', query: 'waterproof ski gloves', ids: ['1005013233266182'] },
];

/** The chosen ids that can be shown today, best first. */
export function usable(ids, found) {
  return ids
    .map((id) => found.find((p) => String(p.product_id) === id))
    .filter(
      (p) =>
        p &&
        Number(p.target_sale_price) > 0 &&
        // No rating at all is a new listing, not one people came to trust
        parseFloat(p.evaluate_rate) >= MIN_RATING &&
        String(p.product_main_image_url).startsWith(IMAGE_HOST),
    );
}

function readPrevious(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).items ?? [];
  } catch {
    return [];
  }
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const env = readKeys(arg('--env', '/opt/brickdeal-automation/.env'));
  const outFile = arg('--out', 'gear.json');
  const common = { app_signature: env.ALI_APP_SIGNATURE || '', tracking_id: TRACKING_ID, target_currency: 'ILS', target_language: 'EN', ship_to_country: 'IL' };

  if (!args.includes('--pick')) {
    for (const g of GEAR) {
      const json = await call(env, 'aliexpress.affiliate.product.query', { ...common, keywords: g.query, sort: 'LAST_VOLUME_DESC', page_size: '8', page_no: '1' });
      console.log(`\n== ${g.kind} (${g.query})`);
      for (const p of products(json)) {
        console.log([p.product_id, `₪${p.target_sale_price}`, `${p.evaluate_rate}`, `${p.lastest_volume} sold`, String(p.product_title).slice(0, 80)].join(' | '));
      }
    }
    return;
  }

  const allIds = GEAR.flatMap((g) => g.ids);
  const found = products(await call(env, 'aliexpress.affiliate.productdetail.get', { ...common, product_ids: allIds.join(','), country: 'IL' }));
  const previous = readPrevious(outFile);

  /** The link that pays tiyul+. When the call fails, yesterday's for the same product. */
  const linkFor = async (id) => {
    try {
      const json = await call(env, 'aliexpress.affiliate.link.generate', {
        app_signature: common.app_signature,
        tracking_id: TRACKING_ID,
        promotion_link_type: '0',
        source_values: `https://www.aliexpress.com/item/${id}.html`,
      });
      const url = Object.values(json)[0]?.resp_result?.result?.promotion_links?.promotion_link?.[0]?.promotion_link;
      if (url) return url;
    } catch (e) {
      console.error(`link for ${id}: ${e.message}`);
    }
    return previous.find((p) => p.productId === id && p.affiliate)?.url ?? null;
  };

  const items = [];
  for (const g of GEAR) {
    let item = null;
    for (const p of usable(g.ids, found)) {
      const id = String(p.product_id);
      const url = await linkFor(id);
      if (!url) continue;
      item = {
        kind: g.kind,
        productId: id,
        priceIls: Number(p.target_sale_price),
        rating: p.evaluate_rate,
        sold: Number(p.lastest_volume) || null,
        image: p.product_main_image_url,
        url,
        affiliate: true,
      };
      break;
    }
    if (!item) {
      console.error(`${g.kind}: nothing to show today (${g.ids.join(', ')})`);
      continue;
    }
    if (item.productId !== g.ids[0]) console.error(`${g.kind}: showing the backup ${item.productId}`);
    items.push(item);
    console.log(`${g.kind}: ${item.productId} ₪${item.priceIls} ${item.rating}`);
  }

  // Half the list gone in one day is a broken answer, not fourteen dead products
  if (items.length < GEAR.length / 2) throw new Error(`only ${items.length} of ${GEAR.length} kinds came back, ${outFile} was not touched`);

  const out = { checked: new Date().toISOString().slice(0, 10), trackingId: TRACKING_ID, items };
  const tmp = `${outFile}.new`;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n', { mode: 0o644 });
  fs.renameSync(tmp, outFile);
  console.log(`wrote ${outFile}: ${items.length} of ${GEAR.length} kinds`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
