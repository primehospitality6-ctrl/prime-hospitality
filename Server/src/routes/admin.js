const { Router } = require('express');
const {
  getDashboard,
  listSlides,
  createSlide,
  updateSlide,
  deleteSlide,
  reorderSlides,
  listDestinations,
  createDestination,
  updateDestination,
  deleteDestination,
  reorderDestinations,
  listBookings,
  listCompounds,
  createCompound,
  updateCompound,
  deleteCompound,
  reorderCompounds,
  listUnits,
  findUnit,
  createUnit,
  updateUnit,
  deleteUnit,
  reorderHomeUnits,
  reorderSearchUnits,
  getSettings,
  saveSettings,
  getContent,
  saveContent,
  getSite,
  saveSite,
  usingDatabase,
} = require('../lib/cmsStore');
const { getAdminCredentials, signAdminToken, requireAdmin } = require('../middleware/adminAuth');
const {
  upload,
  attachCloudinaryUrls,
  setCloudinaryFolder,
  isCloudinaryConfigured,
  FOLDER_SLIDESHOW,
  FOLDER_COMPOUNDS,
  FOLDER_SITE,
} = require('../config/cloudinary');

const router = Router();

const FOLDER_MAP = {
  slideshow: FOLDER_SLIDESHOW,
  compounds: FOLDER_COMPOUNDS,
  destinations: FOLDER_COMPOUNDS,
  site: FOLDER_SITE,
};

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

router.post('/auth/login', (req, res) => {
  const { username, email, password } = req.body || {};
  const creds = getAdminCredentials();
  if (
    String(username ?? email ?? '')
      .toLowerCase()
      .trim() !== creds.username ||
    String(password || '') !== creds.password
  ) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  const token = signAdminToken({ username: creds.username });
  res.json({
    token,
    user: { username: creds.username, role: 'admin', name: 'Prime Admin' },
  });
});

router.get('/auth/me', requireAdmin, (req, res) => {
  res.json({
    user: { username: req.admin.username || req.admin.email, role: 'admin', name: 'Prime Admin' },
  });
});

router.post(
  '/drive/folder-images',
  requireAdmin,
  wrap(async (req, res) => {
    const { listFolderImages } = require('../lib/googleDrive');
    const url = req.body?.url || req.body?.folderUrl || '';
    const result = await listFolderImages(url);
    res.json(result);
  })
);

router.post(
  '/upload',
  requireAdmin,
  (req, res, next) => {
    const folderKey = String(req.query.folder || req.body?.folder || 'site').toLowerCase();
    if (folderKey === 'units') {
      return res.status(400).json({
        error: 'Unit photos must use a Google Drive folder link — Cloudinary is not used for units.',
      });
    }
    const folder = FOLDER_MAP[folderKey] || FOLDER_SITE;
    setCloudinaryFolder(folder)(req, res, next);
  },
  upload.single('file'),
  attachCloudinaryUrls,
  (req, res) => {
    if (!req.file?.secure_url) {
      return res.status(400).json({
        error: isCloudinaryConfigured()
          ? 'Upload failed'
          : 'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.',
      });
    }
    // A small photo comes back as its AI-upscaled link (see services/photoEnhance)
    const { enhanceUploaded } = require('../services/photoEnhance');
    res.status(201).json({
      url: enhanceUploaded({ url: req.file.secure_url, width: req.file.width, height: req.file.height }),
      public_id: req.file.cloudinary_public_id,
    });
  }
);

router.get(
  '/dashboard',
  requireAdmin,
  wrap(async (_req, res) => {
    const dash = await getDashboard();
    res.json({
      ...dash,
      cloudinaryConfigured: isCloudinaryConfigured(),
      databaseConfigured: usingDatabase(),
      storage: {
        database: usingDatabase() ? 'postgres' : 'json',
        unitPhotos: 'google-drive',
        otherPhotos: 'cloudinary',
      },
    });
  })
);

/* ——— Slideshow (Cloudinary images) ——— */

/** Internal path or http(s) URL only — never javascript:/data: */
function slideLink(value) {
  const v = String(value ?? '').trim().slice(0, 1000);
  if (!v) return '';
  if (v.startsWith('/') && !v.startsWith('//')) return v;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
}

router.get(
  '/slideshow',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ items: await listSlides() });
  })
);

router.post(
  '/slideshow',
  requireAdmin,
  wrap(async (req, res) => {
    const { image, alt = '', href = '', enabled = true } = req.body || {};
    if (!image) return res.status(400).json({ error: 'image is required' });
    await createSlide({ image, alt, href: slideLink(href), enabled });
    res.status(201).json({ items: await listSlides() });
  })
);

router.patch(
  '/slideshow/reorder',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    res.json({ items: await reorderSlides(ids) });
  })
);

router.patch(
  '/slideshow/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const { image, alt, href, enabled } = req.body || {};
    const item = await updateSlide(req.params.id, {
      ...(image !== undefined ? { image } : {}),
      ...(alt !== undefined ? { alt } : {}),
      ...(href !== undefined ? { href: slideLink(href) } : {}),
      ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
    });
    if (!item) return res.status(404).json({ error: 'Slide not found' });
    res.json({ item });
  })
);

router.delete(
  '/slideshow/:id',
  requireAdmin,
  wrap(async (req, res) => {
    res.json({ items: await deleteSlide(req.params.id) });
  })
);

/**
 * Destinations and properties have a name in English and in Arabic, both required. A save that
 * changes either name checks both (the record's saved value counts for the one not sent).
 */
const ARABIC_LETTERS = /[\u0600-\u06FF]/;
function nameError(body, current, what) {
  const touches = !current || body.name !== undefined || body.nameAr !== undefined;
  if (!touches) return '';
  const en = String(body.name !== undefined ? body.name : current?.name || '').trim();
  const ar = String(body.nameAr !== undefined ? body.nameAr : current?.nameAr || '').trim();
  if (!en) return `Write the ${what} name in English.`;
  if (ARABIC_LETTERS.test(en) || !/[A-Za-z]/.test(en)) return `The English name of the ${what} must be in English letters.`;
  if (!ar) return `Write the ${what} name in Arabic.`;
  if (!ARABIC_LETTERS.test(ar)) return `The Arabic name of the ${what} must be in Arabic letters.`;
  return '';
}
const cleanNames = (body) => {
  if (typeof body.name === 'string') body.name = body.name.trim();
  if (typeof body.nameAr === 'string') body.nameAr = body.nameAr.trim();
  return body;
};
const namesChanged = (before, after) => require('../services/customNames').changed(before, after).catch(() => {});

/* ——— Destinations (top of the inventory layering) ——— */
router.get(
  '/destinations',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ items: await listDestinations() });
  })
);

router.post(
  '/destinations',
  requireAdmin,
  wrap(async (req, res) => {
    const body = cleanNames(req.body || {});
    const problem = nameError(body, null, 'destination');
    if (problem) return res.status(400).json({ error: problem });
    // Added by hand: the Kwentra sync must never remove it, even before anything is in it.
    const item = await createDestination({ ...body, createdBy: 'admin' });
    await namesChanged(null, item);
    res.status(201).json({ item });
  })
);

router.patch(
  '/destinations/reorder',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    res.json({ items: await reorderDestinations(ids) });
  })
);

router.patch(
  '/destinations/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const body = cleanNames(req.body || {});
    const current = (await listDestinations()).find((d) => d.id === req.params.id);
    if (!current) return res.status(404).json({ error: 'Destination not found' });
    const problem = nameError(body, current, 'destination');
    if (problem) return res.status(400).json({ error: problem });
    const item = await updateDestination(req.params.id, body);
    if (!item) return res.status(404).json({ error: 'Destination not found' });
    await namesChanged(current, item);
    res.json({ item });
  })
);

router.delete(
  '/destinations/:id',
  requireAdmin,
  wrap(async (req, res) => {
    res.json({ items: await deleteDestination(req.params.id) });
  })
);

/* ——— Bookings (website booking engine → PMS fields) ——— */
router.get(
  '/bookings',
  requireAdmin,
  wrap(async (_req, res) => {
    const { toPmsRows, PMS_FIELDS } = require('../lib/pms');
    const items = await require('../services/paymentService').expireUnpaidBookings(await listBookings());
    res.json({
      fields: PMS_FIELDS,
      items: items.map((b) => ({ ...b, pms: toPmsRows(b) })),
    });
  })
);

/**
 * Reconciliation: one row per paid website booking — the Paymob transaction, and where its money was
 * put in Kwentra (property, tenant, reservation, account). Matches the Paymob payout line by line.
 * ?from=YYYY-MM-DD&to=YYYY-MM-DD (booking date, both optional).
 */
router.get(
  '/payments/export',
  requireAdmin,
  wrap(async (req, res) => {
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from || '')) ? String(req.query.from) : '';
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to || '')) ? String(req.query.to) : '';
    const [bookings, compounds] = await Promise.all([listBookings(), listCompounds()]);
    const tenantOf = new Map(compounds.map((c) => [c.id, String(c.kwentraTenantId || '').trim()]));
    const rows = bookings
      .filter((b) => b.paymentStatus === 'paid')
      .filter((b) => {
        const day = String(b.createdAt || '').slice(0, 10);
        return (!from || day >= from) && (!to || day <= to);
      })
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    const header = [
      'Booked at', 'Voucher', 'Paymob transaction ID', 'Paymob order ref', 'Paymob integration', 'Charged (EGP)',
      'Rate amount', 'Rate currency', 'Exchange rate', 'Property', 'Unit', 'Kwentra tenant', 'Kwentra reservation',
      'Kwentra account', 'Guest', 'Arrival', 'Departure', 'Needs attention',
    ];
    const csvCell = (v) => {
      const s = v == null ? '' : String(v);
      // Leading = + - @ would run as a formula in Excel.
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [header, ...rows.map((b) => [
      b.createdAt, b.voucherNumber, b.paymentTransactionId, b.externalRef, b.paidIntegrationId || b.paymobIntegrationId,
      b.chargeCurrency === 'EGP' ? b.chargeAmount : '', b.rateAmount, b.rateCurrency, b.fxRate, b.property, b.roomType,
      tenantOf.get(b.propertyId) || '', b.kwentraReservationId, b.kwentraAccountId, b.primaryGuestName, b.arrivalDate,
      b.departureDate, b.kwentraIssue,
    ])].map((cols) => cols.map(csvCell).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="website-payments${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv"`);
    res.send(`﻿${lines.join('\r\n')}\r\n`);
  })
);

/**
 * Each property: its Kwentra tenant, its Paymob integration, whether that integration works, whether
 * the property is shown on the website, and the Kwentra "Paymob" department its payments post to.
 * ?verify=1 checks every integration with Paymob now (unpaid 1 EGP sessions, nothing is charged) and
 * shows or hides properties by the result.
 */
router.get(
  '/paymob/integrations',
  requireAdmin,
  wrap(async (req, res) => {
    const sync = require('../services/kwentraSync');
    const gate = require('../services/paymobGate');
    const verify = req.query.verify === '1' || req.query.verify === 'true';
    await gate.refresh();
    const checked = verify ? await gate.checkIntegrations({ force: true }) : null;
    const items = [];
    for (const row of gate.report()) {
      const department = row.tenantId ? await sync.paymobDepartment(row.tenantId) : { id: '', reason: 'no Kwentra tenant' };
      items.push({
        ...row,
        kwentraDepartment: department.id ? `${department.id} ${department.name || ''}`.trim() : '',
        kwentraDepartmentProblem: department.id ? '' : department.reason || '',
      });
    }
    res.json({
      perPropertyIntegrations: gate.gateActive(),
      shown: items.filter((i) => i.shown).length,
      hidden: items.filter((i) => !i.shown).length,
      checked: checked?.checked ?? null,
      items,
    });
  })
);

/* ——— Properties / compounds (Cloudinary cover images) ——— */
router.get(
  '/compounds',
  requireAdmin,
  wrap(async (_req, res) => {
    const gate = require('../services/paymobGate');
    const items = await listCompounds();
    // Why a property is off the website: no working Paymob integration of its own.
    res.json({ items: items.map((c) => ({ ...c, paymentBlocked: gate.blockReason(c) })) });
  })
);

router.post(
  '/compounds',
  requireAdmin,
  wrap(async (req, res) => {
    const body = cleanNames(req.body || {});
    const problem = nameError(body, null, 'property');
    if (problem) return res.status(400).json({ error: problem });
    const photoWarning = await fillDrivePhotos(body);
    const item = await createCompound(body);
    await namesChanged(null, item);
    require('../services/photoEnhance').enhanceInBackground('compound', item?.id, []);
    res.status(201).json({ item, photoWarning });
  })
);

router.patch(
  '/compounds/reorder',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    res.json({ items: await reorderCompounds(ids) });
  })
);

router.patch(
  '/compounds/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const body = cleanNames(req.body || {});
    const current = (await listCompounds()).find((c) => c.id === req.params.id);
    if (!current) return res.status(404).json({ error: 'Compound not found' });
    const problem = nameError(body, current, 'property');
    if (problem) return res.status(400).json({ error: problem });
    // A Drive folder link saved without photos loads them, like a unit's gallery
    const photoWarning = await fillDrivePhotos(body, current);
    const item = await updateCompound(req.params.id, body);
    if (!item) return res.status(404).json({ error: 'Compound not found' });
    await namesChanged(current, item);
    // New photos: small ones upscaled, broken ones removed (in the background)
    require('../services/photoEnhance').enhanceInBackground('compound', item.id, [current.image, ...(current.images || [])]);
    res.json({ item, photoWarning });
  })
);

router.delete(
  '/compounds/:id',
  requireAdmin,
  wrap(async (req, res) => {
    res.json({ items: await deleteCompound(req.params.id) });
  })
);

/* ——— Guest reviews ——— */

router.get(
  '/reviews',
  requireAdmin,
  wrap(async (req, res) => {
    const store = require('../lib/cmsStore');
    res.json({ items: await store.listReviews({ unitId: req.query.unitId ? String(req.query.unitId) : undefined }) });
  })
);

/** Show or hide one review on the website */
router.patch(
  '/reviews/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const store = require('../lib/cmsStore');
    if (typeof req.body?.published !== 'boolean') return res.status(400).json({ error: 'published (true/false) is required' });
    const item = await store.setReviewPublished(req.params.id, req.body.published);
    if (!item) return res.status(404).json({ error: 'Review not found' });
    res.json({ item });
  })
);

/* ——— Units (Google Drive galleries) ——— */

/**
 * When a Drive folder link is saved without photos, load them from the folder so the unit
 * can pass the completeness check. Never blocks the save — returns a warning instead.
 */
async function fillDrivePhotos(body, current = null) {
  const url = String(body.driveFolderUrl ?? current?.driveFolderUrl ?? '').trim();
  const currentImages = current?.images || [];
  const images = Array.isArray(body.images) ? body.images : currentImages;
  const folderChanged = body.driveFolderUrl !== undefined && url !== String(current?.driveFolderUrl || '').trim();
  // Photos picked in this save (e.g. "Load photos" in the editor) win over an automatic reload
  const freshPhotos = images.length && JSON.stringify(images) !== JSON.stringify(currentImages);
  if (!url || freshPhotos || (images.length && !folderChanged)) return null;
  try {
    const { listFolderImages } = require('../lib/googleDrive');
    const { urls = [], removed = [] } = await listFolderImages(url);
    if (!urls.length) return 'The Google Drive folder has no photos (or is not shared publicly).';
    body.images = urls;
    if (removed.length) {
      return `${removed.length} damaged photo${removed.length === 1 ? ' was' : 's were'} left out: ${removed.map((r) => r.name).join(', ')}.`;
    }
    return null;
  } catch (err) {
    return `Could not load photos from the Drive folder: ${err.message}`;
  }
}
router.get(
  '/units',
  requireAdmin,
  wrap(async (_req, res) => {
    const units = await listUnits();
    const { sortBy } = require('../lib/cmsStore');
    res.json({
      items: sortBy(units, 'searchOrder'),
      home: sortBy(
        units.filter((u) => u.featured),
        'homeOrder'
      ),
    });
  })
);

router.post(
  '/units',
  requireAdmin,
  wrap(async (req, res) => {
    const body = req.body || {};
    if (!body.title) return res.status(400).json({ error: 'title is required' });
    const photoWarning = await fillDrivePhotos(body);
    const item = await createUnit(body);
    const sync = require('../services/kwentraSync');
    const kw = await sync.pushUnitEdit(item);
    res.status(201).json({ item, kwentra: kw, photoWarning });
  })
);

router.patch(
  '/units/reorder-home',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    res.json({ items: await reorderHomeUnits(ids) });
  })
);

router.patch(
  '/units/reorder-search',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = req.body?.ids;
    if (!Array.isArray(ids)) return res.status(400).json({ error: 'ids array required' });
    res.json({ items: await reorderSearchUnits(ids) });
  })
);

/** Website-only flags in bulk (visibility / homepage) — nothing that belongs to the PMS */
const BULK_UNIT_FIELDS = ['published', 'featured'];

router.patch(
  '/units/bulk',
  requireAdmin,
  wrap(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 500) : [];
    const patch = Object.fromEntries(
      BULK_UNIT_FIELDS.filter((k) => typeof req.body?.patch?.[k] === 'boolean').map((k) => [k, req.body.patch[k]])
    );
    if (!ids.length || !Object.keys(patch).length) {
      return res.status(400).json({ error: 'ids and a published/featured patch are required' });
    }
    let updated = 0;
    for (const id of ids) {
      if (await updateUnit(id, patch)) updated += 1;
    }
    res.json({ updated });
  })
);

router.patch(
  '/units/:id',
  requireAdmin,
  wrap(async (req, res) => {
    const sync = require('../services/kwentraSync');
    const body = req.body || {};
    const current = await findUnit(req.params.id);
    if (!current) return res.status(404).json({ error: 'Unit not found' });
    const photoWarning = await fillDrivePhotos(body, current);
    const result = await sync.saveUnitWithSync(req.params.id, body);
    if (!result.unit) return res.status(404).json({ error: 'Unit not found' });
    res.json({ item: result.unit, kwentra: result.kwentra, photoWarning });
  })
);

router.delete(
  '/units/:id',
  requireAdmin,
  wrap(async (req, res) => {
    res.json({ items: await deleteUnit(req.params.id) });
  })
);

/* ——— Kwentra sync (PMS → website store) ——— */
router.get(
  '/kwentra/status',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json(await require('../services/kwentraSync').syncStatus());
  })
);

router.post(
  '/kwentra/sync',
  requireAdmin,
  wrap(async (_req, res) => {
    const report = await require('../services/kwentraSync').syncFromKwentra();
    if (report?.reason === 'already_running') return res.status(409).json(report);
    if (report?.reason === 'not_configured') return res.status(503).json(report);
    res.json(report);
  })
);

router.get(
  '/settings',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ settings: await getSettings() });
  })
);

router.put(
  '/settings',
  requireAdmin,
  wrap(async (req, res) => {
    res.json({ settings: await saveSettings(req.body || {}) });
  })
);

/* ——— Website content (pages, homepage, business info, announcement, SEO) ——— */
router.get(
  '/site',
  requireAdmin,
  wrap(async (_req, res) => {
    res.json({ site: await getSite() });
  })
);

router.put(
  '/site',
  requireAdmin,
  wrap(async (req, res) => {
    const body = req.body || {};
    const { SECTIONS } = require('../lib/siteContent');
    if (!SECTIONS.some((k) => body[k] !== undefined)) {
      return res.status(400).json({ error: `Send at least one of: ${SECTIONS.join(', ')}` });
    }
    res.json({ site: await saveSite(body) });
  })
);

/* ——— Booking confirmation email: preview with the choices being edited ——— */
router.post(
  '/email-preview/confirmation',
  requireAdmin,
  wrap(async (req, res) => {
    const { previewConfirmation } = require('../services/emailService');
    const show = req.body?.show && typeof req.body.show === 'object' ? req.body.show : undefined;
    res.json(await previewConfirmation({ locale: req.body?.locale, show }));
  })
);

/* ——— Guest page lists: FAQs, trust points, partners ——— */
router.get(
  '/content',
  requireAdmin,
  wrap(async (_req, res) => {
    const { faqs = [], trustPoints = [], partners = [] } = await getContent();
    res.json({ content: { faqs, trustPoints, partners } });
  })
);

router.put(
  '/content',
  requireAdmin,
  wrap(async (req, res) => {
    const { faqs = [], trustPoints = [], partners = [] } = await saveContent(req.body || {});
    res.json({ content: { faqs, trustPoints, partners } });
  })
);

module.exports = router;
