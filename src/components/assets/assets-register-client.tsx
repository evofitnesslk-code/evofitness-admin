'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Boxes, PlusCircle, Play, Search, Tags, Loader2, Info } from 'lucide-react';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate, formatLKR } from '@/lib/utils';
import { registerAsset, runAssetDepreciation } from '@/app/actions/assets';
import type {
  AssetCategory,
  AssetPaymentSource,
  AssetRow,
  AssetSupplierOption,
} from '@/types/assets';
import {
  Modal,
  fmtCents,
  ghostBtn,
  hintCls,
  inputCls,
  labelCls,
  primaryBtn,
  toCents,
  todayColombo,
} from './asset-ui';

interface Props {
  assets: AssetRow[];
  categories: AssetCategory[];
  suppliers: AssetSupplierOption[];
  lastRun: string | null;
}

export function AssetsRegisterClient({ assets, categories, suppliers, lastRun }: Props) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const [runMsg, setRunMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [running, startRun] = useTransition();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assets.filter(
      (a) =>
        (!categoryId || a.category_id === categoryId) &&
        (!status || a.status === status) &&
        (!q ||
          a.name.toLowerCase().includes(q) ||
          a.asset_code.toLowerCase().includes(q) ||
          (a.serial_no ?? '').toLowerCase().includes(q) ||
          (a.invoice_grn_no ?? '').toLowerCase().includes(q) ||
          (a.supplier_name ?? '').toLowerCase().includes(q))
    );
  }, [assets, query, categoryId, status]);

  const active = assets.filter((a) => a.status === 'active');
  const totalCost = active.reduce((s, a) => s + Math.round(a.cost * 100), 0) / 100;
  const totalAcc = active.reduce((s, a) => s + Math.round(a.accumulated_depreciation * 100), 0) / 100;
  const totalNbv = active.reduce((s, a) => s + Math.round(a.net_book_value * 100), 0) / 100;
  const pending = active.reduce((s, a) => s + a.pending_months, 0);

  function run() {
    setRunMsg(null);
    startRun(async () => {
      const res = await runAssetDepreciation();
      if (res.error !== undefined) setRunMsg({ ok: false, text: res.error });
      else {
        setRunMsg({
          ok: true,
          text:
            res.data === 0
              ? 'Everything is up to date - no new depreciation to post.'
              : `Posted ${res.data} depreciation ${res.data === 1 ? 'entry' : 'entries'}.`,
        });
        router.refresh();
      }
    });
  }

  const hasFilters = !!(query || categoryId || status);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">Fixed Assets</h1>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">
            Equipment and fittings the gym owns, and how their value is written down over time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/assets/categories" className={ghostBtn}>
            <Tags className="h-4 w-4" /> Categories
          </Link>
          <button type="button" className={primaryBtn} onClick={() => setAdding(true)}>
            <PlusCircle className="h-4 w-4" /> Add asset
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label="Total cost" value={formatLKR(totalCost)} note="What active assets cost to buy" />
        <Tile label="Accumulated depreciation" value={formatLKR(totalAcc)} note="Value written off so far" />
        <Tile label="Net book value" value={formatLKR(totalNbv)} note="Cost minus depreciation: what the books say they are worth" gold />
      </div>

      <div className="card-luxury flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#121214] p-4">
        <div className="text-xs text-[#A1A1AA]">
          <p className="font-medium text-[#F4F4F5]">Monthly depreciation</p>
          <p>
            {lastRun ? `Last posted ${formatDate(lastRun)}. ` : 'Nothing posted yet. '}
            {pending > 0
              ? `${pending} month${pending === 1 ? '' : 's'} waiting to be posted.`
              : 'Nothing waiting.'}{' '}
            It also runs by itself on the 1st of every month.
          </p>
        </div>
        <button type="button" className={ghostBtn} onClick={run} disabled={running}>
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Run depreciation
        </button>
        {runMsg && (
          <p
            role="status"
            className={`w-full text-xs ${runMsg.ok ? 'text-[#10B981]' : 'text-[#EF4444]'}`}
          >
            {runMsg.text}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
          <input
            className={`${inputCls} pl-9`}
            placeholder="Search name, code, serial, invoice, supplier"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search assets"
          />
        </div>
        <select className={`${inputCls} !w-auto`} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className={`${inputCls} !w-auto`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="disposed">Disposed</option>
        </select>
        <ExportMenu
          filename="fixed-asset-register"
          title="Fixed Asset Register"
          subtitle={hasFilters ? 'Filtered view' : 'All assets'}
          rows={filtered}
          columns={[
            { header: 'Code', value: (a) => a.asset_code },
            { header: 'Name', value: (a) => a.name },
            { header: 'Category', value: (a) => a.category_name },
            { header: 'Supplier', value: (a) => a.supplier_name },
            { header: 'Invoice / GRN', value: (a) => a.invoice_grn_no },
            { header: 'Purchase date', value: (a) => a.purchase_date },
            { header: 'Cost', value: (a) => a.cost, align: 'right', money: true },
            { header: 'Accum. depreciation', value: (a) => a.accumulated_depreciation, align: 'right', money: true },
            { header: 'Book value', value: (a) => a.net_book_value, align: 'right', money: true },
            { header: 'Status', value: (a) => a.status },
          ]}
        />
      </div>

      {assets.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-12 text-center">
          <Boxes className="mx-auto mb-2 h-8 w-8 text-[#71717A]" />
          <p className="text-sm text-[#D4D4D8]">No assets recorded yet.</p>
          <p className="mt-1 text-xs text-[#A1A1AA]">Add equipment the gym owns, including items bought before you started using this system.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="card-luxury rounded-2xl bg-[#121214] p-10 text-center">
          <p className="text-sm text-[#D4D4D8]">No assets match your search.</p>
          <button type="button" className={`${ghostBtn} mt-3`} onClick={() => { setQuery(''); setCategoryId(''); setStatus(''); }}>
            Clear filters
          </button>
        </div>
      ) : (
        <div className="card-luxury overflow-x-auto rounded-2xl bg-[#121214]">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead>
              <tr className="border-b border-[#27272A] text-[#A1A1AA]">
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Purchased</th>
                <th className="px-4 py-3 text-right font-medium">Cost</th>
                <th className="px-4 py-3 text-right font-medium">Accum. dep.</th>
                <th className="px-4 py-3 text-right font-medium">Book value</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((a) => (
                <tr key={a.id} className="border-b border-[#27272A]/60 hover:bg-[#18181B]">
                  <td className="px-4 py-3 font-mono text-[#D4D4D8]">
                    <Link href={`/assets/${a.id}`} className="inline-flex min-h-11 items-center hover:text-[#F5D061]">
                      {a.asset_code}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/assets/${a.id}`} className="font-medium text-[#F4F4F5] hover:text-[#F5D061]">{a.name}</Link>
                    {a.pending_months > 0 && a.status === 'active' && (
                      <span className="ml-2 rounded-full bg-[#F59E0B]/10 px-2 py-0.5 text-[10px] text-[#F59E0B]">
                        {a.pending_months} to post
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[#A1A1AA]">{a.category_name}</td>
                  <td className="px-4 py-3 text-[#A1A1AA]">{formatDate(a.purchase_date)}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{formatLKR(a.cost)}</td>
                  <td className="px-4 py-3 text-right text-[#D4D4D8]">{formatLKR(a.accumulated_depreciation)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-[#E5B842]">{formatLKR(a.net_book_value)}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                        a.status === 'active'
                          ? 'border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]'
                          : 'border-[#71717A]/30 bg-[#71717A]/10 text-[#A1A1AA]'
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <AddAssetModal
          categories={categories.filter((c) => c.is_active)}
          suppliers={suppliers}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function Tile({ label, value, note, gold }: { label: string; value: string; note: string; gold?: boolean }) {
  return (
    <div className="card-luxury rounded-2xl bg-[#121214] p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-[#A1A1AA]">{label}</p>
      <p className={`mt-1 text-xl font-bold ${gold ? 'text-[#E5B842]' : 'text-[#F4F4F5]'}`}>{value}</p>
      <p className="mt-1 text-[11px] text-[#71717A]">{note}</p>
    </div>
  );
}

function AddAssetModal({
  categories,
  suppliers,
  onClose,
  onSaved,
}: {
  categories: AssetCategory[];
  suppliers: AssetSupplierOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [requestKey] = useState(() => crypto.randomUUID());
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [life, setLife] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayColombo());
  const [supplierId, setSupplierId] = useState('');
  const [invoice, setInvoice] = useState('');
  const [serial, setSerial] = useState('');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [cost, setCost] = useState('');
  const [residual, setResidual] = useState('0');
  const [opening, setOpening] = useState(false);
  const [source, setSource] = useState<AssetPaymentSource>('cash');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  function pickCategory(id: string) {
    setCategoryId(id);
    const c = categories.find((x) => x.id === id);
    if (c) setLife(String(c.default_useful_life_months));
  }

  // Quantity x unit price fills the total cost; the total can still be typed directly.
  function recompute(nextQty: string, nextUnit: string) {
    const q = Number(nextQty);
    const u = toCents(nextUnit);
    if (Number.isInteger(q) && q >= 1 && u !== null) {
      const total = q * u;
      setCost(`${Math.floor(total / 100)}.${String(total % 100).padStart(2, '0')}`);
    }
  }

  const costC = toCents(cost);
  const resC = toCents(residual || '0');
  const lifeN = Number(life);
  const lifeOk = Number.isInteger(lifeN) && lifeN > 0;
  const previewOk = costC !== null && resC !== null && lifeOk && resC < costC && costC > 0;
  const monthly = previewOk ? Math.round((costC - resC) / lifeN) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Enter the asset name.');
    if (!categoryId) return setError('Choose a category.');
    if (costC === null || costC <= 0) return setError('Enter the cost as an amount greater than zero (up to 2 decimals).');
    if (resC === null || resC >= costC) return setError('Residual value must be zero or more, and less than the cost.');
    if (!lifeOk) return setError('Enter the useful life as a whole number of months.');
    const onCredit = !opening && source === 'payable';
    if (onCredit && !supplierId) return setError('Choose the supplier you owe for an asset bought on credit.');
    if (onCredit && dueDate && dueDate < purchaseDate) return setError('Due date cannot be before the purchase date.');
    const q = Number(qty);
    if (!Number.isInteger(q) || q < 1) return setError('Quantity must be at least 1.');
    startSave(async () => {
      const res = await registerAsset({
        name,
        category_id: categoryId,
        cost: costC / 100,
        purchase_date: purchaseDate,
        payment_source: opening ? 'opening' : source,
        useful_life_months: lifeN,
        residual_value: resC / 100,
        quantity: q,
        description,
        supplier_id: supplierId || null,
        invoice_grn_no: invoice,
        serial_no: serial,
        location,
        due_date: onCredit ? dueDate || null : null,
        request_key: requestKey,
      });
      if (res.error !== undefined) setError(res.error);
      else onSaved();
    });
  }

  return (
    <Modal title="Add fixed asset" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelCls}>Description / name *</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Life Fitness treadmill" />
          </div>
          <div>
            <label className={labelCls}>Category *</label>
            <select className={inputCls} value={categoryId} onChange={(e) => pickCategory(e.target.value)}>
              <option value="">Choose a category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Useful life (months) *</label>
            <input className={inputCls} inputMode="numeric" value={life} onChange={(e) => setLife(e.target.value)} />
            <p className={hintCls}>How long you expect to use it. Filled in from the category; change it if needed.</p>
          </div>
          <div>
            <label className={labelCls}>Purchase date *</label>
            <input type="date" className={inputCls} value={purchaseDate} max={todayColombo()} onChange={(e) => setPurchaseDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Supplier{!opening && source === 'payable' ? ' *' : ''}</label>
            <select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">None</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Invoice / GRN no.</label>
            <input className={inputCls} value={invoice} onChange={(e) => setInvoice(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Serial no.</label>
            <input className={inputCls} value={serial} onChange={(e) => setSerial(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Location</label>
            <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Main floor" />
          </div>
          <div>
            <label className={labelCls}>Quantity</label>
            <input className={inputCls} inputMode="numeric" value={qty} onChange={(e) => { setQty(e.target.value); recompute(e.target.value, unitPrice); }} />
          </div>
          <div>
            <label className={labelCls}>Unit price (LKR)</label>
            <input className={inputCls} inputMode="decimal" value={unitPrice} onChange={(e) => { setUnitPrice(e.target.value); recompute(qty, e.target.value); }} placeholder="optional" />
          </div>
          <div>
            <label className={labelCls}>Total cost (LKR) *</label>
            <input className={inputCls} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
            <p className={hintCls}>Quantity x unit price fills this in; you can also type the total directly.</p>
          </div>
          <div>
            <label className={labelCls}>Residual value (LKR)</label>
            <input className={inputCls} inputMode="decimal" value={residual} onChange={(e) => setResidual(e.target.value)} />
            <p className={hintCls}>What it is expected to be worth at the end of its life. Usually 0. It is never depreciated below this.</p>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Notes</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>

        <div className="rounded-xl border border-[#27272A] bg-[#18181B] p-3">
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-1 h-4 w-4" checked={opening} onChange={(e) => setOpening(e.target.checked)} />
            <span className="text-xs text-[#D4D4D8]">
              <span className="font-medium text-[#F4F4F5]">Already owned before using this system</span>
              <span className="mt-0.5 block text-[#A1A1AA]">
                Tick this for equipment the gym already had. No money is taken from cash or bank; it is recorded against
                opening balance equity instead. Depreciation is caught up from the purchase month.
              </span>
            </span>
          </label>
          {!opening && (
            <div className="mt-3">
              <label className={labelCls}>Paid from</label>
              <select className={inputCls} value={source} onChange={(e) => setSource(e.target.value as AssetPaymentSource)}>
                <option value="cash">Cash in hand</option>
                <option value="bank">Bank account</option>
                <option value="other">Other funds</option>
                <option value="payable">On credit (pay the supplier later)</option>
              </select>
              {source === 'payable' && (
                <div className="mt-3">
                  <label className={labelCls}>Payment due date</label>
                  <input type="date" className={inputCls} value={dueDate} min={purchaseDate} onChange={(e) => setDueDate(e.target.value)} />
                  <p className={hintCls}>The supplier above is owed the full cost. It appears under Liabilities as a supplier bill.</p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-[#E5B842]/30 bg-[#362402]/30 p-3 text-xs text-[#D4D4D8]" aria-live="polite">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#E5B842]" />
          {monthly !== null ? (
            <span>
              <span className="font-semibold text-[#E5B842]">{fmtCents(monthly)} per month</span> for {lifeN} months. The
              last month is adjusted so the total is exact.
            </span>
          ) : (
            <span className="text-[#A1A1AA]">Enter the cost and useful life to see the monthly depreciation.</span>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save asset
          </button>
        </div>
      </form>
    </Modal>
  );
}
