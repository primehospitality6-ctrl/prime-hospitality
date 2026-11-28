import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useSite } from '../context/SiteContext';
import { brand } from '../theme/brand';

/** Route → SEO page key edited in Admin › Marketing › SEO */
export const SEO_ROUTES = {
  '/': 'home',
  '/search': 'search',
  '/compounds': 'compounds',
  '/about': 'about',
  '/faq': 'faq',
  '/contact': 'contact',
  '/owners': 'owners',
  '/careers': 'careers',
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/refund-policy': 'refund',
};

export const SEO_DEFAULT_TITLES = {
  home: 'Prime Stays for Prime Customers',
  search: 'All Stays',
  compounds: 'Properties',
  about: 'About Us',
  faq: 'FAQ',
  contact: 'Contact Us',
  owners: 'Become a Partner',
  careers: 'Careers',
  terms: 'Terms & Conditions',
  privacy: 'Privacy Policy',
  refund: 'Refund Policy',
};

/** What Google shows under each page when the admin has not written one (Marketing › SEO). */
export const SEO_DEFAULT_DESCRIPTIONS = {
  home: "Prime stays for Prime customers: serviced apartments, studios and holiday homes across Egypt's finest destinations. Book direct with Prime Hospitality.",
  search: 'Browse every Prime stay, from city studios to North Coast chalets, with live prices and secure online booking direct with Prime Hospitality.',
  compounds: 'Explore Prime Hospitality properties in Cairo, Sheikh Zayed, 6th of October, Alexandria and the North Coast, and find the right home for your stay.',
  about: 'Prime Hospitality runs serviced apartments and holiday homes across Egypt under Prime Residence, Prime Select, Prime Inn, Prime Boutique and Prime Holidays.',
  faq: 'Answers about booking, payment, check-in and your stay with Prime Hospitality.',
  contact: 'Contact Prime Hospitality on WhatsApp, by phone or by email to book a stay or ask a question.',
  owners: 'Partner with Prime Hospitality: we manage bookings, guests and housekeeping for your property.',
  careers: 'Join the Prime Hospitality team and help us host guests across Egypt.',
  terms: 'Terms and conditions for booking a stay with Prime Hospitality.',
  privacy: 'How Prime Hospitality collects, uses and protects your personal data.',
  refund: 'Cancellation and refund policy for stays booked with Prime Hospitality.',
};

function setMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!content) return;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(url) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', url);
}

/** Up to ~158 characters, ending on a whole word. */
export function seoSnippet(text, max = 158) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 80 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

const absolute = (url) => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${String(brand.domain || window.location.origin).replace(/\/$/, '')}${url.startsWith('/') ? '' : '/'}${url}`;
};

/**
 * One title pattern everywhere: "Page | Prime Hospitality"; the home page reads
 * "Prime Hospitality | Prime Stays for Prime Customers"; a stay passes full: true ("Stay | Property").
 */
export function applySeo({ title, description, image, home = false, full = false }, seo = {}) {
  const site = seo.titleSuffix || brand.name;
  const fullTitle = !title ? site : full ? title : home ? `${site} | ${title}` : `${title} | ${site}`;
  document.title = fullTitle;
  const desc = seoSnippet(description || seo.defaultDescription || SEO_DEFAULT_DESCRIPTIONS.home);
  const url = absolute(window.location.pathname);
  setMeta('name', 'description', desc);
  setMeta('property', 'og:title', fullTitle);
  setMeta('property', 'og:description', desc);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', absolute(image || seo.ogImage || '/brand/Hospitality.png'));
  setCanonical(url);
}

/** Title / description / share image for the static routes; unit pages set their own. */
export default function SeoManager() {
  const { pathname } = useLocation();
  const { site } = useSite();

  useEffect(() => {
    const key = SEO_ROUTES[pathname];
    if (!key) return;
    const page = site.seo?.pages?.[key] || {};
    applySeo(
      {
        title: page.title || SEO_DEFAULT_TITLES[key],
        description: page.description || SEO_DEFAULT_DESCRIPTIONS[key],
        home: key === 'home',
      },
      site.seo
    );
  }, [pathname, site.seo]);

  return null;
}
