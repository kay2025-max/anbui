-- ANBUI coupon management and secure checkout discounts
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value bigint not null check (discount_value > 0),
  min_order bigint not null default 0 check (min_order >= 0),
  max_discount bigint,
  usage_limit integer,
  used_count integer not null default 0 check (used_count >= 0),
  starts_at timestamptz,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (usage_limit is null or usage_limit > 0),
  check (max_discount is null or max_discount > 0),
  check (discount_type <> 'percent' or discount_value <= 100)
);
create index if not exists coupons_active_code_idx on public.coupons(code) where active = true;
alter table public.coupons enable row level security;
drop policy if exists "Admins manage coupons" on public.coupons;
create policy "Admins manage coupons" on public.coupons for all to authenticated
using (public.is_anbui_admin()) with check (public.is_anbui_admin());

alter table public.orders add column if not exists coupon_code text;
alter table public.orders add column if not exists discount_amount bigint not null default 0 check (discount_amount >= 0);

create or replace function public.preview_coupon(p_code text, p_product_price bigint)
returns table(discount_amount bigint, final_amount bigint)
language plpgsql security definer set search_path=public
as $$
declare v_coupon public.coupons%rowtype; v_discount bigint;
begin
 if auth.uid() is null then raise exception 'Bạn cần đăng nhập để dùng mã giảm giá.'; end if;
 if p_product_price is null or p_product_price < 1 then raise exception 'Giá sản phẩm không hợp lệ.'; end if;
 select * into v_coupon from public.coupons where code=upper(trim(coalesce(p_code,''))) and active=true;
 if not found then raise exception 'Mã giảm giá không tồn tại hoặc đã bị tắt.'; end if;
 if v_coupon.starts_at is not null and now()<v_coupon.starts_at then raise exception 'Mã giảm giá chưa đến thời gian sử dụng.'; end if;
 if v_coupon.expires_at is not null and now()>v_coupon.expires_at then raise exception 'Mã giảm giá đã hết hạn.'; end if;
 if v_coupon.usage_limit is not null and v_coupon.used_count>=v_coupon.usage_limit then raise exception 'Mã giảm giá đã hết lượt sử dụng.'; end if;
 if p_product_price<v_coupon.min_order then raise exception 'Đơn hàng chưa đạt giá trị tối thiểu của mã.'; end if;
 v_discount:=case when v_coupon.discount_type='percent' then floor(p_product_price*v_coupon.discount_value/100.0)::bigint else v_coupon.discount_value end;
 if v_coupon.max_discount is not null then v_discount:=least(v_discount,v_coupon.max_discount); end if;
 v_discount:=least(v_discount,p_product_price-1);
 return query select v_discount,p_product_price-v_discount;
end;
$$;
revoke all on function public.preview_coupon(text,bigint) from public,anon;
grant execute on function public.preview_coupon(text,bigint) to authenticated;

create or replace function public.place_order(
 p_product_id uuid,p_roblox_username text,p_note text default '',p_coupon_code text default null
) returns uuid language plpgsql security definer set search_path=public
as $$
declare v_product public.products%rowtype; v_order_id uuid; v_last_order timestamptz;
 v_coupon public.coupons%rowtype; v_discount bigint:=0; v_final bigint; v_code text:=nullif(upper(trim(coalesce(p_coupon_code,''))),'');
begin
 if auth.uid() is null then raise exception 'Bạn cần đăng nhập.'; end if;
 perform 1 from public.profiles where id=auth.uid() for update;
 if not found then raise exception 'Không tìm thấy hồ sơ tài khoản.'; end if;
 select created_at into v_last_order from public.orders where user_id=auth.uid() order by created_at desc limit 1;
 if v_last_order is not null and v_last_order>now()-interval '60 seconds' then
  raise exception 'Bạn chỉ được tạo 1 đơn trong mỗi phút. Vui lòng thử lại sau % giây.',greatest(1,ceil(extract(epoch from(v_last_order+interval '60 seconds'-now())))::integer);
 end if;
 if length(trim(coalesce(p_roblox_username,'')))<3 or length(p_roblox_username)>32 then raise exception 'Username Roblox không hợp lệ.'; end if;
 if length(coalesce(p_note,''))>500 then raise exception 'Ghi chú quá dài.'; end if;
 select * into v_product from public.products where id=p_product_id and active=true;
 if not found then raise exception 'Sản phẩm không còn khả dụng.'; end if;
 v_final:=v_product.price;
 if v_code is not null then
  select * into v_coupon from public.coupons where code=v_code and active=true for update;
  if not found then raise exception 'Mã giảm giá không tồn tại hoặc đã bị tắt.'; end if;
  if v_coupon.starts_at is not null and now()<v_coupon.starts_at then raise exception 'Mã giảm giá chưa đến thời gian sử dụng.'; end if;
  if v_coupon.expires_at is not null and now()>v_coupon.expires_at then raise exception 'Mã giảm giá đã hết hạn.'; end if;
  if v_coupon.usage_limit is not null and v_coupon.used_count>=v_coupon.usage_limit then raise exception 'Mã giảm giá đã hết lượt sử dụng.'; end if;
  if v_product.price<v_coupon.min_order then raise exception 'Đơn hàng chưa đạt giá trị tối thiểu của mã.'; end if;
  v_discount:=case when v_coupon.discount_type='percent' then floor(v_product.price*v_coupon.discount_value/100.0)::bigint else v_coupon.discount_value end;
  if v_coupon.max_discount is not null then v_discount:=least(v_discount,v_coupon.max_discount); end if;
  v_discount:=least(v_discount,v_product.price-1);
  v_final:=v_product.price-v_discount;
 end if;
 update public.profiles set wallet_balance=wallet_balance-v_final where id=auth.uid() and wallet_balance>=v_final;
 if not found then raise exception 'Số dư không đủ. Vui lòng nạp thêm tiền.'; end if;
 insert into public.orders(user_id,product_id,product_name,amount,roblox_username,customer_note,coupon_code,discount_amount)
 values(auth.uid(),v_product.id,v_product.name,v_final,trim(p_roblox_username),coalesce(p_note,''),v_code,v_discount) returning id into v_order_id;
 insert into public.wallet_transactions(user_id,amount,type,reference_id,description)
 values(auth.uid(),-v_final,'purchase',v_order_id,'Thanh toán: '||v_product.name||case when v_code is not null then ' · Mã '||v_code else '' end);
 if v_code is not null then update public.coupons set used_count=used_count+1 where id=v_coupon.id; end if;
 return v_order_id;
end;
$$;
revoke all on function public.place_order(uuid,text,text) from public;
revoke all on function public.place_order(uuid,text,text,text) from public;
grant execute on function public.place_order(uuid,text,text,text) to authenticated;
