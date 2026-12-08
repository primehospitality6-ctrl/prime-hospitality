/**
 * Review requests: at 12:00 (Cairo) on checkout day, every guest who paid online and did not cancel gets
 * one "How was your stay?" email with a private link to the review page (/review/:token).
 *
 * Checked every 10 minutes. A guest the server missed (it was down at noon) is still emailed the next
 * day or two, between 09:00 and 21:00 — never at night, and never twice.
 * REVIEW_REQUESTS=false turns it off.
 */

const crypto = require('crypto');
const store = require('../lib/cmsStore');
const reviewEmail = require('./reviewEmail');
const { internals } = require('./emailService');

const TICK_MINUTES = 10;
const SEND_HOUR = 12; // checkout time
const CATCH_UP_DAYS = 3;
const QUIET_FROM = 21; // no emails from 21:00 …
const QUIET_UNTIL = 9; // … until 09:00

const SKIP_STATUSES = new Set(['cancelled', 'expired', 'payment_failed']);

/** Today's date (YYYY-MM-DD) and hour in Cairo. */
function cairoNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const reviewLink = (token) => `${internals.siteUrl()}/review/${encodeURIComponent(token)}`;

/** A stay that ended (paid online, not cancelled) and has not been asked for a review yet. */
function isDue(booking, { date, hour }) {
  if (!booking?.email || booking.reviewRequestedAt) return false;
  if (booking.paymentStatus !== 'paid' || SKIP_STATUSES.has(booking.status)) return false;
  const out = String(booking.departureDate || '');
  if (!out || out > date || out < addDays(date, -CATCH_UP_DAYS)) return false;
  if (hour >= QUIET_FROM || hour < QUIET_UNTIL) return false;
  // Checkout day: from 12:00. Earlier checkouts the server missed: any daytime hour.
  return out < date || hour >= SEND_HOUR;
}

let running = false;

async function tick(now = new Date()) {
  if (running) return { skipped: 'busy' };
  running = true;
  const sent = [];
  try {
    const clock = cairoNow(now);
    const due = (await store.listBookings()).filter((b) => isDue(b, clock));
    for (const booking of due) {
      try {
        // The private link is kept on the booking, so a retry sends the same one.
        let token = booking.reviewToken;
        if (!token) {
          token = crypto.randomBytes(18).toString('base64url');
          await store.updateBooking(booking.id, { reviewToken: token });
        }
        const result = await reviewEmail.sendReviewRequest({ ...booking, reviewToken: token }, reviewLink(token));
        if (!result.sent) {
          console.warn(`[reviews] ${booking.voucherNumber || booking.id}: not sent (${result.reason})`);
          continue;
        }
        await store.updateBooking(booking.id, { reviewRequestedAt: new Date().toISOString() });
        sent.push(booking.voucherNumber || booking.id);
      } catch (err) {
        console.warn(`[reviews] ${booking.voucherNumber || booking.id}: ${err.message}`);
      }
    }
    if (sent.length) console.log(`[reviews] review request sent for ${sent.join(', ')}`);
    return { sent };
  } finally {
    running = false;
  }
}

let timer = null;
function start() {
  if (String(process.env.REVIEW_REQUESTS || 'true').toLowerCase() === 'false' || timer) return;
  timer = setInterval(() => tick().catch((err) => console.warn('[reviews] check failed:', err.message)), TICK_MINUTES * 60 * 1000);
  timer.unref?.();
  // First check shortly after start-up
  setTimeout(() => tick().catch(() => null), 60 * 1000).unref?.();
}

module.exports = { start, tick, isDue, cairoNow, reviewLink };
