-- ANBUI admin control center: run once in Supabase SQL Editor.
-- Adds order category, admin-only read access, manual order creation and status management.

alter table public.orders add column if not exists category text not null default 'item';
update public.orders o set category=coalesce(p.category,'item')
from public.products p where o.product_id=p.id and (o.category is null or o.category='item');

create or replace function public.is_anbui_admin()
returns boolean
language sql
stable
security definer
set search_path=public
as $
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin');
$;
revoke all on function public.is_anbui_admin() from public, anon;
grant execute on function public.is_anbui_admin() to authenticated;

drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles" on public.profiles
for select to authenticated using (public.is_anbui_admin());

drop policy if exists "Admins can view all orders" on public.orders;
create policy "Admins can view all orders" on public.orders
for select to authenticated using (public.is_anbui_admin());

create or replace function public.admin_create_order(
  p_email text,
  p_product_name text,
  p_category text,
  p_amount bigint,
  p_roblox_username text default 'Chưa cung cấp',
  p_note text default ''
)
returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_user_id uuid; v_order_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Bạn không có quyền quản trị.';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 50000000 then raise exception 'Giá trị đơn không hợp lệ.'; end if;
  if length(trim(coalesce(p_product_name,'')))<2 or length(p_product_name)>120 then raise exception 'Tên sản phẩm không hợp lệ.'; end if;
  if p_category not in ('robux','item','service') then raise exception 'Loại đơn không hợp lệ.'; end if;
  select id into v_user_id from public.profiles where lower(email)=lower(trim(p_email));
  if v_user_id is null then raise exception 'Không tìm thấy tài khoản. Khách hàng cần đăng ký trước.'; end if;
  insert into public.orders(user_id,product_name,amount,roblox_username,customer_note,status,category)
  values(v_user_id,trim(p_product_name),p_amount,coalesce(nullif(trim(p_roblox_username),''),'Chưa cung cấp'),left(coalesce(p_note,''),500),'pending',p_category)
  returning id into v_order_id;
  return v_order_id;
end;
$$;
revoke all on function public.admin_create_order(text,text,text,bigint,text,text) from public,anon;
grant execute on function public.admin_create_order(text,text,text,bigint,text,text) to authenticated;

create or replace function public.admin_update_order_status(p_order_id uuid,p_status text)
returns text
language plpgsql security definer set search_path=public
as $$
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Bạn không có quyền quản trị.';
  end if;
  if p_status not in ('pending','processing','completed','cancelled','refunded') then
    raise exception 'Trạng thái đơn không hợp lệ.';
  end if;
  update public.orders set status=p_status where id=p_order_id;
  if not found then raise exception 'Không tìm thấy đơn hàng.'; end if;
  return 'Đã cập nhật trạng thái đơn hàng.';
end;
$$;
revoke all on function public.admin_update_order_status(uuid,text) from public,anon;
grant execute on function public.admin_update_order_status(uuid,text) to authenticated;

notify pgrst, 'reload schema';
