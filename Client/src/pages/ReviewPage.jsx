import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import Img from '../components/ui/Img';
import { useLocale } from '../context/LocaleContext';
import api from '../api/client';
import { cn } from '../utils/cn';

/**
 * The guest's review page, opened from the "How was your stay?" email (sent at 12:00 on checkout day).
 * The link is private to one booking; one review per stay. Tapping a star in the email opens this page
 * with that rating already chosen (?rating=4).
 */
export default function ReviewPage() {
  const { token } = useParams();
  const [params] = useSearchParams();
  const { t, term, locale } = useLocale();
  const [stay, setStay] = useState(null);
  const [error, setError] = useState('');
  const [rating, setRating] = useState(() => {
    const n = Number(params.get('rating'));
    return n >= 1 && n <= 5 ? n : 0;
  });
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    let alive = true;
    api
      .getReviewStay(token)
      .then((data) => {
        if (!alive) return;
        setStay(data);
        setName(data.firstName || '');
        if (data.review) setDone(true);
      })
      .catch((err) => alive && setError(err.message || t('review.invalid')));
    return () => {
      alive = false;
    };
  }, [token, t]);

  async function submit(e) {
    e.preventDefault();
    setFormError('');
    if (!rating) return setFormError(t('review.needStars'));
    if (comment.trim().length < 3) return setFormError(t('review.needComment'));
    setSending(true);
    try {
      await api.sendReview(token, { rating, comment, name, locale });
      setDone(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setFormError(err.message || t('review.failed'));
    } finally {
      setSending(false);
    }
  }

  const shown = hover || rating;
  const place = stay ? term(stay.property || '') : '';

  return (
    <div>
      <Header />
      <main className="prime-container pb-24 pt-32 sm:pt-36">
        <div className="mx-auto max-w-2xl">
          {error ? (
            <div className="border-y border-prime-line py-20 text-center">
              <p className="font-display text-display-md font-medium text-prime-ink">{t('review.invalidTitle')}</p>
              <p className="mx-auto mt-4 max-w-md text-[15px] font-light text-prime-muted">{error}</p>
              <Link to="/" className="prime-btn mt-8">
                {t('review.home')}
              </Link>
            </div>
          ) : !stay ? (
            <p className="py-24 text-center text-sm text-prime-muted">{t('review.loading')}</p>
          ) : done ? (
            <div className="border-y border-prime-line py-20 text-center">
              <p className="text-[28px] tracking-[0.2em] text-prime-gold" aria-hidden>
                ★★★★★
              </p>
              <p className="mt-4 font-display text-display-md font-medium text-prime-ink">{t('review.thanksTitle', { name: stay.firstName || '' })}</p>
              <p className="mx-auto mt-4 max-w-md text-[15px] font-light text-prime-muted">{t('review.thanksBody')}</p>
              {stay.slug ? (
                <Link to={`/listings/${stay.slug}#reviews`} className="prime-btn mt-8">
                  {t('review.seeStay')}
                </Link>
              ) : null}
            </div>
          ) : (
            <>
              <p className="text-[10.5px] font-medium uppercase tracking-[0.28em] text-prime-gold-deep">{t('review.eyebrow')}</p>
              <h1 className="mt-4 font-display text-display-lg font-light text-prime-ink">{t('review.title', { place })}</h1>
              <div className="mt-8 flex items-center gap-4 border-y border-prime-line py-5">
                {stay.image ? (
                  <span className="relative h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-prime-mist">
                    <Img src={stay.image} alt="" sizes="96px" widths={[200, 400]} className="absolute inset-0 h-full w-full object-cover" />
                  </span>
                ) : null}
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-medium text-prime-ink">{term(stay.unitTitle)}</p>
                  <p className="mt-1 text-[13px] text-prime-muted">
                    {place} · {stay.arrivalDate} → {stay.departureDate}
                  </p>
                </div>
              </div>

              <form onSubmit={submit} className="mt-10 space-y-8">
                <fieldset>
                  <legend className="text-[11px] font-medium uppercase tracking-[0.24em] text-prime-muted">{t('review.ratingLabel')}</legend>
                  <div className="mt-3 flex gap-1" dir="ltr" onMouseLeave={() => setHover(0)}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRating(n)}
                        onMouseEnter={() => setHover(n)}
                        aria-label={t('review.starLabel', { n })}
                        aria-pressed={rating === n}
                        className={cn('text-[40px] leading-none transition', n <= shown ? 'text-prime-gold' : 'text-prime-line hover:text-prime-gold/60')}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                  {shown ? <p className="mt-2 text-sm text-prime-muted">{t(`review.word${shown}`)}</p> : null}
                </fieldset>

                <label className="block">
                  <span className="text-[11px] font-medium uppercase tracking-[0.24em] text-prime-muted">{t('review.commentLabel')}</span>
                  <textarea
                    rows={5}
                    maxLength={2000}
                    className="prime-input mt-3"
                    placeholder={t('review.commentPlaceholder')}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-medium uppercase tracking-[0.24em] text-prime-muted">{t('review.nameLabel')}</span>
                  <input className="prime-input mt-3" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
                  <span className="mt-2 block text-xs text-prime-muted">{t('review.nameHint')}</span>
                </label>

                {formError ? <p className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p> : null}

                <button type="submit" className="prime-btn" disabled={sending}>
                  {sending ? t('review.sending') : t('review.submit')}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
