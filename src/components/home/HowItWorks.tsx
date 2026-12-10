import SectionHead from "@/components/home/SectionHead";

/**
 * Section 9 - how it works, in four steps.
 *
 * Each step describes something the product actually does today, in the order
 * a first visitor meets it. Nothing here is aspirational: "only verified
 * places" is hard rule 2, the map is the trip screen, the share link is
 * `/t/<code>`, and the print export is the trip book. If a step ever stops
 * being true, remove it rather than soften it.
 */
const STEPS: { title: string; body: string }[] = [
  {
    title: "מספרים לסוכן",
    body: "לאן נוסעים, מתי, עם מי ומה חשוב לכם. בעברית רגילה. מה שלא ברור לו הוא פשוט שואל.",
  },
  {
    title: "מקבלים טיול על מפה",
    body: "מסלול יום-אחרי-יום עם עצירות, זמני נסיעה בין ערים ומידע מעשי לישראלים. כל עצירה מגיעה מהקטלוג שלנו, לא מהדמיון של המודל.",
  },
  {
    title: "משנים בשיחה",
    body: '"תעביר את השוק ליום שלישי". "תוסיף משהו כשר ליד המלון". המסלול מתעדכן מול העיניים.',
  },
  {
    title: "משתפים ויוצאים",
    body: "שולחים קישור לחברים, פותחים ניווט בגוגל מפות לכל יום, ומדפיסים את ספר הטיול. חשבון? רק אם בא לכם.",
  },
];

export default function HowItWorks() {
  return (
    <section className="py-10">
      {/* On a light panel since 2026-12-09: on the bare page the hairline steps read as plain. */}
      <div className="rounded-2xl bg-shell px-5 py-7 ring-1 ring-night/10 sm:px-8 sm:py-9">
        <SectionHead title="איך זה עובד" subtitle="ארבעה צעדים, וזהו." />

        {/* Numbered steps between hairlines since 2026-12-09, in place of four
          cards with an emoji each: the owner asked for a classier, less
          template-like page. */}
        <ol className="mt-6 grid gap-x-10 gap-y-6 border-t border-night/15 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              {/* A watermark, not information: the <ol> already carries the number. */}
              <span
                aria-hidden="true"
                className="display block text-4xl text-sunset"
              >
                {i + 1}
              </span>
              <h3 className="mt-2 text-base font-extrabold text-night">
                {s.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-night/70">
                {s.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
