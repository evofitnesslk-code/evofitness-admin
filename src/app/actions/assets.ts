'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/app/actions/auth';
import { isAdminRole } from '@/lib/roles';
import type {
  ActionResult,
  AssetCategory,
  AssetRow,
  AssetScheduleRow,
  AssetSupplierOption,
  DisposeAssetInput,
  RegisterAssetInput,
  UpdateAssetInput,
} from '@/types/assets';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function num<T extends object>(row: T, keys: string[]): T {
  const out = { ...row } as Record<string, unknown>;
  for (const k of keys) if (out[k] !== null && out[k] !== undefined) out[k] = Number(out[k]);
  return out as T;
}

const REGISTER_NUMS = [
  'cost', 'residual_value', 'disposal_proceeds', 'accumulated_depreciation',
  'net_book_value', 'monthly_charge',
];

function friendly(message: string): string {
  if (/not authorized/i.test(message)) return 'Only administrators can manage assets.';
  return message;
}

async function requireAdmin() {
  const { profile } = await getCurrentUserProfile();
  return isAdminRole(profile?.role);
}

export async function getAssetRegister(): Promise<ActionResult<AssetRow[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('asset_register');
  if (error) return { error: friendly(error.message) };
  return { data: ((data ?? []) as AssetRow[]).map((r) => num(r, REGISTER_NUMS)) };
}

export async function getAssetSchedule(assetId: string): Promise<ActionResult<AssetScheduleRow[]>> {
  if (!UUID.test(assetId)) return { error: 'Invalid asset.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('asset_schedule', { p_asset_id: assetId });
  if (error) return { error: friendly(error.message) };
  return {
    data: ((data ?? []) as AssetScheduleRow[]).map((r) => num(r, ['amount', 'accumulated', 'book_value'])),
  };
}

export async function getAssetCategories(): Promise<ActionResult<AssetCategory[]>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('asset_categories')
    .select('*')
    .order('name', { ascending: true });
  if (error) return { error: friendly(error.message) };
  return { data: (data ?? []) as AssetCategory[] };
}

export async function getAssetSuppliers(): Promise<AssetSupplierOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('suppliers')
    .select('id, name')
    .eq('is_active', true)
    .order('name', { ascending: true });
  return (data ?? []) as AssetSupplierOption[];
}

/** Latest time a depreciation entry was posted, or null if none yet. */
export async function getLastDepreciationRun(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('asset_depreciation')
    .select('created_at')
    .order('created_at', { ascending: false })
    .limit(1);
  return data?.[0]?.created_at ?? null;
}

export async function registerAsset(input: RegisterAssetInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!input.name?.trim()) return { error: 'Enter the asset name.' };
  if (!UUID.test(input.category_id)) return { error: 'Choose a category.' };
  if (!Number.isFinite(input.cost) || input.cost <= 0) return { error: 'Cost must be greater than zero.' };
  if (!Number.isFinite(input.residual_value) || input.residual_value < 0 || input.residual_value >= input.cost) {
    return { error: 'Residual value must be zero or more, and less than the cost.' };
  }
  if (!Number.isInteger(input.useful_life_months) || input.useful_life_months <= 0) {
    return { error: 'Useful life must be a whole number of months.' };
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1) return { error: 'Quantity must be at least 1.' };
  if (!DATE.test(input.purchase_date)) return { error: 'Enter the purchase date.' };
  if (input.supplier_id && !UUID.test(input.supplier_id)) return { error: 'Invalid supplier.' };
  if (input.payment_source === 'payable') {
    if (!input.supplier_id) return { error: 'Choose the supplier you owe for an asset bought on credit.' };
    if (input.due_date && !DATE.test(input.due_date)) return { error: 'Enter a valid due date.' };
    if (input.due_date && input.due_date < input.purchase_date) return { error: 'Due date cannot be before the purchase date.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('register_asset', {
    p_name: input.name,
    p_category_id: input.category_id,
    p_cost: input.cost,
    p_purchase_date: input.purchase_date,
    p_payment_source: input.payment_source,
    p_useful_life_months: input.useful_life_months,
    p_residual_value: input.residual_value,
    p_quantity: input.quantity,
    p_description: input.description || null,
    p_supplier_id: input.supplier_id || null,
    p_invoice_grn_no: input.invoice_grn_no || null,
    p_serial_no: input.serial_no || null,
    p_location: input.location || null,
    p_depreciation_start: null,
    p_due_date: input.payment_source === 'payable' ? input.due_date || null : null,
    p_request_key: input.request_key,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets');
  revalidatePath('/liabilities');
  return { data: data as string };
}

export async function updateAsset(input: UpdateAssetInput): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!UUID.test(input.asset_id)) return { error: 'Invalid asset.' };
  if (!input.name?.trim()) return { error: 'Enter the asset name.' };
  if (!UUID.test(input.category_id)) return { error: 'Choose a category.' };
  if (input.supplier_id && !UUID.test(input.supplier_id)) return { error: 'Invalid supplier.' };
  if (!Number.isFinite(input.cost) || input.cost <= 0) return { error: 'Cost must be greater than zero.' };
  if (!Number.isFinite(input.residual_value) || input.residual_value < 0 || input.residual_value >= input.cost) {
    return { error: 'Residual value must be zero or more, and less than the cost.' };
  }
  if (!Number.isInteger(input.useful_life_months) || input.useful_life_months <= 0) {
    return { error: 'Useful life must be a whole number of months.' };
  }
  if (!DATE.test(input.depreciation_start)) return { error: 'Enter the depreciation start month.' };

  const supabase = await createClient();
  const { error } = await supabase.rpc('update_asset', {
    p_asset_id: input.asset_id,
    p_name: input.name,
    p_category_id: input.category_id,
    p_description: input.description || null,
    p_supplier_id: input.supplier_id || null,
    p_invoice_grn_no: input.invoice_grn_no || null,
    p_serial_no: input.serial_no || null,
    p_location: input.location || null,
    p_cost: input.cost,
    p_residual_value: input.residual_value,
    p_useful_life_months: input.useful_life_months,
    p_depreciation_start: input.depreciation_start,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets');
  revalidatePath(`/assets/${input.asset_id}`);
  revalidatePath('/liabilities');
  return { data: null };
}

export async function runAssetDepreciation(): Promise<ActionResult<number>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('run_asset_depreciation');
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets');
  return { data: Number(data ?? 0) };
}

export async function disposeAsset(input: DisposeAssetInput): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!UUID.test(input.asset_id)) return { error: 'Invalid asset.' };
  if (!DATE.test(input.disposed_on)) return { error: 'Enter the disposal date.' };
  if (!input.reason?.trim()) return { error: 'Enter a reason.' };
  if (!Number.isFinite(input.proceeds) || input.proceeds < 0) return { error: 'Proceeds cannot be negative.' };
  if (input.proceeds > 0 && !input.method) return { error: 'Choose how the proceeds were received.' };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('dispose_asset', {
    p_asset_id: input.asset_id,
    p_disposed_on: input.disposed_on,
    p_proceeds: input.proceeds,
    p_method: input.proceeds > 0 ? input.method : null,
    p_reason: input.reason,
  });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets');
  revalidatePath(`/assets/${input.asset_id}`);
  return { data: (data as string) ?? '' };
}

export async function createAssetCategory(name: string, lifeMonths: number): Promise<ActionResult<string>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!name.trim()) return { error: 'Enter a category name.' };
  if (!Number.isInteger(lifeMonths) || lifeMonths <= 0) return { error: 'Useful life must be a whole number of months.' };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('create_asset_category', { p_name: name, p_life_months: lifeMonths });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets/categories');
  return { data: data as string };
}

export async function updateAssetCategory(id: string, name: string, lifeMonths: number): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!UUID.test(id)) return { error: 'Invalid category.' };
  if (!name.trim()) return { error: 'Enter a category name.' };
  if (!Number.isInteger(lifeMonths) || lifeMonths <= 0) return { error: 'Useful life must be a whole number of months.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('update_asset_category', { p_id: id, p_name: name, p_life_months: lifeMonths });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets/categories');
  return { data: null };
}

export async function setAssetCategoryActive(id: string, active: boolean): Promise<ActionResult<null>> {
  if (!(await requireAdmin())) return { error: 'Only administrators can manage assets.' };
  if (!UUID.test(id)) return { error: 'Invalid category.' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_asset_category_active', { p_id: id, p_active: active });
  if (error) return { error: friendly(error.message) };
  revalidatePath('/assets/categories');
  return { data: null };
}
