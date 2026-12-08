/**
 * Sharper photos outside the units (2026-12-08): property covers and galleries, slides and images in the
 * site settings. Unit photos are left exactly as uploaded. Photos whose original is small (under 1,200 px on the long side) look
 * blurry on large screens. Each one is served through Cloudinary's AI upscale (e_upscale, 4×):
 *  - a photo already in Cloudinary gets e_upscale in its link;
 *  - a small Google Drive photo is copied to Cloudinary once, then upscaled the same way.
 * Photos Google cannot open at all are taken out of the gallery. Runs once (data_patches).
 */

const store = require('../lib/cmsStore');
const { cloudinary, isCloudinaryConfigured } = require('../config/cloudinary');
const { brokenReason } = require('../lib/googleDrive');

// v2: photos outside the units only (unit photos stay as uploaded)
const PATCH_ID = 'photo-enhance-outside-units-2026-12-08';
const SMALL = 1200; // long side, px
const FOLDER = 'prime-hospitality/enhanced';

const driveId = (url) => /lh3\.googleusercontent\.com\/d\/([\w-]+)/.exec(String(url))?.[1] || null;
const isCloudinary = (url) => /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(String(url));
const isUpscaled = (url) => /\/upload\/(?:[^/]+\/)*e_upscale\b/.test(String(url));

/** Width × height from the first bytes of a JPEG or PNG. */
function imageSize(buf) {
  if (!buf || buf.length < 24) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    }
    i += 2 + length;
  }
  return null;
}

/** The link to the photo as it was uploaded (no resizing). */
function originalLink(url) {
  const id = driveId(url);
  if (id) return `https://lh3.googleusercontent.com/d/${id}=s0`;
  if (isCloudinary(url)) return url.replace(/\/upload\/(?:[^/]+\/)*?(?=v\d+\/)/, '/upload/');
  return null;
}

async function originalSize(url) {
  const link = originalLink(url);
  if (!link) return null;
  try {
    const res = await fetch(link, { headers: { Range: 'bytes=0-131071' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    return imageSize(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

/** e_upscale first, so any resizing the site adds later works on the sharp version. */
function upscaled(url) {
  return isUpscaled(url) ? url : url.replace('/upload/', '/upload/e_upscale/');
}

// The sizes the website asks for (Client/src/utils/img.js DEFAULT_WIDTHS and gallery thumbnails)
const SITE_WIDTHS = [200, 400, 480, 640, 768, 960, 1080, 1440, 1920];

/** The same link the website builds for one width. */
function sizedLink(url, width) {
  return url.replace(/\/upload\/((?:[a-z]{1,3}_[^/]+\/)*)/, (_m, existing) => `/upload/${existing}f_auto,q_auto,c_limit,w_${width}/`);
}

/**
 * Cloudinary answers 423 ("processing") the first time an upscaled size is asked for. Ask for every
 * size the website uses now, until each is ready, so no guest ever waits on one.
 */
async function warm(url) {
  for (const link of [url, ...SITE_WIDTHS.map((w) => sizedLink(url, w))]) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const res = await fetch(link, { signal: AbortSignal.timeout(60000) }).catch(() => null);
      await res?.arrayBuffer().catch(() => null);
      if (res?.ok) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

/** Copy a Drive photo into Cloudinary (by link; Cloudinary downloads it) and return its upscaled link. */
async function copyDriveToCloudinary(url) {
  const id = driveId(url);
  const result = await cloudinary.uploader.upload(`https://lh3.googleusercontent.com/d/${id}=s0`, {
    folder: FOLDER,
    public_id: `drive-${id}`,
    overwrite: false,
    resource_type: 'image',
    type: 'upload',
  });
  return upscaled(result.secure_url);
}

/**
 * What to do with one photo: { url } (keep, maybe a sharper link), or { drop: reason }.
 * `cache` avoids doing the same photo twice (photos are shared between units).
 */
async function improve(url, cache, report) {
  if (cache.has(url)) return cache.get(url);
  let out = { url };
  const id = driveId(url);
  const size = await originalSize(url);
  if (!size && id) {
    const reason = await brokenReason(id);
    if (reason) {
      out = { drop: reason };
      report.dropped.push(url);
    }
  } else if (size && Math.max(size.w, size.h) < SMALL) {
    try {
      if (isCloudinary(url)) out = { url: upscaled(url) };
      else if (id) out = { url: await copyDriveToCloudinary(url) };
      if (out.url !== url) {
        await warm(out.url);
        report.enhanced.push(`${size.w}x${size.h} ${url}`);
      }
    } catch (err) {
      report.failed.push(`${url}: ${err.message}`);
    }
  }
  cache.set(url, out);
  return out;
}

async function pool(items, limit, fn) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        await fn(items[i]);
      }
    })
  );
}

/** Every photo link inside the site settings (brand images, page heroes, …), with how to replace it. */
function siteImageLinks(site) {
  const found = new Set();
  const walk = (v) => {
    if (typeof v === 'string') {
      if (isCloudinary(v) || driveId(v)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(site);
  return [...found];
}

function replaceDeep(value, map) {
  if (typeof value === 'string') return map.has(value) ? map.get(value) : value;
  if (Array.isArray(value)) return value.map((v) => replaceDeep(v, map));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, replaceDeep(v, map)]));
  return value;
}

/**
 * Unit photos are left exactly as uploaded: any unit photo that got an upscaled copy goes back to its
 * Google Drive original.
 */
async function restoreUnitOriginals(report) {
  for (const unit of await store.listUnits()) {
    const images = (unit.images || []).map((src) => {
      const m = /prime-hospitality\/enhanced\/drive-([\w-]+)/.exec(String(src));
      return m ? `https://lh3.googleusercontent.com/d/${m[1]}=w2000` : src;
    });
    if (JSON.stringify(images) !== JSON.stringify(unit.images || [])) {
      await store.updateUnit(unit.id, { images }).catch((err) => report.failed.push(`${unit.slug}: ${err.message}`));
      report.restored += 1;
    }
  }
}

/** Photos outside the units only: property covers and galleries, slides, and images in the site settings. */
async function enhanceSmallPhotos({ force = false } = {}) {
  if (!force && (await store.isDataPatchApplied(PATCH_ID).catch(() => false))) return { id: PATCH_ID, skipped: true };
  if (!isCloudinaryConfigured()) return { id: PATCH_ID, skipped: true, reason: 'Cloudinary not configured' };
  const report = { enhanced: [], dropped: [], failed: [], restored: 0 };
  const cache = new Map();
  await restoreUnitOriginals(report);

  const compounds = await store.listCompounds();
  const slides = await store.listSlides().catch(() => []);
  const site = await store.getSite().catch(() => null);
  const all = new Set();
  for (const c of compounds) [c.image, ...(c.images || [])].filter(Boolean).forEach((u) => all.add(u));
  for (const sl of slides) if (sl.image) all.add(sl.image);
  for (const u of siteImageLinks(site || {})) all.add(u);
  await pool([...all], 6, (url) => improve(url, cache, report));

  const swap = (list) => (list || []).map((u) => cache.get(u) || { url: u }).filter((r) => !r.drop).map((r) => r.url);
  for (const c of compounds) {
    const image = c.image ? cache.get(c.image)?.url || c.image : c.image;
    const images = swap(c.images);
    if (image !== c.image || JSON.stringify(images) !== JSON.stringify(c.images || [])) {
      await store.updateCompound(c.id, { image, images }).catch((err) => report.failed.push(`${c.id}: ${err.message}`));
    }
  }
  for (const sl of slides) {
    const better = sl.image && cache.get(sl.image)?.url;
    if (better && better !== sl.image) await store.updateSlide(sl.id, { image: better }).catch((err) => report.failed.push(`slide ${sl.id}: ${err.message}`));
  }
  if (site) {
    // Only sharper links are swapped in the site settings (nothing is removed there)
    const map = new Map([...cache].filter(([u, r]) => r.url && r.url !== u).map(([u, r]) => [u, r.url]));
    const changed = {};
    for (const [section, value] of Object.entries(site)) {
      const next = replaceDeep(value, map);
      if (JSON.stringify(next) !== JSON.stringify(value)) changed[section] = next;
    }
    if (Object.keys(changed).length) await store.saveSite(changed).catch((err) => report.failed.push(`site: ${err.message}`));
  }

  await store.markDataPatchApplied(PATCH_ID, { enhanced: report.enhanced.length, dropped: report.dropped.length, restored: report.restored, failed: report.failed.length });
  console.log(`[photos] ${PATCH_ID}: ${report.enhanced.length} small photo(s) upscaled outside the units, ${report.dropped.length} broken removed, ${report.restored} unit gallery(ies) back to their originals, ${report.failed.length} failed`);
  if (report.failed.length) console.warn('[photos] failed:', report.failed.slice(0, 20).join(' | '));
  return { id: PATCH_ID, ...report };
}

/* ——— New photos, as they are added ——— */

// Photos already looked at since the server started (shared by every save)
const seen = new Map();
const running = new Set();

const photosOf = (kind, record) => (kind === 'unit' ? record?.images || [] : [record?.image, ...(record?.images || [])]).filter(Boolean);

async function findRecord(kind, id) {
  if (kind === 'unit') return store.findUnit(id);
  return (await store.listCompounds()).find((c) => c.id === id) || null;
}

/**
 * After a property is saved (never a unit): its photos that were not there before are checked, small ones
 * are upscaled and broken ones removed. Runs in the background so saving stays instant; the record
 * is read again before changing it, so edits made meanwhile are kept.
 */
async function enhanceNewPhotos(kind, id, before = []) {
  // Unit photos stay exactly as uploaded
  if (kind === 'unit' || !isCloudinaryConfigured() || !id) return null;
  const key = `${kind}:${id}`;
  if (running.has(key)) return null;
  running.add(key);
  try {
    const known = new Set(before.filter(Boolean));
    const record = await findRecord(kind, id);
    const fresh = photosOf(kind, record).filter((u) => !known.has(u) && !isUpscaled(u));
    if (!fresh.length) return null;
    const report = { enhanced: [], dropped: [], failed: [] };
    await pool(fresh, 4, (url) => improve(url, seen, report));
    if (!report.enhanced.length && !report.dropped.length) return report;

    const latest = await findRecord(kind, id);
    if (!latest) return report;
    const swap = (list) => (list || []).map((u) => seen.get(u) || { url: u }).filter((r) => !r.drop).map((r) => r.url);
    const patch = { images: swap(latest.images) };
    if (kind === 'compound' && latest.image) {
      const cover = seen.get(latest.image);
      patch.image = cover?.drop ? patch.images[0] || latest.image : cover?.url || latest.image;
    }
    if (kind === 'unit') await store.updateUnit(id, patch);
    else await store.updateCompound(id, patch);
    console.log(`[photos] ${key}: ${report.enhanced.length} new small photo(s) upscaled, ${report.dropped.length} broken removed`);
    return report;
  } catch (err) {
    console.warn(`[photos] ${key}: ${err.message}`);
    return null;
  } finally {
    running.delete(key);
  }
}

/** Fire and forget, for the admin routes. */
function enhanceInBackground(kind, id, before = []) {
  setImmediate(() => enhanceNewPhotos(kind, id, before).catch(() => null));
}

/**
 * A photo just uploaded to Cloudinary (admin upload button): small ones get the upscaled link straight
 * away; the sizes are prepared in the background (the website shows the original until they are).
 */
function enhanceUploaded({ url, width, height }) {
  if (!url || !width || !height || Math.max(width, height) >= SMALL || !isCloudinary(url)) return url;
  const better = upscaled(url);
  setImmediate(() => warm(better).catch(() => null));
  return better;
}

/**
 * Unit photos back to their Drive originals, on its own (2026-12-08). The first run of the upscale (which
 * still included units) finished on the old server after the new one had already checked, so units kept
 * upscaled copies. Waits a few minutes so a server still running during a deploy has stopped.
 */
const RESTORE_PATCH_ID = 'unit-photos-originals-2026-12-08';

async function restoreUnitPhotos({ force = false, delayMs = 5 * 60 * 1000 } = {}) {
  if (!force && (await store.isDataPatchApplied(RESTORE_PATCH_ID).catch(() => false))) return { id: RESTORE_PATCH_ID, skipped: true };
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  const report = { restored: 0, failed: [] };
  await restoreUnitOriginals(report);
  await store.markDataPatchApplied(RESTORE_PATCH_ID, { restored: report.restored, failed: report.failed.length });
  console.log(`[photos] ${RESTORE_PATCH_ID}: ${report.restored} unit gallery(ies) back to their original photos`);
  return { id: RESTORE_PATCH_ID, ...report };
}

module.exports = { enhanceSmallPhotos, enhanceNewPhotos, enhanceInBackground, enhanceUploaded, restoreUnitPhotos, imageSize, upscaled };
