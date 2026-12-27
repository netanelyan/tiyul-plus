import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  conversationStates,
  statesInterests,
  statesPace,
  statesParty,
  statesTripLength,
} from './tripBrief';

test('אורך שנאמר במפורש מזוהה - הצורות שאנשים באמת כותבים', () => {
  const stated = [
    'תבנה לי טיול 5 ימים בוינה',
    'טיול של 8 ימים בברטיסלבה ווינה',
    'ל-10 ימים באיטליה',
    'שלושה ימים בפראג',
    'חמישה לילות ברומא',
    'יומיים בבודפשט',
    'שבועיים ביפן',
    'שבוע באיטליה',
    'סופ"ש בפראג',
    'סוף שבוע בברלין',
    'חודש בתאילנד',
    'a week in Rome',
    '7 days in Vienna',
    'weekend in Berlin',
    'טסים 12-18/8',
    'מ-5 עד 9 באוגוסט',
    '3-10 באוגוסט',
  ];
  for (const s of stated) assert.equal(statesTripLength(s), true, `לא זוהה אורך ב: ${s}`);
});

test('בקשה בלי אורך אינה נחשבת כאורך - זה בדיוק המקרה שהמציא 4 ימים', () => {
  const missing = [
    'תבנה לי טיול לוינה',
    'תכנן לי מסלול באיטליה',
    'אני רוצה לטוס לפראג',
    'מה כדאי לראות בברצלונה?',
    'טיול משפחתי עם ילדים',
    'תבנה לי טיול רומנטי',
  ];
  for (const s of missing) assert.equal(statesTripLength(s), false, `זוהה אורך שלא נאמר ב: ${s}`);
});

test('"בשבוע הבא" הוא מתי, לא כמה - וזו הטעות שהייתה מחזירה את הבאג', () => {
  /*
    A false positive here is worse than a miss: it lets the model build with a
    length nobody stated, which is the whole bug. "Next week" and "this week"
    say WHEN, not HOW LONG.
  */
  for (const s of ['אני חושב על וינה בשבוע הבא', 'השבוע אני פנוי', 'נוסע בשבוע שעבר היינו', 'בחודש הבא']) {
    assert.equal(statesTripLength(s), false, `נספר כאורך למרות שזה תאריך: ${s}`);
  }
});

test('תשובה שהיא רק מספר נחשבת - אחרת שואלים את אותה שאלה פעמיים', () => {
  assert.equal(statesTripLength('5'), true);
  assert.equal(statesTripLength(' 7 '), true);
  assert.equal(statesTripLength('12.'), true);
  // Not a length: a year, a price, an id
  assert.equal(statesTripLength('2026'), false);
  assert.equal(statesTripLength('אולי 5 אנשים'), false);
});

test('רק המטייל קובע - אורך שהסוכן הציע אינו אורך שנאמר', () => {
  /*
    The failure this guards: the model answers "here is a 4-day suggestion",
    and one turn later reads its own sentence back as if the traveller had
    asked for four days. Exactly the shape of the kashrut gate's rule.
  */
  const convo = [
    { role: 'user', content: 'תבנה לי טיול לוינה' },
    { role: 'assistant', content: 'הנה הצעה ל-4 ימים בוינה' },
  ];
  assert.equal(conversationStates(convo, statesTripLength), false);
  assert.equal(
    conversationStates([...convo, { role: 'user', content: '6 ימים' }], statesTripLength),
    true,
  );
});

test('האורך נספר מכל השיחה, לא רק מההודעה האחרונה', () => {
  const convo = [
    { role: 'user', content: 'חשבתי על 6 ימים באיטליה' },
    { role: 'assistant', content: 'רומא היא התחלה טובה' },
    { role: 'user', content: 'יאללה, תבנה' },
  ];
  assert.equal(conversationStates(convo, statesTripLength), true);
});

test('who, pace and interests are read separately', () => {
  for (const t of ['זוג', 'משפחה עם ילדים', 'טיול עם החברים', 'אני נוסע לבד', 'ירח דבש', 'עם אשתי', '4 אנשים', 'טיול בנות']) {
    assert.equal(statesParty(t), true, t);
  }
  for (const t of ['אוהבים היסטוריה ומוזיאונים', 'בעיקר טבע והליכות', 'שופינג וחיי לילה', 'יין ואוכל']) {
    assert.equal(statesInterests(t), true, t);
  }
  for (const t of ['קצב רגוע', 'בלי הרבה הליכה', 'יותר עמוס']) assert.equal(statesPace(t), true, t);
});

test('a short word inside a longer one is not a statement', () => {
  /*
    Every row really matched once. A false match hides an assumption: the draft is
    planned for a couple and nobody tells the traveller.
  */
  for (const t of ['אפשר לבנות לי טיול', 'רוצה לבדוק את רומא', 'אנחנו נוסעים לפראג', 'טיול 6 ימים בוינה']) {
    assert.equal(statesParty(t), false, t);
  }
  for (const t of ['עדיין לא החלטנו', 'טיול עם חברים', 'כמה דברים בפראג', 'טיול 6 ימים בוינה']) {
    assert.equal(statesInterests(t), false, t);
  }
  assert.equal(statesPace('אטלנטה'), false);
});
