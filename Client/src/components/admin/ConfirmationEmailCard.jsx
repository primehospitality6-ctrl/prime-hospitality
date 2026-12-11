import { useEffect, useRef, useState } from 'react';
import api from '../../api/client';
import { Card } from './kit';
import { cn } from '../../utils/cn';

/** What the booking confirmation email can include, grouped as they appear in the email. */
const GROUPS = [
  {
    title: 'Top of the email',
    fields: [
      ['confirmationNumber', 'Confirmation number'],
      ['dates', 'Arrival, nights and departure', 'With check-in and check-out times'],
      ['photo', 'Photo of the unit'],
      ['viewStay', '“View your stay” button'],
    ],
  },
  {
    title: 'Your stay',
    fields: [
      ['property', 'Property'],
      ['destination', 'Destination'],
      ['unit', 'Unit type'],
      ['guests', 'Number of guests'],
      ['guestNames', 'Other guests’ names'],
      ['nationality', 'Nationality'],
      ['rate', 'Rate (room only / with breakfast)'],
      ['requests', 'Special requests'],
      ['stayTotal', 'Stay total'],
      ['cardCharged', 'Amount charged to the card'],
      ['address', 'Property address and directions'],
    ],
  },
  {
    title: 'Rules and policies',
    fields: [
      ['houseRules', 'House rules'],
      ['guestRegulations', 'Guest regulations'],
      ['policies', 'Policies'],
      ['beforeArrival', '“Before you arrive”', 'Check-in times, ID and cancellation'],
      ['refundPolicy', 'Refund policy text'],
      ['refundLink', 'Link to the terms & refund policy'],
      ['contact', 'Contact line', 'Reply by email or call'],
    ],
  },
];

/** Choose what goes into the guest's booking confirmation email, with a live preview. */
export default function ConfirmationEmailCard({ show, onChange }) {
  const [locale, setLocale] = useState('en');
  const [preview, setPreview] = useState({ html: '', loading: true, error: '' });
  const timer = useRef(null);
  const showKey = JSON.stringify(show);

  useEffect(() => {
    clearTimeout(timer.current);
    setPreview((p) => ({ ...p, loading: true }));
    timer.current = setTimeout(() => {
      api
        .adminPreviewConfirmation(locale, show)
        .then((res) => setPreview({ html: res.html || '', loading: false, error: '' }))
        .catch((err) => setPreview({ html: '', loading: false, error: err.message }));
    }, 350);
    return () => clearTimeout(timer.current);
    // show is compared by value
  }, [locale, showKey]);

  const on = (key) => show[key] !== false;
  const toggle = (key) => onChange({ ...show, [key]: !on(key) });
  const all = GROUPS.flatMap((g) => g.fields.map(([k]) => k));
  const count = all.filter(on).length;

  return (
    <Card
      title="Booking confirmation email"
      description="Choose what the guest sees in the email sent after they pay. Unticked items are left out of new emails; the preview shows a sample stay."
      actions={
        <div className="flex gap-2 text-xs">
          <button type="button" className="font-semibold text-prime-gold hover:underline" onClick={() => onChange(Object.fromEntries(all.map((k) => [k, true])))}>
            Show all
          </button>
          <span className="text-prime-muted">{count} of {all.length} shown</span>
        </div>
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="space-y-5">
          {GROUPS.map((group) => (
            <fieldset key={group.title}>
              <legend className="mb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-prime-muted">{group.title}</legend>
              <div className="space-y-1">
                {group.fields.map(([key, label, hint]) => (
                  <label key={key} className="flex cursor-pointer items-start gap-3 px-2 py-1.5 hover:bg-prime-mist/60">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#8C704D]" checked={on(key)} onChange={() => toggle(key)} />
                    <span className="text-sm">
                      {label}
                      {hint ? <span className="block text-xs text-prime-muted">{hint}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-prime-muted">Preview{preview.loading ? ' · updating…' : ''}</span>
            <div className="flex border border-prime-line text-xs">
              {[
                ['en', 'English'],
                ['ar', 'العربية'],
              ].map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLocale(code)}
                  className={cn('px-3 py-1', locale === code ? 'bg-prime-ink text-white' : 'text-prime-muted hover:text-prime-ink')}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {preview.error ? (
            <p className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{preview.error}</p>
          ) : (
            <iframe
              title="Confirmation email preview"
              srcDoc={preview.html}
              sandbox=""
              className={cn('h-[720px] w-full border border-prime-line bg-white transition-opacity', preview.loading && 'opacity-60')}
            />
          )}
        </div>
      </div>
    </Card>
  );
}
