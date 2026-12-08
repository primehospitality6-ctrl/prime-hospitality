import { sizedSrc, srcSetFor } from '../../utils/img';

/**
 * Responsive, lazy image. `sizes` should describe the rendered width
 * (e.g. "(min-width: 1024px) 33vw, 100vw") so phones fetch small files.
 */
export default function Img({
  src,
  alt = '',
  sizes = '100vw',
  widths,
  priority = false,
  fallbackWidth = 1080,
  className,
  ...rest
}) {
  if (!src) return null;
  const srcSet = srcSetFor(src, widths);
  return (
    <img
      src={sizedSrc(src, fallbackWidth)}
      srcSet={srcSet}
      sizes={srcSet ? sizes : undefined}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : undefined}
      decoding={priority ? 'sync' : 'async'}
      referrerPolicy="no-referrer"
      className={className}
      onError={(e) => {
        // An AI-upscaled photo that Cloudinary has not finished yet: show the original instead.
        const img = e.currentTarget;
        if (img.src.includes('/e_upscale/')) {
          img.srcset = (img.srcset || '').replaceAll('/e_upscale/', '/');
          img.src = img.src.replace('/e_upscale/', '/');
        }
        rest.onError?.(e);
      }}
      {...Object.fromEntries(Object.entries(rest).filter(([k]) => k !== 'onError'))}
    />
  );
}
