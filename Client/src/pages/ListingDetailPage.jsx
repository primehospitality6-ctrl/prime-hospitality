import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, Check, Heart, MapPin, X } from 'lucide-react';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
const BookingModal = lazy(() => import('../components/booking/BookingModal'));
import { cancellationDays, cancellationPhrase, clampParty, lowestPrices } from '../components/booking/bookingUtils';
import ListingCard from '../components/ListingCard';
import Img from '../components/ui/Img';
import PageHeader from '../components/ui/PageHeader';
import api from '../api/client';
import { GUEST_AVAILABILITY_MONTHS } from '../constants/availability';
import { brand, listingWhatsAppMessage, whatsappHref } from '../theme/brand';
import { useCurrency } from '../context/CurrencyContext';
import { useLocale } from '../context/LocaleContext';
import { offerHref, useSite } from '../context/SiteContext';
import { useWishlist } from '../context/WishlistContext';
import { applySeo } from '../components/SeoManager';
import { cn } from '../utils/cn';

/** Rules from Business info; a rule with {guests} is skipped when the unit has no maximum set */
function ruleTexts(rules, locale, maxGuests, days = 2) {
  return (rules || [])
    .map((r) => (locale === 'ar' && r.ar) || r.en || r.ar || '')
    .filter((text) => text && (maxGuests || !text.includes('{guests}')))
    .map((text) => text.replace(/\{guests\}/g, maxGuests))
    .map((text) => text.replace(/\{days\}/g, cancellationPhrase(days, locale)));
}

function localISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function Spec({ num, unit, label }) {
  return (
    <div className="bg-prime-sand px-3 py-5 text-center sm:px-2 sm:py-8">
      <div className="font-display text-[1.85rem] font-extralight leading-none tracking-[-0.03em] text-prime-ink sm:text-[2.5rem]">
        {num}
        {unit ? <span className="ms-1 font-sans text-xs font-light text-prime-muted sm:text-sm">{unit}</span> : null}
      </div>
      <div className="mt-2 text-[11px] font-medium uppercase leading-snug tracking-[0.12em] text-prime-muted sm:mt-3 sm:text-[10.5px] sm:tracking-[0.24em]">
        {label}
      </div>
    </div>
  );
}

/** Google map loads only on request — no third-party request until the guest asks for it */
function LocationSection({ property, title }) {
  const { t, term } = useLocale();
  const [showMap, setShowMap] = useState(false);
  const hasPin = property.latitude != null && property.longitude != null;
  const query = hasPin ? `${property.latitude},${property.longitude}` : [property.address, property.city].filter(Boolean).join(', ');
  const mapsHref = property.mapsUrl || (query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : '');
  if (!property.address && !hasPin && !mapsHref) return null;

  return (
    <section id="location" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
      <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">{t('listing.location')}</h2>
      <p className="mt-4 flex items-start gap-2.5 text-[15px] font-light text-prime-ink/85">
        <MapPin size={16} strokeWidth={1.6} className="mt-1 shrink-0 text-prime-gold" aria-hidden />
        <span>{[term(property.name), property.address || term(property.city)].filter(Boolean).join(' — ')}</span>
      </p>
      {query ? (
        <div className="relative mt-6 aspect-[16/9] overflow-hidden bg-prime-mist">
          {showMap ? (
            <iframe
              title={t('listing.mapTitle', { name: property.name || title })}
              src={`https://www.google.com/maps?q=${encodeURIComponent(query)}&z=16&output=embed`}
              className="absolute inset-0 h-full w-full border-0"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowMap(true)}
              className="absolute inset-0 grid place-items-center text-[11px] font-medium uppercase tracking-[0.22em] text-prime-ink transition hover:bg-prime-line/40"
            >
              <span className="inline-flex items-center gap-2 border border-prime-ink/30 bg-prime-surface px-5 py-3">
                <MapPin size={14} strokeWidth={1.6} aria-hidden />
                {t('listing.showMap')}
              </span>
            </button>
          )}
        </div>
      ) : null}
      {mapsHref ? (
        <a href={mapsHref} target="_blank" rel="noreferrer" className="prime-link mt-5 inline-flex items-center gap-1.5">
          {t('listing.openInMaps')}
          <ArrowUpRight size={14} strokeWidth={1.6} aria-hidden />
        </a>
      ) : null}
    </section>
  );
}

function ExpandableText({ text, limit = 320 }) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  if (!text) return null;
  const needs = text.length > limit;
  const shown = !needs || open ? text : `${text.slice(0, limit).trim()}…`;
  return (
    <div>
      <p className="m-0 whitespace-pre-line text-[16px] font-light leading-[1.85] text-prime-ink/85">{shown}</p>
      {needs && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="mt-2 text-sm font-semibold text-prime-ink underline underline-offset-4 decoration-prime-gold/60 hover:decoration-prime-gold"
        >
          {open ? t('listing.showLess') : t('listing.readMore')}
        </button>
      )}
    </div>
  );
}

function CheckRow({ children }) {
  return (
    <div className="flex items-start gap-3 text-[15px] font-light text-prime-ink">
      <Check size={15} strokeWidth={2} className="mt-0.5 shrink-0 text-prime-gold" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

export default function ListingDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { t, term, locale, localeTag } = useLocale();
  const { format } = useCurrency();
  const { has, toggle } = useWishlist();
  const [listing, setListing] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingArmed, setBookingArmed] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [lightboxStart, setLightboxStart] = useState(0);
  const openPhotos = (index = 0) => {
    setLightboxStart(index);
    setLightbox(true);
  };
  const [blocked, setBlocked] = useState([]);
  const [checkoutDates, setCheckoutDates] = useState([]);
  const [dailyPrices, setDailyPrices] = useState({});
  const [occupancy, setOccupancy] = useState({});
  const [roPrices, setRoPrices] = useState({});
  const [roOccupancy, setRoOccupancy] = useState({});
  const [similar, setSimilar] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);

  const seedAdults = Number(searchParams.get('adults') || searchParams.get('guests')) || 2;
  const seedChildren = Number(searchParams.get('children')) || 0;
  const party = clampParty(listing?.occupancies, seedAdults, seedChildren, listing?.maxGuests || 8);
  const seedCheckIn = searchParams.get('checkIn') || '';
  const seedCheckOut = searchParams.get('checkOut') || '';
  const autoOpen = searchParams.get('book') === '1';

  const { site } = useSite();

  useEffect(() => {
    if (listing && autoOpen) setBookingOpen(true);
  }, [listing, autoOpen]);

  useEffect(() => {
    if (!listing) return;
    applySeo(
      {
        title: [listing.title, listing.compound || brand.name].filter(Boolean).join(' | '),
        description: listing.description,
        image: listing.images?.[0],
        full: true,
      },
      site.seo
    );
  }, [listing, site.seo]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api
      .getListingBySlug(slug)
      .then((res) => {
        if (cancelled) return;
        setListing(res.item);
        setReviews(res.item?.reviews || []);
      })
      .catch(() => {
        if (!cancelled) setError(t('listing.notFoundBody'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!slug) return undefined;
    let cancelled = false;
    api
      .getListingOccupancy(slug)
      .then((data) => {
        if (cancelled || !Array.isArray(data?.occupancies) || !data.occupancies.length) return;
        setListing((current) =>
          current && current.slug === slug
            ? { ...current, occupancies: data.occupancies, maxGuests: data.maxGuests || current.maxGuests }
            : current
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const listingReady = Boolean(listing && listing.slug === slug);
  const similarSlug = listing?.slug || '';
  const similarCompound = listing?.compoundId || listing?.compound || '';
  const stayFrom = localISO(new Date());
  const stayTo = localISO(
    (() => {
      const toDate = new Date();
      toDate.setMonth(toDate.getMonth() + GUEST_AVAILABILITY_MONTHS);
      return toDate;
    })()
  );

  useEffect(() => {
    if (!listingReady) return undefined;
    let cancelled = false;
    api
      .getListingAvailability(slug, { from: stayFrom, to: stayTo })
      .then((data) => {
        if (cancelled) return;
        const nights = (data.blocked || []).map((b) => b.date);
        const occupied = new Set(nights);
        const turnover = (data.checkout_dates || []).filter((d) => !occupied.has(d));
        setBlocked(nights);
        setCheckoutDates(turnover);
      })
      .catch(() => {
        if (!cancelled) {
          setBlocked([]);
          setCheckoutDates([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, listingReady, stayFrom, stayTo, availabilityVersion]);

  useEffect(() => {
    if (!listingReady) return undefined;
    let cancelled = false;
    api
      .getListingPricing(slug, { from: stayFrom, to: stayTo, adults: party.adults, children: party.children })
      .then((data) => {
        if (!cancelled) {
          setDailyPrices(data.prices || {});
          setOccupancy(data.occupancy || {});
          setRoPrices(data.roPrices || {});
          setRoOccupancy(data.roOccupancy || {});
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDailyPrices({});
          setOccupancy({});
          setRoPrices({});
          setRoOccupancy({});
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, listingReady, stayFrom, stayTo, party.adults, party.children, availabilityVersion]);

  useEffect(() => {
    if (!similarSlug) return undefined;
    let cancelled = false;
    api
      .getListings({ compound: similarCompound, limit: 6 })
      .then((res) => {
        if (cancelled) return;
        const items = (res.items || []).filter((l) => l.slug !== similarSlug).slice(0, 3);
        setSimilar(items);
      })
      .catch(() => {
        if (!cancelled) setSimilar([]);
      });
    return () => {
      cancelled = true;
    };
  }, [similarSlug, similarCompound]);

  useEffect(() => {
    if (!listingReady) return undefined;
    const idle = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 400));
    const cancel = window.cancelIdleCallback || window.clearTimeout;
    const id = idle(() => setBookingArmed(true));
    return () => cancel(id);
  }, [listingReady]);

  useEffect(() => {
    if (!lightbox) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && setLightbox(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [lightbox]);

  // Open the gallery at the photo that was clicked
  useEffect(() => {
    if (!lightbox || !lightboxStart) return;
    const id = requestAnimationFrame(() => document.getElementById(`lb-photo-${lightboxStart}`)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(id);
  }, [lightbox, lightboxStart]);

  const photos = listing?.images || [];
  const property = listing?.property || null;
  const amenities = listing?.amenities || [];
  const ownFacilities = listing?.facilities || [];
  const facilities = ownFacilities.length ? ownFacilities : property?.facilities || [];
  const facilitiesHeading = ownFacilities.length ? t('listing.facilities') : t('listing.buildingFacilities');
  const houseRules = ruleTexts(site.business?.houseRules, locale, listing?.maxGuests);
  const guestRegulations = ruleTexts(site.business?.guestRegulations, locale, listing?.maxGuests);
  const policies = ruleTexts(site.business?.policies, locale, listing?.maxGuests, cancellationDays(listing));

  const crumbs = useMemo(() => {
    if (!listing) return [];
    const destination = listing.destination || listing.region;
    return [
      destination && {
        label: term(destination),
        to: `/search?destination=${encodeURIComponent(listing.destinationId || destination)}`,
      },
      listing.compound && {
        label: term(listing.compound),
        to: `/search?compound=${encodeURIComponent(listing.compoundId || listing.compound)}`,
      },
    ].filter(Boolean);
  }, [listing, term]);

  // "From" is the lowest rate of the night (room only when it is below breakfast)
  const displayFromPrice = useMemo(() => {
    const today = localISO();
    const lowest = lowestPrices(dailyPrices, roPrices);
    if (lowest[today] != null) return lowest[today];
    const next = Object.keys(lowest)
      .sort()
      .find((iso) => iso >= today);
    if (next != null) return lowest[next];
    return listing?.pricePerNight;
  }, [dailyPrices, roPrices, listing]);

  const detailRows = useMemo(() => {
    if (!listing) return [];
    return [
      ...(listing.destination || listing.region
        ? [{ label: t('bm.destination'), value: term(listing.destination || listing.region) }]
        : []),
      ...(listing.compound ? [{ label: t('bm.property'), value: term(listing.compound) }] : []),
      ...(listing.unitType ? [{ label: t('listing.specUnitType'), value: term(listing.unitType) }] : []),
      ...(listing.brand ? [{ label: t('listing.specBrand'), value: term(`Prime ${listing.brand}`) }] : []),
      { label: t('listing.specGuests'), value: String(listing.maxGuests || '—') },
      { label: t('listing.specBedrooms'), value: listing.bedrooms === 0 && /studio/i.test(listing.title || '') ? t('card.studio') : listing.bedrooms > 0 ? String(listing.bedrooms) : '—' },
      { label: t('listing.specBaths'), value: String(listing.bathrooms ?? '—') },
      { label: t('listing.specArea'), value: listing.areaSqm ? t('card.area', { count: listing.areaSqm }) : '—' },
      ...(listing.bedType ? [{ label: t('listing.specBeds'), value: term(listing.bedType) }] : []),
      ...(listing.floor ? [{ label: t('listing.specFloor'), value: term(listing.floor) }] : []),
      { label: t('listing.specCheckIn'), value: t('listing.specCheckInValue') },
      { label: t('listing.specCheckOut'), value: t('listing.specCheckOutValue') },
    ];
  }, [listing, t, term]);

  const averageRating =
    listing?.averageRating ??
    (reviews.length
      ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
      : 0);
  const reviewCount = listing?.reviewCount ?? reviews.length;

  function handleBooked({ booking, pms, email }) {
    setBookingOpen(false);
    const summary = { booking, pms, email, image: photos[0] || '' };
    try {
      sessionStorage.setItem(`prime.booking.${booking.voucherNumber}`, JSON.stringify(summary));
    } catch {
      /* private mode — the router state below still carries it */
    }
    navigate(`/booking-success?voucher=${encodeURIComponent(booking.voucherNumber)}`, { state: summary });
  }

  if (loading) {
    return (
      <div>
        <Header />
        <main className="prime-container animate-pulse py-10" aria-busy="true" aria-label={t('listing.loading')}>
          <div className="h-3 w-48 bg-prime-mist" />
          <div className="mt-8 h-12 w-2/3 max-w-xl bg-prime-mist" />
          <div className="mt-10 aspect-[4/5] bg-prime-mist sm:aspect-[16/7]" />
        </main>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div>
        <Header />
        <main className="prime-container py-28 text-center">
          <PageHeader className="mx-auto max-w-xl" title={t('listing.notFound')} lede={error || t('listing.unavailable')} />
          <Link to="/search" className="prime-btn">
            {t('listing.browseStays')}
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  const loved = has(listing.id);
  const hasPrice = Number(displayFromPrice) > 0;
  const waHref = whatsappHref(listingWhatsAppMessage(`/listings/${listing.slug}`));

  return (
    <div>
      <Header overHero />
      <main className="pb-28 lg:pb-0">
        {/* Title on the page colour, then the photos as they are */}
        <section className="bg-prime-sand text-prime-ink">
          <div className="prime-container pb-2 pt-[calc(var(--prime-header-h)+2rem)] md:pt-[calc(var(--prime-header-h)+3rem)]">
              <div>
              <nav aria-label={t('search.breadcrumb')} className="mb-8 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10.5px] font-medium uppercase tracking-[0.22em] text-prime-on/55">
                <Link to="/" className="transition hover:text-prime-on">
                  {t('listing.egypt')}
                </Link>
                {crumbs.map((crumb) => (
                  <span key={crumb.to} className="flex items-center gap-2">
                    <span aria-hidden>/</span>
                    <Link to={crumb.to} className="transition hover:text-prime-on">
                      {crumb.label}
                    </Link>
                  </span>
                ))}
              </nav>

              <div className="flex flex-wrap items-end justify-between gap-6">
                <div className="max-w-3xl">
                  <p className="prime-eyebrow text-prime-gold-deep">
                    {[listing.brand && `Prime ${listing.brand}`, listing.destination || listing.region]
                      .filter(Boolean)
                      .map(term)
                      .join(' · ')}
                  </p>
                  <h1 className="mt-5 font-display text-display-xl font-extralight text-balance">{term(listing.title)}</h1>
                  {listing.offer?.percent ? (
                    <Link
                      to={offerHref(listing.offer.id)}
                      className="mt-5 inline-flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-prime-on/80 transition hover:text-prime-on"
                    >
                      <span className="bg-brand-gold px-2.5 py-1 text-white">{t('offers.percentOff', { n: listing.offer.percent })}</span>
                      {listing.offer.name?.[locale] || listing.offer.name?.en}
                    </Link>
                  ) : null}
                  <p className="mt-5 text-[14.5px] font-light tracking-wide text-prime-on/65">
                    <span className="text-prime-on">{term(listing.unitType)}</span>
                    {[listing.compound, listing.city].filter(Boolean).length
                      ? ` · ${[listing.compound, listing.city].filter(Boolean).map(term).join(t('common.listSep'))}`
                      : ''}
                    {reviewCount > 0 ? (
                      <>
                        {' · '}
                        <span className="text-prime-gold-deep">★ {averageRating.toFixed(1)}</span>{' '}
                        {t('listing.reviewCount', { count: reviewCount })}
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => toggle(listing.id)}
                    aria-pressed={loved}
                    className={cn(
                      'inline-flex min-h-[2.75rem] items-center gap-2.5 border px-5 text-[10.5px] font-medium uppercase tracking-[0.22em] transition duration-500',
                      loved
                        ? 'border-prime-gold-soft bg-prime-gold/20 text-prime-gold-deep'
                        : 'border-prime-on/35 text-prime-on hover:border-prime-on hover:bg-prime-on hover:text-prime-band'
                    )}
                  >
                    <Heart size={15} strokeWidth={1.5} fill={loved ? 'currentColor' : 'none'} />
                    {loved ? t('listing.saved') : t('listing.save')}
                  </button>
                  <button
                    type="button"
                    onClick={() => openPhotos(0)}
                    className="inline-flex min-h-[2.75rem] items-center border border-prime-on/35 bg-prime-on/10 px-5 text-[10.5px] font-medium uppercase tracking-[0.22em] text-prime-on backdrop-blur-sm transition hover:bg-prime-on hover:text-prime-band"
                  >
                    {t('listing.showAllPhotos', { count: photos.length })}
                  </button>
                </div>
              </div>
              </div>

              {/* Phones: one large photo, the rest in a strip below */}
              <button type="button" onClick={() => openPhotos(0)} className="relative mt-8 block aspect-[4/3] w-full overflow-hidden rounded-[1.25rem] bg-prime-mist sm:aspect-[16/10] md:hidden" aria-label={t('listing.showAllPhotos', { count: photos.length })}>
                <Img src={photos[0]} alt={listing.title} priority sizes="100vw" className="absolute inset-0 h-full w-full object-cover" />
              </button>

              {/* Tablets and computers: large photo with two beside it, then a row of five */}
              {/* The whole block fits one screen: the photos share the visible height */}
              <div className="mt-8 hidden h-[calc(100svh-7.5rem)] max-h-[52rem] min-h-[28rem] flex-col gap-2 md:flex">
                <div className={cn('grid min-h-0 flex-[2.4] gap-2', photos.length > 2 ? 'grid-cols-3 grid-rows-2' : 'grid-cols-1')}>
                  {photos.slice(0, photos.length > 2 ? 3 : 1).map((src, i) => (
                    <button
                      type="button"
                      key={`${src}-top-${i}`}
                      onClick={() => openPhotos(i)}
                      className={cn('group relative overflow-hidden rounded-[0.75rem] bg-prime-mist', i === 0 && photos.length > 2 && 'col-span-2 row-span-2')}
                      aria-label={t('listing.photoAlt', { title: listing.title, n: i + 1 })}
                    >
                      <Img
                        src={src}
                        alt={i === 0 ? listing.title : t('listing.photoAlt', { title: listing.title, n: i + 1 })}
                        priority={i === 0}
                        sizes={i === 0 ? '(min-width: 1440px) 900px, 66vw' : '(min-width: 1440px) 450px, 33vw'}
                        widths={i === 0 ? undefined : [400, 640, 960]}
                        className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-[1.03]"
                      />
                    </button>
                  ))}
                </div>
                {/* A row of three, then a row of five; the last photo shown carries "+N photos" */}
                {[
                  [3, 6, 'grid-cols-3', '33vw'],
                  [6, 11, 'grid-cols-5', '20vw'],
                ].map(([from, to, cols, size]) =>
                  photos.length > from ? (
                  <div key={from} className={cn('grid min-h-0 flex-1 gap-2', cols)}>
                    {photos.slice(from, to).map((src, i) => {
                      const index = i + from;
                      const more = index === 10 ? photos.length - 11 : 0;
                      return (
                        <button
                          type="button"
                          key={`${src}-row-${i}`}
                          onClick={() => openPhotos(index)}
                          className="group relative h-full overflow-hidden rounded-[0.75rem] bg-prime-mist"
                          aria-label={more > 0 ? t('listing.showAllPhotos', { count: photos.length }) : t('listing.photoAlt', { title: listing.title, n: index + 1 })}
                        >
                          <Img
                            src={src}
                            alt=""
                            sizes={size}
                            widths={[400, 640, 960]}
                            className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-105"
                          />
                          {more > 0 ? (
                            <span className="absolute inset-0 grid place-items-center bg-black/45 text-[15px] font-semibold text-white underline underline-offset-4 transition group-hover:bg-black/55">
                              {t('listing.morePhotos', { count: more })}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  ) : null
                )}
              </div>
          </div>
        </section>

        {photos.length > 1 ? (
          <div className="prime-scroll-x gap-2 px-5 pt-3 md:hidden">
            {photos.slice(1, 10).map((src, i) => (
              <button
                type="button"
                key={`${src}-strip-${i}`}
                onClick={() => openPhotos(i + 1)}
                className="relative h-16 w-[5.5rem] shrink-0 snap-start overflow-hidden rounded-xl bg-prime-band"
                aria-label={t('listing.photoAlt', { title: listing.title, n: i + 2 })}
              >
                <Img src={src} alt="" sizes="88px" widths={[200, 400]} className="absolute inset-0 h-full w-full object-cover" />
              </button>
            ))}
          </div>
        ) : null}

        <div className="prime-container pt-8 md:pt-14">

          <nav className="sticky top-[var(--prime-header-h)] z-30 -mx-5 mb-8 overflow-x-auto border-b border-prime-line bg-prime-sand/95 px-5 backdrop-blur-md md:mx-0 md:mb-10 md:overflow-visible md:px-0">
            <div className="flex w-max gap-6 text-[11px] font-medium uppercase tracking-[0.22em] text-prime-muted md:w-auto md:gap-8">
              {[
                ['#about', t('listing.description')],
                ['#details', t('listing.details')],
                ['#features', t('listing.amenitiesHeading')],
                ...(property && (property.address || property.mapsUrl || property.latitude != null)
                  ? [['#location', t('listing.location')]]
                  : []),
                ['#reviews', t('listing.reviews')],
                ...(houseRules.length ? [['#rules', t('listing.houseRules')]] : []),
                ...(policies.length ? [['#policies', t('listing.policies')]] : []),
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap py-3 transition hover:text-prime-ink"
                >
                  {label}
                </a>
              ))}
            </div>
          </nav>

          <div className="grid grid-cols-1 gap-12 pb-20 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-20">
            <div className="min-w-0">
              <section
                className={cn(
                  'mb-12 grid grid-cols-2 gap-px overflow-hidden border border-prime-line bg-prime-line',
                  listing.areaSqm ? 'sm:grid-cols-4' : 'sm:grid-cols-3',
                  !listing.areaSqm && '[&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1'
                )}
              >
                <Spec num={String(listing.maxGuests || '—')} label={t('listing.specGuests')} />
                <Spec
                  num={listing.bedrooms === 0 && /studio/i.test(listing.title || '') ? t('card.studio') : listing.bedrooms > 0 ? String(listing.bedrooms) : '—'}
                  label={t('listing.specBedrooms')}
                />
                <Spec num={String(listing.bathrooms ?? '—')} label={t('listing.specBaths')} />
                {listing.areaSqm ? (
                  <Spec num={String(listing.areaSqm)} unit={t('listing.specSize')} label={t('listing.specArea')} />
                ) : null}
              </section>

              <section id="about" className="mb-14 scroll-mt-40 border-b border-prime-line pb-14">
                <h2 className="font-display text-[2rem] font-extralight leading-tight tracking-[-0.02em] text-prime-ink">
                  {t('listing.description')}
                </h2>
                <div className="mt-5">
                  <ExpandableText text={listing.description} />
                </div>
              </section>

              <section id="details" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
                <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                  {t('listing.details')}
                </h2>
                <dl className="mt-5 grid grid-cols-1 gap-x-10 sm:grid-cols-2">
                  {detailRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex justify-between gap-4 border-b border-prime-line py-3.5 text-[15px]"
                    >
                      <dt className="font-light text-prime-muted">{row.label}</dt>
                      <dd className="m-0 text-end text-prime-ink">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <section id="features" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
                <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                  {t('listing.features')}
                </h2>
                {!!amenities.length && (
                  <div className="mt-6">
                    <h3 className="mb-4 text-[11px] font-medium uppercase tracking-[0.26em] text-prime-muted">
                      {t('listing.amenitiesHeading')}
                    </h3>
                    <div className="mb-9 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      {amenities.map((a) => (
                        <CheckRow key={a}>{term(a)}</CheckRow>
                      ))}
                    </div>
                  </div>
                )}

                {!!facilities.length && (
                  <div>
                    <h3 className="mb-4 text-[11px] font-medium uppercase tracking-[0.26em] text-prime-muted">
                      {facilitiesHeading}
                    </h3>
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                      {facilities.map((f) => (
                        <CheckRow key={f}>{term(f)}</CheckRow>
                      ))}
                    </div>
                  </div>
                )}

                {!amenities.length && !facilities.length && (
                  <p className="mt-5 text-sm text-prime-muted">{t('listing.amenitiesEmpty')}</p>
                )}
              </section>

              {property ? <LocationSection property={property} title={listing.title} /> : null}

              <section id="reviews" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
                <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                  {t('listing.reviews')}
                </h2>
                {reviewCount > 0 ? (
                  <p className="mt-3 text-[15px] font-light text-prime-muted">
                    <span className="text-prime-gold-deep">★ {averageRating.toFixed(1)}</span> ·{' '}
                    {t('listing.reviewCount', { count: reviews.length })}
                  </p>
                ) : null}
                {reviews.length === 0 ? (
                  <p className="mt-5 text-[15px] font-light text-prime-muted">{t('listing.noReviews')}</p>
                ) : (
                  <div className="mt-8 grid gap-x-10 gap-y-10 md:grid-cols-2">
                    {reviews.map((rev) => (
                      <figure key={rev.id}>
                        <p className="text-[13px] tracking-[0.2em] text-prime-gold" aria-label={t('listing.ratingOutOf', { rating: rev.rating })}>
                          {'★'.repeat(Math.round(rev.rating || 0))}
                        </p>
                        <blockquote className="mt-3 font-display text-[1.35rem] font-medium italic leading-snug text-prime-ink">
                          “{rev.comment}”
                        </blockquote>
                        <figcaption className="mt-4 text-[11px] font-medium uppercase tracking-[0.22em] text-prime-muted">
                          {rev.guestName}
                          {rev.createdAt
                            ? ` · ${new Date(`${rev.createdAt}T00:00:00`).toLocaleDateString(localeTag, {
                                month: 'short',
                                year: 'numeric',
                              })}`
                            : ''}
                        </figcaption>
                      </figure>
                    ))}
                  </div>
                )}
              </section>

              {houseRules.length ? (
                <section id="rules" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
                  <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                    {t('listing.houseRules')}
                  </h2>
                  <ul className="mt-5 space-y-2.5 p-0 text-sm">
                    {houseRules.map((rule, i) => (
                      <li key={i}>
                        <CheckRow>{rule}</CheckRow>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {policies.length ? (
                <section id="policies" className="mb-12 scroll-mt-40 border-b border-prime-line pb-12">
                  <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                    {t('listing.policies')}
                  </h2>
                  <ul className="mt-5 space-y-3 p-0 text-sm">
                    {policies.map((rule, i) => {
                      // "Cancellation: free cancellation…" → the part before the colon reads as a heading
                      const cut = rule.indexOf(':');
                      const head = cut > 0 && cut < 28 ? rule.slice(0, cut) : '';
                      return (
                        <li key={i}>
                          <CheckRow>
                            {head ? <span className="font-semibold text-prime-ink">{head}:</span> : null}
                            {head ? rule.slice(cut + 1) : rule}
                          </CheckRow>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ) : null}

              {guestRegulations.length ? (
                <section className="mb-4 pb-4">
                  <h2 className="font-display text-[2rem] font-medium leading-tight text-prime-ink">
                    {t('listing.guestRegulations')}
                  </h2>
                  <ul className="mt-5 space-y-3 p-0 text-sm">
                    {guestRegulations.map((rule, i) => (
                      <li key={i}>
                        <CheckRow>{rule}</CheckRow>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>

            <aside className="hidden h-fit rounded-[1.25rem] bg-prime-band p-9 text-prime-on lg:sticky lg:top-[calc(var(--prime-header-h)+5rem)] lg:block">
              <p className="prime-label text-prime-gold-deep">{t('listing.reservation')}</p>
              {hasPrice ? (
                <>
                  <p className="mt-5 font-display text-[2.85rem] font-extralight leading-none tracking-[-0.03em] tabular-nums text-prime-on">
                    {format(displayFromPrice)}
                  </p>
                  <p className="mt-3 text-[13px] font-light text-prime-on/50">{t('listing.perNightNote')}</p>
                </>
              ) : (
                <p className="mt-5 font-display text-[2rem] font-extralight leading-tight text-prime-on">{t('listing.priceOnRequest')}</p>
              )}
              <div className="my-8 h-px bg-prime-on/15" />
              <div className="flex flex-col gap-3">
                <button type="button" className="prime-btn-gold w-full" onClick={() => setBookingOpen(true)}>
                  {t('listing.bookNow')}
                </button>
                <a href={waHref} target="_blank" rel="noreferrer" className="prime-btn-ghost w-full">
                  {t('listing.whatsappInquiry')}
                </a>
              </div>
              <p className="mt-7 text-center text-[12px] font-light leading-relaxed text-prime-on/45">
                {t('listing.bookDirectNote')}
              </p>
            </aside>
          </div>
        </div>

        {similar.length > 0 && (
          <section className="border-t border-prime-line py-24 md:py-32">
            <div className="prime-container">
              <div className="mb-14 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="prime-eyebrow text-prime-gold">{term(listing.compound)}</p>
                  <h2 className="mt-5 font-display text-display-md font-extralight text-prime-ink">{t('listing.similarRent')}</h2>
                </div>
                <Link to="/search" className="prime-link">
                  {t('listing.viewAll')}
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-8 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-12">
                {similar.map((item) => (
                  <ListingCard key={item.id} listing={item} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" />
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <div className="fixed inset-x-0 bottom-0 z-40 rounded-t-[1.25rem] border-t border-prime-on/10 bg-prime-band/95 px-4 py-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] ps-[max(1rem,env(safe-area-inset-left))] pe-[max(1rem,env(safe-area-inset-right))] backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-prime items-center gap-3">
          <div className="min-w-0 flex-1">
            {hasPrice ? (
              <>
                <p className="text-[10.5px] font-medium uppercase tracking-[0.22em] text-prime-on/45">{t('card.from')}</p>
                <p className="truncate font-display text-[1.45rem] font-extralight leading-tight tabular-nums text-prime-on">
                  {format(displayFromPrice)}
                  <span className="ms-1 font-sans text-[12px] font-light text-prime-on/45">{t('card.perNight')}</span>
                </p>
              </>
            ) : (
              <p className="truncate font-display text-[1.25rem] font-extralight leading-tight text-prime-on">{t('listing.priceOnRequest')}</p>
            )}
          </div>
          <button type="button" className="prime-btn-gold shrink-0 px-5 sm:px-7" onClick={() => setBookingOpen(true)}>
            {t('listing.bookNow')}
          </button>
        </div>
      </div>

      {listing && (bookingOpen || bookingArmed) ? (
        <Suspense fallback={bookingOpen ? <div className="fixed inset-0 z-[80] bg-prime-band/40" aria-busy="true" /> : null}>
          <BookingModal
            open={bookingOpen}
            onClose={() => setBookingOpen(false)}
            listing={listing}
            blockedDates={blocked}
            checkoutDates={checkoutDates}
            dailyPrices={dailyPrices}
            occupancy={occupancy}
            roPrices={roPrices}
            roOccupancy={roOccupancy}
            initialCheckIn={seedCheckIn}
            initialCheckOut={seedCheckOut}
            initialAdults={party.adults}
            initialChildren={party.children}
            onBooked={handleBooked}
            onDatesTaken={() => setAvailabilityVersion((v) => v + 1)}
          />
        </Suspense>
      ) : null}

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('listing.showAllPhotos', { count: photos.length })}
          className="fixed inset-0 z-[280] flex flex-col bg-prime-band"
          style={{ animation: 'primeFadeIn 0.4s var(--prime-ease) both' }}
        >
          <div className="flex items-center justify-between px-5 py-4 text-prime-on sm:px-8">
            <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-prime-on/70">
              {listing.title} · {photos.length}
            </p>
            <button
              type="button"
              onClick={() => setLightbox(false)}
              className="grid h-11 w-11 place-items-center rounded-full border border-prime-on/25 transition hover:border-prime-on"
              aria-label={t('common.close')}
            >
              <X size={18} strokeWidth={1.5} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-10 sm:px-8">
            <div className="mx-auto grid max-w-5xl gap-3 md:grid-cols-2">
              {photos.map((src, i) => (
                <div key={`lb-${src}-${i}`} id={`lb-photo-${i}`} className={cn('overflow-hidden bg-prime-on/5', i % 3 === 0 && 'md:col-span-2')}>
                  <Img
                    src={src}
                    alt={t('listing.photoAlt', { title: listing.title, n: i + 1 })}
                    sizes={i % 3 === 0 ? '(min-width: 1024px) 1024px, 100vw' : '(min-width: 1024px) 512px, (min-width: 768px) 50vw, 100vw'}
                    className="w-full object-cover"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
