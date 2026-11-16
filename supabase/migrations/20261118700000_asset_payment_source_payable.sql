-- Allow assets to be bought on supplier credit (payment_source = 'payable').
alter table public.assets drop constraint assets_source_check;
alter table public.assets add constraint assets_source_check
  check (payment_source in ('cash', 'bank', 'other', 'opening', 'payable'));
