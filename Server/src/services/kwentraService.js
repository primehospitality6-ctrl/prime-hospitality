/**
 * Kwentra PMS — headless HTTP client aligned to the Kwentra API pack (OpenAPI files):
 *
 *  roomtype                  GET  /api/reservation/roomtype/
 *
 * Lists are dynamic-rest: only ids come back unless the wanted fields are asked for with include[].
 *  room-v2                   GET  /api/reservation/room/v2/?filter{type}=…&filter{from_date}…&filter{showvacantrooms}
 *  room-availability         GET  /api/reservation/rooms/availability/{room_type_id}/?start_date&end_date
 *  rate-v2                   GET  /api/reservation/rate/v2/ · /api/reservation/rate/v2/totalstay/
 *  channelprofile            GET  /api/core/channelprofile/
 *  individualprofile-v3      GET/POST/PUT /api/core/individualprofile/v3/
 *  individualreservation-v2  POST /api/reservation/individualreservation/v2/ · PUT {id}/ · POST {id}/note/
 *                            PATCH /api/reservation/individualreservation/{id}/change_state/
 *  market · source           GET  /api/core/market/ · /api/core/source/  → {id, code, description}
 *  billing                   POST /api/income/payment/ · GET /api/income/posting/
 *
 * Every request carries `tenant_id` — the Kwentra tenant of the property the unit belongs to
 * (property "Kwentra tenant ID" in the admin), falling back to KWENTRA_TENANT_ID.
 * Paths can be overridden with KWENTRA_PATH_* env vars.
 *
 * Guest browser NEVER calls these — only our Node gateway does.
 */

const { planCodeForKwentraRate } = require('../lib/pms');

const DEFAULT_BASE = 'https://manage.kwentra.com';
const DEFAULT_TIMEOUT_MS = 30_000;

/** key → [env overrides…, default path from the API pack] */
const PATHS = {
  roomTypes: ['KWENTRA_PATH_ROOM_TYPES', '/api/reservation/roomtype/'],
  roomType: ['KWENTRA_PATH_ROOM_TYPE', '/api/reservation/roomtype/:id/'],
  rooms: ['KWENTRA_PATH_ROOMS', '/api/reservation/room/v2/'],
  roomRack: ['KWENTRA_PATH_ROOM_RACK', '/api/reservation/roomrack/'],
  availability: ['KWENTRA_PATH_AVAILABILITY', '/api/reservation/rooms/availability/:id/'],
  rates: ['KWENTRA_PATH_RATES', '/api/reservation/rate/v3/'],
  totalStay: ['KWENTRA_PATH_TOTAL_STAY', '/api/reservation/rate/v2/totalstay/'],
  channelProfiles: ['KWENTRA_PATH_CHANNEL_PROFILES', '/api/core/channelprofile/'],
  profiles: ['KWENTRA_PATH_PROFILES', 'KWENTRA_PATH_CREATE_PROFILE', '/api/core/individualprofile/v3/'],
  reservations: ['KWENTRA_PATH_RESERVATIONS', 'KWENTRA_PATH_CREATE_RESERVATION', '/api/reservation/individualreservation/v2/'],
  reservation: ['KWENTRA_PATH_RESERVATION', '/api/reservation/individualreservation/v2/:id/'],
  reservationNote: ['KWENTRA_PATH_RESERVATION_NOTE', '/api/reservation/individualreservation/v2/:id/note/'],
  reservationState: ['KWENTRA_PATH_RESERVATION_STATE', '/api/reservation/individualreservation/:id/change_state/'],
  markets: ['KWENTRA_PATH_MARKETS', '/api/core/market/'],
  sources: ['KWENTRA_PATH_SOURCES', '/api/core/source/'],
  // Billing API: credit posting on a billing account window
  payment: ['KWENTRA_PATH_PAYMENT', '/api/income/payment/'],
  postings: ['KWENTRA_PATH_POSTINGS', '/api/income/posting/'],
  departments: ['KWENTRA_PATH_DEPARTMENTS', '/api/income/department/v3/'],
  currencies: ['KWENTRA_PATH_CURRENCIES', '/api/currencies/currency/'],
};

function pathFor(key, id) {
  const spec = PATHS[key];
  const fallback = spec[spec.length - 1];
  const override = spec.slice(0, -1).map((name) => String(process.env[name] || '').trim()).find(Boolean);
  const path = override || fallback;
  return id != null ? path.replace(':id', encodeURIComponent(id)) : path;
}

const RESERVATION_INCLUDES = [
  'name.first_name',
  'name.last_name',
  'name.name',
  'name.guest_preferences',
  'check_in_time',
  'check_out_time',
  'channel.name',
  'country',
  'market',
  'source',
  'group_reservation.name',
  'group_reservation.confirmation_number',
  'state.name',
  'current_room_night.room_number',
  'current_room_night.actual_room_type.room_type',
  'current_room_night.number_of_adults',
  'current_room_night.number_of_children',
  'room_nights.board_type.description',
];

const PROFILE_INCLUDES = [
  'name',
  'nationality_object.name',
  'email',
  'telephone',
  'mobile',
  'id',
  'passport',
  'first_name',
  'last_name',
  'document_type.name',
  'issue_date',
  'issue_place',
  'work_phone',
  'driving_license_number',
  'old_id',
  'ID_number',
  'occupation',
  'individualprofilecontactinfo_set.city',
  'individualprofilecontactinfo_set.country.name',
  'guest_preferences',
];

function isConfigured() {
  return Boolean(
    process.env.KWENTRA_API_TOKEN ||
      (process.env.KWENTRA_USERNAME && process.env.KWENTRA_PASSWORD) ||
      process.env.KWENTRA_BASIC_TOKEN ||
      process.env.KWENTRA_API_KEY
  );
}

/** Tenant used when a property has no tenant of its own (single-hotel setups) */
function getTenantId() {
  return String(process.env.KWENTRA_TENANT_ID || process.env.KWENTRA_PROPERTY_ID || '').trim();
}

function baseUrl() {
  return String(process.env.KWENTRA_API_BASE_URL || DEFAULT_BASE).replace(/\/$/, '');
}

/**
 * The pack defines no security scheme, so every common option is supported:
 *  KWENTRA_API_TOKEN (+ KWENTRA_AUTH_SCHEME, default "Token") · KWENTRA_USERNAME/PASSWORD (Basic) · KWENTRA_BASIC_TOKEN
 */
function authHeader() {
  const apiToken = String(process.env.KWENTRA_API_TOKEN || '').trim();
  if (apiToken) {
    if (/^\S+\s+\S/.test(apiToken)) return apiToken;
    return `${String(process.env.KWENTRA_AUTH_SCHEME || 'Token').trim()} ${apiToken}`;
  }
  if (process.env.KWENTRA_BASIC_TOKEN) {
    const token = process.env.KWENTRA_BASIC_TOKEN;
    return token.startsWith('Basic ') ? token : `Basic ${token}`;
  }
  if (process.env.KWENTRA_USERNAME && process.env.KWENTRA_PASSWORD) {
    const raw = `${process.env.KWENTRA_USERNAME}:${process.env.KWENTRA_PASSWORD}`;
    return `Basic ${Buffer.from(raw, 'utf8').toString('base64')}`;
  }
  if (process.env.KWENTRA_API_KEY) {
    const key = process.env.KWENTRA_API_KEY;
    return key.startsWith('Basic ') ? key : `Basic ${key}`;
  }
  return null;
}

/** DRF error bodies: {detail}, {message}, or {field: [messages]} */
function describeKwentraValue(value) {
  if (Array.isArray(value)) return value.map((item) => (item && typeof item === 'object' ? JSON.stringify(item) : String(item))).join(' ');
  if (value && typeof value === 'object') return JSON.stringify(value);
  return String(value ?? '');
}

function errorMessage(data, status) {
  if (data && typeof data === 'object') {
    if (typeof data.detail === 'string' || typeof data.message === 'string' || typeof data.error === 'string') {
      return String(data.detail || data.message || data.error);
    }
    const parts = Object.entries(data)
      .slice(0, 4)
      .map(([key, value]) => `${key}: ${describeKwentraValue(value)}`);
    if (parts.length) return parts.join(' · ');
  }
  return `Kwentra ${status}`;
}

const MAX_RATE_LIMIT_RETRIES = 3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const AUTH_PAUSE_MS = 15 * 60_000;
let authBlocked = null;

/** Rejected login / expired password / locked account — repeated attempts would keep the account locked */
const isSuspended = (err) => err.status === 423 && /suspended/i.test(err.message);
// A suspended property (423 "Instance has been suspended") says nothing about the login: only that property is affected.
const isAuthFailure = (err) => (err.status === 423 && !isSuspended(err)) || err.status === 401 || (err.status === 403 && /password|credential|locked|authenticat/i.test(err.message));

/** Properties Kwentra reports as suspended → { message, until }. Not asked again for 30 minutes. */
const suspended = new Map();
const SUSPENDED_HOLD_MS = 30 * 60_000;

function suspendedTenants() {
  const now = Date.now();
  return [...suspended.entries()].filter(([, v]) => v.until > now).map(([tenantId, v]) => ({ tenantId, message: v.message }));
}

function authStatus() {
  return authBlocked && Date.now() < authBlocked.until ? { ...authBlocked } : null;
}

/**
 * Kwentra API passwords expire every 70 days (KWENTRA_PASSWORD_DAYS). With KWENTRA_PASSWORD_CHANGED_ON
 * (YYYY-MM-DD) set, the admin shows when the next change is due. No password value is ever read here.
 */
function passwordStatus() {
  const changedOn = String(process.env.KWENTRA_PASSWORD_CHANGED_ON || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(changedOn) || process.env.KWENTRA_API_TOKEN) return null;
  const lifetime = Math.max(1, Number(process.env.KWENTRA_PASSWORD_DAYS) || 70);
  const expiresOn = addDays(changedOn, lifetime);
  const daysLeft = Math.ceil((Date.parse(`${expiresOn}T00:00:00Z`) - Date.now()) / 864e5);
  return { changedOn, expiresOn, daysLeft, dueSoon: daysLeft <= 10 };
}

/**
 * Kwentra API passwords expire every 70 days. KWENTRA_PASSWORD_CHANGED_ON (YYYY-MM-DD, the day the
 * password was last set) lets the admin warn before bookings stop. null when the date is not set.
 */
function passwordStatus() {
  const changed = String(process.env.KWENTRA_PASSWORD_CHANGED_ON || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(changed) || process.env.KWENTRA_API_TOKEN) return null;
  const days = Math.max(1, Number(process.env.KWENTRA_PASSWORD_DAYS) || 70);
  const expires = new Date(`${changed}T00:00:00Z`);
  expires.setUTCDate(expires.getUTCDate() + days);
  const daysLeft = Math.ceil((expires.getTime() - Date.now()) / 864e5);
  return { changedOn: changed, expiresOn: expires.toISOString().slice(0, 10), daysLeft };
}

/*
 * Kwentra allows 7 calls per second. Every request takes a slot first; at most KWENTRA_MAX_RPS
 * (default 6, a margin under the limit) start in any one-second window.
 *
 * Two lanes: guest work (booking, payment posting, live prices and availability) always goes first;
 * the background sync (code run through runInBackground) waits behind it and never uses more than
 * KWENTRA_SYNC_MAX_RPS (default 4) slots a second, so a guest never queues behind a whole sync.
 */
const { AsyncLocalStorage } = require('async_hooks');
const lane = new AsyncLocalStorage();

/** Run Kwentra calls made inside fn in the background lane (the catalogue / availability sync). */
function runInBackground(fn) {
  return lane.run('background', fn);
}

const startTimes = [];
const waiting = { guest: [], background: [] };
let pumping = false;

function maxPerSecond() {
  const n = Math.floor(Number(process.env.KWENTRA_MAX_RPS));
  return n > 0 ? Math.min(n, 7) : 6;
}

function backgroundPerSecond() {
  const n = Math.floor(Number(process.env.KWENTRA_SYNC_MAX_RPS));
  return Math.max(1, Math.min(maxPerSecond() - 1, n > 0 ? n : 5));
}

async function pump() {
  if (pumping) return;
  pumping = true;
  try {
    while (waiting.guest.length || waiting.background.length) {
      const now = Date.now();
      while (startTimes.length && now - startTimes[0].at >= 1000) startTimes.shift();
      const used = startTimes.length;
      const usedBackground = startTimes.filter((t) => t.background).length;
      if (waiting.guest.length && used < maxPerSecond()) {
        startTimes.push({ at: now, background: false });
        waiting.guest.shift()();
        continue;
      }
      if (!waiting.guest.length && waiting.background.length && used < maxPerSecond() && usedBackground < backgroundPerSecond()) {
        startTimes.push({ at: now, background: true });
        waiting.background.shift()();
        continue;
      }
      await sleep(startTimes.length ? Math.max(5, 1000 - (now - startTimes[0].at) + 5) : 5);
    }
  } finally {
    pumping = false;
  }
}

function takeSlot() {
  const background = lane.getStore() === 'background';
  if (!background && !waiting.guest.length) {
    // A free slot right now goes straight to the guest, without waiting for the scheduler's next tick.
    const now = Date.now();
    while (startTimes.length && now - startTimes[0].at >= 1000) startTimes.shift();
    if (startTimes.length < maxPerSecond()) {
      startTimes.push({ at: now, background: false });
      return Promise.resolve();
    }
  }
  return new Promise((resolve) => {
    waiting[background ? 'background' : 'guest'].push(resolve);
    pump();
  });
}

/** How many calls wait in each lane (shown in the admin sync status). */
function queueStatus() {
  return { guest: waiting.guest.length, background: waiting.background.length };
}

/** Throttled to Kwentra's per-second limit; waits and retries on 429 */
async function kwentraFetch(path, options = {}) {
  const blocked = authStatus();
  if (blocked) {
    const err = new Error(`Kwentra login paused until ${new Date(blocked.until).toLocaleTimeString()} after: ${blocked.message}`);
    err.status = blocked.status;
    err.code = 'KWENTRA_AUTH_PAUSED';
    throw err;
  }
  const tenantKey = String(options.tenantId || getTenantId());
  const held = suspended.get(tenantKey);
  if (held && held.until > Date.now()) {
    const err = new Error(held.message);
    err.status = 423;
    err.code = 'KWENTRA_TENANT_SUSPENDED';
    throw err;
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      await takeSlot();
      const stopped = authStatus();
      if (stopped) {
        const err = new Error(`Kwentra login paused until ${new Date(stopped.until).toLocaleTimeString()} after: ${stopped.message}`);
        err.status = stopped.status;
        err.code = 'KWENTRA_AUTH_PAUSED';
        throw err;
      }
      return await kwentraRequest(path, options);
    } catch (err) {
      if (err.code === 'KWENTRA_AUTH_PAUSED') throw err; // already paused: do not pause again
      if (isSuspended(err)) {
        suspended.set(tenantKey, { message: err.message, until: Date.now() + SUSPENDED_HOLD_MS });
        console.warn(`[kwentra] property ${tenantKey} is suspended by Kwentra (${err.message}) — skipped for 30 minutes`);
        throw err;
      }
      if (isAuthFailure(err)) {
        authBlocked = { status: err.status, message: err.message, until: Date.now() + AUTH_PAUSE_MS };
        console.warn(`[kwentra] login refused (${err.status} ${err.message}) — pausing Kwentra calls for 15 minutes`);
      }
      const network = !err.status && (err.name === 'TypeError' || err.name === 'AbortError');
      if (network && attempt < 2) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      if (network && err.cause?.code) err.message = `${err.message} (${err.cause.code})`;
      if (err.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) throw err;
      const retryAfter = Number(err.retryAfter);
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : 2000 * 2 ** attempt);
    }
  }
}

async function kwentraRequest(path, { method = 'GET', query, body, formData, tenantId } = {}) {
  if (!isConfigured()) {
    const err = new Error('Kwentra is not configured. Set the Kwentra API credentials and tenant ID in Server/.env.');
    err.status = 503;
    err.code = 'KWENTRA_NOT_CONFIGURED';
    throw err;
  }

  const url = new URL(path.startsWith('http') ? path : `${baseUrl()}${path.startsWith('/') ? path : `/${path}`}`);
  const tenant = String(tenantId || getTenantId()).trim();
  if (tenant && !url.searchParams.has('tenant_id')) url.searchParams.set('tenant_id', tenant);
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v === undefined || v === null || v === '') return;
      if (Array.isArray(v)) v.forEach((item) => url.searchParams.append(k, String(item)));
      else url.searchParams.set(k, String(v));
    });
  }

  const headers = { Accept: 'application/json, text/plain, */*', Authorization: authHeader() };
  if (body !== undefined && !formData) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(errorMessage(data, res.status));
      err.status = res.status;
      err.data = data;
      err.retryAfter = res.headers.get('retry-after');
      throw err;
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      const timeout = new Error('Kwentra did not answer in time');
      timeout.status = 504;
      throw timeout;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** Lists arrive as an array, under a named key, or under results (array or {Entity_List: […]}) */
function extractList(data, keys = []) {
  if (Array.isArray(data)) return data;
  for (const holder of [data, data?.results]) {
    if (!holder || typeof holder !== 'object') continue;
    if (Array.isArray(holder)) return holder;
    for (const key of keys) if (Array.isArray(holder[key])) return holder[key];
    const arrays = Object.values(holder).filter(Array.isArray);
    if (holder === data?.results && arrays.length === 1) return arrays[0];
  }
  return [];
}

/**
 * GET every page of a Kwentra list — DRF `next` links or dynamic-rest `meta.total_pages` —
 * so new records are never missed because they landed past the first page.
 */
async function listAll(path, { query = {}, keys = [], tenantId, maxPages = 50 } = {}) {
  const origin = new URL(baseUrl()).origin;
  const items = [];
  let data = await kwentraFetch(path, { query: { page_size: 500, per_page: 500, ...query }, tenantId });
  items.push(...extractList(data, keys));
  for (let page = 2; page <= maxPages; page += 1) {
    if (typeof data?.next === 'string' && data.next) {
      // Credentials go with every request — only follow links back to the Kwentra host
      if (new URL(data.next, origin).origin !== origin) break;
      data = await kwentraFetch(new URL(data.next, origin).toString(), { tenantId });
    } else if (Number(data?.meta?.total_pages) >= page) {
      data = await kwentraFetch(path, { query: { per_page: 500, ...query, page }, tenantId });
    } else break;
    items.push(...extractList(data, keys));
  }
  return items;
}

/* ——— Inventory ——— */

const ROOM_TYPE_INCLUDES = [
  'room_type',
  'code',
  'description',
  'capacity',
  'category',
  'child_related',
  'room_features',
  'roomtypeoccupancy_set',
];
const LOOKUP_INCLUDES = ['code', 'description'];

/** Properties this login can open. Each id is a Kwentra tenant. */
async function listAccessibleClients() {
  const data = await kwentraFetch('/api/client/v2');
  const clients = Array.isArray(data?.clients) ? data.clients : [];
  // Hotels the company removed from the website are not read at all.
  return [...new Set(clients.map((client) => String(client?.id || '').trim()).filter(Boolean))].filter((id) => !require('../lib/removedPlaces').isRemovedTenant(id));
}

/** The hotel record for one tenant: name, city, address, phone. */
async function getMainCompany(tenantId) {
  const data = await kwentraFetch('/api/core/maincompany/', { tenantId });
  const list = Array.isArray(data?.main_companies) ? data.main_companies : [];
  return list[0] || null;
}

async function listRoomTypes({ tenantId, fresh = false } = {}) {
  const tenant = String(tenantId || getTenantId() || '');
  const load = () =>
    listAll(pathFor('roomTypes'), {
      tenantId,
      query: { 'include[]': ROOM_TYPE_INCLUDES },
      keys: ['RoomType_Entities', 'room_types', 'roomtypes', 'roomtype'],
    });
  // Guest pages share one room-type read per minute. Sync passes fresh so publishing stays live.
  return cachedLive(`roomtypes:${tenant}|`, fresh, load);
}

/** Rooms on the Kwentra room rack. Inventory room types with no rack room cannot be booked. */
async function listRoomRack({ tenantId } = {}) {
  return listAll(pathFor('roomRack'), {
    tenantId,
    query: { per_page: 200 },
    keys: ['results', 'rooms'],
  });
}

/** Physical rooms; with from/to + vacantOnly → rooms free on every night from `from` to `to` (to = the last night, not departure) */
async function listRooms({ tenantId, roomTypeId, from, to, vacantOnly = false } = {}) {
  const query = {};
  if (roomTypeId) query['filter{type}'] = roomTypeId;
  if (from && to) {
    query['filter{from_date}'] = from;
    query['filter{to_date}'] = to;
    if (vacantOnly) query['filter{showvacantrooms}'] = 'true';
  }
  return listAll(pathFor('rooms'), { tenantId, query, keys: ['rooms', 'Room_Entities', 'room'] });
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/*
 * Kwentra limits requests per minute, so identical availability / price lookups share one answer for
 * KWENTRA_CACHE_SECONDS (default 60) and concurrent identical calls share one request.
 * Booking checks pass fresh: true and always ask Kwentra.
 */
const liveCache = new Map();
const LIVE_CACHE_MAX = 500;

function liveCacheMs() {
  const seconds = Number(process.env.KWENTRA_CACHE_SECONDS);
  return (Number.isFinite(seconds) && seconds >= 0 ? seconds : 60) * 1000;
}

function cachedLive(key, fresh, fn) {
  const ttl = liveCacheMs();
  const hit = liveCache.get(key);
  if (!fresh && ttl && hit && Date.now() - hit.at < ttl) return hit.promise;
  const promise = fn();
  liveCache.set(key, { at: Date.now(), promise });
  promise.catch(() => liveCache.get(key)?.promise === promise && liveCache.delete(key));
  if (liveCache.size > LIVE_CACHE_MAX) {
    for (const [k, v] of liveCache) if (Date.now() - v.at >= ttl) liveCache.delete(k);
    while (liveCache.size > LIVE_CACHE_MAX) liveCache.delete(liveCache.keys().next().value);
  }
  return promise;
}

/** Drop cached availability / prices — all, or one tenant's (after a booking or a Kwentra webhook) */
function clearLiveCache(tenantId) {
  if (tenantId == null) return liveCache.clear();
  const prefix = `${tenantId}|`;
  for (const k of liveCache.keys()) if (k.split(':')[1]?.startsWith(prefix)) liveCache.delete(k);
}

/**
 * GET /api/reservation/rooms/availability/{room_type_id}/ → [{dt, avail, occupancy, room_count, ooo}]
 * A night is blocked when no room of the type is free. The list is per night, so checking out on the
 * morning of a blocked night is already allowed — no separate checkout dates.
 */
function getAvailability(roomTypeId, { from, to, tenantId, fresh = false } = {}) {
  const tenant = String(tenantId || getTenantId());
  return cachedLive(`avail:${tenant}|${roomTypeId}|${from}|${to}`, fresh, () =>
    fetchAvailability(roomTypeId, { from, to, tenantId: tenant })
  );
}

function availabilityCount(day) {
  if (day == null) return null;
  if (typeof day === 'number') return day;
  const direct = Number(day.avail ?? day.available ?? day.availability ?? day.available_rooms ?? day.vacant ?? day.free ?? day.rooms_available);
  if (Number.isFinite(direct)) return direct;
  const rooms = Number(day.room_count ?? day.rooms ?? day.total_rooms);
  const taken = Number(day.occupancy ?? day.occupied ?? day.sold ?? 0);
  const ooo = Number(day.ooo ?? day.out_of_order ?? 0);
  if (Number.isFinite(rooms)) return rooms - (Number.isFinite(taken) ? taken : 0) - (Number.isFinite(ooo) ? ooo : 0);
  return null;
}

/** Pull nightly free-counts out of a Kwentra availability payload or webhook body. */
function collectAvailabilityDays(data) {
  const days = [];
  const push = (date, raw, extra = {}) => {
    const iso = String(date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
    const avail = availabilityCount(raw);
    if (avail == null) return;
    days.push({
      date: iso,
      avail,
      roomTypeId: extra.roomTypeId ? String(extra.roomTypeId) : '',
      roomId: extra.roomId ? String(extra.roomId) : '',
      channel: extra.channel ? String(extra.channel) : '',
    });
  };
  const walk = (node, depth) => {
    if (node == null || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (typeof node !== 'object') return;
    const fromDate = node.from_date || node.start_date;
    const toDate = node.to_date || node.end_date || fromDate;
    const count = availabilityCount(node);
    const roomTypeRaw = node.room_type_id ?? node.room_type ?? node.roomTypeId;
    const roomTypeId = roomTypeRaw && typeof roomTypeRaw === 'object' ? roomTypeRaw.id : roomTypeRaw;
    const roomRaw = node.room_id ?? node.room ?? node.room_number;
    const roomId = roomRaw && typeof roomRaw === 'object' ? roomRaw.id : roomRaw;
    if (fromDate && toDate && count != null && /^\d{4}-\d{2}-\d{2}/.test(String(fromDate))) {
      const end = String(toDate).slice(0, 10);
      for (let date = String(fromDate).slice(0, 10); date && date <= end; date = addDays(date, 1)) {
        push(date, count, {
          roomTypeId: roomTypeId != null && typeof roomTypeId !== 'object' ? roomTypeId : '',
          roomId: roomId != null && typeof roomId !== 'object' ? roomId : '',
          channel: node.channel != null ? String(node.channel?.id ?? node.channel) : '',
        });
      }
      return;
    }
    const date = node.dt || node.date || node.day || node.night;
    if (date && count != null) {
      push(date, count, {
        roomTypeId: roomTypeId != null && typeof roomTypeId !== 'object' ? roomTypeId : '',
        roomId: roomId != null && typeof roomId !== 'object' ? roomId : '',
        channel: node.channel != null ? String(node.channel?.id ?? node.channel) : '',
      });
      return;
    }
    const keys = Object.keys(node);
    if (keys.length && keys.every((key) => /^\d{4}-\d{2}-\d{2}/.test(key))) {
      keys.forEach((key) => {
        const value = node[key];
        if (value && typeof value === 'object') walk({ ...value, date: key.slice(0, 10) }, depth + 1);
        else push(key, value);
      });
      return;
    }
    for (const key of ['inventory_counts', 'availability', 'days', 'dates', 'calendar', 'results', 'data', 'total', 'items']) {
      if (node[key] != null) walk(node[key], depth + 1);
    }
  };
  walk(data, 0);
  return days;
}

async function fetchAvailability(roomTypeId, { from, to, tenantId } = {}) {
  const data = await kwentraFetch(pathFor('availability', roomTypeId), {
    query: { start_date: from, end_date: to },
    tenantId,
  });
  const days = collectAvailabilityDays(data);
  const maxRoomCount = maxSellableRoomCount(data);
  const free = new Map();
  for (const day of days) free.set(day.date, day.avail);
  if (!free.size && from && to && from < to) {
    const err = new Error('Kwentra returned no availability days for this room type');
    err.status = 502;
    throw err;
  }
  let expected = 0;
  for (let date = from; from && to && date < to; date = addDays(date, 1)) expected += 1;
  // Only fill gaps when Kwentra sent a real calendar. A short list is the blocked nights themselves.
  const dense = expected > 0 && free.size >= expected * 0.8;
  if (dense) {
    for (let date = from; date < to; date = addDays(date, 1)) {
      if (!free.has(date)) free.set(date, 0);
    }
  }
  const blocked = [...free.entries()].filter(([, avail]) => avail <= 0).map(([date]) => date).sort();
  return {
    blocked,
    checkoutDates: [],
    roomsFree: Object.fromEntries(free),
    roomTypeId: roomTypeId || null,
    source: 'kwentra',
    dense,
    maxRoomCount,
  };
}

/** Highest room_count on the availability calendar. Zero means the type has no rooms on the rack. */
function maxSellableRoomCount(data) {
  let max = 0;
  let seen = false;
  const walk = (node, depth) => {
    if (node == null || depth > 6) return;
    if (Array.isArray(node)) {
      node.forEach((item) => walk(item, depth + 1));
      return;
    }
    if (typeof node !== 'object') return;
    if (node.room_count != null && (node.dt || node.date)) {
      seen = true;
      const count = Number(node.room_count);
      if (Number.isFinite(count)) max = Math.max(max, count);
      return;
    }
    Object.values(node).forEach((value) => walk(value, depth + 1));
  };
  walk(data, 0);
  return seen ? max : null;
}

/**
 * In-house and expected reservations that occupy rooms. Pages through Kwentra so a webhook
 * rebuild does not stop at the first page.
 */
async function listBlockingReservations({ tenantId, from, to } = {}) {
  // Production rejects include[] of room_nights.from_date / to_date ("not a valid field
  // name") and drops the whole list. Those dates still come back on each night.
  const includes = [
    'state.name',
    'arrival_date',
    'departure_date',
    'room_nights.date',
    'room_nights.room_number',
    'room_nights.room_type',
    'room_nights.actual_room_type',
  ];
  const reservations = [];
  let nextUrl = null;
  for (let page = 0; page < 15; page += 1) {
    let batch;
    if (!nextUrl) {
      batch = await listReservations({
        tenantId,
        arrivalGte: from ? addDays(from, -60) : undefined,
        arrivalLte: to,
        stateRegex: 'Checked In|Expected',
        includes,
        sort: 'arrival_date',
      });
    } else {
      const data = await kwentraFetch(nextUrl, { tenantId });
      batch = { reservations: extractReservations(data), next: data?.next || null };
    }
    reservations.push(...(batch.reservations || []));
    if (!batch.next) break;
    nextUrl = batch.next;
  }
  return reservations.filter((reservation) => !isCancelledReservation(reservation));
}

/* ——— Rates ——— */

async function listRates({ tenantId, from, to, roomTypeId, channel } = {}) {
  return listAll(pathFor('rates'), {
    tenantId,
    maxPages: 8,
    keys: ['rates', 'Rate_Entities'],
    query: { start_date: from, end_date: to, room_type: roomTypeId, channel },
  });
}

/**
 * totalstay wants children_ages as a JSON list of objects, e.g. [{"age":8,"child_rate":"child"}].
 * A plain list of ages is refused ("Expected a dictionary, but got int").
 */
function childrenAgesParam(ages = []) {
  const list = (Array.isArray(ages) ? ages : []).map((entry) => {
    if (entry && typeof entry === 'object') {
      return {
        age: Number(entry.age) || Number(process.env.KWENTRA_DEFAULT_CHILD_AGE || 8),
        child_rate: entry.child_rate || 'child',
      };
    }
    return {
      age: Number(entry) || Number(process.env.KWENTRA_DEFAULT_CHILD_AGE || 8),
      child_rate: 'child',
    };
  });
  return JSON.stringify(list);
}

/**
 * GET /api/reservation/rate/v2/totalstay/ — every applicable rate and its total for the stay,
 * grouped by room type name. Returns a flat list; empty when Kwentra answers 204 (no rates).
 */
function quoteTotalStay({ fresh = false, ...params } = {}) {
  const tenant = String(params.tenantId || getTenantId());
  const { arrivalDate, departureDate, adults = 1, childrenAges = [], channel, rate, company } = params;
  const key = `quote:${tenant}|${arrivalDate}|${departureDate}|${adults}|${childrenAges.join(',')}|${channel || ''}|${rate || ''}|${company || ''}`;
  return cachedLive(key, fresh, () => fetchTotalStay({ ...params, tenantId: tenant }));
}

async function fetchTotalStay({ tenantId, arrivalDate, departureDate, adults = 1, childrenAges = [], channel, rate, company } = {}) {
  const data = await kwentraFetch(pathFor('totalStay'), {
    query: {
      arrival_date: arrivalDate,
      departure_date: departureDate,
      adults,
      children: childrenAges.length,
      children_ages: childrenAgesParam(childrenAges),
      channel,
      rate,
      company,
    },
    tenantId,
  });
  if (!data || typeof data !== 'object') return [];
  const groups = Array.isArray(data) ? [data] : Object.values(data).filter(Array.isArray);
  return groups.flat().map((r) => ({
    rateId: r.id != null ? String(r.id) : '',
    rateCode: r.rate_code || '',
    roomTypeId: r.room_type_id != null ? String(r.room_type_id) : '',
    roomType: r.room_type || '',
    quote: Number(r.quote) || 0,
    nights: (r.nights || []).map((n) => Number(n.gross_rate ?? n.rate) || 0),
  }));
}

async function listChannelProfiles({ tenantId } = {}) {
  const list = await listAll(pathFor('channelProfiles'), {
    tenantId,
    maxPages: 5,
    query: { 'include[]': ['name', 'rates.code'] },
    keys: ['channel_profiles', 'channelprofiles'],
  });
  return list.map((c) => ({
    id: c.id != null ? String(c.id) : '',
    name: c.name || '',
    rates: (c.rates || []).map((r) => ({ id: String(r.id), code: r.code || '' })),
  }));
}

const channelCache = new Map();
const CHANNEL_TTL_MS = 10 * 60_000;

/**
 * Website channel of a tenant → { id, rateIds }: KWENTRA_CHANNEL_IDS (JSON per tenant) / KWENTRA_CHANNEL_ID,
 * else the profile matching KWENTRA_CHANNEL_NAME, else the one named "Hotel Website" (Prime's revenue
 * manager), else the first Website/Direct one. rateIds = rates Kwentra offers on that channel, in order.
 */
async function websiteChannel(tenantId) {
  const key = String(tenantId || getTenantId());
  const cached = channelCache.get(key);
  if (cached && Date.now() - cached.at < CHANNEL_TTL_MS) return cached.value;
  const forcedId = tenantMapValue('KWENTRA_CHANNEL_IDS', key) || String(process.env.KWENTRA_CHANNEL_ID || '').trim();
  let value = { id: forcedId, rateIds: [] };
  try {
    const profiles = await listChannelProfiles({ tenantId });
    const named = (re) => profiles.find((c) => re.test(String(c.name || '').trim()));
    const profile = forcedId
      ? profiles.find((c) => c.id === forcedId)
      : process.env.KWENTRA_CHANNEL_NAME
        ? named(new RegExp(process.env.KWENTRA_CHANNEL_NAME, 'i'))
        : named(/^hotel\s*website$/i) || named(/^website$/i) || named(/\bdirect\b/i);
    value = { id: forcedId || profile?.id || '', rateIds: (profile?.rates || []).map((r) => r.id) };
  } catch (err) {
    console.warn('[kwentra] channel profiles lookup failed:', err.message);
    return value;
  }
  channelCache.set(key, { at: Date.now(), value });
  return value;
}

async function websiteChannelId(tenantId) {
  return (await websiteChannel(tenantId)).id;
}

const lookupCache = new Map();

async function cached(key, fn) {
  const hit = lookupCache.get(key);
  if (hit?.value !== undefined && Date.now() - hit.at < CHANNEL_TTL_MS) return hit.value;
  if (hit?.pending) return hit.pending;
  const pending = Promise.resolve().then(fn);
  lookupCache.set(key, { at: 0, pending });
  try {
    const value = await pending;
    lookupCache.set(key, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (lookupCache.get(key)?.pending === pending) lookupCache.delete(key);
    throw err;
  }
}

function clearLookupCache() {
  // Rate grids are read again on next use, but stay available if Kwentra cannot be reached.
  for (const entry of rateGrids.values()) entry.at = 0;
  lookupCache.clear();
  channelCache.clear();
  liveCache.clear();
}

const isTrue = (v) => v === true || v === 1 || v === 'true' || v === 'True';

/**
 * Rates flagged web=true in a tenant (Kwentra: `filter{web}=true`) — the rates the previous online
 * booking engine sold. Only trusted when the filter actually narrows the list: a server that ignores
 * it returns every rate, and then this is empty so callers fall back to the website channel profile.
 */
async function webRateIds(tenantId) {
  const tenant = String(tenantId || getTenantId());
  try {
    return await cached(`web-rates:${tenant}`, async () => {
      const ids = async (filter) =>
        (await listAll(pathFor('rates'), { tenantId: tenant, maxPages: 5, query: filter, keys: ['rates', 'Rate_Entities'] }))
          .filter((r) => r?.id != null && (filter['filter{web}'] !== 'true' || r.web == null || isTrue(r.web)))
          .map((r) => String(r.id));
      const [web, all] = await Promise.all([ids({ 'filter{web}': 'true' }), ids({})]);
      return web.length && web.length < all.length ? web : [];
    });
  } catch (err) {
    console.warn('[kwentra] web rates lookup failed:', err.message);
    return [];
  }
}

function money(value) {
  if (value && typeof value === 'object') {
    return money(value.amount ?? value.rate ?? value.gross_rate ?? value.gross ?? value.value ?? value.price);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (!cleaned) return null;
    const amount = Number(cleaned);
    return Number.isFinite(amount) ? amount : null;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function isoDay(value) {
  const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
}

function idsFrom(value) {
  const list = Array.isArray(value) ? value : value != null && value !== '' ? [value] : [];
  return list
    .map((item) => (item && typeof item === 'object' ? item.id ?? item.room_type_id ?? item.roomTypeId : item))
    .filter((id) => id != null && id !== '')
    .map(String);
}

const ADULT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];

function adultColumn(row, n) {
  if (Array.isArray(row.adults)) {
    const fromList = money(row.adults[n - 1]);
    if (fromList != null) return fromList;
  }
  if (row.adults && typeof row.adults === 'object' && !Array.isArray(row.adults)) {
    const fromMap = money(row.adults[n] ?? row.adults[String(n)]);
    if (fromMap != null) return fromMap;
  }
  const word = ADULT_WORDS[n];
  const keys = [
    `_${n}_adults`,
    `_${n}_adult`,
    `rate_for_${n}_adult`,
    `rate_for_${n}_adults`,
    `${n}_adults`,
    `${n}_adult`,
    `adult_${n}`,
    `adults_${n}`,
    `rate_${n}`,
    `pax_${n}`,
    word && `${word}_adult`,
    word && `${word}_adults`,
    word && `rate_for_${word}_adult`,
  ].filter(Boolean);
  for (const key of keys) {
    if (row[key] == null || row[key] === '') continue;
    const amount = money(row[key]);
    if (amount != null) return amount;
  }
  return null;
}

function childColumn(row, n) {
  if (Array.isArray(row.children)) {
    const fromList = money(row.children[n - 1]);
    if (fromList != null) return fromList;
  }
  const keys = [`child_range_${n}`, `child_${n}`, `children_${n}`, `rate_for_child_${n}`, `child_rate_${n}`];
  for (const key of keys) {
    if (row[key] == null || row[key] === '') continue;
    const amount = money(row[key]);
    if (amount != null) return amount;
  }
  return 0;
}

/** One rate-detail row: a date range, the room types it covers, and the occupancy columns. */
function normalizeRateDetail(row = {}) {
  const roomTypeIds = [
    ...idsFrom(row.room_types),
    ...idsFrom(row.room_type),
    ...idsFrom(row.room_type_id),
    ...idsFrom(row.room_type_ids),
    ...idsFrom(row.roomTypeIds),
  ].filter((id, index, all) => all.indexOf(id) === index);
  return {
    roomTypeIds,
    allTypes: roomTypeIds.length === 0,
    start: isoDay(row.start_date || row.from_date || row.date_from || row.start || row.valid_from),
    end: isoDay(row.end_date || row.to_date || row.date_to || row.end || row.valid_to),
    adults: [1, 2, 3, 4, 5, 6].map((n) => adultColumn(row, n)),
    children: [1, 2, 3].map((n) => childColumn(row, n) ?? 0),
  };
}

/**
 * Rate restrictions of a tenant (GET /api/reservation/raterestriction/), each a list of
 * { rate_plan, room_type (null = all), start_date, end_date, min, max, blocked, apply_on }:
 * stay_through (any night in range → stay length between min and max), lenght_of_stay (by arrival
 * date; blocked = not sellable), close_out (nights not sellable), close_to_arrival, close_to_departure.
 * Cached for 10 minutes.
 */
const restrictionCache = new Map();
async function rateRestrictions(tenantId, { fresh = false } = {}) {
  const tenant = String(tenantId || getTenantId());
  const hit = restrictionCache.get(tenant);
  if (!fresh && hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const raw = await kwentraFetch('/api/reservation/raterestriction/', { tenantId: tenant, query: { page_size: 5000 } });
  const data = {};
  for (const kind of ['stay_through', 'lenght_of_stay', 'close_out', 'close_to_arrival', 'close_to_departure']) {
    data[kind] = (Array.isArray(raw?.[kind]) ? raw[kind] : []).map((r) => ({
      rateId: String(r.rate_plan ?? ''),
      roomTypeId: r.room_type == null ? null : String(r.room_type),
      from: r.start_date || '0000-01-01',
      to: r.end_date || '9999-12-31',
      min: Number(r.min) > 0 ? Number(r.min) : null,
      max: Number(r.max) > 0 ? Number(r.max) : null,
      blocked: r.blocked === true,
      applyOn: String(r.apply_on || 'all').toLowerCase(),
    }));
  }
  restrictionCache.set(tenant, { at: Date.now(), data });
  return data;
}

const rateVersion = new Map();

async function fetchRateBody(id, tenant) {
  let last = null;
  let failure = null;
  const known = rateVersion.get(`${tenant}:${id}`);
  for (const version of known === 'v3' ? ['v3', 'v2'] : ['v2', 'v3']) {
    const path = `/api/reservation/rate/${version}/${id}/`;
    try {
      const data = await kwentraFetch(path, { tenantId: tenant });
      const rate = data?.rate && (data.rate.rate_details || data.rate.details) ? data.rate : data?.rate || data;
      if (rate?.id == null && data?.id == null) continue;
      const body = rate?.id != null ? rate : data;
      const details = body.rate_details || body.details || body.rateDetails || body.seasons || [];
      last = { rate: body, details };
      if (details.length) {
        rateVersion.set(`${tenant}:${id}`, version);
        return last;
      }
    } catch (err) {
      if (err.status !== 404) {
        failure = err;
        console.warn(`[kwentra] rate ${id} ${path} failed:`, err.message);
      }
    }
  }
  if (!last && failure) throw failure;
  return last;
}

/** Website plan of a rate that is on the Hotel Website channel but not named "Website": BB when it includes breakfast. */
function channelRatePlan(code) {
  return /\b(bb|b\s*&\s*b|breakfast)\b/i.test(String(code || '')) ? 'BB' : 'RO';
}

const hasPricedRow = (definitions) =>
  definitions.some((definition) => definition.rows.some((row) => (row.adults || []).some((amount) => Number(amount) > 0)));

/**
 * Rate grids the website sells, in USD. A property's own website rate is accepted under
 * Hotel Website BB, Hotel Website Bed Only, Hotel Website, Website BB, or Website.
 * When none of those has a price (Prime Residence Zayed Heights, tenant 1110: its "Hotel Website" rate
 * is empty and the hotel sells "Best Available Rate BB / Bed Only" on its Hotel Website channel), the
 * rates the property put on its own Hotel Website channel profile are sold instead.
 * Other channel rates (Agoda, Booking.com, and the rest) are never loaded.
 */
const rateGrids = new Map();
const PUSHED_HOLD_MS = 2 * 60_000;
const RATE_GRID_TTL_MS = 5 * 60_000;

/**
 * The cached grid for a tenant. `fresh: true` (the rates refresh) reads Kwentra again. When Kwentra
 * cannot be read, the last good grid stays in use and is tried again on the next call.
 */
async function rateDefinitions(tenantId, { fresh = false } = {}) {
  const tenant = String(tenantId || getTenantId());
  let entry = rateGrids.get(tenant);
  if (!entry) rateGrids.set(tenant, (entry = { at: 0, complete: false, value: null, pending: null, pendingAt: 0 }));
  if (!fresh && entry.value && Date.now() - entry.at < RATE_GRID_TTL_MS) return entry.value;
  // Callers share one pull; a fresh request does not settle for one that started a while ago.
  if (entry.pending && (!fresh || Date.now() - entry.pendingAt < 5000)) return entry.pending;
  const startedAt = Date.now();
  const pending = loadRateGrid(tenant, entry.value || [], startedAt)
    .then(({ definitions, complete }) => {
      // An older pull that finishes late never replaces a newer one.
      if (startedAt >= entry.at || !entry.value) {
        entry.value = definitions;
        entry.complete = complete;
        // An incomplete grid is tried again in a minute, not on every guest visit.
        entry.at = complete ? startedAt : retryInAMinute();
      }
      return definitions;
    })
    .catch((err) => {
      console.warn(`[kwentra] rate grid for tenant ${tenant} failed:`, err.message);
      if (entry.value) {
        entry.complete = false;
        entry.at = retryInAMinute();
        return entry.value;
      }
      throw err;
    })
    .finally(() => {
      if (entry.pending === pending) entry.pending = null;
    });
  entry.pending = pending;
  entry.pendingAt = startedAt;
  return pending;
}

const retryInAMinute = () => Date.now() - RATE_GRID_TTL_MS + 60_000;

/** False when the newest grid of this tenant could not be read completely. */
function rateGridIsCurrent(tenantId) {
  return Boolean(rateGrids.get(String(tenantId || getTenantId()))?.complete);
}

async function loadRateGrid(tenant, previous, startedAt) {
    let complete = true;
    channelCache.delete(tenant);
    const listed = await listRates({ tenantId: tenant });
    const codeOf = (rate) => rate?.code || rate?.rate_code || rate?.name || rate?.description || '';
    const chosen = [];
    for (const rate of listed) {
      const id = String(rate?.id ?? '');
      const code = codeOf(rate);
      const plan = planCodeForKwentraRate(code);
      if (!id || !plan || chosen.some((item) => item.id === id)) continue;
      chosen.push({ id, code, plan });
    }

    const load = async (items) => {
      const out = [];
      const bodies = await Promise.all(
        items.map((item) => fetchRateBody(item.id, tenant).then((loaded) => ({ loaded }), () => ({ failed: true })))
      );
      for (const [index, item] of items.entries()) {
        const { loaded, failed } = bodies[index];
        if (failed) {
          // Keep what this rate sold last time and try again on the next refresh.
          complete = false;
          const old = previous.find((d) => d.rateId === item.id);
          if (old) out.push(old);
          continue;
        }
        if (!loaded?.rate) continue;
        const rate = loaded.rate;
        const code = rate.code || rate.rate_code || item.code || '';
        const plan = item.fromChannel ? item.plan : planCodeForKwentraRate(code) || item.plan;
        if (!plan) continue;
        const currency = String(rate.currency?.code || rate.currency_code || (typeof rate.currency === 'string' ? rate.currency : '') || 'USD').toUpperCase();
        if (currency && currency !== 'USD') continue;
        out.push({
          rateId: String(rate.id || item.id),
          rateCode: code,
          plan,
          fromChannel: Boolean(item.fromChannel),
          onWeb: true,
          onChannel: true,
          score: plan === 'BB' ? 0 : 1,
          rows: (loaded.details || [])
            .map(normalizeRateDetail)
            .filter((row) => row.start && row.end && (row.allTypes || row.roomTypeIds.length)),
        });
      }
      return out;
    };

    let definitions = await load(chosen);
    // Rows Kwentra pushed before this pull started are already in it (or were since changed): drop them.
    const pushedAll = (webhookRatePlans.get(tenant) || [])
      .map((d) => ({ ...d, rows: d.rows.filter((r) => !complete || startedAt - r.receivedAt < PUSHED_HOLD_MS) }))
      .filter((d) => d.rows.length);
    webhookRatePlans.set(tenant, pushedAll);
    if (!hasPricedRow(definitions) && !hasPricedRow(pushedAll.filter((d) => planCodeForKwentraRate(d.rateCode)))) {
      const channel = await websiteChannel(tenant);
      const extra = channel.rateIds
        .filter((id) => !chosen.some((item) => item.id === id))
        .map((id) => {
          const code = codeOf(listed.find((rate) => String(rate?.id ?? '') === id));
          return { id, code, plan: channelRatePlan(code), fromChannel: true };
        });
      const fromChannel = (await load(extra)).map((definition) => ({ ...definition, plan: channelRatePlan(definition.rateCode) }));
      if (hasPricedRow(fromChannel)) {
        console.log(`[kwentra] tenant ${tenant}: no priced "Website" rate — selling its Hotel Website channel rates ${fromChannel.map((d) => `${d.rateId}:${d.rateCode}`).join(', ')}`);
        definitions = [...definitions, ...fromChannel];
      }
    }
    definitions.sort((a, b) => a.score - b.score || a.rateCode.localeCompare(b.rateCode));
    const sold = new Set(definitions.map((definition) => definition.rateId));
    const pushed = pushedAll.filter((definition) => sold.has(definition.rateId) || planCodeForKwentraRate(definition.rateCode));
    return { definitions: overlayPushed(definitions, pushed), complete };
}

const rowKey = (row) => `${row.start}|${row.end}|${row.roomTypeIds.join(',')}`;

/** Pushed rows replace the same date range in the pulled rate; every other row stays. */
function overlayPushed(definitions, pushed) {
  const byId = new Map(definitions.map((d) => [d.rateId, d]));
  for (const push of pushed) {
    const base = byId.get(push.rateId);
    if (!base) {
      byId.set(push.rateId, push);
      continue;
    }
    const replaced = new Set(push.rows.map(rowKey));
    byId.set(push.rateId, { ...base, rows: [...push.rows, ...base.rows.filter((r) => !replaced.has(rowKey(r)))] });
  }
  return [...byId.values()];
}

/** Rate rows pushed by Kwentra `rate_plans` webhooks, keyed by tenant. USD rows only. */
const webhookRatePlans = new Map();

function preferredChannelId(tenantId) {
  try {
    const map = JSON.parse(process.env.KWENTRA_CHANNEL_IDS || '{}');
    if (map?.[tenantId] != null && map[tenantId] !== '') return String(map[tenantId]);
  } catch {
    /* ignore bad JSON */
  }
  return String(process.env.KWENTRA_CHANNEL_ID || '').trim();
}

/**
 * Collapse channel copies of the same room-type night.
 * The website channel wins when it is configured; otherwise the highest avail
 * (the type still has rooms if any channel can sell them).
 */
function collapseInventoryDays(days, tenantId) {
  const preferred = preferredChannelId(tenantId);
  const grouped = new Map();
  for (const day of days) {
    if (!day.roomTypeId || !day.date) continue;
    const key = `${day.roomTypeId}|${day.date}`;
    const prev = grouped.get(key);
    if (!prev) {
      grouped.set(key, day);
      continue;
    }
    if (preferred && day.channel === preferred) grouped.set(key, day);
    else if (preferred && prev.channel === preferred) continue;
    else if (day.avail > prev.avail) grouped.set(key, day);
  }
  return [...grouped.values()];
}

/** Store rate_plans webhook rows so calendars price 1–6 adults without another Kwentra pull. */
function rememberRatePlans(tenantId, payload) {
  const tenant = String(tenantId || payload?.tenant_id || '');
  if (!tenant) return { rates: 0, reason: 'missing_tenant' };
  const rows = Array.isArray(payload) ? payload : payload?.rates || [];
  if (!rows.length) return { rates: 0 };
  const usd = rows.filter((row) => String(row.currency || 'USD').toUpperCase() === 'USD');
  if (!usd.length) return { rates: 0, skipped: 'no_usd' };
  const existing = new Map((webhookRatePlans.get(tenant) || []).map((d) => [d.rateId, d]));
  for (const row of usd) {
    const rateId = String(row.rate ?? row.rate_id ?? row.id ?? '');
    if (!rateId) continue;
    const detail = normalizeRateDetail(row);
    if (!detail.start || !detail.end || (!detail.allTypes && !detail.roomTypeIds.length)) continue;
    const prev = existing.get(rateId) || { rateId, rateCode: row.code || '', score: 0, onWeb: true, rows: [] };
    const signature = `${detail.start}|${detail.end}|${detail.roomTypeIds.join(',')}`;
    prev.rows = prev.rows.filter((r) => `${r.start}|${r.end}|${r.roomTypeIds.join(',')}` !== signature);
    prev.rows.push({ ...detail, receivedAt: Date.now() });
    existing.set(rateId, prev);
  }
  const plans = [...existing.values()];
  webhookRatePlans.set(tenant, plans);
  // Show the pushed rows at once, and have the next read pull the whole grid again.
  const grid = rateGrids.get(tenant);
  if (grid?.value) {
    grid.value = overlayPushed(grid.value, plans);
    grid.at = 0;
  }
  return {
    rates: plans.length,
    rows: usd.length,
    plans: plans.map((d) => ({ rateId: d.rateId, roomTypes: d.rows.flatMap((r) => r.roomTypeIds), adults: d.rows[0]?.adults || [] })),
  };
}

/** Markets or sources of a tenant → [{id, code, description}] */
async function listLookup(key, { tenantId } = {}) {
  return listAll(pathFor(key), {
    tenantId,
    maxPages: 5,
    query: { 'include[]': LOOKUP_INCLUDES },
    keys: [key, 'results'],
  });
}

/**
 * Billing departments of a tenant → [{id, code, name, type, paymentType, active}].
 * type: "debit" = charges (Room Revenue…), "credit" = payments (cash, card, city ledger), "tax".
 */
async function listDepartments({ tenantId } = {}) {
  const tenant = String(tenantId || getTenantId());
  return cached(`departments:${tenant}`, async () =>
    (await listAll(pathFor('departments'), { tenantId: tenant, maxPages: 5, keys: ['departments', 'results'] })).map((d) => ({
      id: String(d.id),
      code: d.code != null ? String(d.code) : '',
      name: d.description || d.name || '',
      type: String(d.type || '').toLowerCase(),
      paymentType: d.payment_type || null,
      active: d.is_active !== false,
    }))
  );
}

/** Per-tenant id from a JSON env map like {"394": "2", "375": "5"} */
function tenantMapValue(envName, tenant) {
  try {
    const map = JSON.parse(process.env[envName] || '{}');
    const value = map?.[tenant];
    return value != null ? String(value).trim() : '';
  } catch {
    console.warn(`[kwentra] ${envName} is not valid JSON`);
    return '';
  }
}

/**
 * Market and source ids for website bookings in a tenant, first found of:
 * KWENTRA_MARKET_IDS / KWENTRA_SOURCE_IDS (JSON per tenant), KWENTRA_MARKET_ID / KWENTRA_SOURCE_ID,
 * the entry whose name matches KWENTRA_MARKET_NAME / KWENTRA_SOURCE_NAME.
 * Without a name setting: source = "Individual" / "Independent" (code IN preferred), market = none —
 * Prime does not tie markets to the channel, so the reservation is sent without one.
 */
async function websiteMarketSource(tenantId) {
  const tenant = String(tenantId || getTenantId());
  const pick = async (key, envId, envName, defaultName) => {
    const forced = tenantMapValue(`${envId}S`, tenant) || String(process.env[envId] || '').trim();
    if (forced) return forced;
    const wanted = process.env[envName] ? new RegExp(process.env[envName], 'i') : defaultName;
    if (!wanted) return '';
    try {
      return await cached(`${key}:${tenant}`, async () => {
        const list = await listLookup(key, { tenantId: tenant });
        const matches = list.filter((m) => wanted.test(String(m.description || m.name || '').trim()) || wanted.test(String(m.code || '').trim()));
        const match = matches.find((m) => /^IN$/i.test(String(m.code || '').trim())) || matches[0];
        return match?.id != null ? String(match.id) : '';
      });
    } catch (err) {
      console.warn(`[kwentra] ${key} lookup failed:`, err.message);
      return '';
    }
  };
  return {
    market: await pick('markets', 'KWENTRA_MARKET_ID', 'KWENTRA_MARKET_NAME', null),
    source: await pick('sources', 'KWENTRA_SOURCE_ID', 'KWENTRA_SOURCE_NAME', /^(individual|independent)$/i),
  };
}

/* ——— Reservations ——— */

function extractReservations(payload) {
  if (!payload) return [];
  if (Array.isArray(payload.results?.reservations)) return payload.results.reservations;
  if (Array.isArray(payload.reservations)) return payload.reservations;
  if (Array.isArray(payload.results)) return payload.results;
  if (Array.isArray(payload)) return payload;
  return [];
}

function appendIncludes(url, includes) {
  for (const field of includes) url.searchParams.append('include[]', field);
}

/** GET /api/reservation/individualreservation/v2/ */
async function listReservations({
  arrivalGte,
  arrivalLte,
  stateRegex = 'Checked In|Checked Out|No Show|Expected|Canceled',
  sort = '-id',
  includes = RESERVATION_INCLUDES,
  extraQuery = {},
  tenantId,
} = {}) {
  const url = new URL(`${baseUrl()}${pathFor('reservations')}`);
  appendIncludes(url, includes);
  if (sort) url.searchParams.append('sort[]', sort);
  if (stateRegex) url.searchParams.set('filter{state.name.regex}', stateRegex);
  if (arrivalGte) url.searchParams.set('filter{arrival_date.gte}', arrivalGte);
  if (arrivalLte) url.searchParams.set('filter{arrival_date.lte}', arrivalLte);
  Object.entries(extraQuery).forEach(([k, v]) => {
    if (v != null && v !== '') url.searchParams.set(k, String(v));
  });

  const data = await kwentraFetch(url.toString(), { tenantId });
  const reservations = extractReservations(data);
  return {
    count: data?.count ?? reservations.length,
    next: data?.next ?? null,
    previous: data?.previous ?? null,
    reservations,
    raw: data,
  };
}

/** POST /api/reservation/individualreservation/v2/ → { id } (400 = overbooking / validation) */
async function createReservation(body, { tenantId } = {}) {
  const data = await kwentraFetch(pathFor('reservations'), { method: 'POST', body, tenantId });
  return { id: data?.id ?? data?.reservation?.id ?? null, data };
}

/** PUT /api/reservation/individualreservation/v2/{id}/ */
async function updateReservation(id, body, { tenantId } = {}) {
  return kwentraFetch(pathFor('reservation', id), { method: 'PUT', body, tenantId });
}

/** GET /api/reservation/individualreservation/v2/{id}/ */
async function getReservation(id, { tenantId, includes = ['state.name'] } = {}) {
  const data = await kwentraFetch(pathFor('reservation', id), { tenantId, query: { 'include[]': includes } });
  return data?.reservation || data;
}

/** Kwentra cancels an unpaid ON_HOLD reservation at its hold date; the state turns "Canceled" */
const isCancelledReservation = (reservation) => /cancel/i.test(String(reservation?.state?.name || reservation?.state || ''));

/**
 * Billing account of a reservation: Kwentra's `account` — the id it returns when the reservation is created,
 * where the payment must be posted (same tenant). KWENTRA_RESERVATION_ACCOUNT_FIELD can name another field.
 */
function reservationAccountId(reservation) {
  if (!reservation || typeof reservation !== 'object') return null;
  const nested = reservation.reservation;
  if (nested && typeof nested === 'object' && nested !== reservation) {
    const fromNested = reservationAccountId({ ...nested, reservation: null });
    if (fromNested) return fromNested;
  }
  const fields = [process.env.KWENTRA_RESERVATION_ACCOUNT_FIELD, 'account', 'billing_account', 'account_id', 'reservation_account'].filter(Boolean);
  for (const field of fields) {
    const v = reservation[field];
    const id = v && typeof v === 'object' ? v.id ?? v.pk : v;
    if (id != null && id !== '' && Number.isFinite(Number(id))) return Number(id);
  }
  return null;
}

/**
 * Billing API — POST /api/income/payment/?account={id}&window_number={n}
 * [{ department, amount, comments }]. Kwentra: do not send card number or card type.
 * Comments are limited to 350 characters. The account id comes from the reservation.
 */
async function postPayment({ tenantId, accountId, windowId, windowNumber = 1, department, amount, comments } = {}) {
  const query = windowId ? { window: windowId } : { account: accountId, window_number: windowNumber };
  const posting = {
    department: Number(department),
    amount: Number(amount),
    comments: String(comments || '').slice(0, 350),
  };
  return kwentraFetch(pathFor('payment'), { method: 'POST', query, body: [posting], tenantId });
}

/** GET /api/currencies/currency/ — code, description, and factor (EGP factor is 1). */
async function listCurrencies({ tenantId, fresh = false } = {}) {
  const tenant = String(tenantId || getTenantId() || '');
  return cachedLive(`currencies:${tenant}|`, fresh, async () => {
    const data = await kwentraFetch(pathFor('currencies'), {
      tenantId,
      query: { 'include[]': ['code', 'description', 'factor', 'is_active', 'is_default'] },
    });
    return extractList(data, ['currencies']).map((row) => ({
      id: row.id,
      code: String(row.code || '').toUpperCase(),
      description: row.description || '',
      factor: Number(row.factor),
      active: row.is_active !== false,
      isDefault: Boolean(row.is_default),
    }));
  });
}

/**
 * Kwentra stores each currency as “how many EGP equal 1 unit” (EGP factor is 1).
 * 1 USD → EGP is the USD factor. 1 USD → EUR is USD factor / EUR factor.
 */
function rateFromFactors(factors, from, to) {
  const a = String(from || 'USD').toUpperCase();
  const b = String(to || 'EGP').toUpperCase();
  if (a === b) return 1;
  const fa = Number(factors?.[a]);
  const fb = Number(factors?.[b]);
  if (!(fa > 0) || !(fb > 0)) {
    const err = new Error(`Kwentra has no exchange factor for ${a} to ${b}`);
    err.status = 502;
    throw err;
  }
  return fa / fb;
}

function factorTable(rows) {
  const factors = {};
  for (const row of rows || []) {
    if (!row?.code || row.active === false || !(Number(row.factor) > 0)) continue;
    factors[String(row.code).toUpperCase()] = Number(row.factor);
  }
  return factors;
}

/** Live Kwentra exchange rate. Pass fresh on a booking so the charge is not a cached factor. */
async function currencyRate({ from = 'USD', to = 'EGP', tenantId, fresh = false } = {}) {
  const rows = await listCurrencies({ tenantId, fresh });
  const factors = factorTable(rows);
  const source = String(from || 'USD').toUpperCase();
  const quote = String(to || 'EGP').toUpperCase();
  return {
    rate: rateFromFactors(factors, source, quote),
    from: source,
    to: quote,
    factors,
    source: 'kwentra',
  };
}
async function listPostings({ tenantId, accountId, windowId } = {}) {
  const data = await kwentraFetch(pathFor('postings'), { query: { account: accountId, window: windowId }, tenantId });
  return extractList(data, ['postings']);
}

const UPDATE_INCLUDES = [
  'state.name',
  'name',
  'other_names',
  'room_nights.number_of_adults',
  'room_nights.number_of_children',
  'room_nights.room_number',
  'room_nights.manual_rate',
  'room_nights.rate_amount',
  'room_nights.daily_charges_posted',
];

/** Linked records come back as {id, …}; Kwentra's update body takes the id, or "" when empty */
const refId = (v) => (v && typeof v === 'object' ? v.id ?? '' : v ?? '');

/**
 * The full body Kwentra's Update Reservation expects, rebuilt from GET — an update must carry the
 * whole reservation (not just the changed fields) plus its current updated_on (edit lock).
 */
function reservationUpdateBody(r, changes = {}) {
  return {
    id: r.id,
    arrival_date: r.arrival_date,
    departure_date: r.departure_date,
    check_in_time: r.check_in_time,
    check_out_time: r.check_out_time,
    purpose_of_stay: r.purpose_of_stay,
    rate_confirmation: r.rate_confirmation,
    reservation_confirmation: r.reservation_confirmation,
    guarantee_type: refId(r.guarantee_type),
    reservation_mode: r.reservation_mode || 'daily',
    room_nights: (r.room_nights || []).map((n) => ({
      room_type: refId(n.room_type),
      actual_room_type: refId(n.actual_room_type),
      rate: refId(n.rate),
      room_number: refId(n.room_number) || null,
      from_date: n.from_date,
      to_date: n.to_date,
      number_of_adults: n.number_of_adults,
      number_of_children: n.number_of_children,
      children: n.children || [],
      manual_rate: Boolean(n.manual_rate),
      ...(n.manual_rate && n.rate_amount != null ? { rate_amount: n.rate_amount } : {}),
      daily_charges_posted: Boolean(n.daily_charges_posted),
      board_type: refId(n.board_type) || null,
      discount_amount: n.discount_amount ?? 0,
      discount_percentage: n.discount_percentage ?? 0,
    })),
    market: refId(r.market),
    source: refId(r.source),
    channel: refId(r.channel),
    voucher_no: r.voucher_no || '',
    block: refId(r.block),
    country: r.country?.iso || refId(r.country),
    state: r.state,
    arrival_flight_number: r.arrival_flight_number ?? null,
    arrival_flight_time: r.arrival_flight_time ?? null,
    departure_flight_number: r.departure_flight_number ?? null,
    departure_flight_time: r.departure_flight_time ?? null,
    booker: refId(r.booker),
    name: refId(r.name),
    other_names: (r.other_names || []).map(refId),
    group_reservation: refId(r.group_reservation),
    account: refId(r.account),
    credit_card: r.credit_card || '',
    guest_flag: refId(r.guest_flag),
    order: refId(r.order),
    first_meal: refId(r.first_meal),
    language: refId(r.language),
    company: refId(r.company),
    remarks: r.remarks || '',
    hold_date: r.hold_date ?? null,
    hold_status: r.hold_status || 'CONFIRMED',
    do_not_move: Boolean(r.do_not_move),
    auto_send_folio: Boolean(r.auto_send_folio),
    updated_on: r.updated_on ?? null,
    ...changes,
  };
}

/** Change fields on a reservation: GET it, apply the changes to the full body, PUT it back */
async function updateReservationFields(id, changes, { tenantId } = {}) {
  const current = await getReservation(id, { tenantId, includes: UPDATE_INCLUDES });
  return updateReservation(id, reservationUpdateBody(current, changes), { tenantId });
}

/** ON_HOLD → CONFIRMED after payment: the hold date is removed so Kwentra no longer auto-cancels it */
async function confirmHeldReservation(id, { tenantId } = {}) {
  return updateReservationFields(id, { hold_status: 'CONFIRMED', hold_date: null }, { tenantId });
}

/**
 * PUT …/v2/{id}/reinstate/ — bring a cancelled reservation back (same reservation, same id), confirmed.
 * Used when the guest paid after Kwentra auto-cancelled the hold; fails when the room is gone.
 */
async function reinstateReservation(id, reason, { tenantId } = {}) {
  const current = await getReservation(id, { tenantId, includes: UPDATE_INCLUDES });
  const body = reservationUpdateBody(current, { hold_status: 'CONFIRMED', hold_date: null, reason });
  delete body.state;
  return kwentraFetch(`${pathFor('reservation', id).replace(/\/$/, '')}/reinstate/`, { method: 'PUT', body, tenantId });
}

/** Kept for callers that pass a partial patch — sent as a full update */
async function patchReservation(id, patch, { tenantId } = {}) {
  return updateReservationFields(id, patch, { tenantId });
}

/** PATCH …/{id}/change_state/ — Expected | Checked In | Checked Out | Canceled | No'Show */
async function changeReservationState(id, state, reason = '', { tenantId } = {}) {
  return kwentraFetch(pathFor('reservationState', id), { method: 'PATCH', body: { state, reason }, tenantId });
}

async function cancelReservation(id, reason = 'Cancelled from the website', { tenantId } = {}) {
  return changeReservationState(id, 'Canceled', reason, { tenantId });
}

/** POST …/v2/{id}/note/ — shows in the reservation Notes panel. type: internal | external | billing */
async function addReservationNote(id, note, { type = 'external', tenantId } = {}) {
  const text = String(note || '').trim();
  if (!text) return null;
  const types = [...new Set([type, 'external', 'internal'].filter(Boolean))];
  let last;
  for (const noteType of types) {
    try {
      return await kwentraFetch(pathFor('reservationNote', id), { method: 'POST', body: { type: noteType, note: text }, tenantId });
    } catch (err) {
      last = err;
      if (err.status && err.status !== 400) break;
    }
  }
  throw last;
}

/* ——— Guest profiles ——— */

const profilePath = (id) => `${pathFor('profiles').replace(/\/$/, '')}/${encodeURIComponent(id)}/`;

/** GET /api/core/individualprofile/v3/:id */
async function getGuestProfile(profileId, { includes = PROFILE_INCLUDES, tenantId } = {}) {
  const url = new URL(`${baseUrl()}${profilePath(profileId)}`);
  appendIncludes(url, includes);
  const data = await kwentraFetch(url.toString(), { tenantId });
  return data?.individual_profile || data;
}

/** PUT /api/core/individualprofile/v3/:id/ — the docs ask for every field from GET */
async function updateGuestProfile(profileId, body, { tenantId } = {}) {
  const data = await kwentraFetch(profilePath(profileId), { method: 'PUT', body, tenantId });
  return data?.individual_profile || data;
}

/** GET profile → merge patch → PUT full body (documented edit flow) */
async function patchGuestProfile(profileId, patch = {}, { tenantId } = {}) {
  const current = await getGuestProfile(profileId, { tenantId });
  const next = {
    first_name: current.first_name,
    last_name: current.last_name,
    date_of_birth: current.date_of_birth,
    language: current.language,
    gender: current.gender,
    nationality_object: current.nationality_object?.id || current.nationality || null,
    guest_preferences: current.guest_preferences,
    letter_greeting: current.letter_greeting,
    place_of_birth: current.place_of_birth || '',
    company: current.company,
    occupation: current.occupation,
    old_id: current.old_id,
    loyalty_points: current.loyalty_points ?? null,
    document_type: current.document_type || '',
    ID_number: current.ID_number,
    issue_place: current.issue_place,
    issue_date: current.issue_date,
    expiry_date: current.expiry_date,
    passport: current.passport,
    driving_license_number: current.driving_license_number,
    email: current.email,
    mobile: current.mobile,
    telephone: current.telephone || '',
    work_phone: current.work_phone,
    keep_email: current.keep_email ?? false,
    email_third_party: current.email_third_party ?? false,
    keep_personal_info: current.keep_personal_info ?? false,
    individualprofilecontactinfo_set: current.individualprofilecontactinfo_set || [],
    attachments: current.attachments ?? null,
    ...patch,
  };
  return updateGuestProfile(profileId, next, { tenantId });
}

function splitName(fullName = '') {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);
  const first_name = parts[0] || 'Guest';
  const last_name = parts.slice(1).join(' ') || first_name;
  return { first_name, last_name, name: parts.join(' ') || first_name };
}

const isoCountry = (value) => (/^[A-Za-z]{2}$/.test(String(value || '').trim()) ? String(value).trim().toUpperCase() : null);

/**
 * Individual Profile v3 body from the website guest form, in the shape of Kwentra's example:
 * nationality_object = ISO-2 code, one contact entry (contact_type "1") carrying the country of
 * residence, unused fields null. ID / passport numbers are not collected online — front desk takes them.
 */
function buildProfilePayloadFromGuest({ name, email, phone, notes, nationality, country, address, city } = {}) {
  const { first_name, last_name } = splitName(name);
  const iso = isoCountry(nationality);
  const residence = isoCountry(country) || iso;
  const contacts = residence
    ? [{ address: address || '', city: city || '', country: residence, zip_code: '', id: null, profile: null, po_box: '', contact_type: '1' }]
    : [];
  return {
    first_name,
    last_name,
    date_of_birth: null,
    language: null,
    gender: null,
    nationality_object: iso,
    guest_preferences: notes || null,
    letter_greeting: null,
    place_of_birth: null,
    company: null,
    occupation: null,
    old_id: null,
    loyalty_points: null,
    is_house_use_officer: null,
    document_type: null,
    ID_number: null,
    version_number: null,
    issue_place: null,
    issue_date: null,
    expiry_date: null,
    passport: null,
    driving_license_number: null,
    email: email || null,
    mobile: phone || null,
    telephone: null,
    work_phone: null,
    keep_email: null,
    email_third_party: null,
    keep_personal_info: null,
    individualprofilecontactinfo_set: contacts,
    attachments: null,
  };
}

/** POST /api/core/individualprofile/v3/ */
async function createGuestProfile(guest, { tenantId } = {}) {
  const data = await kwentraFetch(pathFor('profiles'), { method: 'POST', body: buildProfilePayloadFromGuest(guest), tenantId });
  return data?.individual_profile || data;
}

/**
 * Website → Kwentra guest profile: update when we know the profile id, otherwise create one.
 */
async function sendGuestFromWebsite(guest = {}, { tenantId } = {}) {
  const { profileId, name, email, phone, notes, nationality, country, address, city } = guest;
  if (!name || !email) {
    const err = new Error('name and email are required to send guest to Kwentra');
    err.status = 400;
    throw err;
  }
  if (profileId) {
    const patch = { ...splitName(name), email, mobile: phone || '', guest_preferences: notes || '' };
    if (/^[A-Za-z]{2}$/.test(String(nationality || ''))) patch.nationality_object = String(nationality).toUpperCase();
    return { action: 'updated', profile: await patchGuestProfile(profileId, patch, { tenantId }) };
  }
  const profile = await createGuestProfile({ name, email, phone, notes, nationality, country, address, city }, { tenantId });
  return { action: 'created', profile };
}

/** POST /api/core/individualprofile/v3/:id/attachments (multipart) */
async function uploadGuestAttachment(profileId, fileBuffer, filename, contentType = 'application/octet-stream', { tenantId } = {}) {
  const form = new FormData();
  form.append('file', new Blob([fileBuffer], { type: contentType }), filename);
  return kwentraFetch(`${profilePath(profileId)}attachments`, { method: 'POST', formData: form, tenantId });
}

module.exports = {
  isConfigured,
  rateRestrictions,
  runInBackground,
  queueStatus,
  authStatus,
  suspendedTenants,
  passwordStatus,
  getTenantId,
  baseUrl,
  pathFor,
  kwentraFetch,
  extractList,
  listAll,
  listAccessibleClients,
  getMainCompany,
  listRoomTypes,
  listRooms,
  listRoomRack,
  getAvailability,
  collectAvailabilityDays,
  collapseInventoryDays,
  rememberRatePlans,
  listBlockingReservations,
  listRates,
  quoteTotalStay,
  listChannelProfiles,
  websiteChannel,
  websiteChannelId,
  webRateIds,
  rateDefinitions,
  listDepartments,
  listCurrencies,
  rateFromFactors,
  currencyRate,
  listLookup,
  websiteMarketSource,
  clearLookupCache,
  clearLiveCache,
  rateGridIsCurrent,
  listReservations,
  createReservation,
  updateReservation,
  patchReservation,
  updateReservationFields,
  confirmHeldReservation,
  reinstateReservation,
  reservationUpdateBody,
  getReservation,
  isCancelledReservation,
  reservationAccountId,
  postPayment,
  listPostings,
  changeReservationState,
  cancelReservation,
  addReservationNote,
  getGuestProfile,
  updateGuestProfile,
  patchGuestProfile,
  createGuestProfile,
  sendGuestFromWebsite,
  buildProfilePayloadFromGuest,
  uploadGuestAttachment,
  RESERVATION_INCLUDES,
  PROFILE_INCLUDES,
};
