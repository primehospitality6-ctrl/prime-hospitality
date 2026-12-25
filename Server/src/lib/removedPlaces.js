/**
 * Properties and destinations the company removed from the website for good (2026-12-25).
 * The Kwentra sync must not bring them back, so it skips these.
 */

// Kwentra hotels (tenants) that are no longer on the website: Prime Select Lotus New Cairo, Prime Select Marvel City.
const REMOVED_TENANTS = new Set(['559', '637']);
const REMOVED_PROPERTY_IDS = new Set(['al-manzel-lotus-new-cairo', 'marvel-city-new-cairo']);
const REMOVED_DESTINATION_IDS = new Set(['giza', 'alex']);

const norm = (value) => String(value || '').trim().toLowerCase();
const REMOVED_DESTINATION_NAMES = new Set(['giza', 'alex']);

module.exports = {
  REMOVED_TENANTS,
  REMOVED_PROPERTY_IDS,
  REMOVED_DESTINATION_IDS,
  isRemovedTenant: (id) => REMOVED_TENANTS.has(String(id || '').trim()),
  isRemovedProperty: (id) => REMOVED_PROPERTY_IDS.has(norm(id)),
  isRemovedDestination: (idOrName) => REMOVED_DESTINATION_IDS.has(norm(idOrName)) || REMOVED_DESTINATION_NAMES.has(norm(idOrName)),
};
