import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVideoFeed, placeHref } from './videoFeed';

test('a place in a video opens its own page: a city first, then a country', () => {
  assert.equal(placeHref('מיורקה'), '/destinations/mallorca');
  assert.equal(placeHref('דולומיטים'), '/destinations/dolomites');
  assert.equal(placeHref('תאילנד'), '/countries/thailand');
  assert.equal(placeHref('ניו יורק'), '/destinations/new-york');
});

test('a video with no place, or a place we do not have, opens the trip form', () => {
  assert.equal(placeHref(null), '/planner');
  assert.equal(placeHref('אטלנטיס'), '/planner');
});

test('every place the videos have named so far has a page', () => {
  const named = 'פריז,רומא,לונדון,איטליה,תאילנד,שוויץ,פרו,פראג,פורטוגל,פוקט,נפאל,ניו יורק,מיורקה,טוקיו,ונציה,דולומיטים,דובאי,ברצלונה,בנגקוק,בודפשט,ארצות הברית,איסלנד';
  assert.deepEqual(named.split(',').filter((p) => placeHref(p) === '/planner'), []);
});

test('the list keeps only rows of the right shape', () => {
  const good = { id: 'thailand-vape', title: 'x', place: 'תאילנד', poster: 'video-thailand-vape.jpg' };
  const list = parseVideoFeed({
    videos: [good, { ...good, id: '../x' }, { ...good, title: '' }, null, { ...good, poster: 'https://evil/x.jpg', place: 5 }],
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].poster, 'https://cards.tiyulplus.com/cards/video-thailand-vape.jpg');
  assert.equal(list[1].poster, null);
  assert.equal(list[1].href, '/planner');
  assert.deepEqual(parseVideoFeed('x'), []);
});
