-- ANBUI: allow admins to review all customer records in the admin dashboard.
-- Run this migration in Supabase SQL Editor.

create or replace function public.is_anbui_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_anbui_admin() from public, anon;
grant execute on function public.is_anbui_admin() to authenticated;

drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles"
on public.profiles
for select
to authenticated
using (public.is_anbui_admin());

drop policy if exists "Admins can view all orders" on public.orders;
create policy "Admins can view all orders"
on public.orders
for select
to authenticated
using (public.is_anbui_admin());

drop policy if exists "Admins can view all deposit requests" on public.deposit_requests;
create policy "Admins can view all deposit requests"
on public.deposit_requests
for select
to authenticated
using (public.is_anbui_admin());

drop policy if exists "Admins can view all products" on public.products;
create policy "Admins can view all products"
on public.products
for select
to authenticated
using (public.is_anbui_admin());
