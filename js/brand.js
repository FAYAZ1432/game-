// Game identity: the ONE place to rename the game. Everything visible (page title, meta description,
// title screen, facility sign, captions, README badge) reads from here.
// WORKING TITLE ONLY: the final name has not been chosen yet. Change the strings below to rename.
export const BRAND = {
  working: true,                         // shows a small "اسم مؤقت" tag on the title screen
  title: 'المنشأة الحيوية',              // main title
  subtitle: 'الأجنحة المحظورة',          // red subtitle under the title
  kicker: 'أحياء ١ · رعب تعليمي ثلاثي الأبعاد',
  sign: 'المنشأة الحيوية',               // big sign over the front gate (3D text)
  signSub: 'مركز أبحاث الحياة',
  lead: 'تهرب من مطاردة في الشارع إلى متحفٍ للتاريخ الطبيعي، فتكتشف أنه واجهة لمنشأة أبحاث سرية ما زالت أنظمتها تعمل. يرشدك الأستاذ يوسف عبر الكاميرات… لكنه لا يقول كل شيء، وبعض الأبواب لا تُفتح إلا بالفهم.',
  description: 'لعبة رعب تعليمية ثلاثية الأبعاد في منشأة أبحاث واحدة مترابطة، مبنية على كتاب الأحياء ١ للصف الأول الثانوي',
};

export const fullTitle = () => `${BRAND.title}: ${BRAND.subtitle}`;

// Applies the identity to the static page (title, meta, title screen). Safe to call before the game loads.
export function applyBrand(doc = document) {
  doc.title = fullTitle();
  doc.querySelector('meta[name="description"]')?.setAttribute('content', BRAND.description);
  const h1 = doc.getElementById('brand-title');
  if (h1) h1.innerHTML = `${BRAND.title}<span>${BRAND.subtitle}</span>`;
  const k = doc.getElementById('brand-kicker');
  if (k) k.textContent = BRAND.kicker;
  const l = doc.getElementById('brand-lead');
  if (l) l.textContent = BRAND.lead;
  const w = doc.getElementById('brand-working');
  if (w) w.classList.toggle('hidden', !BRAND.working);
}
