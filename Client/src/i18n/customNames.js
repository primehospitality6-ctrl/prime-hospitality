import { apiBase } from '../api/client';

/**
 * The Arabic names staff typed for destinations and properties (Admin › Destinations / Properties).
 * Loaded once per visit; the site shows them exactly as typed. `changed` is true when they differ from
 * the last visit, so translations this browser saved with older names are dropped.
 */

const BASE = apiBase(import.meta.env.VITE_API_URL);
const VERSION_KEY = 'prime.names.version';

const toAr = new Map(); // lower-case English → Arabic
const toEn = new Map(); // Arabic → English
let loading = null;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function loadCustomNames() {
  if (loading) return loading;
  loading = fetch(`${BASE}/api/i18n/names`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data?.version) return { changed: false };
      for (const [en, ar] of data.names || []) {
        toAr.set(norm(en).toLowerCase(), norm(ar));
        toEn.set(norm(ar), norm(en));
      }
      let changed = false;
      try {
        changed = localStorage.getItem(VERSION_KEY) !== data.version;
        localStorage.setItem(VERSION_KEY, data.version);
      } catch {
        /* private mode */
      }
      return { changed, version: data.version };
    })
    .catch(() => ({ changed: false }));
  return loading;
}

/** The staff's Arabic for a destination or property name, or '' */
export function customArabic(text) {
  return toAr.get(norm(text).toLowerCase()) || '';
}

/** The English for one of those Arabic names, or '' */
export function customEnglish(text) {
  return toEn.get(norm(text)) || '';
}
