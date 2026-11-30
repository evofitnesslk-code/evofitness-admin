-- Security and performance hardening.
--
-- "authenticated" only means "holds a Supabase Auth session". It does not mean
-- "is gym staff". Staff are the users that have a row in public.profiles, which
-- only an administrator can create. Policies must test for that.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- Kept outside the exposed API schema so it cannot be called over REST.
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()));
$$;

revoke all on function private.is_staff() from public;
grant execute on function private.is_staff() to authenticated, service_role;

-- 1. Replace every "always true" policy with a staff check.
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public' and (qual = 'true' or with_check = 'true')
  loop
    execute format(
      'alter policy %I on public.%I%s%s',
      p.policyname,
      p.tablename,
      case when p.qual = 'true' then
        case when p.tablename = 'profiles'
          -- A user may always read their own row.
          then ' using (id = (select auth.uid()) or (select private.is_staff()))'
          else ' using ((select private.is_staff()))'
        end
      else '' end,
      case when p.with_check = 'true' then ' with check ((select private.is_staff()))' else '' end
    );
  end loop;
end $$;

-- 2. Users may edit their own profile, so stop them promoting themselves.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') in ('anon', 'authenticated')
     and not public.is_admin()
     and (new.id is distinct from old.id
          or new.role is distinct from old.role
          or new.email is distinct from old.email)
  then
    raise exception 'Only an administrator can change a profile role or email.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_profile_update() from public;

drop trigger if exists profiles_guard_update on public.profiles;
create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

-- 3. create_product_sale only required a session; require a staff profile.
do $$
declare
  fn regprocedure := 'public.create_product_sale(uuid,text,text,text,text,jsonb)'::regprocedure;
  def text := pg_get_functiondef(fn);
  patched text;
begin
  patched := replace(def, 'if auth.uid() is null then',
                          'if auth.uid() is null or not private.is_staff() then');
  if patched = def then
    raise exception 'create_product_sale guard not found; not patched';
  end if;
  execute patched;
end $$;

-- 4. Internal ledger lookups. Only SECURITY DEFINER functions call them.
revoke execute on function public.account_id(text) from public, anon, authenticated;
revoke execute on function public.payment_account(text) from public, anon, authenticated;

-- 5. Compatibility overloads only forward to a function that does its own
--    permission check, so they do not need elevated rights.
alter function public.record_expense(date, uuid, text, text, uuid, numeric, numeric, numeric, text, text)
  security invoker;
alter function public.register_asset(text, uuid, numeric, date, text, integer, numeric, integer, text, uuid, text, text, text, date, text)
  security invoker;
alter function public.create_stock_purchase(uuid, text, date, text, jsonb)
  security invoker;

-- 6. Performance: cover the one foreign key without an index.
create index if not exists assets_created_by_idx on public.assets (created_by);
