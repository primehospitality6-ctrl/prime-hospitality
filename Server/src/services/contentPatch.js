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

  for (const spec of content.UNITS) {
    const unit = bySlug.get(spec.slug);
    if (!unit) {
      report.missing.push(spec.slug);
      continue;
    }
    const property = content.PROPERTIES[unit.compoundId] || { facilities: [], near: unit.destination || '' };
    try {
      await store.updateUnit(unit.id, unitPatch(spec, property, unit.compound || ''));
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

module.exports = { applyContentPatch, applyContactNumbers, applySelectMinNights, unitPatch, amenitiesOf, describe };
