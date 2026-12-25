/**
 * One-time content updates for units and properties (see src/data/contentPatch*.js).
 * Each patch runs once per database (recorded in data_patches); later admin edits are kept.
 */

const store = require('../lib/cmsStore');
const content = require('../data/contentPatch2026-11-24');

const NUMBER_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const word = (n) => NUMBER_WORDS[n] || String(n);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function unitTypeOf(spec) {
  if (spec.unitType) return spec.unitType;
  return spec.bedrooms > 0 ? `${Math.min(6, spec.bedrooms)}BR` : 'Studio';
}

const VIEW_FEATURES = ['Nile View', 'Sea View', 'Pool View', 'Garden View', 'City View', 'Pyramids View'];

/** In-unit amenities, one tidy vocabulary for every unit. */
function amenitiesOf(spec) {
  const kitchen = spec.kitchen || 'full';
  const list = ['Free Wi-Fi', 'Air Conditioning', spec.tv === 'TV' ? 'TV' : 'Smart TV'];
  if (kitchen === 'full' || kitchen === 'american') list.push(kitchen === 'american' ? 'Open American Kitchen' : 'Fully Equipped Kitchen', 'Oven', 'Microwave', 'Refrigerator');
  if (kitchen === 'kitchenette') list.push('Kitchenette with Cooktop', 'Microwave', 'Refrigerator');
  if (kitchen === 'fridge') list.push('Refrigerator');
  if (spec.washer !== false && (kitchen === 'full' || kitchen === 'american' || kitchen === 'kitchenette')) list.push('Washing Machine');
  if (spec.nespresso) list.push('Nespresso Machine');
  list.push('Coffee & Tea Tray', 'Kettle', 'Safe Box', 'Iron & Ironing Board');
  if (spec.bedrooms > 0 && !/^Hotel|Room/.test(spec.title) && kitchen !== 'none') list.push('Living Area');
  for (const f of spec.features || []) {
    const name = { 'Private Garden': 'Private Garden', Rooftop: 'Private Rooftop', Duplex: 'Duplex Layout', Beachfront: 'Beachfront' }[f] || f;
    if (!list.includes(name)) list.push(name);
  }
  for (const extra of spec.extraAmenities || []) if (!list.includes(extra)) list.push(extra);
  return list;
}

/** Bathrooms as the property team counts them: a guest half-bath is a bathroom. */
const bathroomsOf = (spec) => spec.bathrooms + (spec.half ? 1 : 0);

function bathPhrase(spec) {
  const n = bathroomsOf(spec);
  const full = `${word(n)} bathroom${n === 1 ? '' : 's'}`;
  return spec.half ? `${full}, including a guest bathroom` : full;
}

/** Guest limit from the sheets' "Max Adult": 2 per bedroom, 2 for a studio or room, unless the sheet says otherwise. */
const guestsOf = (spec) => spec.guests || (spec.bedrooms > 0 ? spec.bedrooms * 2 : 2);

function kitchenPhrase(spec) {
  const washer = spec.washer !== false;
  switch (spec.kitchen || 'full') {
    case 'american':
      return `An open American kitchen comes fully equipped with oven, microwave and refrigerator${spec.nespresso ? ', plus a Nespresso machine' : ''}${washer ? ', and there is a washing machine for longer stays' : ''}.`;
    case 'kitchenette':
      return `A kitchenette with cooktop, microwave and refrigerator covers light meals${washer ? ', and a washing machine makes longer stays easy' : ''}.`;
    case 'fridge':
      return 'A refrigerator keeps drinks and snacks cold.';
    case 'none':
      return (spec.extraAmenities || []).includes('Mini Bar') ? 'A mini bar is stocked for your stay.' : '';
    default:
      return `The fully equipped kitchen has an oven, microwave and refrigerator${spec.nespresso ? ', plus a Nespresso machine' : ''}${washer ? ', and a washing machine makes longer stays easy' : ''}.`;
  }
}

function featurePhrase(spec) {
  const f = spec.features || [];
  const views = f.filter((x) => VIEW_FEATURES.includes(x)).map((x) => x.replace(' View', '')).map((x) => (/Nile|Pyramids/.test(x) ? x : x.toLowerCase()));
  const spaces = [];
  if (f.includes('Private Garden')) spaces.push('a private garden');
  if (f.includes('Terrace')) spaces.push('a private terrace');
  if (f.includes('Rooftop')) spaces.push('a private rooftop');
  if (f.includes('Balcony') && !f.includes('Terrace')) spaces.push('a balcony');
  const bits = [];
  if (spaces.length) bits.push(spaces.join(' and '));
  if (views.length) bits.push(`${views.join(' and ')} views`);
  if (f.includes('Beachfront')) bits.unshift('a beachfront setting');
  return bits.length ? ` with ${bits.join(' and ')}` : '';
}

/** Commercial description, the same shape for every unit. */
function describe(spec, property, rawPropertyName) {
  const propertyName = String(rawPropertyName || '').replace('Mountain ViewRas ElHekma', 'Mountain View Ras El Hekma');
  const isRoom = /Room|Suite/.test(spec.title) && !/Apartment|Chalet|Villa|Studio/.test(spec.title);
  const kind = isRoom
    ? /Suite/.test(spec.title) ? 'suite' : 'guest room'
    : spec.bedrooms === 0 ? 'studio' : /Villa/.test(spec.title) ? 'villa' : /Chalet/.test(spec.title) ? 'chalet' : 'apartment';
  const layout = spec.bedrooms > 0 && !isRoom ? `${word(spec.bedrooms)}-bedroom ${/Duplex/.test(spec.title) ? 'duplex ' : ''}${kind}` : kind;
  const first = `Enjoy ${spec.areaSqm} m² of newly furnished space in this ${layout}${featurePhrase(spec)} at ${propertyName}.`;
  const second = `It offers ${spec.beds}, plus ${bathPhrase(spec)}.`;
  const kitchen = kitchenPhrase(spec);
  const comfort = `Free Wi-Fi, air conditioning, a ${spec.tv === 'TV' ? 'TV' : 'smart TV'}, a safe box and a coffee & tea tray are ready on arrival${spec.beachNote ? `, and the beach is ${spec.beachNote}` : ''}.`;
  const services = (property.facilities || [])
    .filter((x) => !/No On-site|Wi-Fi/.test(x))
    .filter((x) => !/Beach Nearby/.test(x))
    .map((x) => x.toLowerCase());
  const facilities = services.length ? `Guests also enjoy ${services.length > 1 ? `${services.slice(0, -1).join(', ')} and ${services.at(-1)}` : services[0]}.` : '';
  const where = property.near ? `The property is ${property.near}.` : '';
  return [first, second, kitchen, comfort, facilities, where].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/** The values a unit gets from the patch. */
function unitPatch(spec, property, propertyName) {
  return {
    title: spec.title,
    unitType: unitTypeOf(spec),
    bedrooms: spec.bedrooms,
    bathrooms: bathroomsOf(spec),
    maxGuests: guestsOf(spec),
    areaSqm: spec.areaSqm,
    ...(spec.newSlug ? { slug: spec.newSlug } : {}),
    bedType: spec.bedType,
    amenities: amenitiesOf(spec),
    facilities: property.facilities || [],
    description: describe(spec, property, propertyName),
  };
}

async function alreadyApplied(id) {
  try {
    return await store.isDataPatchApplied(id);
  } catch {
    return true; // cannot tell — do nothing rather than overwrite edits
  }
}

/** Apply the 2026-11-24 unit content once. Returns a short report. */
async function applyContentPatch({ force = false } = {}) {
  const id = content.PATCH_ID;
  if (!force && (await alreadyApplied(id))) return { id, skipped: true };
  const report = { id, units: 0, properties: 0, missing: [] };
  const compounds = await store.listCompounds();
  const units = await store.listUnits();
  const bySlug = new Map(units.map((unit) => [unit.slug, unit]));

  for (const [compoundId, property] of Object.entries(content.PROPERTIES)) {
    const compound = compounds.find((c) => c.id === compoundId);
    if (!compound) continue;
    const patch = { facilities: property.facilities || [] };
    if (property.address) patch.address = property.address;
    if (property.mapsUrl && !compound.mapsUrl) patch.mapsUrl = property.mapsUrl;
    if (property.name) patch.name = property.name;
    if (property.destinationId) patch.destinationId = property.destinationId;
    if (property.city) patch.city = property.city;
    if (property.image) patch.image = property.image;
    // Photos that no longer show the property (e.g. a pool that is gone) leave every unit gallery.
    if (property.removeImages?.length) {
      for (const unit of units.filter((u) => u.compoundId === compoundId)) {
        const kept = (unit.images || []).filter((src) => !property.removeImages.some((id) => String(src).includes(id)));
        if (kept.length !== (unit.images || []).length) await store.updateUnit(unit.id, { images: kept }).catch(() => {});
      }
    }
    try {
      await store.updateCompound(compoundId, patch);
      report.properties += 1;
    } catch (err) {
      console.warn(`[content] property ${compoundId}:`, err.message);
    }
  }

  // Descriptions name the property as it is called now (after the renames above), not the unit's old copy.
  const currentNames = new Map((await store.listCompounds()).map((c) => [c.id, String(c.name || '').trim()]));

  for (const spec of content.UNITS) {
    const unit = bySlug.get(spec.slug);
    if (!unit) {
      report.missing.push(spec.slug);
      continue;
    }
    const property = content.PROPERTIES[unit.compoundId] || { facilities: [], near: unit.destination || '' };
    try {
      const propertyName = currentNames.get(unit.compoundId) || property.name || unit.compound || '';
      await store.updateUnit(unit.id, unitPatch(spec, property, propertyName));
      report.units += 1;
    } catch (err) {
      console.warn(`[content] unit ${spec.slug}:`, err.message);
    }
  }

  await store.markDataPatchApplied(id, report);
  console.log(`[content] ${id}: ${report.units} unit types and ${report.properties} properties updated${report.missing.length ? `, not found: ${report.missing.join(', ')}` : ''}`);
  return report;
}

/** The company's contact numbers (2026-11-25): three WhatsApp lines and three landlines. */
const CONTACT_PATCH_ID = 'contact-numbers-2026-11-25';
const WHATSAPPS = ['+201068233367', '+201001602264', '+201113777737'];
const LANDLINES = [
  { number: '+20225727262', display: '+20 2 2572 7262' },
  { number: '+20225727263', display: '+20 2 2572 7263' },
  { number: '+20225727265', display: '+20 2 2572 7265' },
];

async function applyContactNumbers({ force = false } = {}) {
  if (!force && (await alreadyApplied(CONTACT_PATCH_ID))) return { id: CONTACT_PATCH_ID, skipped: true };
  const site = await store.getSite();
  const business = {
    ...(site?.business || {}),
    phones: LANDLINES.map((p) => ({ ...p, label: { en: '', ar: '' } })),
    whatsapps: WHATSAPPS.map((number) => ({ number, label: { en: '', ar: '' } })),
  };
  delete business.phone;
  delete business.phoneDisplay;
  delete business.whatsapp;
  await store.saveSite({ business });
  await store.markDataPatchApplied(CONTACT_PATCH_ID, { whatsapps: WHATSAPPS.length, phones: LANDLINES.length });
  console.log(`[content] ${CONTACT_PATCH_ID}: ${WHATSAPPS.length} WhatsApp lines and ${LANDLINES.length} landlines saved`);
  return { id: CONTACT_PATCH_ID, applied: true };
}

/** Prime Select stays are at least 2 nights (2026-12-03); still editable in Admin › Brands afterwards. */
const SELECT_MIN_PATCH_ID = 'select-min-2-nights-2026-12-03';
async function applySelectMinNights({ force = false } = {}) {
  if (!force && (await alreadyApplied(SELECT_MIN_PATCH_ID))) return { id: SELECT_MIN_PATCH_ID, skipped: true };
  const site = await store.getSite();
  const items = (site?.brands?.items || []).map((b) => (String(b.name || '').toLowerCase() === 'select' ? { ...b, minNights: Math.max(2, Number(b.minNights) || 1) } : b));
  if (!items.some((b) => String(b.name || '').toLowerCase() === 'select')) return { id: SELECT_MIN_PATCH_ID, skipped: true, reason: 'no Select brand' };
  await store.saveSite({ brands: { ...(site.brands || {}), items } });
  // Properties with no brand on the website (their names do not start with "Prime …"); the company's
  // sheets list them as Prime Select (and Almanzel Sheikh Zayed as Prime Inn), so the brand rules apply.
  const BRANDS = {
    'marvel-city-new-cairo': 'Select',
    'point-90-new-cairo': 'Select',
    'porto-new-cairo': 'Select',
    'the-village-gate': 'Select',
    'almanzel-sheikh-zayed': 'Inn',
  };
  for (const [id, brand] of Object.entries(BRANDS)) {
    const compound = await store.findCompound(id).catch(() => null);
    if (compound && !String(compound.brand || '').trim()) await store.updateCompound(id, { brand }).catch((err) => console.warn(`[content] brand ${id}:`, err.message));
  }
  await store.markDataPatchApplied(SELECT_MIN_PATCH_ID, { select: 2, brandsSet: Object.keys(BRANDS).length });
  console.log(`[content] ${SELECT_MIN_PATCH_ID}: Prime Select minimum stay set to 2 nights`);
  return { id: SELECT_MIN_PATCH_ID, applied: true };
}

/** The company's policies (2026-12-05): house rules, policies list, and the Refund Policy page. */
const POLICIES_PATCH_ID = 'policies-2026-12-05';
const r = (en, ar) => ({ en, ar });
const HOUSE_RULES = [
  r('Check-in from 3:00 PM, check-out by 12:00 PM. Early check-in and late check-out depend on availability and carry an extra charge.', 'تسجيل الوصول من الساعة 3:00 مساءً والمغادرة حتى الساعة 12:00 ظهرًا. الوصول المبكر والمغادرة المتأخرة حسب التوفر وبرسوم إضافية.'),
  r('Maximum {guests} guests', 'الحد الأقصى {guests} ضيوف'),
  r('Visitors are not allowed, except family members with an ID card or marriage certificate.', 'غير مسموح بالزوار إلا لأفراد العائلة مع تقديم بطاقة الهوية أو قسيمة الزواج.'),
  r('Events and parties are not allowed.', 'غير مسموح بإقامة الحفلات أو المناسبات.'),
  r('Pets are not allowed.', 'غير مسموح بالحيوانات الأليفة.'),
  r('Any damage is deducted from the security deposit at check-out.', 'تُخصم أي أضرار من مبلغ التأمين عند المغادرة.'),
  r('Loud noise is not allowed — please respect your neighbours.', 'غير مسموح بالضوضاء العالية احترامًا للجيران.'),
  r("Please respect the compound's regulations and rules.", 'يرجى احترام لوائح وقواعد الكمبوند.'),
];
const GUEST_REGULATIONS = [
  r('Reservations are open to families. Single-gender groups are permitted for non-Arab guests only.', 'الحجوزات متاحة للعائلات. مجموعات الجنس الواحد مسموحة لغير العرب فقط.'),
  r('Egyptian and Arab couples must present a valid marriage certificate at check-in.', 'يجب على الأزواج المصريين والعرب تقديم قسيمة زواج سارية عند الوصول.'),
];
/** Free cancellation closes {days} before arrival: 4 days for Prime Select, 2 for every other brand (2026-12-25). */
const CANCEL_POLICY = {
  en: 'Cancellation: free cancellation up to {days} before the arrival date. Less than {days} before arrival, the 50% deposit is non-refundable.',
  ar: 'الإلغاء: إلغاء مجاني حتى {days} قبل تاريخ الوصول. إذا تم الإلغاء قبل الوصول بأقل من {days} يكون العربون (50%) غير قابل للاسترداد.',
};
const POLICIES = [
  r('Payment: online bookings are paid in full when you book.', 'الدفع: الحجوزات عبر الموقع تُدفع بالكامل عند الحجز.'),
  r(CANCEL_POLICY.en, CANCEL_POLICY.ar),
  r('No-show: if you do not arrive, the full amount is charged.', 'عدم الحضور: في حالة عدم الحضور يتم تحصيل المبلغ بالكامل.'),
  r('Security deposit: 1 night for stays of 1–6 nights, 2 nights for 7–13 nights, 5 nights for 14–29 nights, and 15 nights for stays of 30 nights or more.', 'مبلغ التأمين: ليلة واحدة للإقامة من 1 إلى 6 ليالٍ، وليلتان من 7 إلى 13 ليلة، و5 ليالٍ من 14 إلى 29 ليلة، و15 ليلة للإقامة 30 ليلة أو أكثر.'),
  r('Housekeeping: free once every 4th night of your stay; additional visits carry an extra fee. Stays of 1–3 nights do not include free housekeeping.', 'خدمة التنظيف: مجانية مرة كل 4 ليالٍ من الإقامة، وأي مرات إضافية برسوم. الإقامة من ليلة إلى 3 ليالٍ لا تشمل خدمة تنظيف مجانية.'),
  r('Weekly housekeeping is available on request (extra charge).', 'خدمة تنظيف أسبوعية متاحة عند الطلب (برسوم إضافية).'),
  r('Pick-up and drop-off transport with HERTZ on request, with special discounts for Prime guests: +20 10 2348 8888.', 'خدمة توصيل من وإلى المطار أو أي مكان مع شركة HERTZ عند الطلب، بخصومات خاصة لضيوف برايم: ‎+20 10 2348 8888‎.'),
];
const REFUND_PAGE = {
  en: [
    '## Payment',
    'Online bookings are paid in full when you book. Bookings made with our reservations team need 50% of the total within 48 hours, or the booking is cancelled automatically.',
    '## Cancellation',
    '- Free cancellation up to 4 days before the arrival date for Prime Select, and up to 2 days before the arrival date for all other brands.\n- After that, the 50% deposit is non-refundable.',
    '## No-show',
    'In case of a no-show, the full amount is charged.',
    '## Security deposit',
    '- Stays of 1–6 nights: 1 night\n- Stays of 7–13 nights: 2 nights\n- Stays of 14–29 nights: 5 nights\n- Stays of 30 nights or more: 15 nights',
    'Any damage is deducted from the security deposit at check-out.',
    '## Housekeeping',
    '- Free housekeeping once every 4th night of stay; additional visits carry an extra fee.\n- Stays of 1–3 nights do not include free housekeeping.\n- Weekly housekeeping is available on request (extra charge).',
  ].join('\n\n'),
  ar: [
    '## الدفع',
    'الحجوزات عبر الموقع تُدفع بالكامل عند الحجز. أما الحجوزات عن طريق فريق الحجوزات فيجب سداد 50% من إجمالي المبلغ خلال 48 ساعة وإلا يُلغى الحجز تلقائيًا.',
    '## الإلغاء',
    '- إلغاء مجاني حتى 4 أيام قبل تاريخ الوصول لوحدات برايم سيلكت، وحتى يومين قبل تاريخ الوصول لجميع العلامات الأخرى.\n- بعد ذلك يكون العربون (50%) غير قابل للاسترداد.',
    '## عدم الحضور',
    'في حالة عدم الحضور يتم تحصيل المبلغ بالكامل.',
    '## مبلغ التأمين',
    '- الإقامة من 1 إلى 6 ليالٍ: ليلة واحدة\n- الإقامة من 7 إلى 13 ليلة: ليلتان\n- الإقامة من 14 إلى 29 ليلة: 5 ليالٍ\n- الإقامة 30 ليلة أو أكثر: 15 ليلة',
    'تُخصم أي أضرار من مبلغ التأمين عند المغادرة.',
    '## خدمة التنظيف',
    '- خدمة تنظيف مجانية مرة كل 4 ليالٍ من الإقامة، وأي مرات إضافية برسوم.\n- الإقامة من ليلة إلى 3 ليالٍ لا تشمل خدمة تنظيف مجانية.\n- خدمة تنظيف أسبوعية متاحة عند الطلب (برسوم إضافية).',
  ].join('\n\n'),
};

async function applyPolicies({ force = false } = {}) {
  if (!force && (await alreadyApplied(POLICIES_PATCH_ID))) return { id: POLICIES_PATCH_ID, skipped: true };
  const site = await store.getSite();
  await store.saveSite({ business: { ...(site.business || {}), houseRules: HOUSE_RULES, guestRegulations: GUEST_REGULATIONS, policies: POLICIES } });
  const pages = site.pages || {};
  const legal = pages.legal || {};
  await store.saveSite({
    pages: { ...pages, legal: { ...legal, refund: { ...(legal.refund || {}), en: REFUND_PAGE.en, ar: REFUND_PAGE.ar, updatedAt: new Date().toISOString().slice(0, 10) } } },
  });
  await store.markDataPatchApplied(POLICIES_PATCH_ID, { houseRules: HOUSE_RULES.length, policies: POLICIES.length });
  console.log(`[content] ${POLICIES_PATCH_ID}: house rules, policies and the refund policy page saved`);
  return { id: POLICIES_PATCH_ID, applied: true };
}

/**
 * One legal page (2026-12-07): the Refund Policy is merged into Terms & Conditions and the Privacy
 * and Refund pages are removed from the site. The refund text is kept as a section of the terms.
 */
const LEGAL_MERGE_PATCH_ID = 'legal-merge-2026-12-07';

async function applyLegalMerge({ force = false } = {}) {
  if (!force && (await alreadyApplied(LEGAL_MERGE_PATCH_ID))) return { id: LEGAL_MERGE_PATCH_ID, skipped: true };
  const site = await store.getSite();
  const pages = site.pages || {};
  const legal = pages.legal || {};
  const terms = legal.terms || {};
  const refund = legal.refund || {};
  const merge = (lang, heading) => {
    const own = String(terms[lang] || '').trim();
    const extra = String(refund[lang] || REFUND_PAGE[lang] || '').trim();
    if (!extra || own.includes(extra)) return own;
    return own ? `${own}\n\n${heading}\n\n${extra}` : extra;
  };
  const merged = {
    ...terms,
    en: merge('en', '## Refund & cancellation policy'),
    ar: merge('ar', '## سياسة الإلغاء والاسترداد'),
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  await store.saveSite({ pages: { ...pages, legal: { ...legal, terms: merged } } });
  await store.markDataPatchApplied(LEGAL_MERGE_PATCH_ID, { termsChars: merged.en.length });
  console.log(`[content] ${LEGAL_MERGE_PATCH_ID}: refund policy merged into Terms & Conditions`);
  return { id: LEGAL_MERGE_PATCH_ID, applied: true };
}

/** Terms & Conditions rewritten as one clean page (2026-12-07): no repeated policies, proper headings and lists. */
const TERMS_PATCH_ID = 'terms-clean-2026-12-07';

async function applyTermsPage({ force = false } = {}) {
  if (!force && (await alreadyApplied(TERMS_PATCH_ID))) return { id: TERMS_PATCH_ID, skipped: true };
  const TERMS = require('../data/termsPage');
  const site = await store.getSite();
  const pages = site.pages || {};
  const legal = pages.legal || {};
  const terms = { ...(legal.terms || {}), en: TERMS.en, ar: TERMS.ar, updatedAt: new Date().toISOString().slice(0, 10) };
  await store.saveSite({ pages: { ...pages, legal: { ...legal, terms } } });
  await store.markDataPatchApplied(TERMS_PATCH_ID, { en: TERMS.en.length, ar: TERMS.ar.length });
  console.log(`[content] ${TERMS_PATCH_ID}: Terms & Conditions page rewritten`);
  return { id: TERMS_PATCH_ID, applied: true };
}

/**
 * Descriptions that still name a property by an old name (renamed in the admin before renames carried
 * over to descriptions) get the property's current name (2026-12-08).
 */
const DESCRIPTION_NAMES_PATCH_ID = 'description-names-2026-12-08';

async function applyDescriptionNames({ force = false } = {}) {
  if (!force && (await alreadyApplied(DESCRIPTION_NAMES_PATCH_ID))) return { id: DESCRIPTION_NAMES_PATCH_ID, skipped: true };
  const names = new Map((await store.listCompounds()).map((c) => [c.id, String(c.name || '').trim()]));
  const squash = (s) => s.replace(/\s+/g, '').toLowerCase();
  let fixed = 0;
  for (const unit of await store.listUnits()) {
    const current = names.get(unit.compoundId);
    const text = String(unit.description || '');
    const m = / at ([^.]+?)\. It offers/.exec(text);
    if (!current || !m || squash(m[1]) === squash(current)) continue;
    const description = text.replace(` at ${m[1]}. It offers`, ` at ${current}. It offers`);
    await store.updateUnit(unit.id, { description }).catch((err) => console.warn(`[content] description ${unit.slug}:`, err.message));
    fixed += 1;
  }
  await store.markDataPatchApplied(DESCRIPTION_NAMES_PATCH_ID, { fixed });
  console.log(`[content] ${DESCRIPTION_NAMES_PATCH_ID}: ${fixed} description(s) now name the property as it is called`);
  return { id: DESCRIPTION_NAMES_PATCH_ID, fixed };
}

/**
 * Menu labels typed in capitals in the website builder ("ABOUT US") read differently from the rest of
 * the menu; they go back to normal case (2026-12-08).
 */
const MENU_CASE_PATCH_ID = 'menu-case-2026-12-08';

async function applyMenuCase({ force = false } = {}) {
  if (!force && (await alreadyApplied(MENU_CASE_PATCH_ID))) return { id: MENU_CASE_PATCH_ID, skipped: true };
  const site = await store.getSite();
  const en = { ...(site?.copy?.en || {}) };
  const titleCase = (s) => s.toLowerCase().replace(/(^|\s)(\S)/g, (m, sp, c) => sp + c.toUpperCase());
  const fixed = [];
  for (const [key, value] of Object.entries(en)) {
    // nav.menu is read only by screen readers; leave it
    if (!key.startsWith('nav.') || key === 'nav.menu') continue;
    const text = String(value || '');
    if (/[A-Z]{2}/.test(text) && text === text.toUpperCase() && !/^(FAQ|USD|EGP)$/.test(text)) {
      en[key] = key === 'nav.about' ? 'About Us' : titleCase(text);
      fixed.push(key);
    }
  }
  if (fixed.length) await store.saveSite({ copy: { ...(site.copy || {}), en } });
  await store.markDataPatchApplied(MENU_CASE_PATCH_ID, { fixed });
  console.log(`[content] ${MENU_CASE_PATCH_ID}: ${fixed.length ? fixed.join(', ') : 'nothing'} back to normal case`);
  return { id: MENU_CASE_PATCH_ID, fixed };
}

/**
 * Feedback round (2026-12-25): official property names, two properties and two destinations removed,
 * the WhatsApp line kept in the contact details, and the new cancellation windows (Select 4 days,
 * every other brand 2 days) in the saved policy texts.
 */
const FEEDBACK_PATCH_ID = 'feedback-2026-12-25';

// [property id, official English name, Arabic name, names the property was called before]
const RENAMES = [
  ['prime-select-west-zamalek', 'Prime Select Zamalek Saray AlGezira', 'برايم سيلكت الزمالك سراي الجزيرة', ['Prime Select Zamalek Saray']],
  ['porto-new-cairo', 'Prime Select Porto New Cairo', 'برايم سيلكت بورتو القاهرة الجديدة', ['Porto New Cairo']],
  ['point-90-new-cairo', 'Prime Select Point 90 New Cairo', 'برايم سيلكت بوينت 90 القاهرة الجديدة', ['Point 90 New Cairo']],
  ['prime-select-katameya-bavaria-town', 'Prime Select Kattameya Bavaria Town', 'برايم سيلكت القطامية بافاريا تاون', ['Prime Select Katameya Bavaria Town', 'Bavaria Town']],
  ['prime-residence-kattameya', 'Prime Residence Kattameya', 'برايم ريزيدنس القطامية', ['Stone Residence']],
  ['prime-select-one-kattameya', 'Prime Select One Kattameya', 'برايم سيلكت وان القطامية', ['One Kattameya']],
  ['prime-select-the-crown', 'Prime Select The Crown', 'برايم سيلكت ذا كراون', ['Palm Hills The Crown']],
];

// The compound each of these buildings stands in, as the descriptions name it
const PLACE_NAMES = {
  'prime-residence-kattameya': 'Stone Residence',
  'prime-select-one-kattameya': 'One Kattameya',
  'prime-select-katameya-bavaria-town': 'Bavaria Town',
  'porto-new-cairo': 'Porto New Cairo',
};

const OLD_CANCEL = {
  policyEn: 'Cancellation: free cancellation up to 7 days before the arrival date. Less than 7 days before arrival, the 50% deposit is non-refundable.',
  policyAr: 'الإلغاء: إلغاء مجاني حتى 7 أيام قبل تاريخ الوصول. إذا تم الإلغاء قبل الوصول بأقل من 7 أيام يكون العربون (50%) غير قابل للاسترداد.',
  lines: [
    ['- Free cancellation up to 7 days before the arrival date.', '- Free cancellation up to 4 days before the arrival date for Prime Select, and up to 2 days before the arrival date for all other brands.'],
    ['- Less than 7 days before arrival, the 50% deposit is non-refundable.', '- After that, the 50% deposit is non-refundable.'],
    ['- إلغاء مجاني حتى 7 أيام قبل تاريخ الوصول.', '- إلغاء مجاني حتى 4 أيام قبل تاريخ الوصول لوحدات برايم سيلكت، وحتى يومين قبل تاريخ الوصول لجميع العلامات الأخرى.'],
    ['- إذا تم الإلغاء قبل الوصول بأقل من 7 أيام يكون العربون (50%) غير قابل للاسترداد.', '- بعد ذلك يكون العربون (50%) غير قابل للاسترداد.'],
  ],
};

async function applyFeedback({ force = false } = {}) {
  if (!force && (await alreadyApplied(FEEDBACK_PATCH_ID))) return { id: FEEDBACK_PATCH_ID, skipped: true };
  const removedPlaces = require('../lib/removedPlaces');
  const customNames = require('./customNames');
  const report = { renamed: [], removedUnits: 0, removedProperties: [], removedDestinations: [], policies: 0, whatsapp: false };

  // 1. Official property names (English and Arabic), also inside the unit descriptions
  for (const [id, name, nameAr] of RENAMES) {
    try {
      const current = await store.findCompound(id);
      if (!current) continue;
      const item = await store.updateCompound(id, { name, nameAr });
      // The store renames the property inside the descriptions; the sentence naming the compound the building
      // stands in keeps that place's own name ("inside Stone Residence compound"), and the "at <property>" sentence gets the new name.
      const squash = (s) => String(s).replace(/\s+/g, '').toLowerCase();
      for (const unit of (await store.listUnits()).filter((u) => u.compoundId === id)) {
        let text = String(unit.description || '');
        const place = PLACE_NAMES[id];
        if (place) text = text.replace(`inside ${name} compound`, `inside ${place} compound`).replace(`in ${name}, opposite`, `in ${place}, opposite`);
        const m = / at ([^.]+?)\. It offers/.exec(text);
        if (m && squash(m[1]) !== squash(name)) text = text.replace(` at ${m[1]}. It offers`, ` at ${name}. It offers`);
        if (text !== unit.description) await store.updateUnit(unit.id, { description: text }).catch(() => {});
      }
      await customNames.changed(current, item).catch(() => {});
      report.renamed.push(id);
    } catch (err) {
      console.warn('[content] rename ' + id + ':', err.message);
    }
  }

  // 2. Properties removed for good: their stays go first, then the property itself
  for (const id of removedPlaces.REMOVED_PROPERTY_IDS) {
    try {
      const compound = await store.findCompound(id);
      if (!compound) continue;
      const tenant = String(compound.kwentraTenantId || '').trim();
      if (tenant && !removedPlaces.isRemovedTenant(tenant)) {
        console.warn('[content] ' + id + ' is linked to Kwentra hotel ' + tenant + ', not the one expected; not removed');
        continue;
      }
      for (const unit of (await store.listUnits()).filter((u) => u.compoundId === id)) {
        await store.deleteUnit(unit.id);
        report.removedUnits += 1;
      }
      await store.deleteCompound(id);
      report.removedProperties.push(id);
    } catch (err) {
      console.warn('[content] remove property ' + id + ':', err.message);
    }
  }

  // 3. Destinations removed for good
  for (const id of removedPlaces.REMOVED_DESTINATION_IDS) {
    try {
      if (!(await store.listDestinations()).some((d) => d.id === id)) continue;
      await store.deleteDestination(id);
      report.removedDestinations.push(id);
    } catch (err) {
      console.warn('[content] remove destination ' + id + ':', err.message);
    }
  }

  // 4. Contact details: the main WhatsApp line is kept (first) next to the landlines and the email
  const site = await store.getSite();
  const business = { ...(site?.business || {}) };
  const lines = Array.isArray(business.whatsapps) ? business.whatsapps.filter((w) => w && w.number) : [];
  if (!lines.some((w) => String(w.number).replace(/\D/g, '') === WHATSAPPS[0].replace(/\D/g, ''))) {
    business.whatsapps = [{ number: WHATSAPPS[0], label: { en: '', ar: '' } }, ...lines];
    report.whatsapp = true;
  }

  // 5. Cancellation windows in the saved texts (a text staff already changed by hand is left as it is)
  if (Array.isArray(business.policies)) {
    business.policies = business.policies.map((item) => {
      const next = { ...item };
      if (next.en === OLD_CANCEL.policyEn) { next.en = CANCEL_POLICY.en; report.policies += 1; }
      if (next.ar === OLD_CANCEL.policyAr) { next.ar = CANCEL_POLICY.ar; report.policies += 1; }
      return next;
    });
  }
  const pages = site?.pages || {};
  const legal = pages.legal || {};
  const swap = (text) => {
    let out = String(text || '');
    for (const [from, to] of OLD_CANCEL.lines) if (out.includes(from)) { out = out.replace(from, to); report.policies += 1; }
    return out;
  };
  const fix = (page) => (page ? { ...page, en: swap(page.en), ar: swap(page.ar) } : page);
  await store.saveSite({ business, pages: { ...pages, legal: { ...legal, terms: fix(legal.terms), refund: fix(legal.refund) } } });

  await store.markDataPatchApplied(FEEDBACK_PATCH_ID, report);
  console.log('[content] ' + FEEDBACK_PATCH_ID + ': ' + JSON.stringify(report));
  return { id: FEEDBACK_PATCH_ID, ...report };
}

const DIRECT_PATCH_ID = 'direct-only-2026-12-25';
/** The reservations-team payment terms (a looser channel than the website) are removed from every saved text. */
async function applyDirectOnly({ force = false } = {}) {
  if (!force && (await alreadyApplied(DIRECT_PATCH_ID))) return { id: DIRECT_PATCH_ID, skipped: true };
  const site = await store.getSite();
  let changed = 0;
  const clean = (text) => {
    const before = String(text || '');
    let out = before
      .replace(/ ?Bookings made with our reservations team need 50% of the total within 48 hours, or the booking is cancelled automatically\./g, '')
      .replace(/ ?أما الحجوزات عن طريق فريق الحجوزات[^.\n]*\./g, '');
    out = out.split('\n').filter((l) => !/reservations team|فريق الحجوزات/.test(l)).join('\n');
    if (out !== before) changed += 1;
    return out;
  };
  const business = { ...(site?.business || {}) };
  if (Array.isArray(business.policies)) business.policies = business.policies.map((p) => ({ ...p, en: clean(p.en), ar: clean(p.ar) }));
  const pages = site?.pages || {};
  const legal = pages.legal || {};
  const fix = (page) => (page ? { ...page, en: clean(page.en), ar: clean(page.ar) } : page);
  await store.saveSite({ business, pages: { ...pages, legal: { ...legal, terms: fix(legal.terms), refund: fix(legal.refund) } } });
  await store.markDataPatchApplied(DIRECT_PATCH_ID, { changed });
  console.log('[content] ' + DIRECT_PATCH_ID + ': ' + changed + ' texts cleaned');
  return { id: DIRECT_PATCH_ID, changed };
}

module.exports = { applyContentPatch, applyContactNumbers, applySelectMinNights, applyPolicies, applyLegalMerge, applyTermsPage, applyDescriptionNames, applyMenuCase, applyFeedback, applyDirectOnly, unitPatch, amenitiesOf, describe };
