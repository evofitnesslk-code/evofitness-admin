'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Trash2, Info, Pencil } from 'lucide-react';
import { ExportMenu } from '@/components/shared/export-menu';
import { formatDate, formatLKR } from '@/lib/utils';
import { disposeAsset, updateAsset } from '@/app/actions/assets';
import type {
  AssetCategory,
  AssetDisposalMethod,
  AssetRow,
  AssetScheduleRow,
  AssetSupplierOption,
} from '@/types/assets';
import {
  BackLink,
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

const SOURCE_LABEL: Record<string, string> = {
  cash: 'Cash in hand',
  bank: 'Bank account',
  other: 'Other funds',
  opening: 'Owned before using this system',
  payable: 'On supplier credit',
};

export function AssetDetailClient({
  asset,
  schedule,
  categories,
  suppliers,
}: {
  asset: AssetRow;
  schedule: AssetScheduleRow[];
  categories: AssetCategory[];
  suppliers: AssetSupplierOption[];
}) {
  const router = useRouter();
  const [disposing, setDisposing] = useState(false);
  const [editing, setEditing] = useState(false);
  const disposed = asset.status === 'disposed';

  return (
    <div className="space-y-6">
      <BackLink href="/assets" label="Fixed assets" />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-[#A1A1AA]">{asset.asset_code}</p>
          <h1 className="text-xl font-bold tracking-tight text-[#F4F4F5]">{asset.name}</h1>
          <p className="mt-0.5 text-xs text-[#A1A1AA]">{asset.category_name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={ghostBtn} onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" /> Edit
          </button>
          {!disposed && (
            <button
              type="button"
              className={`${ghostBtn} !border-[#EF4444]/40 !text-[#EF4444]`}
              onClick={() => setDisposing(true)}
            >
              <Trash2 className="h-4 w-4" /> Dispose
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Cost" value={formatLKR(asset.cost)} />
        <Stat label="Accumulated depreciation" value={formatLKR(asset.accumulated_depreciation)} />
        <Stat label="Net book value" value={formatLKR(asset.net_book_value)} gold />
        <Stat label="Monthly charge" value={formatLKR(asset.monthly_charge)} />
      </div>
      <p className="flex items-start gap-2 text-[11px] text-[#71717A]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Book value is cost minus the depreciation posted so far. Residual value ({formatLKR(asset.residual_value)}) is what
        the asset is expected to be worth at the end of its life; depreciation stops there.
      </p>

      <div className="card-luxury grid grid-cols-1 gap-x-8 gap-y-3 rounded-2xl bg-[#121214] p-5 text-xs sm:grid-cols-2">
        <Field label="Status" value={disposed ? 'Disposed' : 'Active'} />
        <Field label="Purchase date" value={formatDate(asset.purchase_date)} />
        <Field label="Supplier" value={asset.supplier_name} />
        <Field label="Invoice / GRN no." value={asset.invoice_grn_no} />
        <Field label="Serial no." value={asset.serial_no} />
        <Field label="Location" value={asset.location} />
        <Field label="Quantity" value={String(asset.quantity)} />
        <Field label="Useful life" value={`${asset.useful_life_months} months`} />
        <Field label="Depreciation starts" value={formatDate(asset.depreciation_start)} />
        <Field label="Paid from" value={SOURCE_LABEL[asset.payment_source]} />
        <Field label="Months posted / remaining" value={`${asset.months_posted} / ${asset.months_remaining}`} />
        {asset.description && <Field label="Notes" value={asset.description} />}
        {disposed && (
          <>
            <Field label="Disposed on" value={formatDate(asset.disposed_on)} />
            <Field label="Proceeds" value={formatLKR(asset.disposal_proceeds ?? 0)} />
            <Field label="Reason" value={asset.disposal_reason} />
          </>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F4F4F5]">Depreciation schedule</h2>
            <p className="text-xs text-[#A1A1AA]">Posted months are in the books. Projected months are estimates.</p>
          </div>
          <ExportMenu
            filename={`depreciation-${asset.asset_code}`}
            title={`Depreciation schedule - ${asset.asset_code} ${asset.name}`}
            rows={schedule}
            columns={[
              { header: 'Month', value: (r) => r.period.slice(0, 7) },
              { header: 'Status', value: (r) => (r.is_posted ? 'Posted' : 'Projected') },
              { header: 'Depreciation', value: (r) => r.amount, align: 'right', money: true },
              { header: 'Accumulated', value: (r) => r.accumulated, align: 'right', money: true },
              { header: 'Book value', value: (r) => r.book_value, align: 'right', money: true },
            ]}
          />
        </div>
        {schedule.length === 0 ? (
          <div className="card-luxury rounded-2xl bg-[#121214] p-8 text-center text-xs text-[#A1A1AA]">
            No depreciation scheduled for this asset.
          </div>
        ) : (
          <div className="card-luxury max-h-[28rem] overflow-auto rounded-2xl bg-[#121214]">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="sticky top-0 bg-[#121214]">
                <tr className="border-b border-[#27272A] text-[#A1A1AA]">
                  <th className="px-4 py-3 font-medium">Month</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Depreciation</th>
                  <th className="px-4 py-3 text-right font-medium">Accumulated</th>
                  <th className="px-4 py-3 text-right font-medium">Book value</th>
                </tr>
              </thead>
              <tbody>
                {schedule.map((r) => (
                  <tr
                    key={r.period}
                    className={`border-b border-[#27272A]/60 ${r.is_posted ? 'text-[#D4D4D8]' : 'italic text-[#71717A]'}`}
                  >
                    <td className="px-4 py-2.5">{new Date(`${r.period}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase not-italic ${r.is_posted ? 'border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]' : 'border-[#3F3F46] text-[#71717A]'}`}>
                        {r.is_posted ? 'Posted' : 'Projected'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">{formatLKR(r.amount)}</td>
                    <td className="px-4 py-2.5 text-right">{formatLKR(r.accumulated)}</td>
                    <td className="px-4 py-2.5 text-right">{formatLKR(r.book_value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <EditAssetModal
          asset={asset}
          categories={categories}
          suppliers={suppliers}
          onClose={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      )}

      {disposing && (
        <DisposeModal
          asset={asset}
          onClose={() => setDisposing(false)}
          onDone={() => {
            setDisposing(false);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, gold }: { label: string; value: string; gold?: boolean }) {
  return (
    <div className="card-luxury rounded-2xl bg-[#121214] p-4">
      <p className="text-[11px] font-medium uppercase tracking-wide text-[#A1A1AA]">{label}</p>
      <p className={`mt-1 text-lg font-bold ${gold ? 'text-[#E5B842]' : 'text-[#F4F4F5]'}`}>{value}</p>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <p className="text-[#71717A]">{label}</p>
      <p className="text-[#F4F4F5]">{value || '-'}</p>
    </div>
  );
}

function EditAssetModal({
  asset,
  categories,
  suppliers,
  onClose,
  onDone,
}: {
  asset: AssetRow;
  categories: AssetCategory[];
  suppliers: AssetSupplierOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const moneyText = (n: number) => {
    const c = Math.round(n * 100);
    return `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`;
  };
  // Cost, residual value, life and start month are locked once depreciation is posted.
  const locked = asset.months_posted > 0 || asset.status !== 'active';
  const [name, setName] = useState(asset.name);
  const [categoryId, setCategoryId] = useState(asset.category_id);
  const [description, setDescription] = useState(asset.description ?? '');
  const [supplierId, setSupplierId] = useState(asset.supplier_id ?? '');
  const [invoice, setInvoice] = useState(asset.invoice_grn_no ?? '');
  const [serial, setSerial] = useState(asset.serial_no ?? '');
  const [location, setLocation] = useState(asset.location ?? '');
  const [cost, setCost] = useState(moneyText(asset.cost));
  const [residual, setResidual] = useState(moneyText(asset.residual_value));
  const [life, setLife] = useState(String(asset.useful_life_months));
  const [startMonth, setStartMonth] = useState(asset.depreciation_start.slice(0, 7));
  const [error, setError] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const credit = asset.payment_source === 'payable';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Enter the asset name.');
    if (credit && !supplierId) return setError('This asset was bought on credit, so a supplier is required.');
    const costC = toCents(cost);
    const resC = toCents(residual || '0');
    const lifeN = Number(life);
    if (costC === null || costC <= 0) return setError('Enter the cost as an amount greater than zero (up to 2 decimals).');
    if (resC === null || resC >= costC) return setError('Residual value must be zero or more, and less than the cost.');
    if (!Number.isInteger(lifeN) || lifeN <= 0) return setError('Enter the useful life as a whole number of months.');
    if (!/^\d{4}-\d{2}$/.test(startMonth)) return setError('Choose the depreciation start month.');
    startSave(async () => {
      const res = await updateAsset({
        asset_id: asset.id,
        name,
        category_id: categoryId,
        description,
        supplier_id: supplierId || null,
        invoice_grn_no: invoice,
        serial_no: serial,
        location,
        cost: costC / 100,
        residual_value: resC / 100,
        useful_life_months: lifeN,
        depreciation_start: `${startMonth}-01`,
      });
      if (res.error !== undefined) setError(res.error);
      else onDone();
    });
  }

  return (
    <Modal title={`Edit ${asset.asset_code}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">{error}</div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className={labelCls}>Name *</label>
            <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Category *</label>
            <select className={inputCls} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {categories
                .filter((c) => c.is_active || c.id === asset.category_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>Supplier{credit ? ' *' : ''}</label>
            <select className={inputCls} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {!credit && <option value="">None</option>}
              {credit && !supplierId && <option value="">Choose a supplier</option>}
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
            <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Notes</label>
            <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </div>

        <div className="rounded-xl border border-[#27272A] bg-[#18181B] p-3">
          <p className="mb-3 text-xs font-medium text-[#F4F4F5]">Cost and depreciation</p>
          {locked && (
            <p className="mb-3 flex items-start gap-2 text-[11px] text-[#F59E0B]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {asset.status !== 'active'
                ? 'This asset has been disposed, so these figures can no longer be changed.'
                : 'Depreciation has already been posted for this asset, so these figures can no longer be changed.'}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className={labelCls}>Total cost (LKR)</label>
              <input className={inputCls} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} disabled={locked} />
              {!locked && (
                <p className={hintCls}>
                  Changing the cost reverses and reposts the purchase entry{credit ? ' and updates the supplier bill' : ''}.
                </p>
              )}
            </div>
            <div>
              <label className={labelCls}>Residual value (LKR)</label>
              <input className={inputCls} inputMode="decimal" value={residual} onChange={(e) => setResidual(e.target.value)} disabled={locked} />
            </div>
            <div>
              <label className={labelCls}>Useful life (months)</label>
              <input className={inputCls} inputMode="numeric" value={life} onChange={(e) => setLife(e.target.value)} disabled={locked} />
            </div>
            <div>
              <label className={labelCls}>Depreciation starts</label>
              <input type="month" className={inputCls} value={startMonth} min={asset.purchase_date.slice(0, 7)} onChange={(e) => setStartMonth(e.target.value)} disabled={locked} />
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={primaryBtn} disabled={saving}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DisposeModal({ asset, onClose, onDone }: { asset: AssetRow; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(todayColombo());
  const [proceeds, setProceeds] = useState('0');
  const [method, setMethod] = useState<AssetDisposalMethod>('cash');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();

  const proceedsC = toCents(proceeds || '0');
  // Rough outcome for guidance only; the database works out the exact figure.
  const bookC = Math.round(asset.net_book_value * 100);
  const diff = proceedsC === null ? null : proceedsC - bookC;

  function review(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!date) return setError('Enter the disposal date.');
    if (proceedsC === null) return setError('Proceeds must be an amount with up to 2 decimals.');
    if (!reason.trim()) return setError('Enter a reason.');
    setConfirming(true);
  }

  function confirm() {
    start(async () => {
      const res = await disposeAsset({
        asset_id: asset.id,
        disposed_on: date,
        proceeds: (proceedsC ?? 0) / 100,
        method: (proceedsC ?? 0) > 0 ? method : null,
        reason,
      });
      if (res.error !== undefined) {
        setConfirming(false);
        setError(res.error);
      } else onDone();
    });
  }

  return (
    <Modal title={confirming ? 'Confirm disposal' : `Dispose ${asset.asset_code}`} onClose={onClose}>
      {confirming ? (
        <div className="space-y-4 text-xs text-[#D4D4D8]">
          <p>
            Dispose of <span className="font-semibold text-[#F4F4F5]">{asset.name}</span> on {formatDate(date)}
            {proceedsC ? ` for ${fmtCents(proceedsC)}` : ' with no proceeds'}? Depreciation up to the previous month is
            posted first. This writes entries to the accounting ledger and cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className={ghostBtn} onClick={() => setConfirming(false)} disabled={saving}>Back</button>
            <button
              type="button"
              onClick={confirm}
              disabled={saving}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#EF4444] px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Dispose asset
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={review} className="space-y-4">
          {error && (
            <div role="alert" className="rounded-xl border border-[#EF4444]/30 bg-[#EF4444]/10 p-3 text-xs text-[#EF4444]">{error}</div>
          )}
          <div>
            <label className={labelCls}>Disposal date</label>
            <input type="date" className={inputCls} value={date} min={asset.purchase_date} max={todayColombo()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Sale proceeds (LKR)</label>
            <input className={inputCls} inputMode="decimal" value={proceeds} onChange={(e) => setProceeds(e.target.value)} />
            <p className={hintCls}>Enter 0 if it was scrapped or given away.</p>
          </div>
          {proceedsC !== null && proceedsC > 0 && (
            <div>
              <label className={labelCls}>Received as</label>
              <select className={inputCls} value={method} onChange={(e) => setMethod(e.target.value as AssetDisposalMethod)}>
                <option value="cash">Cash in hand</option>
                <option value="bank">Bank account</option>
                <option value="other">Other funds</option>
              </select>
            </div>
          )}
          <div>
            <label className={labelCls}>Reason</label>
            <input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Sold, broken beyond repair" />
          </div>
          {diff !== null && (
            <p className="text-[11px] text-[#A1A1AA]">
              Current book value {formatLKR(asset.net_book_value)}. Estimated {diff >= 0 ? 'gain' : 'loss'} on disposal:{' '}
              {fmtCents(Math.abs(diff))} (final figure is set after the latest depreciation is posted).
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
            <button type="submit" className={ghostBtn}>Review</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
