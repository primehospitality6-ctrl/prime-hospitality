import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Car, X } from 'lucide-react';
import { useLocale } from '../../context/LocaleContext';

const HERTZ_URL = 'https://hertz-eg.com/';
const DELAY_MS = 2200;

/**
 * "Need a car?": shown once on the booking confirmation page, recommending Hertz Egypt.
 * Hovering the button slides its label away and fades the Hertz logo in; it opens hertz-eg.com.
 */
export default function CarRentalPopup({ bookingKey = '' }) {
  const { t, locale } = useLocale();
  const [open, setOpen] = useState(false);
  const seenKey = `prime.carPopup.${bookingKey || 'seen'}`;

  useEffect(() => {
    try {
      if (sessionStorage.getItem(seenKey)) return undefined;
    } catch {
      /* private mode: show it */
    }
    const timer = setTimeout(() => setOpen(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [seenKey]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  function close() {
    setOpen(false);
    try {
      sessionStorage.setItem(seenKey, '1');
    } catch {
      /* ignore */
    }
  }

  if (!open) return null;
  const rtl = locale === 'ar';

  return createPortal(
    <div className="fixed inset-0 z-[500] grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={t('car.title')}>
      <button type="button" aria-label={t('car.close')} className="absolute inset-0 bg-prime-band/50 backdrop-blur-[2px]" onClick={close} />
      <div
        dir={rtl ? 'rtl' : 'ltr'}
        className="relative w-full max-w-md bg-prime-surface px-8 pb-8 pt-10 text-center text-prime-ink shadow-2xl md:px-10"
        style={{ animation: 'primeFadeIn 0.35s var(--prime-ease) both' }}
      >
        <button
          type="button"
          onClick={close}
          aria-label={t('car.close')}
          className="absolute end-3 top-3 grid h-8 w-8 place-items-center text-prime-muted transition hover:text-prime-ink"
        >
          <X size={18} strokeWidth={1.5} />
        </button>
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full border border-prime-gold/50 text-prime-gold">
          <Car size={24} strokeWidth={1.4} />
        </span>
        <p className="prime-eyebrow mt-6 text-prime-gold">{t('car.eyebrow')}</p>
        <h2 className="mt-3 font-display text-[2rem] font-extralight leading-tight">{t('car.title')}</h2>
        <p className="mx-auto mt-4 max-w-sm text-[14.5px] font-light leading-[1.8] text-prime-muted">{t('car.body')}</p>

        <a
          href={HERTZ_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={close}
          aria-label={`${t('car.cta')}: Hertz Egypt`}
          className="group relative mx-auto mt-8 flex h-14 w-full max-w-xs items-center justify-center overflow-hidden bg-prime-ink text-white transition-colors duration-500 hover:bg-black focus-visible:bg-black"
        >
          {/* The label slides out to the side… */}
          <span
            className={`flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.22em] transition-all duration-500 ease-out group-hover:opacity-0 group-focus-visible:opacity-0 ${
              rtl ? 'group-hover:translate-x-10 group-focus-visible:translate-x-10' : 'group-hover:-translate-x-10 group-focus-visible:-translate-x-10'
            }`}
          >
            {t('car.cta')}
            <ArrowRight size={15} strokeWidth={1.6} className={rtl ? 'rotate-180' : ''} />
          </span>
          {/* …and the Hertz logo fades in from the other side */}
          <span
            className={`pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-all duration-500 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 ${
              rtl ? '-translate-x-10' : 'translate-x-10'
            }`}
            aria-hidden
          >
            <img src="/partners/hertz.svg" alt="" className="h-7 w-auto" />
          </span>
        </a>

        <button type="button" onClick={close} className="mt-5 text-[12.5px] font-medium text-prime-muted underline-offset-4 transition hover:text-prime-ink hover:underline">
          {t('car.later')}
        </button>
      </div>
    </div>,
    document.body
  );
}
