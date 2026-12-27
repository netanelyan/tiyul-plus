/**
 * Translating the common GoTrue errors into human Hebrew.
 *
 * The visitor reads these, so they say what to do next and never mention our
 * own configuration. Order matters: GoTrue answers a mistyped code and an
 * expired one with the same text, "Token has expired or is invalid", so that is
 * matched before the plain "expired" rule.
 */
export function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('error sending') || m.includes('smtp'))
    return 'לא הצלחנו לשלוח את המייל. נסו שוב עוד מעט, או המשיכו עם Google';
  // GOTRUE_SMTP_MAX_FREQUENCY: a second code for the same address came too soon
  if (m.includes('for security purposes')) return 'קוד כבר נשלח לפני רגע. חכו דקה ונסו שוב';
  if (m.includes('rate limit') || m.includes('too many')) return 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות';
  if (m.includes('token has expired or is invalid') || (m.includes('invalid') && m.includes('otp')))
    return 'הקוד שגוי או שפג תוקפו. בדקו את המייל האחרון';
  if (m.includes('expired')) return 'הקוד פג תוקף. שלחו קוד חדש';
  if (m.includes('invalid') && m.includes('email')) return 'כתובת המייל לא תקינה';
  return 'משהו השתבש. נסו שוב';
}
