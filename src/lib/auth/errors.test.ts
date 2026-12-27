import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { friendlyAuthError } from './errors.ts';

const ROOT = join(import.meta.dirname, '..', '..', '..');

const WRONG_OR_EXPIRED = 'הקוד שגוי או שפג תוקפו. בדקו את המייל האחרון';
const SEND_FAILED = 'לא הצלחנו לשלוח את המייל. נסו שוב עוד מעט, או המשיכו עם Google';
const TOO_MANY = 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות';

// The English side is the text GoTrue v2.197.0 returns, except where marked.
const CASES: [string, string][] = [
  ['For security purposes, you can only request this after 42 seconds.', 'קוד כבר נשלח לפני רגע. חכו דקה ונסו שוב'],
  ['Token has expired or is invalid', WRONG_OR_EXPIRED],
  ['Invalid OTP', WRONG_OR_EXPIRED], // older wording, handled before
  ['Error sending confirmation email', SEND_FAILED],
  ['Error sending magic link email', SEND_FAILED],
  ['SMTP connection refused', SEND_FAILED], // generic
  ['email rate limit exceeded', TOO_MANY],
  ['Too many requests', TOO_MANY], // generic
  ['Email link is invalid or has expired', 'הקוד פג תוקף. שלחו קוד חדש'],
  ['Unable to validate email address: invalid format', 'כתובת המייל לא תקינה'],
  ['Database error finding user', 'משהו השתבש. נסו שוב'],
];

for (const [message, expected] of CASES) {
  test(`שגיאת התחברות: ${message}`, () => {
    assert.equal(friendlyAuthError(message), expected);
  });
}

test('הספירה לאחור במודאל תואמת את מגבלת השליחה של השרת', () => {
  const modal = readFileSync(join(ROOT, 'src/components/LoginModal.tsx'), 'utf8');
  const compose = readFileSync(join(ROOT, 'deploy/db/compose.yml'), 'utf8');
  const client = modal.match(/const RESEND_SECONDS = (\d+);/)?.[1];
  const server = compose.match(/GOTRUE_SMTP_MAX_FREQUENCY: (\d+)s/)?.[1];
  assert.ok(client && server);
  assert.ok(Number(client) >= Number(server), `client ${client}s, server ${server}s`);
});
