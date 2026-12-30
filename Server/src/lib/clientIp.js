/**
 * The visitor's own IP. Guests reach the API through the website host's proxy (so networks that cannot
 * reach Render directly still work); that proxy passes the visitor's address in x-vercel-forwarded-for.
 */
function clientIp(req) {
  const forwarded = String(req.headers?.['x-vercel-forwarded-for'] || '').split(',')[0].trim();
  if (forwarded && /^[0-9a-fA-F:.]{3,45}$/.test(forwarded)) return forwarded;
  return req.ip || req.socket?.remoteAddress || '';
}

module.exports = { clientIp };
