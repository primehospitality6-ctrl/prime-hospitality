/**
 * Unit names in Arabic, built from one fixed word list instead of a translation engine, so every
 * unit reads the same way ("Standard" is always قياسية, "Twin Beds" always سريران منفصلان …).
 *
 * Unit names follow one pattern: [grade] [N Bedroom] type [with feature (and feature)], [extra], …
 *   "Deluxe Two Bedroom Apartment with Balcony, Nile View" → "شقة ديلوكس بغرفتي نوم مع شرفة، إطلالة على النيل"
 * A name with any word outside the list returns null and is translated the usual way.
 */

// type → [Arabic, feminine?]
const TYPES = {
  apartment: ['شقة', true],
  studio: ['استوديو', false],
  chalet: ['شاليه', false],
  villa: ['فيلا', true],
  room: ['غرفة', true],
  suite: ['جناح', false],
  penthouse: ['بنتهاوس', false],
};

// grade → [masculine, feminine]
const GRADES = {
  standard: ['قياسي', 'قياسية'],
  superior: ['سوبيريور', 'سوبيريور'],
  deluxe: ['ديلوكس', 'ديلوكس'],
  junior: ['جونيور', 'جونيور'],
  duplex: ['دوبلكس', 'دوبلكس'],
  triple: ['ثلاثي', 'ثلاثية'],
  hotel: ['فندقي', 'فندقية'],
};

// Said after the type and bedrooms ("Beachfront Villa" → "فيلا … على البحر", "Rooftop Studio" → "استوديو على السطح")
const PLACE_GRADES = {
  beachfront: 'على البحر',
  rooftop: 'على السطح',
};

const BEDROOMS = {
  one: 'بغرفة نوم واحدة',
  two: 'بغرفتي نوم',
  three: 'بثلاث غرف نوم',
  four: 'بأربع غرف نوم',
  five: 'بخمس غرف نوم',
  six: 'بست غرف نوم',
};

const FEATURES = {
  balcony: 'شرفة',
  'two balconies': 'شرفتين',
  'pool-view balcony': 'شرفة مطلة على المسبح',
  garden: 'حديقة',
  'garden terrace': 'تراس بحديقة',
  terrace: 'تراس',
  'rooftop terrace': 'تراس على السطح',
  rooftop: 'روف',
  roof: 'روف',
  'nanny room': 'غرفة مربية',
  'living room': 'غرفة معيشة',
};

const VIEWS = {
  nile: 'النيل',
  city: 'المدينة',
  pool: 'المسبح',
  garden: 'الحديقة',
  sea: 'البحر',
  pyramids: 'الأهرامات',
  lake: 'البحيرة',
  golf: 'ملعب الجولف',
};

const BEDS = {
  'king bed': 'سرير كينج',
  'queen bed': 'سرير كوين',
  'twin beds': 'سريران منفصلان',
  'single bed': 'سرير فردي',
  'double bed': 'سرير مزدوج',
};

const COLORS = { blue: 'الأزرق', grey: 'الرمادي', gray: 'الرمادي', white: 'الأبيض', green: 'الأخضر' };

/** One ", …" part after the main name. */
function extra(part) {
  const p = part.trim().toLowerCase();
  if (BEDS[p]) return BEDS[p];
  let m = /^(\w+) view$/.exec(p);
  if (m && VIEWS[m[1]]) return `إطلالة على ${VIEWS[m[1]]}`;
  if (p === 'high floor') return 'طابق مرتفع';
  m = /^(\w+) design$/.exec(p);
  if (m && COLORS[m[1]]) return `التصميم ${COLORS[m[1]]}`;
  m = /^building ([a-z]?\d+[a-z]?)$/i.exec(part.trim());
  if (m) return `مبنى ${m[1].toUpperCase()}`;
  m = /^(chalet|dwelling|unit|villa) ([\w/-]+)$/i.exec(part.trim());
  if (m) return `${m[1].toLowerCase() === 'villa' ? 'فيلا' : m[1].toLowerCase() === 'chalet' ? 'شاليه' : 'وحدة'} ${m[2]}`;
  return null;
}

/** "Balcony and Nanny Room" → "شرفة وغرفة مربية" */
function features(text) {
  const parts = text.toLowerCase().split(/\s+and\s+/);
  const ar = parts.map((p) => FEATURES[p.trim()]);
  return ar.every(Boolean) ? ar.join(' و') : null;
}

/** Arabic for a unit name, or null when it does not follow the usual pattern. */
function unitTitleToArabic(title) {
  const text = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 120 || /[.!?؀-ۿ]/.test(text)) return null;
  const [main, ...rest] = text.split(/\s*,\s*/);
  const [head, withPart] = main.split(/\s+with\s+/i);
  const words = head.toLowerCase().split(' ');

  const typeWord = words.pop();
  const type = TYPES[typeWord];
  if (!type) return null;
  const [typeAr, feminine] = type;

  let bedrooms = '';
  let place = '';
  const grades = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    if (BEDROOMS[w] && words[i + 1] === 'bedroom') {
      bedrooms = BEDROOMS[w];
      i += 1;
    } else if (GRADES[w]) {
      // The kind of room comes before its grade: "غرفة ثلاثية قياسية"
      const ar = GRADES[w][feminine ? 1 : 0];
      if (w === 'triple' || w === 'hotel') grades.unshift(ar);
      else grades.push(ar);
    }
    else if (PLACE_GRADES[w]) place = PLACE_GRADES[w];
    else return null;
  }

  let withAr = '';
  if (withPart) {
    withAr = features(withPart);
    if (!withAr) return null;
  }
  const extras = rest.map(extra);
  if (extras.some((e) => !e)) return null;

  const first = [typeAr, ...grades, bedrooms, place, withAr ? `مع ${withAr}` : ''].filter(Boolean).join(' ');
  return [first, ...extras].join('، ');
}

module.exports = { unitTitleToArabic };
