/**
 * sitemap.xml for Google: the public pages and every published stay, all on www.stayatprime.com.
 * The website (Vercel) serves it at https://www.stayatprime.com/sitemap.xml by passing the request here.
 */
const { getPublicUnits } = require('../lib/cmsStore');

const SITE = 'https://www.stayatprime.com';
const PAGES = [
  ['/', '1.0', 'daily'],
  ['/search', '0.9', 'daily'],
  ['/compounds', '0.8', 'weekly'],
  ['/about', '0.5', 'monthly'],
  ['/contact', '0.5', 'monthly'],
  ['/faq', '0.5', 'monthly'],
  ['/owners', '0.4', 'monthly'],
  ['/careers', '0.3', 'monthly'],
  ['/terms', '0.3', 'yearly'],
];

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let cached = { at: 0, body: '' };

async function buildSitemap() {
  const units = await getPublicUnits({ publishedOnly: true });
  const entries = PAGES.map(([path, priority, freq]) => ({ loc: `${SITE}${path}`, priority, freq }));
  for (const unit of units) {
    if (!unit?.slug || unit.live === false) continue;
    const image = (unit.images || []).find((src) => /^https?:\/\//.test(String(src || '')));
    entries.push({
      loc: `${SITE}/listings/${encodeURIComponent(unit.slug)}`,
      priority: '0.8',
      freq: 'weekly',
      lastmod: unit.updatedAt ? String(unit.updatedAt).slice(0, 10) : '',
      image,
      title: unit.title,
    });
  }
  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${xml(e.loc)}</loc>\n${e.lastmod ? `    <lastmod>${xml(e.lastmod)}</lastmod>\n` : ''}    <changefreq>${e.freq}</changefreq>\n    <priority>${e.priority}</priority>\n${
          e.image ? `    <image:image><image:loc>${xml(e.image)}</image:loc>${e.title ? `<image:title>${xml(e.title)}</image:title>` : ''}</image:image>\n` : ''
        }  </url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>\n`;
}

async function sitemap(_req, res, next) {
  try {
    if (!cached.body || Date.now() - cached.at > 60 * 60 * 1000) cached = { at: Date.now(), body: await buildSitemap() };
    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=3600');
    res.send(cached.body);
  } catch (err) {
    next(err);
  }
}

module.exports = { sitemap, buildSitemap };
