const { Router } = require('express');
const { randomUUID } = require('crypto');
const { sendOwnerRequest } = require('../services/emailService');

const router = Router();
const inquiries = [];

router.post('/contact', (req, res) => {
  const { name, email, message } = req.body || {};
  if (!name || !email || !message) {
    return res.status(400).json({ error: 'name, email, and message are required' });
  }
  const item = {
    id: randomUUID(),
    type: 'contact',
    name,
    email,
    message,
    createdAt: new Date().toISOString(),
  };
  inquiries.unshift(item);
  res.status(201).json({ ok: true, item });
});

const clip = (value, max) => {
  const text = String(value ?? '').trim();
  return text ? text.slice(0, max) : null;
};

/** An owner asks to list their unit (Become a host page): emailed to the partnerships inbox at once. */
router.post('/partner', async (req, res) => {
  const body = req.body || {};
  const name = clip(body.name, 120);
  const email = clip(body.email, 200);
  if (!name || !email) {
    return res.status(400).json({ error: 'name and email are required' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }
  const item = {
    id: randomUUID(),
    type: 'partner',
    name,
    email,
    phone: clip(body.phone, 40),
    location: clip(body.location, 200),
    details: clip(body.details, 4000),
    createdAt: new Date().toISOString(),
  };
  inquiries.unshift(item);
  inquiries.length = Math.min(inquiries.length, 200);
  try {
    const result = await sendOwnerRequest(item);
    if (!result.sent) console.warn(`[owners] request from ${email} not emailed: ${result.reason}`);
  } catch (err) {
    // The owner still sees a thank-you; the request is in the server log so it is not lost.
    console.error(`[owners] could not email the request from ${email}:`, err.message, JSON.stringify(item));
  }
  res.status(201).json({ ok: true, id: item.id });
});

module.exports = router;
