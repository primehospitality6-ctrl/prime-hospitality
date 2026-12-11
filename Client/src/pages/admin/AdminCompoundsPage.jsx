import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Building2, Pencil, Plus } from 'lucide-react';
import api from '../../api/client';
import { AdminPageHeader, ImageUploadField, MoveButtons, reorderList } from '../../components/admin/AdminUi';
import { Badge, ConfirmDialog, Drawer, EmptyState, Field, SearchInput, StatusChips, Toggle, useToast } from '../../components/admin/kit';
import { useBrands } from '../../context/SiteContext';

const DETAIL_FIELDS = [
  ['address', 'Address', 'e.g. Building No.176, South 90th St, New Cairo'],
  ['buildingNumber', 'Building number', 'e.g. 176'],
  ['phone', 'Reception phone (staff only)', '+20…'],
  ['mapsUrl', 'Google Maps link', 'https://maps.app.goo.gl/…'],
  ['factSheetUrl', 'Fact sheet link (staff only)', 'https://…'],
];

const ARABIC = /[\u0600-\u06FF]/;

const BASIC_KEYS = ['name', 'nameAr', 'destinationId', 'brand', 'city', 'image', 'showOnHome', 'published', 'kwentraProjectId', 'kwentraTenantId', 'paymobIntegrationId'];

const EMPTY = {
  name: '',
  nameAr: '',
  destinationId: '',
  brand: '',
  city: '',
  image: '',
  showOnHome: true,
  published: true,
  kwentraProjectId: '',
  kwentraTenantId: '',
  paymobIntegrationId: '',
  description: '',
  facilities: '',
  driveFolderUrl: '',
  images: [],
  ...Object.fromEntries(DETAIL_FIELDS.map(([key]) => [key, ''])),
};

function toForm(c) {
  if (!c) return EMPTY;
  const form = { ...EMPTY };
  for (const key of [...BASIC_KEYS, 'description', 'driveFolderUrl', ...DETAIL_FIELDS.map(([k]) => k)]) {
    if (c[key] !== undefined && c[key] !== null) form[key] = c[key];
  }
  form.facilities = (c.facilities || []).join('\n');
  form.images = Array.isArray(c.images) ? c.images : [];
  return form;
}

function detailsFilled(c) {
  return (
    DETAIL_FIELDS.filter(([key]) => c[key]).length +
    (c.facilities?.length ? 1 : 0) +
    (c.description ? 1 : 0) +
    (c.driveFolderUrl || c.images?.length ? 1 : 0)
  );
}
const DETAIL_TOTAL = DETAIL_FIELDS.length + 3;

const STATUS = {
  all: () => true,
  published: (c) => c.published !== false,
  hidden: (c) => c.published === false,
  home: (c) => c.showOnHome !== false,
  incomplete: (c) => !c.image || detailsFilled(c) < DETAIL_TOTAL,
};

function PropertyEditor({ open, property, destinations, unitCount, defaults, onClose, onSaved, onDelete }) {
  const toast = useToast();
  const brands = useBrands();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [driveBusy, setDriveBusy] = useState(false);

  useEffect(() => {
    if (open) setForm(property ? toForm(property) : { ...EMPTY, ...defaults });
  }, [open, property, defaults]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  async function loadDriveFolder() {
    const url = String(form.driveFolderUrl || '').trim();
    if (!url) return toast.error('Paste a Google Drive folder link first.');
    setDriveBusy(true);
    try {
      const data = await api.adminDriveFolderImages(url);
      const images = data.urls || (data.images || []).map((i) => i.url);
      if (!images.length) toast.error('The Google Drive folder has no photos (or is not shared publicly).');
      const removed = data.removed || [];
      if (removed.length) {
        toast.error(`${removed.length} damaged photo${removed.length === 1 ? ' was' : 's were'} left out automatically: ${removed.map((r) => r.name).join(', ')}`);
      }
      set({ driveFolderUrl: url, images });
    } catch (err) {
      toast.error(err.message || 'Could not load the Drive folder');
    } finally {
      setDriveBusy(false);
    }
  }

  async function save() {
    if (!form.name.trim()) return toast.error('Write the property name in English.');
    if (ARABIC.test(form.name)) return toast.error('The English name must be in English letters.');
    if (!String(form.nameAr || '').trim()) return toast.error('Write the property name in Arabic.');
    if (!ARABIC.test(form.nameAr)) return toast.error('The Arabic name must be in Arabic letters.');
    if (!form.destinationId) return toast.error('Choose a destination.');
    setBusy(true);
    try {
      const body = {
        ...form,
        facilities: form.facilities
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      // A changed folder link with the old photos still in the form: let the server reload them from the new folder
      const folderChanged = String(form.driveFolderUrl || '').trim() !== String(property?.driveFolderUrl || '').trim();
      if (folderChanged && JSON.stringify(form.images) === JSON.stringify(property?.images || [])) delete body.images;
      const res = property ? await api.adminUpdateCompound(property.id, body) : await api.adminCreateCompound(body);
      if (res?.photoWarning) toast.error(res.photoWarning);
      onSaved(property ? 'Property saved.' : 'Property created.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  const hasPin = property?.latitude != null && property?.longitude != null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      wide
      title={property ? property.name : 'New property'}
      subtitle={property ? `${property.region || 'No destination'} · ${unitCount} unit types${hasPin ? ' · map pin set' : ''}` : 'Middle level: Destination › Property › Unit type'}
      footer={
        <div className="flex items-center justify-between gap-3">
          {property ? (
            <button
              type="button"
              className="text-xs font-semibold text-red-600 disabled:opacity-40"
              disabled={unitCount > 0}
              title={unitCount > 0 ? 'Delete or move its unit types first' : undefined}
              onClick={() => onDelete(property)}
            >
              Delete
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="prime-btn" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : property ? 'Save changes' : 'Create property'}
          </button>
        </div>
      }
    >
      <div className="space-y-8">
        <section>
          <h3 className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em]">Visibility</h3>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={form.published} onChange={(published) => set({ published })} label="Published" hint="Its unit types can appear on the site" />
            <Toggle checked={form.showOnHome} onChange={(showOnHome) => set({ showOnHome })} label="Show on homepage" hint="Properties section" />
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] sm:col-span-2">Basics</h3>
          <Field label="Name in English *">
            <input className="prime-input" dir="ltr" required value={form.name} placeholder="e.g. Prime Residence Mivida" onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Name in Arabic *" hint="Shown when the website is in Arabic.">
            <input className="prime-input text-right" dir="rtl" lang="ar" required value={form.nameAr || ''} placeholder="مثال: برايم ريزيدنس ميفيدا" onChange={(e) => set({ nameAr: e.target.value })} />
          </Field>
          <Field label="Destination">
            <select className="prime-input" value={form.destinationId || ''} onChange={(e) => set({ destinationId: e.target.value })}>
              <option value="">Select destination…</option>
              {destinations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Brand">
            <select className="prime-input" value={form.brand || ''} onChange={(e) => set({ brand: e.target.value })}>
              <option value="">From name</option>
              {brands.map((b) => (
                <option key={b.name} value={b.name}>
                  Prime {b.name}
                </option>
              ))}
              {form.brand && !brands.some((b) => b.name === form.brand) ? (
                <option value={form.brand}>Prime {form.brand} (removed brand)</option>
              ) : null}
            </select>
          </Field>
          <Field label="City / area">
            <input className="prime-input" value={form.city || ''} onChange={(e) => set({ city: e.target.value })} />
          </Field>
          <Field label="Kwentra tenant ID" hint="The Kwentra hotel this property lives in. Its unit types, availability and bookings use this tenant.">
            <input className="prime-input font-mono" value={form.kwentraTenantId || ''} placeholder="from Kwentra" onChange={(e) => set({ kwentraTenantId: e.target.value.trim() })} />
          </Field>
          <Field label="Paymob integration ID" hint="The Paymob integration this property's card payments go to. Leave empty to use the accountant's list for its Kwentra tenant.">
            <input className="prime-input font-mono" value={form.paymobIntegrationId || ''} placeholder="from the accountant's list" inputMode="numeric" onChange={(e) => set({ paymobIntegrationId: e.target.value.replace(/D/g, '') })} />
          </Field>
          <Field label="Kwentra project ID" hint="Only needed if Kwentra exposes properties as records.">
            <input className="prime-input" value={form.kwentraProjectId || ''} placeholder="optional" onChange={(e) => set({ kwentraProjectId: e.target.value })} />
          </Field>
          <ImageUploadField
            className="sm:col-span-2"
            label="Cover photo"
            value={form.image}
            folder="compounds"
            ratio="4:3 or 3:2"
            size="1200×900"
            onChange={(image) => set({ image })}
          />
        </section>

        <section>
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em]">Photos — Google Drive folder</h3>
          <p className="mt-1 text-xs text-prime-muted">
            Share the folder as “Anyone with the link” and paste it; saving loads its photos, or use Load photos to preview. Without a cover photo, the first one is the property cover. Unit types of this property without a folder of their own can load from it too.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className="prime-input min-w-[240px] flex-1"
              value={form.driveFolderUrl || ''}
              placeholder="https://drive.google.com/drive/folders/…"
              onChange={(e) => set({ driveFolderUrl: e.target.value })}
            />
            <button type="button" className="prime-btn-outline" disabled={driveBusy} onClick={loadDriveFolder}>
              {driveBusy ? 'Loading…' : 'Load photos'}
            </button>
          </div>
          {form.images?.length ? (
            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
              {form.images.map((src, i) => (
                <div key={`${src}-${i}`} className="group relative aspect-[4/3] overflow-hidden border bg-prime-mist">
                  <img src={src} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" loading="lazy" />
                  {i === 0 && !form.image ? <Badge tone="gold" className="absolute start-1 top-1">Cover</Badge> : null}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 px-1 py-0.5 text-[11px] text-white opacity-0 transition group-hover:opacity-100">
                    <button type="button" disabled={i === 0} className="px-1 disabled:opacity-30" title="Move left" onClick={() => set({ images: reorderList(form.images, i, i - 1) })}>
                      ←
                    </button>
                    <button type="button" className="px-1" title="Remove photo" onClick={() => set({ images: form.images.filter((_, j) => j !== i) })}>
                      Remove
                    </button>
                    <button type="button" disabled={i === form.images.length - 1} className="px-1 disabled:opacity-30" title="Move right" onClick={() => set({ images: reorderList(form.images, i, i + 1) })}>
                      →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em]">Property details</h3>
            <p className="mt-1 text-xs text-prime-muted">
              Shown on every unit page of this property. The map pin is read from the Google Maps link; staff-only fields are never shown on the website.
            </p>
          </div>
          <Field label="Description" className="sm:col-span-2">
            <textarea className="prime-input min-h-[90px]" value={form.description || ''} onChange={(e) => set({ description: e.target.value })} />
          </Field>
          {DETAIL_FIELDS.map(([key, label, placeholder]) => (
            <Field key={key} label={label}>
              <input className="prime-input" value={form[key] || ''} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />
            </Field>
          ))}
          <Field label="Building facilities" hint="One per line." className="sm:col-span-2">
            <textarea
              className="prime-input min-h-[120px]"
              value={form.facilities}
              placeholder={'Reception 24/7\nFree parking\nFree gym'}
              onChange={(e) => set({ facilities: e.target.value })}
            />
          </Field>
        </section>
      </div>
    </Drawer>
  );
}

/** Properties — middle level: Destination › Property › Unit type */
export default function AdminCompoundsPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [destinations, setDestinations] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState({ open: false, property: null });
  const [confirmDelete, setConfirmDelete] = useState(null);
  const destinationFilter = params.get('destination') || '';

  async function load() {
    const [c, d, u] = await Promise.all([api.adminGetCompounds(), api.adminGetDestinations(), api.adminGetUnits()]);
    setItems(c.items || []);
    setDestinations(d.items || []);
    setUnits(u.items || []);
  }

  useEffect(() => {
    load()
      .catch((err) => toast.error(err.message))
      .finally(() => setLoading(false));
  }, [toast]);

  const unitCounts = useMemo(() => {
    const map = {};
    for (const u of units) map[u.compoundId] = (map[u.compoundId] || 0) + 1;
    return map;
  }, [units]);

  const scoped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((c) => {
      if (destinationFilter && c.destinationId !== destinationFilter) return false;
      if (!q) return true;
      return [c.name, c.city, c.region, c.brand, c.address].join(' ').toLowerCase().includes(q);
    });
  }, [items, destinationFilter, query]);

  const filtered = useMemo(() => scoped.filter(STATUS[status]), [scoped, status]);
  const canReorder = !destinationFilter && !query.trim() && status === 'all';
  const editorDefaults = useMemo(() => (destinationFilter ? { destinationId: destinationFilter } : {}), [destinationFilter]);

  function setDestinationFilter(value) {
    const next = new URLSearchParams(params);
    if (value) next.set('destination', value);
    else next.delete('destination');
    setParams(next, { replace: true });
  }

  async function quickSave(c, patch) {
    setItems((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...patch } : x)));
    try {
      await api.adminUpdateCompound(c.id, patch);
    } catch (err) {
      toast.error(err.message);
      await load();
    }
  }

  async function move(index, dir) {
    const next = reorderList(items, index, index + dir);
    setItems(next);
    try {
      await api.adminReorderCompounds(next.map((c) => c.id));
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function doDelete() {
    try {
      const data = await api.adminDeleteCompound(confirmDelete.id);
      setItems(data.items || []);
      toast.success(`Deleted “${confirmDelete.name}”.`);
      setConfirmDelete(null);
      setEditor({ open: false, property: null });
    } catch (err) {
      toast.error(err.message);
    }
  }

  return (
    <div>
      <AdminPageHeader
        title="Properties"
        lede={`${items.length} properties. Each belongs to a destination and carries a brand (Inn, Residence, Select, Holidays, Boutique); unit types live under Unit types.`}
        actions={
          <button type="button" className="prime-btn" onClick={() => setEditor({ open: true, property: null })}>
            <Plus size={14} /> Add property
          </button>
        }
      />

      <div className="mb-4 flex flex-col gap-3">
        <StatusChips
          value={status}
          onChange={setStatus}
          options={[
            ['all', 'All'],
            ['published', 'Published'],
            ['hidden', 'Hidden'],
            ['home', 'On homepage'],
            ['incomplete', 'Missing details'],
          ].map(([id, label]) => ({ id, label, count: scoped.filter(STATUS[id]).length }))}
        />
        <div className="flex flex-wrap items-center gap-3">
          <select className="prime-input w-auto min-w-[200px]" value={destinationFilter} onChange={(e) => setDestinationFilter(e.target.value)}>
            <option value="">All destinations</option>
            {destinations.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <SearchInput value={query} onChange={setQuery} placeholder="Search name, city, brand or address…" className="min-w-[220px] flex-1" />
          {!canReorder ? <span className="text-xs text-prime-muted">Clear filters to reorder.</span> : null}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-prime-muted">Loading…</p>
      ) : filtered.length ? (
        <div className="overflow-x-auto border border-prime-line bg-prime-surface">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="border-b border-prime-line text-[11px] uppercase tracking-[0.16em] text-prime-muted">
              <tr>
                <th className="px-3 py-3">Order</th>
                <th className="px-3 py-3">Property</th>
                <th className="px-3 py-3">Destination</th>
                <th className="px-3 py-3">Unit types</th>
                <th className="px-3 py-3">Details</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const index = items.indexOf(c);
                const filled = detailsFilled(c);
                const count = unitCounts[c.id] || 0;
                return (
                  <tr key={c.id} className="border-b border-prime-line/70 hover:bg-prime-mist/50">
                    <td className="px-3 py-3">
                      {canReorder ? (
                        <MoveButtons disableUp={index === 0} disableDown={index === items.length - 1} onUp={() => move(index, -1)} onDown={() => move(index, 1)} />
                      ) : (
                        <span className="text-xs tabular-nums text-prime-muted">{index + 1}</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <button type="button" className="flex items-center gap-3 text-start" onClick={() => setEditor({ open: true, property: c })}>
                        <span className="h-11 w-14 shrink-0 overflow-hidden border border-prime-line bg-prime-mist">
                          {c.image ? <img src={c.image} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-medium hover:underline">{c.name}</span>
                          <span className={c.nameAr ? 'block text-xs text-prime-muted' : 'block text-xs text-amber-700'}><bdi>{c.nameAr || 'Arabic name missing'}</bdi></span>
                          <span className="block text-xs text-prime-muted">{[c.brand ? `Prime ${c.brand}` : '', c.city].filter(Boolean).join(' · ')}</span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-3 text-prime-muted">{c.region || '—'}</td>
                    <td className="px-3 py-3 tabular-nums">
                      <Link to={`/admin/units?property=${encodeURIComponent(c.id)}`} className="hover:underline">
                        {count}
                      </Link>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-16 overflow-hidden bg-prime-mist">
                          <span className="block h-full bg-prime-gold" style={{ width: `${(filled / DETAIL_TOTAL) * 100}%` }} />
                        </span>
                        <span className="text-xs tabular-nums text-prime-muted">
                          {filled}/{DETAIL_TOTAL}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        <button type="button" onClick={() => quickSave(c, { published: c.published === false })} title="Toggle visibility">
                          <Badge tone={c.published === false ? 'gray' : 'green'}>{c.published === false ? 'Hidden' : 'Published'}</Badge>
                        </button>
                        {c.showOnHome !== false ? <Badge tone="gold">Homepage</Badge> : null}
                        {c.kwentraTenantId ? <Badge tone="blue">Kwentra tenant {c.kwentraTenantId}</Badge> : null}
                        {c.paymobIntegrationId ? <Badge tone="blue">Paymob {c.paymobIntegrationId}</Badge> : null}
                        {c.paymentBlocked ? (
                          <span title={c.paymentBlocked}>
                            <Badge tone="red">Hidden: no working Paymob integration</Badge>
                          </span>
                        ) : null}
                        {!c.image ? <Badge tone="red">No photo</Badge> : null}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-end">
                      <button
                        type="button"
                        className="inline-grid h-8 w-8 place-items-center border border-prime-line hover:border-prime-ink"
                        onClick={() => setEditor({ open: true, property: c })}
                        aria-label={`Edit ${c.name}`}
                      >
                        <Pencil size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState
          icon={Building2}
          title={items.length ? 'No properties match' : 'No properties yet'}
          subtitle={items.length ? 'Try another filter or search.' : 'Sync from Kwentra or add your first property.'}
        />
      )}

      <PropertyEditor
        open={editor.open}
        property={editor.property}
        destinations={destinations}
        unitCount={editor.property ? unitCounts[editor.property.id] || 0 : 0}
        defaults={editorDefaults}
        onClose={() => setEditor({ open: false, property: null })}
        onSaved={async (msg) => {
          toast.success(msg);
          setEditor({ open: false, property: null });
          await load();
        }}
        onDelete={setConfirmDelete}
      />
      <ConfirmDialog
        open={Boolean(confirmDelete)}
        danger
        title="Delete property?"
        message={confirmDelete ? `“${confirmDelete.name}” will be removed from the website. It is not deleted in Kwentra.` : ''}
        confirmText="Delete"
        onConfirm={doDelete}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
