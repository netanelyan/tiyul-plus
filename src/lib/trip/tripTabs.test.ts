import { test } from 'node:test';
import assert from 'node:assert/strict';
import { returnsFromPayment } from './tripTabs';

test('a return from PayPal is recognised, an ordinary trip link is not', () => {
  assert.equal(returnsFromPayment('?trip=a&checkReturn=1&purchaseId=x'), true);
  assert.equal(returnsFromPayment('?trip=a&passReturn=1&purchaseId=x'), true);
  assert.equal(returnsFromPayment('?trip=a&checkCancel=1'), true);
  assert.equal(returnsFromPayment('?trip=a'), false);
  assert.equal(returnsFromPayment(''), false);
});
