/**
 * Google Drive helpers for unit galleries (folder links → image URLs).
 * Prefer GOOGLE_DRIVE_API_KEY for reliable listing of public folders.
 */

const IMAGE_NAME = /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff?)$/i;
const NON_IMAGE_NAME = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|rar|mp4|mov|avi|mkv|webm)$/i;

function isImageFile({ mimeType, name }) {
  const n = String(name || '').trim();
  if (NON_IMAGE_NAME.test(n)) return false;
  if (mimeType) return /^image\//i.test(mimeType) || (/^application\/octet-stream/i.test(mimeType) && IMAGE_NAME.test(n));
  return true;
}

function extractFolderId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{20,}$/.test(raw) && !raw.includes('/')) return raw;

  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];

  const openMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openMatch) return openMatch[1];

  return null;
}

function extractFileId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  const fileMatch = raw.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch) return fileMatch[1];
  const openMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (openMatch) return openMatch[1];
  if (/^[a-zA-Z0-9_-]{20,}$/.test(raw)) return raw;
  return null;
}

/**
 * URL that works in <img> for publicly shared Drive files. drive.google.com/uc links return the original
 * file as application/octet-stream, which browsers refuse to render as an image.
 */
function toImageUrl(fileId, size = 2000) {
  return `https://lh3.googleusercontent.com/d/${fileId}=w${size}`;
}

function toThumbnailUrl(fileId, size = 800) {
  return toImageUrl(fileId, size);
}

const DRIVE_FILE_LINK = /^https?:\/\/(?:drive|docs)\.google\.com\/(?:uc|open|thumbnail|file\/d\/)/i;

/** Rewrite a Drive file link (uc / open / thumbnail / file/d) to its image URL; anything else is returned unchanged. */
function normalizeImageUrl(url) {
  if (typeof url !== 'string' || !DRIVE_FILE_LINK.test(url)) return url;
  const fileId = extractFileId(url);
  return fileId ? toImageUrl(fileId) : url;
}

/** Deep copy of `value` with every Drive file link rewritten. */
function normalizeImageUrls(value) {
  if (typeof value === 'string') return normalizeImageUrl(value);
  if (Array.isArray(value)) return value.map(normalizeImageUrls);
  if (value && typeof value === 'object' && value.constructor === Object) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = normalizeImageUrls(v);
    return out;
  }
  return value;
}


/** First bytes of a real image (JPEG, PNG, GIF, WebP, AVIF/HEIC, BMP). */
function looksLikeImage(buf) {
  if (!buf || buf.length < 64) return false;
  const hex = buf.subarray(0, 12).toString('hex');
  if (hex.startsWith('ffd8ff') || hex.startsWith('89504e47') || hex.startsWith('47494638') || hex.startsWith('424d')) return true;
  if (hex.startsWith('52494646') && buf.subarray(8, 12).toString('ascii') === 'WEBP') return true;
  return buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

/**
 * Ask Google for a small copy of the photo. A file Google cannot turn into an image (corrupted,
 * empty, not really a photo) comes back as an error or as a page instead of an image.
 * Returns a reason when the photo is broken, or null when it is fine. Network trouble or rate
 * limiting is never treated as broken, so a slow connection does not empty a gallery.
 */
async function brokenReason(fileId, attempt = 1) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(toImageUrl(fileId, 200), { signal: controller.signal, redirect: 'follow' });
    if (res.status === 429) return null;
    // Google answers 500 for files it cannot turn into an image; ask twice so a passing hiccup does not drop a good photo
    if (res.status >= 500 && attempt < 2) {
      clearTimeout(timer);
      await new Promise((r) => setTimeout(r, 1500));
      return brokenReason(fileId, attempt + 1);
    }
    if (!res.ok) return `Google could not open it (${res.status})`;
    const type = res.headers.get('content-type') || '';
    if (!/^image//i.test(type)) return 'It is not a readable image';
    const buf = Buffer.from(await res.arrayBuffer());
    if (!looksLikeImage(buf)) return 'The file is damaged';
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Split photos into readable ones and broken ones, checking a few at a time. */
async function dropBrokenImages(images, concurrency = 6) {
  const reasons = new Array(images.length).fill(null);
  let next = 0;
  async function worker() {
    while (next < images.length) {
      const i = next++;
      reasons[i] = await brokenReason(images[i].id);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, images.length) }, worker));
  return {
    good: images.filter((_, i) => !reasons[i]),
    removed: images.flatMap((img, i) => (reasons[i] ? [{ id: img.id, name: img.name, reason: reasons[i] }] : [])),
  };
}

function getApiKey() {
  return String(process.env.GOOGLE_DRIVE_API_KEY || '').trim() || null;
}

async function listViaApi(folderId) {
  const key = getApiKey();
  if (!key) return null;

  const q = `'${folderId}' in parents and trashed = false`;
  const fields = 'files(id,name,mimeType)';
  const url = new URL('https://www.googleapis.com/drive/v3/files');
  url.searchParams.set('q', q);
  url.searchParams.set('fields', fields);
  url.searchParams.set('pageSize', '200');
  url.searchParams.set('orderBy', 'name');
  url.searchParams.set('key', key);
  url.searchParams.set('supportsAllDrives', 'true');
  url.searchParams.set('includeItemsFromAllDrives', 'true');

  const res = await fetch(url);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.error?.message || res.statusText || 'Drive API error';
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  return (Array.isArray(data.files) ? data.files : []).map((f) => ({
    id: f.id,
    name: f.name || '',
    mimeType: f.mimeType || 'application/octet-stream',
  }));
}

/** Best-effort parse of Drive's embedded folder view (public folders, no API key). */
async function listViaEmbeddedView(folderId) {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'text/html',
    },
  });
  if (!res.ok) {
    const err = new Error(`Could not open Drive folder (${res.status})`);
    err.status = res.status;
    throw err;
  }
  const html = await res.text();

  const entries = [...html.matchAll(/id="entry-([a-zA-Z0-9_-]{20,})"[\s\S]*?class="flip-entry-title">([^<]*)</g)].map(
    (m) => ({ id: m[1], name: m[2].trim() })
  );
  if (entries.length) return entries.filter((e) => e.id !== folderId);

  const ids = [];
  const seen = new Set();

  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{20,})/g,
    /thumbnail\?id=([a-zA-Z0-9_-]{20,})/g,
    /\["([a-zA-Z0-9_-]{25,})",\d+,\["image\//g,
  ];

  for (const re of patterns) {
    let m;
    while ((m = re.exec(html)) !== null) {
      const id = m[1];
      if (id === folderId || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }

  return ids.map((id) => ({ id, name: '' }));
}

/**
 * List image files from a shared Google Drive folder URL or ID.
 * Folder must be shared as “Anyone with the link”.
 */
async function listFolderImages(folderUrlOrId) {
  const folderId = extractFolderId(folderUrlOrId);
  if (!folderId) {
    const err = new Error('Invalid Google Drive folder link');
    err.status = 400;
    throw err;
  }

  let files = null;
  let method = 'api';

  try {
    files = await listViaApi(folderId);
  } catch (err) {
    if (getApiKey()) {
      err.message = `Drive API: ${err.message}. Make sure the folder is shared as “Anyone with the link”.`;
      throw err;
    }
  }

  if (!files) {
    method = 'embedded';
    files = await listViaEmbeddedView(folderId);
  }

  const listed = files.filter(isImageFile).map((f, i) => ({
    id: f.id,
    name: f.name || `Photo ${i + 1}`,
    url: toImageUrl(f.id),
    thumbnail: toThumbnailUrl(f.id),
  }));

  // Corrupted photos are left out automatically, so the gallery never shows a broken image
  const { good: images, removed } = await dropBrokenImages(listed);

  if (!images.length && removed.length) {
    const err = new Error(
      `All ${removed.length} photo${removed.length === 1 ? ' in that folder is' : 's in that folder are'} damaged or unreadable. Re-upload them to Drive and try again.`
    );
    err.status = 422;
    throw err;
  }

  if (!images.length) {
    const err = new Error(
      files.length
        ? `That folder has ${files.length} file${files.length === 1 ? '' : 's'} but no photos (for example PDFs or documents). Use the folder that holds the unit's photos.`
        : getApiKey()
          ? 'No images found in that folder. Share it as “Anyone with the link” and ensure it contains image files.'
          : 'No images found. Share the folder as “Anyone with the link”, or set GOOGLE_DRIVE_API_KEY in Server/.env for reliable listing.'
    );
    err.status = 404;
    throw err;
  }

  return {
    folderId,
    method,
    images,
    urls: images.map((i) => i.url),
    removed,
  };
}

module.exports = {
  extractFolderId,
  extractFileId,
  toImageUrl,
  normalizeImageUrl,
  normalizeImageUrls,
  listFolderImages,
  brokenReason,
};
