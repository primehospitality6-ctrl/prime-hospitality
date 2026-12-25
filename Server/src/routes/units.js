const { Router } = require('express');
const { getPublicUnits, findUnit, findCompound, updateUnit, getSite } = require('../lib/cmsStore');
const { offerIsLive, offerIncludes } = require('../lib/siteContent');
const { resolveWindow, buildPricing } = require('../lib/mockCalendar');
const sync = require('../services/kwentraSync');
const pms = require('../lib/pms');
const { normalizeOccupancies, occupancyMax } = require('../lib/occupancy');
const { publicProperty } = sync;

const router = Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Published catalog. A short memory cache keeps a burst of browsers off Postgres. */
const CATALOG_MS = 15_000;
let catalog = { at: 0, promise: null };

function publicCatalog() {
  if (catalog.promise && Date.now() - catalog.at < CATALOG_MS) return catalog.promise;
  catalog.at = Date.now();
  catalog.promise = getPublicUnits({ publishedOnly: true }).catch((err) => {
    catalog.promise = null;
    catalog.at = 0;
    throw err;
  });
  return catalog.promise;
}

function byOrder(field) {
  return (a, b) => (Number(a[field]) || 0) - (Number(b[field]) || 0);
}

/** Offers running today, cached like the catalog. A site read failure just means no offer badges. */
let offerCache = { at: 0, items: [] };

async function liveOffers() {
  if (Date.now() - offerCache.at >= CATALOG_MS) {
    try {
      const site = await getSite();
      offerCache = { at: Date.now(), items: site?.offers?.items || [] };
    } catch {
      return offerCache.items.filter((o) => offerIsLive(o));
    }
  }
  return offerCache.items.filter((o) => offerIsLive(o));
}

/** The best running offer for a unit, trimmed to what the card shows */
function offerFor(unit, offers) {
  const best = offers.filter((o) => offerIncludes(o, unit)).sort((a, b) => b.percent - a.percent)[0];
  return best ? { id: best.id, name: best.name, percent: best.percent } : null;
}

/** Room numbers, Drive links and sync bookkeeping are for staff only */
/**
 * A stay as the cards and lists need it: two photos, a short description, a few amenities. The full
 * record (gallery, occupancy table, reviews…) comes from GET /api/units/:slug on the stay's own page.
 * This keeps the catalog small (it was ~150 KB compressed with every gallery in it).
 */
function listUnit(unit, offers = []) {
  const full = publicUnit(unit, offers);
  const { occupancies: _o, reviews: _r, facilities: _f, ...card } = full;
  const text = String(full.description || '');
  return {
    ...card,
    images: (full.images || []).slice(0, 2),
    imageCount: (full.images || []).length,
    amenities: (full.amenities || []).slice(0, 6),
    description: text.length > 240 ? `${text.slice(0, text.lastIndexOf(' ', 237) > 120 ? text.lastIndexOf(' ', 237) : 237)}…` : text,
  };
}

/* ——— Guest reviews (written after checkout, see services/reviewRequests) ——— */
let statsCache = { at: 0, value: {} };
/** Average rating and count of published reviews per unit, refreshed every minute. */
async function reviewStatsCached() {
  if (Date.now() - statsCache.at < 60 * 1000) return statsCache.value;
  const store = require('../lib/cmsStore');
  const value = await store.reviewStats().catch(() => statsCache.value);
  statsCache = { at: Date.now(), value };
  return value;
}

/** A unit with its guests' published reviews added to any it already has. */
async function withGuestReviews(unit) {
  const store = require('../lib/cmsStore');
  const written = (await store.listReviews({ unitId: unit.id, publishedOnly: true }).catch(() => [])).map((r) => ({
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    guestName: r.guestName,
    createdAt: String(r.createdAt || '').slice(0, 10),
  }));
  const reviews = [...written, ...(unit.reviews || [])].filter((r) => r && r.rating);
  if (!reviews.length) return unit;
  const average = Math.round((reviews.reduce((s, r) => s + Number(r.rating), 0) / reviews.length) * 10) / 10;
  return { ...unit, reviews, averageRating: average, reviewCount: reviews.length };
}

function withStats(unit, stats) {
  const s = stats[unit.id];
  if (!s) return unit;
  const own = Number(unit.reviewCount) || 0;
  const count = own + s.count;
  const average = Math.round(((Number(unit.averageRating) || 0) * own + s.average * s.count) / count * 10) / 10;
  return { ...unit, averageRating: average, reviewCount: count };
}

/** Kwentra's adult/child combinations, limited to the website's guest limit for the unit. */
function capOccupancies(rows, maxGuests) {
  const list = normalizeOccupancies(rows);
  const cap = Number(maxGuests) || 0;
  if (!cap) return list;
  const fitting = list.filter((o) => (Number(o.adults) || 0) + (Number(o.children) || 0) <= cap);
  return fitting.length ? fitting : list.filter((o) => (Number(o.adults) || 0) <= cap);
}

function publicUnit(unit, offers = []) {
  const { unitNumbers: _n, kwentraSnapshot: _s, driveFolderUrl: _d, completeness: _c, live: _l, ...rest } = unit;
  // Kwentra's minimum stay for this unit's website rates (the brand minimum is applied on top).
  const minNights = Math.max(Number(unit.minNights) || 1, sync.kwentraMinNights(unit));
  // Guests may book only the combinations that fit the unit's guest limit.
  const occupancies = capOccupancies(rest.occupancies, unit.maxGuests);
  return { ...rest, occupancies, minNights, roomOnly: pms.isRoomOnly(unit), currency: 'USD', offer: offerFor(unit, offers) };
}

function matchesFilters(listing, params = {}) {
  const { destination, compound, region, city, unitType, propertyType, guests, beds, q, featured } = params;

  if (featured === true || featured === 'true') {
    if (!listing.featured) return false;
  }
  if (destination && listing.destinationId !== destination && listing.destination !== destination) {
    return false;
  }
  if (compound && listing.compoundId !== compound && listing.compound !== compound) {
    return false;
  }
  if (region && listing.region !== region) return false;
  if (city && listing.city !== city) return false;
  if (unitType && listing.unitType !== unitType) return false;
  if (propertyType && propertyType !== 'All' && listing.propertyType !== propertyType) {
    return false;
  }
  if (guests) {
    const cap = Number(listing.maxGuests) || occupancyMax(listing.occupancies) || 0;
    if (cap < Number(guests)) return false;
  }
  if (beds) {
    const n = Number(beds);
    if (n >= 5) {
      if (listing.bedrooms < 5) return false;
    } else if (listing.bedrooms < n) {
      return false;
    }
  }
  if (q) {
    const hay = [
      listing.title,
      listing.compound,
      listing.destination,
      listing.city,
      listing.region,
      listing.unitType,
      listing.brand,
    ]
      .join(' ')
      .toLowerCase();
    if (!hay.includes(String(q).toLowerCase())) return false;
  }
  return true;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

router.get(
  '/',
  wrap(async (req, res) => {
    const featuredOnly = req.query.featured === true || req.query.featured === 'true';
    // Kwentra details reach the store via the background sync, so listings never wait on the PMS
    let items = [...(await publicCatalog())];
    items.sort(byOrder(featuredOnly ? 'homeOrder' : 'searchOrder'));

    const offers = await liveOffers();
    items = items.filter((l) => matchesFilters(l, req.query));
    // With dates chosen, stays that are sold out (or closed) on any night of the stay are left out.
    const { checkIn, checkOut } = req.query;
    if (ISO_DAY.test(String(checkIn || '')) && ISO_DAY.test(String(checkOut || '')) && checkOut > checkIn) {
      const gone = await sync.unavailableUnitIds(items, String(checkIn), String(checkOut)).catch(() => new Set());
      if (gone.size) items = items.filter((l) => !gone.has(l.id));
    }
    if (featuredOnly) items = items.filter((l) => l.featured);
    if (req.query.offer) {
      // An offer that has ended (or never existed) shows no stays rather than everything
      const offer = offers.find((o) => o.id === String(req.query.offer));
      items = offer ? items.filter((l) => offerIncludes(offer, l)) : [];
    }

    const total = items.length;
    const limit = req.query.limit ? Number(req.query.limit) : items.length;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const full = req.query.full === '1' || req.query.full === 'true';
    const stats = await reviewStatsCached();
    items = items.slice(offset, offset + limit).map((l) => withStats(full ? publicUnit(l, offers) : listUnit(l, offers), stats));
    res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    res.json({ items, total });
  })
);

/** The most guests any published stay takes: the top of the guest pickers in the search bars. */
router.get(
  '/guest-limit',
  wrap(async (_req, res) => {
    const items = await publicCatalog();
    const maxGuests = items.reduce((max, l) => Math.max(max, Number(l.maxGuests) || occupancyMax(l.occupancies) || 0), 0);
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600');
    res.json({ maxGuests: maxGuests || 16 });
  })
);

router.get(
  '/:slug/availability',
  wrap(async (req, res) => {
    const item = await findUnit(req.params.slug);
    if (!item?.live) {
      return res.status(404).json({ error: 'Listing not found' });
    }
    const { from, to } = resolveWindow(req.query);
    let avail;
    try {
      avail = await sync.blockedNights(item, { from, to });
    } catch (err) {
      console.warn('[availability]', item.slug, err.message);
      avail = { source: 'kwentra-unreachable', blocked: [], checkoutDates: [] };
    }
    res.set('Cache-Control', 'no-store');
    res.json({
      id: item.id,
      slug: item.slug,
      source: avail.source,
      from,
      to,
      blocked: (avail.blocked || []).map((b) => (typeof b === 'string' ? { date: b } : b)),
      checkout_dates: avail.checkoutDates || [],
    });
  })
);

router.get(
  '/:slug/pricing',
  wrap(async (req, res) => {
    const item = await findUnit(req.params.slug);
    if (!item?.live) {
      return res.status(404).json({ error: 'Listing not found' });
    }
    const { from, to } = resolveWindow(req.query);
    let avail;
    try {
      avail = await sync.pullAvailability(item, {
        from,
        to,
        adults: Number(req.query.adults) || 2,
        children: Number(req.query.children) || 0,
      });
    } catch (err) {
      console.warn('[pricing]', item.slug, err.message);
      avail = { source: 'kwentra-unreachable', prices: {}, currency: 'USD' };
    }
    const { rows } = buildPricing(item, from, to);
    res.set('Cache-Control', 'no-store');
    res.json({
      id: item.id,
      slug: item.slug,
      source: avail.source,
      from,
      to,
      currency: 'USD',
      prices: avail.prices || {},
      occupancy: avail.occupancy || {},
      roPrices: avail.roPrices || {},
      roOccupancy: avail.roOccupancy || {},
      occupancies: normalizeOccupancies(item.occupancies),
      rows,
    });
  })
);

/** Live adult/child combinations for this room type. Guests may only book one of these. */
router.get(
  '/:slug/occupancy',
  wrap(async (req, res) => {
    const item = await findUnit(req.params.slug);
    if (!item?.live) return res.status(404).json({ error: 'Listing not found' });
    const read = await sync.readOccupancy(item);
    if (read.source === 'kwentra' && JSON.stringify(read.occupancies) !== JSON.stringify(normalizeOccupancies(item.occupancies))) {
      updateUnit(item.id, { occupancies: read.occupancies }).catch((err) => console.warn('[occupancy] save failed', err.message));
    }
    // The guest limit is the website's; Kwentra's combinations above it are not offered.
    const maxGuests = Number(item.maxGuests) || occupancyMax(read.occupancies) || 2;
    const occupancies = capOccupancies(read.occupancies, maxGuests);
    res.set('Cache-Control', 'no-store');
    res.json({ slug: item.slug, source: read.source, occupancies, maxGuests });
  })
);

router.get(
  '/:slug',
  wrap(async (req, res) => {
    const item = await findUnit(req.params.slug);
    if (!item?.live) {
      return res.status(404).json({ error: 'Listing not found' });
    }
    const [compound, offers] = await Promise.all([item.compoundId ? findCompound(item.compoundId) : null, liveOffers()]);
    const unit = await withGuestReviews(publicUnit(item, offers));
    res.json({ item: { ...unit, property: compound ? publicProperty(compound) : null } });
  })
);

module.exports = router;
