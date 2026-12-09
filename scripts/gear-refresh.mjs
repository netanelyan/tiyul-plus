/**
 * `node scripts/gear-refresh.mjs [--env <file>] [--pick] [--out <file>]` - the
 * travel gear on AliExpress that the trip view and /gear recommend.
 *
 * ## Why it runs on the server and not on Vercel
 *
 * The AliExpress affiliate API needs an app key and secret. They live in the
 * BrickDeal automation's .env on the VPS (one AliExpress account, two tracking
 * ids: BrickDeal's "default" and tiyul+'s "tiyulplus"), and they never go into
 * this repo or Vercel. So the site ships a plain data file,
 * `src/data/gear.json`, and this script rewrites it: run it on the VPS, copy
 * the json back, commit. Prices drift, so run it about once a month; every
 * item carries the date it was checked and the page says it.
 *
 * Without `--pick` it lists candidates for every kind (for choosing the ids in
 * GEAR below). With `--pick` it fetches the chosen ids and writes the json.
 * It never prints a key.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const ENV = arg('--env', '/opt/brickdeal-automation/.env');
const OUT = arg('--out', 'gear.json');
const TRACKING_ID = 'tiyulplus';

const env = Object.fromEntries(
  fs
    .readFileSync(ENV, 'utf8')
    .split('\n')
    .map((l) => /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
);
for (const k of ['ALI_APP_KEY', 'ALI_APP_SECRET']) if (!env[k]) throw new Error(`${k} is not in ${ENV}`);

async function call(method, params) {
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
  });
  const json = await res.json();
  if (json.error_response) throw new Error(`${method}: ${json.error_response.code} ${json.error_response.msg || ''}`);
  return json;
}

const products = (json) => {
  const r = Object.values(json)[0]?.resp_result?.result;
  return r?.products?.product || r?.products?.traffic_product_d_t_o || [];
};

// What we recommend, in the order a trip needs it. `query` finds candidates;
// `ids` are the chosen products (first that still ships to Israel wins).
const GEAR = [
  // Chosen 9 Dec 2026 from the candidates: 97-98% positive, shipping to Israel.
  { kind: 'adapter-G', query: 'UK travel adapter type G EU to UK converter', ids: ['1005006425597525', '1005008830764208'] },
  // The US/Japan (A/B) and Australia (I) searches return chargers, not adapters;
  // one universal adapter covers every socket an Israeli plug does not fit.
  { kind: 'adapter-universal', query: 'universal travel adapter usb c', ids: ['1005008660136838', '1005012521195389'] },
  { kind: 'luggage-scale', query: 'digital luggage scale', ids: ['1005010044045778', '1005010572789333'] },
  { kind: 'power-bank', query: 'power bank 10000mah slim', ids: ['1005010606760672', '1005010775263810'] },
  { kind: 'packing-cubes', query: 'packing cubes travel organizer set', ids: ['1005013266302236', '1005010089213264'] },
  { kind: 'travel-bottles', query: 'silicone travel bottles set', ids: ['1005008830727207', '1005008814996927'] },
];

const common = { app_signature: env.ALI_APP_SIGNATURE || '', tracking_id: TRACKING_ID, target_currency: 'ILS', target_language: 'EN', ship_to_country: 'IL' };

if (!args.includes('--pick')) {
  for (const g of GEAR) {
    const json = await call('aliexpress.affiliate.product.query', { ...common, keywords: g.query, sort: 'LAST_VOLUME_DESC', page_size: '8', page_no: '1' });
    console.log(`\n== ${g.kind} (${g.query})`);
    for (const p of products(json)) {
      console.log([p.product_id, `₪${p.target_sale_price}`, `${p.evaluate_rate}`, `${p.lastest_volume} sold`, `${p.commission_rate}`, String(p.product_title).slice(0, 80)].join(' | '));
    }
  }
} else {
  const out = { checked: new Date().toISOString().slice(0, 10), trackingId: TRACKING_ID, items: [] };
  for (const g of GEAR) {
    if (!g.ids.length) continue;
    const json = await call('aliexpress.affiliate.productdetail.get', { ...common, product_ids: g.ids.join(','), country: 'IL' });
    const found = products(json);
    const p = g.ids.map((id) => found.find((x) => String(x.product_id) === String(id))).find(Boolean);
    if (!p) {
      console.error(`${g.kind}: none of ${g.ids.join(', ')} is available to Israel now`);
      continue;
    }
    const link = await call('aliexpress.affiliate.link.generate', {
      app_signature: common.app_signature,
      tracking_id: TRACKING_ID,
      promotion_link_type: '0',
      source_values: `https://www.aliexpress.com/item/${p.product_id}.html`,
    });
    const promo = Object.values(link)[0]?.resp_result?.result?.promotion_links?.promotion_link?.[0]?.promotion_link;
    out.items.push({
      kind: g.kind,
      productId: String(p.product_id),
      priceIls: Number(p.target_sale_price),
      rating: p.evaluate_rate || null,
      sold: Number(p.lastest_volume) || null,
      image: p.product_main_image_url,
      url: promo || `https://www.aliexpress.com/item/${p.product_id}.html`,
      affiliate: Boolean(promo),
    });
    console.log(`${g.kind}: ${p.product_id} ₪${p.target_sale_price} ${promo ? 'affiliate link' : 'PLAIN LINK (no promotion link came back)'}`);
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(`wrote ${OUT}: ${out.items.length} items`);
}
