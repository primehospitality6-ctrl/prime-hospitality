/**
 * "How was your stay?" email, sent at 12:00 on checkout day (services/reviewRequests.js).
 * Tapping a star in the email opens the review page with that rating chosen.
 */

const { isConfigured, confirmationContext, internals } = require('./emailService');

const { env, getTransporter, siteUrl, escapeHtml, button, colors, FONT } = internals;
const { INK, GOLD, MUTED, LINE, MIST, WHITE } = colors;

const COPY = {
  en: {
    subject: (place) => `How was your stay at ${place}?`,
    preheader: 'Tap a star to rate your stay. It takes a minute.',
    dear: (name) => `Dear ${name},`,
    lede: (place) => `Thank you for staying with us at ${place}. We hope you had a lovely time. Would you tell us, and future guests, how it went?`,
    tap: 'Tap a star to rate your stay',
    button: 'Write your review',
    note: 'Your review appears on the stay’s page on our website with your first name.',
    thanks: 'With thanks, the Prime Hospitality team',
    guest: 'Guest',
  },
  ar: {
    subject: (place) => `كيف كانت إقامتك في ${place}؟`,
    preheader: 'اضغط على نجمة لتقييم إقامتك. يستغرق الأمر دقيقة.',
    dear: (name) => `عزيزنا ${name}،`,
    lede: (place) => `شكرًا لإقامتك معنا في ${place}. نتمنى أن تكون قد استمتعت بوقتك. هل تخبرنا، وتخبر ضيوفنا القادمين، كيف كانت تجربتك؟`,
    tap: 'اضغط على نجمة لتقييم إقامتك',
    button: 'اكتب تقييمك',
    note: 'يظهر تقييمك في صفحة الإقامة على موقعنا مع اسمك الأول.',
    thanks: 'مع خالص الشكر، فريق برايم للضيافة',
    guest: 'ضيفنا',
  },
};

const firstName = (booking) => String(booking.primaryGuestName || booking.name || '').trim().split(/\s+/)[0] || '';

function buildReviewRequestHtml(booking, { link, place, unitName, image } = {}) {
  const locale = booking.locale === 'ar' ? 'ar' : 'en';
  const copy = COPY[locale];
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const align = locale === 'ar' ? 'right' : 'left';
  const name = firstName(booking) || copy.guest;
  const logo = `${siteUrl()}/brand/logo-light.png`;
  const stars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<a href="${escapeHtml(`${link}?rating=${n}`)}" style="display:inline-block;padding:0 5px;font-size:34px;line-height:1;color:${GOLD};text-decoration:none;" aria-label="${n}/5">&#9733;</a>`
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="${locale}" dir="ltr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@300;400;500&family=Noto+Kufi+Arabic:wght@300;400;500&display=swap" rel="stylesheet" />
  <title>${escapeHtml(copy.subject(place))}</title>
</head>
<body style="margin:0;padding:0;background:${MIST};color:${INK};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(copy.preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${MIST};padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:${WHITE};border:1px solid ${LINE};">
        <tr><td bgcolor="${INK}" style="background:${INK};padding:32px;text-align:center;">
          <img src="${escapeHtml(logo)}" alt="Prime Hospitality" width="180" style="display:block;width:180px;max-width:70%;height:auto;margin:0 auto;border:0;" />
        </td></tr>
        ${image ? `<tr><td><img src="${escapeHtml(image)}" alt="" width="600" style="display:block;width:100%;height:auto;border:0;" /></td></tr>` : ''}
        <tr><td dir="${dir}" style="padding:36px 36px 8px;text-align:${align};font-family:${FONT};">
          <p style="margin:0 0 14px;font-size:16px;color:${INK};">${escapeHtml(copy.dear(name))}</p>
          <p style="margin:0 0 8px;font-size:15px;font-weight:300;line-height:1.75;color:${INK};">${escapeHtml(copy.lede(place))}</p>
          ${unitName ? `<p style="margin:0;font-size:12px;color:${MUTED};">${escapeHtml(unitName)}</p>` : ''}
        </td></tr>
        <tr><td style="padding:22px 24px 6px;text-align:center;font-family:${FONT};">
          <p style="margin:0 0 10px;font-size:11px;font-weight:500;letter-spacing:${locale === 'ar' ? '0' : '0.22em'};text-transform:uppercase;color:${MUTED};">${escapeHtml(copy.tap)}</p>
          <div dir="ltr">${stars}</div>
        </td></tr>
        <tr><td style="padding:18px 24px 8px;text-align:center;">${button(link, copy.button, locale)}</td></tr>
        <tr><td dir="${dir}" style="padding:14px 36px 34px;text-align:${align};font-family:${FONT};">
          <p style="margin:0 0 18px;font-size:12px;line-height:1.6;color:${MUTED};">${escapeHtml(copy.note)}</p>
          <p style="margin:0;font-size:14px;color:${INK};">${escapeHtml(copy.thanks)}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** Send the review request for one booking; `link` is its private review page. */
async function sendReviewRequest(booking, link) {
  if (!isConfigured() || !booking?.email) return { sent: false, reason: 'not_configured' };
  const transport = getTransporter();
  if (!transport) return { sent: false, reason: 'no_transport' };
  const locale = booking.locale === 'ar' ? 'ar' : 'en';
  const copy = COPY[locale];
  const context = await confirmationContext(booking).catch(() => ({}));
  const english = booking.property || booking.listingTitle || 'Prime Hospitality';
  const rawUnit = context.unitName && context.unitName !== english ? context.unitName : '';
  // In Arabic, the property and unit read in Arabic too (the staff's Arabic names, then the site's translation)
  let place = english;
  let unitName = rawUnit;
  if (locale === 'ar') {
    const { translateTexts } = require('./translationService');
    [place, unitName] = await translateTexts([english, rawUnit], 'ar').catch(() => [english, rawUnit]);
  }
  const from = env('SMTP_FROM', 'MAIL_FROM') || env('SMTP_USER', 'MAIL_USER');
  const html = buildReviewRequestHtml(booking, { link, place, unitName, image: context.image || '' });
  const text = [copy.dear(firstName(booking) || copy.guest), '', copy.lede(place), '', `${copy.button}: ${link}`, '', copy.thanks].join('\n');
  await transport.sendMail({ from: `"Prime Hospitality" <${from}>`, to: booking.email, subject: copy.subject(place), text, html });
  return { sent: true };
}

module.exports = { sendReviewRequest, buildReviewRequestHtml, COPY };
