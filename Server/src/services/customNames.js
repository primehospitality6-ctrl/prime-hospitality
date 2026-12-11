/**
 * The Arabic names staff type for destinations and properties.
 *
 * They are put into the translation name list (lib/arabicNames), so every text that mentions a name
 * (unit titles, descriptions, filters, cards) shows the staff's Arabic for it. When a name or its
 * Arabic changes, the saved automatic translations that mention it are dropped so they are made
 * again with the new Arabic, and the version given to browsers changes so they drop theirs too.
 */
const crypto = require('crypto');
const store = require('../lib/cmsStore');
const { setCustomNames, customNames } = require('../lib/arabicNames');

let version = '';

async function refresh() {
  const [destinations, compounds] = await Promise.all([
    store.listDestinations().catch(() => []),
    store.listCompounds().catch(() => []),
  ]);
  const pairs = [...destinations, ...compounds]
    .filter((item) => String(item?.name || '').trim() && String(item?.nameAr || '').trim())
    .map((item) => [String(item.name).trim(), String(item.nameAr).trim()]);
  setCustomNames(pairs);
  version = crypto.createHash('sha1').update(JSON.stringify(customNames())).digest('hex').slice(0, 12);
  return pairs.length;
}

/** After a destination or property is saved: forget translations that used its old Arabic. */
async function changed(before, after) {
  const names = new Set();
  const oldName = String(before?.name || '').trim();
  const newName = String(after?.name || '').trim();
  const oldAr = String(before?.nameAr || '').trim();
  const newAr = String(after?.nameAr || '').trim();
  if (oldName === newName && oldAr === newAr) return;
  if (oldName) names.add(oldName);
  if (newName) names.add(newName);
  try {
    await store.deleteTranslationsMentioning([...names]);
  } catch (err) {
    console.warn('[names] could not clear old translations:', err.message);
  }
  require('./translationService').forgetMemory();
  await refresh().catch((err) => console.warn('[names] refresh failed:', err.message));
}

/**
 * Destinations and properties saved before the Arabic name was required (or added by the Kwentra
 * sync) get one: the same Arabic the website already shows for that name. Staff can change it in
 * the admin. Runs at start-up; only fills empty ones.
 */
async function fillMissing() {
  const { translateTexts } = require('./translationService');
  const ARABIC = /[؀-ۿ]/;
  const [destinations, compounds] = await Promise.all([store.listDestinations(), store.listCompounds()]);
  const todo = [
    ...destinations.map((item) => ({ kind: 'destination', item })),
    ...compounds.map((item) => ({ kind: 'property', item })),
  ].filter(({ item }) => String(item?.name || '').trim() && !String(item?.nameAr || '').trim());
  if (!todo.length) return [];
  const arabic = await translateTexts(
    todo.map(({ item }) => String(item.name).trim()),
    'ar'
  );
  const { namesToArabic, fixBrandSpelling } = require('../lib/arabicNames');
  const filled = [];
  const differ = [];
  for (let i = 0; i < todo.length; i += 1) {
    const { kind, item } = todo[i];
    const name = String(item.name).trim();
    // The site's fixed name list first (it is checked by hand); the translation only for the rest
    const fromList = fixBrandSpelling(namesToArabic(name)).replace(/\s*&\s*/g, ' و').trim();
    const translated = String(arabic[i] || '').trim();
    const nameAr = !/[A-Za-z]/.test(fromList) ? fromList : translated.replace(/\s*&\s*/g, ' و');
    if (!ARABIC.test(nameAr)) continue; // translation unavailable now: tried again next start
    if (kind === 'destination') await store.updateDestination(item.id, { nameAr });
    else await store.updateCompound(item.id, { nameAr });
    filled.push(`${name} → ${nameAr}`);
    if (nameAr !== translated) differ.push(name);
  }
  // Saved translations that used the older wording are made again with the new names
  if (differ.length) {
    await store.deleteTranslationsMentioning(differ).catch(() => {});
    require('./translationService').forgetMemory();
  }
  if (filled.length) console.log(`[names] Arabic names filled in: ${filled.join(' | ')}`);
  return filled;
}

/** For browsers: the names and a version that changes whenever they do. */
function current() {
  return { version, names: customNames() };
}

/** Start-up: fill any missing Arabic names, then use them all. */
async function start() {
  await refresh();
  await fillMissing().catch((err) => console.warn('[names] fill failed:', err.message));
  await refresh();
}

module.exports = { refresh, changed, current, fillMissing, start };
