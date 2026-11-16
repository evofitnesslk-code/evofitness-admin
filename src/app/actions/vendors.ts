'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import type { Vendor, VendorBalance, VendorOrder, VendorPayout } from '@/types/vendors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Vendor apps for pickers. Readable by every signed-in user. */
export async function getVendors(activeOnly = false): Promise<Vendor[]> {
  const supabase = await createClient();
  let query = supabase.from('vendors').select('*').order('name');
  if (activeOnly) query = query.eq('is_active', true);
  const { data, error } = await query;
  if (error) {
    console.error('Error fetching vendors:', error);
    return [];
  }
  return (data ?? []) as Vendor[];
}

export async function getVendor(id: string): Promise<Vendor | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from('vendors').select('*').eq('id', id).maybeSingle();
  return (data as Vendor | null) ?? null;
}

export async function getVendorBalances(): Promise<{ rows: VendorBalance[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('vendor_balances');
  if (error) return { rows: [], error: error.message };
  const rows = ((data ?? []) as VendorBalance[]).map((r) => ({
    ...r,
    commission_rate: Number(r.commission_rate),
    sold: Number(r.sold),
    commission: Number(r.commission),
    net_owed: Number(r.net_owed),
    paid_out: Number(r.paid_out),
    outstanding: Number(r.outstanding),
  }));
  return { rows, error: null };
}

export async function getVendorOrders(vendorId: string): Promise<{ rows: VendorOrder[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('vendor_orders', { p_vendor_id: vendorId });
  if (error) return { rows: [], error: error.message };
  const rows = ((data ?? []) as VendorOrder[]).map((r) => ({
    ...r,
    total_due: Number(r.total_due),
    commission_rate: r.commission_rate == null ? null : Number(r.commission_rate),
    commission: r.commission == null ? null : Number(r.commission),
    net_amount: r.net_amount == null ? null : Number(r.net_amount),
  }));
  return { rows, error: null };
}

export async function getVendorPayouts(vendorId: string): Promise<{ rows: VendorPayout[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('vendor_payouts')
    .select('*, vendor_payout_items(count)')
    .eq('vendor_id', vendorId)
    .order('payout_date', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return { rows: [], error: error.message };
  type Row = VendorPayout & { vendor_payout_items?: Array<{ count: number }> };
  const rows = ((data ?? []) as Row[]).map((r) => ({
    ...r,
    amount_received: Number(r.amount_received),
    adjustment: Number(r.adjustment),
    orders: r.vendor_payout_items?.[0]?.count ?? 0,
  }));
  return { rows, error: null };
}

export interface SaveVendorInput {
  id?: string;
  name: string;
  contact_name?: string;
  phone?: string;
  email?: string;
  commission_rate: number;
  notes?: string;
  is_active?: boolean;
}

export async function saveVendor(input: SaveVendorInput): Promise<{ error?: string; vendor?: Vendor }> {
  const supabase = await createClient();
  const name = input.name?.trim();
  if (!name) return { error: 'Vendor name is required.' };
  const rate = Number(input.commission_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    return { error: 'Commission rate must be between 0 and 100.' };
  }
  if (Math.round(rate * 100) / 100 !== rate) {
    return { error: 'Commission rate can have at most 2 decimals.' };
  }
  const email = input.email?.trim() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Enter a valid email address.' };
  }

  const row = {
    name,
    contact_name: input.contact_name?.trim() || null,
    phone: input.phone?.trim() || null,
    email,
    commission_rate: rate,
    notes: input.notes?.trim() || null,
    ...(input.is_active === undefined ? {} : { is_active: input.is_active }),
  };

  const query = input.id
    ? supabase.from('vendors').update(row).eq('id', input.id)
    : supabase.from('vendors').insert([row]);
  const { data, error } = await query.select().single();
  if (error) {
    if (error.code === '23505') return { error: 'A vendor with this name already exists.' };
    if (error.code === '42501' || /row-level security/i.test(error.message)) {
      return { error: 'Only administrators can manage vendors.' };
    }
    return { error: error.message };
  }

  revalidatePath('/vendors');
  return { vendor: data as Vendor };
}

export interface RecordPayoutInput {
  vendor_id: string;
  payout_date: string;
  period_from: string | null;
  period_to: string | null;
  membership_ids: string[];
  amount_received: number;
  payment_method: 'cash' | 'bank';
  adjustment: number;
  notes?: string;
  request_key: string;
}

export async function recordVendorPayout(input: RecordPayoutInput): Promise<{ error?: string; payoutNo?: string }> {
  if (!UUID.test(input.vendor_id)) return { error: 'Invalid vendor.' };
  if (!DATE.test(input.payout_date)) return { error: 'Choose the payout date.' };
  if (input.membership_ids.length === 0) return { error: 'Select at least one order.' };
  if (!Number.isFinite(input.amount_received) || input.amount_received < 0) {
    return { error: 'Enter the amount received.' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('record_vendor_payout', {
    p_vendor_id: input.vendor_id,
    p_payout_date: input.payout_date,
    p_period_from: input.period_from && DATE.test(input.period_from) ? input.period_from : null,
    p_period_to: input.period_to && DATE.test(input.period_to) ? input.period_to : null,
    p_membership_ids: input.membership_ids,
    p_amount_received: input.amount_received,
    p_method: input.payment_method,
    p_adjustment: input.adjustment,
    p_notes: input.notes?.trim() || null,
    p_request_key: input.request_key,
  });
  if (error) return { error: error.message };
  revalidatePath('/vendors');
  revalidatePath(`/vendors/${input.vendor_id}`);
  revalidatePath('/memberships');
  return { payoutNo: (data as { payout_no?: string } | null)?.payout_no };
}

export async function voidVendorPayout(
  payoutId: string,
  vendorId: string,
  reason: string
): Promise<{ error?: string }> {
  if (!reason?.trim()) return { error: 'A reason is required to void a payout.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_vendor_payout', {
    p_payout_id: payoutId,
    p_reason: reason.trim(),
  });
  if (error) return { error: error.message };
  revalidatePath('/vendors');
  revalidatePath(`/vendors/${vendorId}`);
  revalidatePath('/memberships');
  return {};
}
