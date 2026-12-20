// Facility: ONE connected world instead of separate "chapters".
//
// The facility is a chain of areas reached in story order (the freight lift links each area to the next);
// the street chase and the entry film happen once, at the first area. Each area is built from one content
// set of chapters.js (its rooms, creature, signage) - the content id stays internal, the player only sees
// facility places. The science of the book is spread through these places (docs/CURRICULUM_MAPPING.md);
// a book chapter is never presented as a level.
//
// Unlock rules: the first area is always open; a main area opens when the previous main area is complete;
// a secret area opens when its `after` area is complete and is never required to finish the game.

export const AREAS = [
  { id: 'museum', ch: 1, name: 'متحف التاريخ الطبيعي', place: 'قاعة الملاحظة',
    arrive: 'المتحف واجهة فقط. خلف قاعة الملاحظة تبدأ المنشأة الحقيقية.' },
  { id: 'reception', ch: 2, name: 'مركز الاستقبال', place: 'أرشيف العينات',
    arrive: 'مركز الاستقبال. كل من دخل المنشأة سُجّل هنا… ابحث عن اسمك إن شئت، لن تجده.' },
  { id: 'containment', ch: 3, name: 'غرف الاحتواء', place: 'غرفة العزل',
    arrive: 'غرف الاحتواء. هنا أُغلقت الأبواب يوم الكارثة، ومن بقي في الداخل بقي.' },
  { id: 'biolab', ch: 4, name: 'مختبر الأحياء', place: 'أحواض المستنقع',
    arrive: 'مختبر الأحياء. الأحواض ما زالت دافئة، وهذا ما يقلقني.' },
  { id: 'storage', ch: 5, name: 'المستودعات الصناعية', place: 'الدفيئة المتعفنة',
    arrive: 'المستودعات. التهوية معطلة منذ أسابيع، فلا تتنفس بعمق قرب الجدران.' },
  { id: 'genetics', ch: 6, name: 'مختبر التجارب الوراثية', place: 'أحواض المحيط',
    arrive: 'مختبر التجارب الوراثية. لم يكن مسموحاً لي بدخوله. الآن أنت أول من يراه من خارج المشروع.' },
  { id: 'power', ch: 7, name: 'منطقة الطاقة', place: 'أنفاق الصيانة',
    arrive: 'منطقة الطاقة وأنفاق الصيانة. كل كابل هنا يقود إلى الجناح المحظور.' },
  { id: 'research', ch: 8, name: 'جناح الأبحاث', place: 'المختبر السري الرئيسي', final: true,
    arrive: 'جناح الأبحاث. من هنا خرج كل شيء. وهنا ينتهي، بطريقة أو بأخرى.' },
  { id: 'observatory', ch: 9, name: 'المرصد البحري', place: 'منطقة سرية', secret: true, after: 'genetics',
    arrive: 'لم أخبرك بهذا المكان. المرصد البحري لم يُذكر في أي سجل رسمي.' },
];

export const AREA_BY_ID = Object.fromEntries(AREAS.map((a) => [a.id, a]));
export const MAIN = AREAS.filter((a) => !a.secret);
export const areaOfChapter = (ch) => AREAS.find((a) => a.ch === ch) || null;
export const isFirstArea = (a) => a === MAIN[0];

// done: Set (or array) of the content ids (chapter numbers) whose area is complete.
const asSet = (done) => (done instanceof Set ? done : new Set(done || []));

export function isUnlocked(area, done) {
  const D = asSet(done);
  if (!area) return false;
  if (area.secret) return D.has(AREA_BY_ID[area.after]?.ch);
  const i = MAIN.indexOf(area);
  return i <= 0 || D.has(MAIN[i - 1].ch);
}

// The area the story is at: the first incomplete main area (the final one once all are done).
export function currentArea(done) {
  const D = asSet(done);
  return MAIN.find((a) => !D.has(a.ch)) || MAIN[MAIN.length - 1];
}

// Where the lift goes after `fromCh` is completed: the next incomplete main area after it, else any
// incomplete main area, else null (main path complete). Secret areas are reached from the facility map.
export function nextArea(done, fromCh) {
  const D = asSet(done);
  const i = MAIN.findIndex((a) => a.ch === fromCh);
  return MAIN.slice(i + 1).find((a) => !D.has(a.ch)) || MAIN.find((a) => !D.has(a.ch) && a.ch !== fromCh) || null;
}

export function mainProgress(done) {
  const D = asSet(done);
  return MAIN.filter((a) => D.has(a.ch)).length / MAIN.length;
}
