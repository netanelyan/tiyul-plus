import type { Tab } from './data';
import type { AgentLeadsData, FlagsData, PurchasesOverview, Spend, Stats } from './types';

/** Minutes as the largest whole unit, in Hebrew words */
export function age(minutes: number): string {
  if (minutes < 60) return minutes === 1 ? 'דקה' : `${minutes} דקות`;
  const h = Math.floor(minutes / 60);
  if (h < 48) return h === 1 ? 'שעה' : h === 2 ? 'שעתיים' : `${h} שעות`;
  return `${Math.floor(h / 24)} ימים`;
}

export interface Task {
  key: string;
  tab: Tab;
  title: string;
  why: string;
}

/** What needs a person, most urgent first: money taken with nothing given, then a business waiting for an answer. */
export function tasksOf({
  purchases,
  leads,
  spend,
  flags,
  stats,
}: {
  purchases: PurchasesOverview | null;
  leads: AgentLeadsData | null;
  spend: Spend | null;
  flags: FlagsData | null;
  stats: Stats | null;
}): Task[] {
  const tasks: Task[] = [];
  const oldest = (rows: { ageMinutes: number }[]) => age(Math.max(...rows.map((r) => r.ageMinutes)));

  const ungranted = purchases?.stats.ungranted ?? [];
  if (ungranted.length > 0)
    tasks.push({
      key: 'ungranted',
      tab: 'money',
      title: ungranted.length === 1 ? 'כרטיס טיול שולם והימים לא נוספו' : `${ungranted.length} כרטיסי טיול שולמו והימים לא נוספו`,
      why: `הוותיק מחכה ${oldest(ungranted)}. אפשר להוסיף בלחיצה.`,
    });
  const stuck = purchases?.stats.stuckPending ?? [];
  if (stuck.length > 0)
    tasks.push({
      key: 'stuck',
      tab: 'money',
      title: stuck.length === 1 ? 'תשלום אחד נשאר פתוח' : `${stuck.length} תשלומים נשארו פתוחים`,
      why: `הוותיק כבר ${oldest(stuck)}. כדאי לבדוק ב-PayPal אם הכסף התקבל.`,
    });
  if (leads && leads.open > 0)
    tasks.push({
      key: 'leads',
      tab: 'people',
      title: leads.open === 1 ? 'פנייה אחת מסוכן נסיעות' : `${leads.open} פניות מסוכני נסיעות`,
      why: 'מחכה לתשובה מכם.',
    });
  if (flags?.flags.agent_enabled === false)
    tasks.push({ key: 'off', tab: 'settings', title: 'הסוכן החכם כבוי', why: 'מטיילים מקבלים תשובות בסיסיות בלבד.' });
  if (spend?.budget.stale)
    tasks.push({ key: 'stale', tab: 'money', title: 'אין חיבור למונה ההוצאה', why: 'הסוכן נעול עד שהחיבור יחזור.' });
  else if (spend?.budget.exceeded)
    tasks.push({ key: 'budget', tab: 'settings', title: 'הגענו לתקרת ההוצאה היומית', why: 'הסוכן לא מקבל בקשות חדשות היום.' });
  else if (spend && spend.budget.ratio >= spend.budget.alertAt)
    tasks.push({
      key: 'budget',
      tab: 'settings',
      title: 'מתקרבים לתקרת ההוצאה היומית',
      why: `נוצלו ${Math.round(spend.budget.ratio * 100)}% מהתקרה.`,
    });
  if (stats && stats.today.atCap > 0)
    tasks.push({
      key: 'cap',
      tab: 'money',
      title: stats.today.atCap === 1 ? 'מטייל אחד נחסם היום במכסה' : `${stats.today.atCap} מטיילים נחסמו היום במכסה`,
      why: 'הם רואים הפניה למנוי. אפשר גם להעניק להם ימים.',
    });
  return tasks;
}
