const express = require('express');
const zlib = require('zlib');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { errorHandler, notFound } = require('./middleware/errorHandler');

const unitsRoutes = require('./routes/units');
const compoundsRoutes = require('./routes/compounds');
const contentRoutes = require('./routes/content');
const bookingsRoutes = require('./routes/bookings');
const inquiriesRoutes = require('./routes/inquiries');
const adminRoutes = require('./routes/admin');
const { ensureReady, usingDatabase } = require('./lib/cmsStore');
const { isCloudinaryConfigured } = require('./config/cloudinary');
const { normalizeImageUrls } = require('./lib/googleDrive');

function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  const origins = (process.env.CORS_ORIGIN || process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',')
    // "https://www.stayatprime.com/" and "https://www.stayatprime.com" are the same site to a browser.
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (origins.includes('*') || origins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    })
  );

  app.use(
    express.json({
      limit: '2mb',
      // Stripe signs the exact bytes it sent, so keep them for its webhook.
      verify: (req, _res, buf) => {
        if (req.originalUrl && req.originalUrl.startsWith('/api/webhooks/stripe')) req.rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/', (req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => {
      const normalized = normalizeImageUrls(body);
      let payload;
      try {
        payload = Buffer.from(JSON.stringify(normalized));
      } catch {
        return json(normalized);
      }
      const gzip = payload.length >= 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
      if (!gzip || res.headersSent) return json(normalized);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      zlib.gzip(payload, (err, buf) => {
        if (err || res.headersSent) {
          if (!res.headersSent) {
            res.removeHeader('Content-Encoding');
            json(normalized);
          }
          return;
        }
        res.setHeader('Content-Length', buf.length);
        res.end(buf);
      });
    };
    next();
  });

  // Public, read-only site data may be reused by the browser for a minute and refreshed in the
  // background after that. A route that sets its own Cache-Control (prices, availability…) wins.
  const CACHEABLE = /^\/api\/(content|compounds|properties|destinations|units)(\/|\?|$)/;
  const LIVE = /\/(availability|pricing|occupancy)(\/|\?|$)/;
  app.use((req, res, next) => {
    if (req.method === 'GET' && CACHEABLE.test(req.originalUrl) && !LIVE.test(req.originalUrl)) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=60');
    }
    next();
  });

  app.use(
    '/api/',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 800,
      keyGenerator: (req) => require('./lib/clientIp').clientIp(req),
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'prime-hospitality-api',
      env: process.env.NODE_ENV || 'development',
      database: usingDatabase() ? 'postgres' : 'json',
      databaseConfigured: usingDatabase(),
      cloudinaryConfigured: isCloudinaryConfigured(),
      unitPhotos: 'google-drive',
      otherPhotos: 'cloudinary',
      kwentra: require('./services/kwentraService').isConfigured(),
      paymentProvider: require('./services/paymentService').activeProvider(),
      zeroRedirect: true,
    });
  });

  app.use('/api/units', unitsRoutes);
  app.use('/api/compounds', compoundsRoutes);
  app.use('/api/properties', compoundsRoutes);
  app.use('/api/destinations', require('./routes/destinations'));
  app.use('/api/booking', require('./routes/booking'));
  app.use('/api/content', contentRoutes);
  app.use('/api/bookings', bookingsRoutes);
  app.use('/api/inquiries', inquiriesRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/i18n', require('./routes/i18n'));
  app.use('/api/reviews', require('./routes/reviews'));

  // Headless Kwentra + on-site payments (zero guest redirects)
  const kwentraRoutes = require('./routes/kwentraRoutes');
  const webhookRoutes = require('./routes/webhookRoutes');
  app.use('/api/kwentra', kwentraRoutes);
  app.use('/api/webhooks', webhookRoutes);
  // Convenience aliases from the integration brief
  app.post('/api/book-direct', require('./controllers/kwentraController').bookDirect);
  app.get('/api/availability', require('./controllers/kwentraController').getAvailability);
  // Served to Google as https://www.stayatprime.com/sitemap.xml (Vercel passes it here)
  app.get('/api/sitemap.xml', require('./routes/sitemap').sitemap);

  app.get('/api/pms/status', (_req, res) => {
    const kwentra = require('./services/kwentraService');
    const payment = require('./services/paymentService');
    res.json({
      connected: kwentra.isConfigured(),
      provider: 'kwentra',
      paymentProvider: payment.activeProvider(),
      zeroRedirect: true,
      rates: require('./services/kwentraSync').ratesStatus(),
      message: kwentra.isConfigured()
        ? 'Kwentra headless API configured'
        : 'Add the Kwentra API credentials and tenant ID to Server/.env when ready',
    });
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

async function bootApp() {
  await ensureReady();
  return createApp();
}

module.exports = { createApp, bootApp };
