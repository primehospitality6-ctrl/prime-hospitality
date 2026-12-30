/**
 * Guest reviews. A guest opens /review/:token from the email sent at 12:00 on checkout day.
 *   GET  /api/reviews/:token  → the stay being reviewed (and the review, if already written)
 *   POST /api/reviews/:token  { rating 1–5, comment, name } → saved and shown on the unit page
 */

const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const store = require('../lib/cmsStore');
const { cairoNow } = require('../services/reviewRequests');

const router = Router();
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 60, keyGenerator: (req) => require('../lib/clientIp').clientIp(req), standardHeaders: true, legacyHeaders: false }));

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const firstName = (b) => String(b.primaryGuestName || b.name || '').trim().split(/\s+/)[0] || '';

/** The booking behind a review link, with its unit. */
async function stayFor(token) {
  const booking = token ? await store.findBookingByReviewToken(String(token)) : null;
  if (!booking) return null;
  const unit = (await store.findUnit(booking.listingId).catch(() => null)) || (await store.findUnit(booking.slug).catch(() => null));
  return { booking, unit };
}

router.get(
  '/:token',
  wrap(async (req, res) => {
    const stay = await stayFor(req.params.token);
    if (!stay) return res.status(404).json({ error: 'This review link is not valid.' });
    const { booking, unit } = stay;
    const review = await store.findReviewByBooking(booking.id);
    res.set('Cache-Control', 'no-store');
    res.json({
      property: booking.property || '',
      unitTitle: unit?.title || booking.listingTitle || '',
      slug: unit?.slug || booking.slug || '',
      image: unit?.images?.[0] || '',
      arrivalDate: booking.arrivalDate,
      departureDate: booking.departureDate,
      firstName: firstName(booking),
      locale: booking.locale === 'ar' ? 'ar' : 'en',
      review: review ? { rating: review.rating, comment: review.comment, guestName: review.guestName } : null,
    });
  })
);

router.post(
  '/:token',
  wrap(async (req, res) => {
    const stay = await stayFor(req.params.token);
    if (!stay) return res.status(404).json({ error: 'This review link is not valid.' });
    const { booking, unit } = stay;
    if (!unit) return res.status(410).json({ error: 'This stay is no longer on the website.' });
    // Reviews open on checkout day
    if (String(booking.departureDate || '') > cairoNow().date) {
      return res.status(400).json({ error: 'You can review your stay from your checkout day.' });
    }
    if (await store.findReviewByBooking(booking.id)) {
      return res.status(409).json({ error: 'You have already reviewed this stay. Thank you!' });
    }
    const rating = Number(req.body?.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Please choose 1 to 5 stars.' });
    const comment = clean(req.body?.comment, 2000);
    if (comment.length < 3) return res.status(400).json({ error: 'Please write a few words about your stay.' });
    const guestName = clean(req.body?.name, 40) || firstName(booking);
    const review = await store.createReview({
      bookingId: booking.id,
      unitId: unit.id,
      slug: unit.slug,
      rating,
      comment,
      guestName,
      locale: req.body?.locale === 'ar' ? 'ar' : booking.locale === 'ar' ? 'ar' : 'en',
    });
    res.status(201).json({ ok: true, review: { rating: review.rating, comment: review.comment, guestName: review.guestName }, slug: unit.slug });
  })
);

module.exports = router;
