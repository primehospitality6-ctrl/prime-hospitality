require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const http = require('http');
const { bootApp } = require('./app');

const port = Number(process.env.PORT || 5080);

bootApp()
  .then(async (app) => {
    // Know which properties can take payments before the first guest request.
    const gate = require('./services/paymobGate');
    await gate.refresh();
    gate.start();
    const server = http.createServer(app);
    server.listen(port, () => {
      console.log(`[prime] API listening on :${port}`);
      // Pull blocked nights into memory so guest calendars work before the first webhook.
      setImmediate(() => {
        try {
          const sync = require('./services/kwentraSync');
          // One-time unit/property content from the company's description sheets (skipped once applied).
          require('./services/contentPatch')
            .applyContentPatch()
            .catch((err) => console.warn('[content] patch failed:', err.message))
            // After the content patch, which rewrites descriptions: any still naming a property by an old name
            .then(() => require('./services/contentPatch').applyDescriptionNames())
            .catch((err) => console.warn('[content] description names failed:', err.message))
            // Small photos get Cloudinary's AI upscale; broken ones leave the gallery (once, in the background)
            .then(() => require('./services/photoEnhance').enhanceSmallPhotos())
            .catch((err) => console.warn('[photos] enhance failed:', err.message));
          // Unit photos stay as uploaded (after a short wait, so a server still running during a deploy is gone)
          require('./services/photoEnhance')
            .restoreUnitPhotos()
            .catch((err) => console.warn('[photos] unit originals failed:', err.message));
          require('./services/contentPatch')
            .applyContactNumbers()
            .catch((err) => console.warn('[content] contact numbers failed:', err.message));
          require('./services/contentPatch')
            .applySelectMinNights()
            .catch((err) => console.warn('[content] Select minimum stay failed:', err.message));
          require('./services/contentPatch')
            .applyPolicies()
            .catch((err) => console.warn('[content] policies failed:', err.message))
            // After the policies, so the refund page exists before it is merged into the terms
            .then(() => require('./services/contentPatch').applyLegalMerge())
            .catch((err) => console.warn('[content] legal merge failed:', err.message))
            .then(() => require('./services/contentPatch').applyTermsPage())
            .catch((err) => console.warn('[content] terms page failed:', err.message))
            .then(() => require('./services/contentPatch').applyMenuCase())
            .catch((err) => console.warn('[content] menu case failed:', err.message))
            // After the policy texts exist, so the new cancellation windows are written into them
            .then(() => require('./services/contentPatch').applyFeedback())
            .then(() => require('./services/contentPatch').applyDirectOnly())
            .catch((err) => console.warn('[content] feedback patch failed:', err.message));
          // Staff's Arabic names for destinations and properties (empty ones filled from today's Arabic)
          require('./services/customNames')
            .start()
            .catch((err) => console.warn('[names] start failed:', err.message));
          sync.startAutoSync();
          // Paid bookings that did not reach Kwentra are retried every few minutes for two hours.
          require('./services/bookingRecovery').start();
          // "How was your stay?" emails at 12:00 on checkout day
          require('./services/reviewRequests').start();
          sync.warmAvailability().catch((err) => console.warn('[kwentra] boot availability failed:', err.message));
          require('./services/emailService').warm();
        } catch (err) {
          console.warn('[kwentra] boot availability skipped:', err.message);
        }
      });
    });
  })
  .catch((err) => {
    console.error('[prime] Failed to start:', err);
    process.exit(1);
  });
