-- ANBUI: secure account inventory with automatic one-account-per-order delivery.
create table if not exists public.account_inventory (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.products(id) on delete restrict,
 username text not null,password text not null,
 status text not null default 'available' check(status in ('available','sold')),
 sold_order_id uuid references public.orders(id) on delete set null,
 created_at timestamptz not null default now(),sold_at timestamptz,
 unique(product_id,username)
);
create index if not exists account_inventory_available_idx on public.account_inventory(product_id,created_at) where status='available';
alter table public.account_inventory enable row level security;
drop policy if exists "Admins manage account inventory" on public.account_inventory;
create policy "Admins manage account inventory" on public.account_inventory for all to authenticated
 using (public.is_anbui_admin()) with check (public.is_anbui_admin());

alter table public.orders add column if not exists category text not null default 'item';
alter table public.orders add column if not exists delivered_username text;
alter table public.orders add column if not exists delivered_password text;

create or replace function public.place_order(p_product_id uuid,p_roblox_username text,p_note text default '',p_coupon_code text default null)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_product public.products%rowtype;v_order_id uuid;v_last_order timestamptz;v_coupon public.coupons%rowtype;
 v_discount bigint:=0;v_final bigint;v_code text:=nullif(upper(trim(coalesce(p_coupon_code,''))),'');v_stock public.account_inventory%rowtype;
begin
 if auth.uid() is null then raise exception 'Bạn cần đăng nhập.';end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 if not found then raise exception 'Không tìm thấy hồ sơ tài khoản.';end if;
 select created_at into v_last_order from public.orders where user_id=auth.uid() order by created_at desc limit 1;
 if v_last_order is not null and v_last_order>now()-interval '60 seconds' then
  raise exception 'Bạn chỉ được tạo 1 đơn trong mỗi phút. Vui lòng thử lại sau % giây.',greatest(1,ceil(extract(epoch from(v_last_order+interval '60 seconds'-now())))::integer);
 end if;
 if length(trim(coalesce(p_roblox_username,'')))<3 or length(p_roblox_username)>32 then raise exception 'Username Roblox không hợp lệ.';end if;
 if length(coalesce(p_note,''))>500 then raise exception 'Ghi chú quá dài.';end if;
 select * into v_product from public.products where id=p_product_id and active=true;
 if not found then raise exception 'Sản phẩm không còn khả dụng.';end if;
 if v_product.category='account' then
  select * into v_stock from public.account_inventory where product_id=v_product.id and status='available'
  order by created_at,id for update skip locked limit 1;
  if not found then raise exception 'Sản phẩm hiện đã hết hàng. Vui lòng quay lại sau.';end if;
 end if;
 v_final:=v_product.price;
 if v_code is not null then
  select * into v_coupon from public.coupons where code=v_code and active=true for update;
  if not found then raise exception 'Mã giảm giá không tồn tại hoặc đã bị tắt.';end if;
  if v_coupon.starts_at is not null and now()<v_coupon.starts_at then raise exception 'Mã giảm giá chưa đến thời gian sử dụng.';end if;
  if v_coupon.expires_at is not null and now()>v_coupon.expires_at then raise exception 'Mã giảm giá đã hết hạn.';end if;
  if v_coupon.usage_limit is not null and v_coupon.used_count>=v_coupon.usage_limit then raise exception 'Mã giảm giá đã hết lượt sử dụng.';end if;
  if v_product.price<v_coupon.min_order then raise exception 'Đơn hàng chưa đạt giá trị tối thiểu của mã.';end if;
  v_discount:=case when v_coupon.discount_type='percent' then floor(v_product.price*v_coupon.discount_value/100.0)::bigint else v_coupon.discount_value end;
  if v_coupon.max_discount is not null then v_discount:=least(v_discount,v_coupon.max_discount);end if;
  v_discount:=least(v_discount,v_product.price-1);v_final:=v_product.price-v_discount;
 end if;
 update public.profiles set wallet_balance=wallet_balance-v_final where id=auth.uid() and wallet_balance>=v_final;
 if not found then raise exception 'Số dư không đủ. Vui lòng nạp thêm tiền.';end if;
 insert into public.orders(user_id,product_id,product_name,amount,roblox_username,customer_note,coupon_code,discount_amount,category,delivered_username,delivered_password,status)
 values(auth.uid(),v_product.id,v_product.name,v_final,trim(p_roblox_username),coalesce(p_note,''),v_code,v_discount,v_product.category,
 case when v_product.category='account' then v_stock.username else null end,
 case when v_product.category='account' then v_stock.password else null end,
 case when v_product.category='account' then 'completed' else 'pending' end)
 returning id into v_order_id;
 if v_product.category='account' then update public.account_inventory set status='sold',sold_order_id=v_order_id,sold_at=now() where id=v_stock.id;end if;
 insert into public.wallet_transactions(user_id,amount,type,reference_id,description)
 values(auth.uid(),-v_final,'purchase',v_order_id,'Thanh toán: '||v_product.name||case when v_code is not null then ' · Mã '||v_code else '' end);
 if v_code is not null then update public.coupons set used_count=used_count+1 where id=v_coupon.id;end if;
 return v_order_id;
end;
$$;
revoke all on function public.place_order(uuid,text,text,text) from public,anon;
grant execute on function public.place_order(uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
