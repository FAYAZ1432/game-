// Biology 1 (first secondary, Saudi curriculum): the map from the textbook to the museum.
//
// SOURCE RULE: nothing here may be invented. Chapter and lesson titles below were taken from a public table
// of contents of the textbook (see SOURCE); lesson titles for chapters 6-8 were not listed there and are
// left empty. Concepts, definitions, page numbers and quiz questions for chapters 1-7 are added ONLY from
// the official textbook PDF (منصة عين). Until then those wings stay sealed in the game. Chapter 8 (the
// arthropods) is the playable content of the corridors (content.js ROOMS).
export const SOURCE = {
  toc: 'https://mhtwyat.com/?p=526884',          // public table of contents (checked 2026-12-20)
  official: 'https://ien.edu.sa',                // official textbook (login required); not yet provided
  verified: false,                               // true once checked page by page against the official PDF
};

// chapter -> lessons -> the museum place. wing: index of the atrium wing door (0..5), or 'corridors'.
export const CURRICULUM = [
  { ch: 1, title: 'دراسة الحياة', lessons: [{ n: '1-1', title: 'مدخل إلى علم الأحياء' }, { n: '2-1', title: 'طبيعة العلم وطرائقه' }], wing: 0, status: 'sealed' },
  { ch: 2, title: 'تنظيم تنوع الحياة', lessons: [{ n: '1-2', title: 'تاريخ التصنيف' }, { n: '2-2', title: 'التصنيف الحديث' }], wing: 1, status: 'sealed' },
  { ch: 3, title: 'البكتيريا والفيروسات', lessons: [{ n: '1-3', title: 'البكتيريا' }, { n: '2-3', title: 'الفيروسات والبريونات' }], wing: 2, status: 'sealed' },
  { ch: 4, title: 'الطلائعيات', lessons: [{ n: '1-4', title: 'مدخل إلى الطلائعيات' }, { n: '2-4', title: 'تنوع الطلائعيات' }], wing: 3, status: 'sealed' },
  { ch: 5, title: 'الفطريات', lessons: [{ n: '1-5', title: 'مدخل إلى الفطريات' }, { n: '2-5', title: 'تنوع الفطريات وبيئتها' }], wing: 4, status: 'sealed' },
  { ch: 6, title: 'مدخل إلى الحيوانات', lessons: [], wing: 5, status: 'sealed' },
  { ch: 7, title: 'الديدان والرخويات', lessons: [], wing: 5, status: 'sealed' },
  { ch: 8, title: 'المفصليات', lessons: [], wing: 'corridors', status: 'playable' },
];

// Wing names for the six sealed doors of the atrium (plaques), in door order.
export const WING_NAMES = [0, 1, 2, 3, 4, 5].map((w) => CURRICULUM.filter((c) => c.wing === w).map((c) => c.title).join(' · '));
