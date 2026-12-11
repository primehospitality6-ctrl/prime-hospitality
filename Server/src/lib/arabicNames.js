/**
 * The Arabic for the company's own names: brands, properties, compounds, areas and landmarks.
 *
 * Google translates proper names word by word ("Stone Residence" → "سكن الحجر", "One Kattameya" →
 * "قطامية واحدة"), so these are put into Arabic before any text is sent for translation, and the
 * engine only translates the words around them. Longer names come first so "Prime Select Zamalek
 * Central" is matched before "Zamalek". Add a line here when a new property or area is added.
 */

const NAMES = [
  // Brands
  ['Prime Hospitality', 'برايم للضيافة'],
  ['Prime Residence', 'برايم ريزيدنس'],
  ['Prime Select', 'برايم سيلكت'],
  ['Prime Holidays', 'برايم هوليدايز'],
  ['Prime Holiday', 'برايم هوليدايز'],
  ['Prime Boutique', 'برايم بوتيك'],
  ['Prime Inn', 'برايم إن'],

  // Destinations as named on the website
  ['Old Cairo Nile View', 'مصر القديمة على النيل'],
  ['Cairo Nile View', 'القاهرة على النيل'],
  ['Kattameya New Cairo', 'القطامية، القاهرة الجديدة'],

  // Properties, compounds and buildings
  ['Palm Hills Village Garden Kattameya', 'بالم هيلز فيليدج جاردن القطامية'],
  ['Palm Hills Village Garden', 'بالم هيلز فيليدج جاردن'],
  ['Mountain View Ras ElHekma', 'ماونتن فيو رأس الحكمة'],
  ['Mountain View Ras El Hekma', 'ماونتن فيو رأس الحكمة'],
  ['Zamalek Saray El Gezira', 'الزمالك سراي الجزيرة'],
  ['Palm Hills The Crown', 'بالم هيلز ذا كراون'],
  ['The Crown by Palm Hills', 'ذا كراون من بالم هيلز'],
  ['The Crown', 'ذا كراون'],
  ['Galleria Moon Valley', 'جاليريا مون فالي'],
  ['San Stefano Grand Plaza', 'سان ستيفانو جراند بلازا'],
  ['Heliopolis Terrace', 'هليوبوليس تراس'],
  ['The Village Gate', 'ذا فيليدج جيت'],
  ['Village Gate', 'فيليدج جيت'],
  ['Zamalek Central', 'زمالك سنترال'],
  ['Masaken Sheraton', 'مساكن شيراتون'],
  ['Gamet El Dewal', 'جامعة الدول'],
  ['Gameat El Dewal El Arabia', 'جامعة الدول العربية'],
  ['Kattameya Golf Gate', 'بوابة القطامية جولف'],
  ['Kattameya Golf', 'القطامية جولف'],
  ['Stone Residence', 'ستون ريزيدنس'],
  ['One Kattameya', 'وان القطامية'],
  ['Eastown Sodic', 'إيستاون سوديك'],
  ['Sodic Eastown', 'سوديك إيستاون'],
  ['Eastown', 'إيستاون'],
  ['Sodic Villette', 'سوديك فيليت'],
  ['West Sodic', 'ويست سوديك'],
  ['Marvel City', 'مارفل سيتي'],
  ['Bavaria Town', 'بافاريا تاون'],
  ['Hacienda Bay', 'هاسيندا باي'],
  ['Caesar Bay', 'سيزار باي'],
  ['Cesar Bay', 'سيزار باي'],
  ['Zayed Heights', 'زايد هايتس'],
  ['Zayed Hills', 'زايد هيلز'],
  ['Ocean Blue', 'أوشن بلو'],
  ['Aeon Towers', 'أيون تاورز'],
  ['Lake View', 'ليك فيو'],
  ['90 Avenue', '90 أفينيو'],
  ['New Giza', 'نيو جيزة'],
  ['Porto New Cairo', 'بورتو القاهرة الجديدة'],
  ['Point 90 Mall', 'مول بوينت 90'],
  ['Point 90', 'بوينت 90'],
  ['Arkadia Mall', 'مول أركاديا'],
  ['Arkadia', 'أركاديا'],
  ['Seashell', 'سي شل'],
  ['Amwaj', 'أمواج'],
  ['Almanzel', 'المنزل'],
  ['Al Manzel', 'المنزل'],
  ['El Batal Ahmed Abdel Aziz', 'البطل أحمد عبد العزيز'],
  ['El Batal', 'البطل'],
  ['Al Andalus', 'الأندلس'],
  ['Andalus', 'الأندلس'],
  ['Lotus', 'لوتس'],
  ['Gleem', 'جليم'],
  ['Raml Station', 'محطة الرمل'],
  ['San Stefano', 'سان ستيفانو'],

  // Landmarks named in descriptions
  ['Mall of Arabia', 'مول العرب'],
  ['Mall Of Arabia', 'مول العرب'],
  ['Fairmont Nile City', 'فيرمونت نايل سيتي'],
  ['Grand Egyptian Museum', 'المتحف المصري الكبير'],
  ['Sun City Mall', 'صن سيتي مول'],
  ['Mazar Mall', 'مزار مول'],
  ['Plaza Espania', 'بلازا إسبانيا'],
  ['Beverly Hills', 'بيفرلي هيلز'],
  ['Spinneys', 'سبينيس'],
  ['El Bostan Square', 'ميدان البستان'],
  ['Golden Square', 'جولدن سكوير'],
  ['Dahshour Link', 'محور دهشور'],
  ['Sidi Abdel Rahman', 'سيدي عبد الرحمن'],
  ['New Alamein City', 'مدينة العلمين الجديدة'],
  ['New Alamein', 'العلمين الجديدة'],
  ['Midtown', 'ميدتاون'],
  ['The Spot', 'ذا سبوت'],
  ['Groppi', 'جروبي'],
  ['Korba', 'الكوربة'],
  ['West Golf', 'ويست جولف'],
  ['Al Seddik International School', 'مدرسة الصديق الدولية'],
  ['the AUC', 'الجامعة الأمريكية بالقاهرة'],
  ['AUC', 'الجامعة الأمريكية بالقاهرة'],

  // Areas and cities
  ['10th of Ramadan', 'العاشر من رمضان'],
  ['6th of October', 'السادس من أكتوبر'],
  ['6 of October', 'السادس من أكتوبر'],
  ['5th Settlement', 'التجمع الخامس'],
  ['Heliopolis and Nasr City', 'مصر الجديدة ومدينة نصر'],
  ['Heliopolis & Nasr City', 'مصر الجديدة ومدينة نصر'],
  ['Mohandseen & Downtown', 'المهندسين ووسط البلد'],
  ['Old Cairo', 'مصر القديمة'],
  ['East Cairo', 'شرق القاهرة'],
  ['West Cairo', 'غرب القاهرة'],
  ['Downtown', 'وسط البلد'],
  ['Mohandseen', 'المهندسين'],
  ['Ras El Hekma', 'رأس الحكمة'],
  ['Ras ElHekma', 'رأس الحكمة'],
  ['North Coast', 'الساحل الشمالي'],
  ['New Cairo', 'القاهرة الجديدة'],
  ['Sheikh Zayed', 'الشيخ زايد'],
  ['Nasr City', 'مدينة نصر'],
  ['Heliopolis', 'مصر الجديدة'],
  ['Mohandessin', 'المهندسين'],
  ['Mohandesen', 'المهندسين'],
  ['Kattameya', 'القطامية'],
  ['Katameya', 'القطامية'],
  ['Zamalek', 'الزمالك'],
  ['Maadi', 'المعادي'],
  ['Alexandria', 'الإسكندرية'],
  ['Alex', 'الإسكندرية'],
  ['Giza', 'الجيزة'],
  ['Cairo', 'القاهرة'],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const toRule = ([en, ar]) => [new RegExp(`(?<![A-Za-z0-9])${escape(en)}(?![A-Za-z0-9])`, 'gi'), ar, en];

// Longest first, whole words only, any letter case.
let RULES = NAMES.slice()
  .sort((a, b) => b[0].length - a[0].length)
  .map(toRule);

/** Arabic names typed by staff for destinations and properties: [[English, Arabic], …] */
let CUSTOM = [];

/**
 * Use the staff's Arabic for these names. They win over the built-in list above (a longer name is
 * still matched before a shorter one, so "Prime Residence Arkadia" goes before "Prime Residence").
 */
function setCustomNames(pairs) {
  const seen = new Set();
  CUSTOM = (pairs || [])
    .map(([en, ar]) => [String(en || '').trim(), String(ar || '').trim()])
    .filter(([en, ar]) => en && ar && /[A-Za-z]/.test(en) && !seen.has(en.toLowerCase()) && seen.add(en.toLowerCase()));
  const custom = new Set(CUSTOM.map(([en]) => en.toLowerCase()));
  RULES = [...CUSTOM, ...NAMES.filter(([en]) => !custom.has(en.toLowerCase()))]
    .sort((a, b) => b[0].length - a[0].length)
    .map(toRule);
  return CUSTOM;
}

const customNames = () => CUSTOM.slice();

/** Put the company's names into Arabic; the rest of the text is left as it is. */
function namesToArabic(text) {
  let out = String(text ?? '');
  for (const [re, ar] of RULES) out = out.replace(re, ar);
  // A bare "Prime" left over (e.g. "Prime guests") is the brand too.
  return out.replace(/(?<![A-Za-z])PRIME(?![A-Za-z])|(?<![A-Za-z])Prime(?![A-Za-z])/g, 'برايم');
}

/**
 * Swap each name for a code like [[0]] before the text goes to the engine, which leaves the codes
 * alone (Arabic names placed inside English text can come back damaged, e.g. two words fused).
 * restoreNames() puts the Arabic back afterwards.
 */
function protectNames(text) {
  const values = [];
  const keep = (ar) => {
    values.push(ar);
    return `[[${values.length - 1}]]`;
  };
  let out = String(text ?? '');
  for (const [re, ar] of RULES) out = out.replace(re, () => keep(ar));
  // A bare "Prime" ("Prime guests") reads better written straight in: a code there confuses the engine.
  out = out.replace(/(?<![A-Za-z])PRIME(?![A-Za-z])|(?<![A-Za-z])Prime(?![A-Za-z])/g, 'برايم');
  return { text: out, values };
}

function restoreNames(text, values) {
  return String(text ?? '').replace(/\[\[\s*(\d+)\s*\]\]/g, (m, i) => (values[Number(i)] !== undefined ? values[Number(i)] : m));
}

/** Spellings the engine sometimes writes back (the brand as "بريم", Kattameya as "كاتامية") → the site's. */
const VARIANTS = [
  [/بريم(?=\s|$|[،.])/g, 'برايم'],
  [/(?:ال)?كاتامي[ةه]/g, 'القطامية'],
  [/القطاميه/g, 'القطامية'],
  // The brand's own Arabic (site settings) is سيلكت
  [/سيليكت/g, 'سيلكت'],
];
function fixBrandSpelling(text) {
  let out = String(text ?? '');
  for (const [re, ar] of VARIANTS) out = out.replace(re, ar);
  return out;
}

module.exports = { namesToArabic, protectNames, restoreNames, fixBrandSpelling, setCustomNames, customNames, NAMES };
