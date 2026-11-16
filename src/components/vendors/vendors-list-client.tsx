'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, Plus, Search, Store, X } from 'lucide-react';
import { saveVendor } from '@/app/actions/vendors';
import { formatLKR } from '@/lib/utils';
import type { Vendor, VendorBalance } from '@/types/vendors';

interface Props {
  balances: VendorBalance[];
  vendors: Vendor[];
  loadError: string | null;
}

const input =
  'w-full h-11 px-3 bg-[#18181B] border border-[#27272A] rounded-xl text-sm text-[#F4F4F5] focus:outline-none focus:border-[#E5B842]';

export function VendorsListClient({ balances, vendors, loadError }: Props) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null);

  const vendorById = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const rows = balances.filter(
    (b) =>
      (showArchived || b.is_active) && b.vendor_name.toLowerCase().includes(search.trim().toLowerCase())
  );
  const totalOutstanding = balances.reduce((s, b) => s + b.outstanding, 0);

  return (
    <div className="space-y-5">
      {loadError && (
        <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#EF4444] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>Could not load vendors: {loadError}</span>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#71717A]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search vendors"
            className={`${input} pl-9`}
          />
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#A1A1AA] min-h-11">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show archived
          </label>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="inline-flex min-h-11 items-center gap-2 px-4 rounded-xl bg-gold-gradient text-[#09090B] font-bold text-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add vendor
          </button>
        </div>
      </div>

      <div className="card-luxury rounded-2xl p-4 bg-[#121214] flex justify-between items-baseline">
        <span className="text-xs text-[#A1A1AA]">Total owed by vendors</span>
        <span className="text-lg font-black text-[#E5B842]">{formatLKR(totalOutstanding)}</span>
      </div>

      {vendors.length === 0 ? (
        <div className="card-luxury rounded-2xl p-12 text-center bg-[#121214]">
          <Store className="w-8 h-8 mx-auto text-[#71717A]" />
          <p className="text-sm font-semibold text-[#F4F4F5] mt-3">No vendor apps yet</p>
          <p className="text-xs text-[#A1A1AA] mt-1">Add a vendor to start tagging orders sold through their app.</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="card-luxury rounded-2xl p-10 text-center bg-[#121214] text-xs text-[#A1A1AA]">
          No vendors match your search.
        </div>
      ) : (
        <div className="card-luxury rounded-2xl bg-[#121214] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#27272A] text-[11px] uppercase tracking-wider text-[#A1A1AA] bg-[#18181B]/70">
                <th className="py-3 px-4">Vendor</th>
                <th className="py-3 px-4 text-right">Commission</th>
                <th className="py-3 px-4 text-right">Orders</th>
                <th className="py-3 px-4 text-right">Sold</th>
                <th className="py-3 px-4 text-right">Paid out</th>
                <th className="py-3 px-4 text-right">Outstanding</th>
                <th className="py-3 px-4" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272A]/50">
              {rows.map((b) => (
                <tr key={b.vendor_id} className="hover:bg-[#18181B]/40">
                  <td className="py-3 px-4">
                    <Link href={`/vendors/${b.vendor_id}`} className="font-semibold text-[#F4F4F5] hover:text-[#E5B842]">
                      {b.vendor_name}
                    </Link>
                    {!b.is_active && (
                      <span className="ml-2 px-2 py-0.5 rounded-md bg-[#71717A]/10 text-[#A1A1AA] border border-[#71717A]/30 text-[10px] uppercase font-bold">
                        Archived
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right text-[#D4D4D8]">{b.commission_rate}%</td>
                  <td className="py-3 px-4 text-right text-[#D4D4D8]">{b.orders}</td>
                  <td className="py-3 px-4 text-right text-[#D4D4D8]">{formatLKR(b.sold)}</td>
                  <td className="py-3 px-4 text-right text-[#10B981]">{formatLKR(b.paid_out)}</td>
                  <td className="py-3 px-4 text-right font-bold text-[#E5B842]">{formatLKR(b.outstanding)}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setEditing(vendorById.get(b.vendor_id) ?? null)}
                      className="min-h-11 px-3 text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <VendorFormModal
          key={editing === 'new' ? 'new' : editing.id}
          vendor={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

export function VendorFormModal({
  vendor,
  onClose,
  onSaved,
}: {
  vendor: Vendor | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(vendor?.name ?? '');
  const [contactName, setContactName] = useState(vendor?.contact_name ?? '');
  const [phone, setPhone] = useState(vendor?.phone ?? '');
  const [email, setEmail] = useState(vendor?.email ?? '');
  const [rate, setRate] = useState(String(vendor?.commission_rate ?? 15));
  const [notes, setNotes] = useState(vendor?.notes ?? '');
  const [isActive, setIsActive] = useState(vendor?.is_active ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setError(null);
    const rateNum = Number(rate);
    if (!name.trim()) return setError('Vendor name is required.');
    if (rate.trim() === '' || !Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
      return setError('Commission rate must be between 0 and 100.');
    }
    setSaving(true);
    const res = await saveVendor({
      id: vendor?.id,
      name,
      contact_name: contactName,
      phone,
      email,
      commission_rate: rateNum,
      notes,
      is_active: isActive,
    });
    if (res.error) {
      setError(res.error);
      setSaving(false);
      return;
    }
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <form onSubmit={submit} className="w-full max-w-md bg-[#121214] border border-[#27272A] rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#F4F4F5]">{vendor ? 'Edit vendor' : 'Add vendor'}</h2>
          <button type="button" onClick={onClose} className="p-2 text-[#A1A1AA] hover:text-[#F4F4F5]" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>
        {error && (
          <div className="p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 text-xs text-[#EF4444]">{error}</div>
        )}
        <label className="block text-xs text-[#D4D4D8] space-y-1">
          <span>Name *</span>
          <input className={input} value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="block text-xs text-[#D4D4D8] space-y-1">
          <span>Commission rate (%) *</span>
          <input className={input} type="number" min="0" max="100" step="0.01" value={rate} onChange={(e) => setRate(e.target.value)} required />
          <span className="block text-[10px] text-[#71717A]">
            Applies to new orders only. Existing orders keep the rate they were sold at.
          </span>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-xs text-[#D4D4D8] space-y-1">
            <span>Contact person</span>
            <input className={input} value={contactName} onChange={(e) => setContactName(e.target.value)} />
          </label>
          <label className="block text-xs text-[#D4D4D8] space-y-1">
            <span>Phone</span>
            <input className={input} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
        <label className="block text-xs text-[#D4D4D8] space-y-1">
          <span>Email</span>
          <input className={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-xs text-[#D4D4D8] space-y-1">
          <span>Notes</span>
          <textarea className={`${input} h-20 py-2`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {vendor && (
          <label className="flex items-center gap-2 text-xs text-[#D4D4D8] min-h-11">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            Active (archived vendors cannot be used for new orders)
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-[#27272A]">
          <button type="button" onClick={onClose} className="px-4 min-h-11 text-xs text-[#A1A1AA] hover:text-[#F4F4F5]">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-5 min-h-11 rounded-xl bg-gold-gradient text-[#09090B] font-bold text-xs disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save vendor'}
          </button>
        </div>
      </form>
    </div>
  );
}
