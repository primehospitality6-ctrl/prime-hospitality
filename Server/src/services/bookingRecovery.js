/**
 * A paid website booking must end up in Kwentra. When the first attempt fails (Kwentra busy, no
 * vacant room reported at that moment, a timeout…) this keeps trying every RETRY_MINUTES for
 * RETRY_HOURS, and emails reservations at once (and again when it succeeds).
 *
 * Never creates a second reservation: before each try it asks Kwentra for a reservation with the
 * booking's voucher number, and links that one if it already exists.
 */

const kwentra = require('./kwentraService');
const sync = require('./kwentraSync');
const email = require('./emailService');
const { listBookings, findBooking, updateBooking } = require('../lib/cmsStore');

const RETRY_MINUTES = () => Math.max(2, Number(process.env.KWENTRA_RETRY_MINUTES) || 5);
const RETRY_HOURS = () => Math.max(1, Number(process.env.KWENTRA_RETRY_HOURS) || 2);

const attempts = new Map(); // booking id → { count, alerted }
let running = false;

function paymentOf(booking) {
  return {
    amount: booking.rateAmount ?? booking.amount,
    currency: booking.rateCurrency || booking.currency || 'USD',
    merchantOrderId: booking.externalRef,
    provider: 'paymob',
    transactionId: booking.paymentTransactionId || undefined,
    paidIntegrationId: booking.paidIntegrationId || undefined,
  };
}

/** A reservation Kwentra already has for this voucher (e.g. created but the reply was lost). */
async function existingReservation(booking) {
  if (!booking.voucherNumber) return null;
  const tenantId = await sync.tenantForBooking(booking);
  const data = await kwentra.kwentraFetch('/api/reservation/individualreservation/v2/', {
    query: { 'filter{voucher_no}': booking.voucherNumber, page_size: 5 },
    tenantId,
  });
  const list = Object.values(data?.results || data || {}).find(Array.isArray) || [];
  const live = list.find((r) => !kwentra.isCancelledReservation(r)) || list[0];
  return live ? String(live.id) : null;
}

/** Called right after a paid booking was pushed: alert staff now if it did not reach Kwentra. */
async function afterPush(booking, result) {
  const notInKwentra = !result?.reservationId && !booking.kwentraReservationId;
  if (!notInKwentra && !result?.issue) return;
  const state = attempts.get(booking.id) || { count: 1, alerted: false };
  attempts.set(booking.id, state);
  if (!state.alerted) {
    state.alerted = true;
    const fresh = (await findBooking(booking.id).catch(() => null)) || booking;
    email.sendStaffAlert(fresh, { issue: result?.issue || (result?.errors || []).join('; ') }).catch((err) => console.warn('[recovery] alert email failed:', err.message));
  }
}

async function retryOne(booking) {
  const state = attempts.get(booking.id) || { count: 0, alerted: false };
  attempts.set(booking.id, state);
  state.count += 1;
  let reservationId = await existingReservation(booking).catch(() => null);
  let result;
  if (reservationId) {
    // Already in Kwentra: link it and post the payment on it (pushPayment never posts twice).
    await updateBooking(booking.id, { kwentraReservationId: reservationId });
    result = await sync.pushPaidBooking({ ...booking, kwentraReservationId: reservationId }, paymentOf(booking));
  } else {
    result = await sync.pushPaidBooking(booking, paymentOf(booking));
    reservationId = result?.reservationId || null;
  }
  await sync.recordPaymentResult(booking, result);
  if (reservationId) {
    console.log(`[recovery] ${booking.voucherNumber} is in Kwentra (reservation ${reservationId}) after ${state.count} retr${state.count === 1 ? 'y' : 'ies'}`);
    const fresh = (await findBooking(booking.id).catch(() => null)) || booking;
    if (state.alerted) email.sendStaffAlert(fresh, { resolved: !fresh.kwentraIssue, issue: fresh.kwentraIssue, attempts: state.count + 1 }).catch(() => {});
    attempts.delete(booking.id);
  } else if (!state.alerted) {
    await afterPush(booking, result);
  }
}

/** Paid bookings from the last RETRY_HOURS that are still not in Kwentra. */
async function retryUnpushed() {
  if (running || !kwentra.isConfigured()) return;
  running = true;
  try {
    const since = Date.now() - RETRY_HOURS() * 3600 * 1000;
    const due = (await listBookings()).filter(
      (b) => b.paymentStatus === 'paid' && !b.kwentraReservationId && b.createdAt && new Date(b.createdAt).getTime() >= since
    );
    for (const booking of due) {
      try {
        await retryOne(booking);
      } catch (err) {
        console.warn(`[recovery] ${booking.voucherNumber}: ${err.message}`);
      }
    }
  } catch (err) {
    console.warn('[recovery] could not list bookings:', err.message);
  } finally {
    running = false;
  }
}

let timer = null;
function start() {
  if (timer) return;
  timer = setInterval(() => retryUnpushed(), RETRY_MINUTES() * 60 * 1000);
  timer.unref?.();
  setTimeout(() => retryUnpushed(), 30 * 1000).unref?.();
}

module.exports = { start, retryUnpushed, afterPush, existingReservation };
