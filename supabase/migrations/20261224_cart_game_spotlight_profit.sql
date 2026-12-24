-- ANBUI STORE: game catalog, multi-item cart checkout, cost snapshots and safe public account-stock counts.
-- Run after the existing ANBUI migrations, especially account inventory + coupon migrations.

alter table public.products
  add column if not exists game text not null default 'Roblox',
  add column if not exists cost_price bigint,
  add column if not exists low_stock_threshold integer not null default 3,
  add column if not exists rarity text not null default 'common',
  add column if not exists item_type text not null default '';

alter table public.products drop constraint if exists products_game_check;
alter table public.products add constraint products_game_check
  check (game in ('Blox Fruits','Steal a Brainrot','Roblox','Grow a Garden'));
alter table public.products drop constraint if exists products_rarity_check;
alter table public.products add constraint products_rarity_check
  check (rarity in ('common','uncommon','rare','epic','legendary'));
alter table public.products drop constraint if exists products_item_type_length_check;
alter table public.products add constraint products_item_type_length_check
  check (length(item_type) <= 60);

alter table public.products drop constraint if exists products_cost_price_check;
alter table public.products add constraint products_cost_price_check
  check (cost_price is null or cost_price >= 0);
alter table public.products drop constraint if exists products_low_stock_threshold_check;
alter table public.products add constraint products_low_stock_threshold_check
  check (low_stock_threshold between 0 and 100);

-- Existing item/service listings in this shop are primarily Blox Fruits offerings.
update public.products
set game='Blox Fruits'
where category in ('item','service') and game='Roblox';

alter table public.orders
  add column if not exists quantity integer not null default 1,
  add column if not exists cost_amount bigint,
  add column if not exists checkout_group_id uuid;

alter table public.orders drop constraint if exists orders_quantity_check;
alter table public.orders add constraint orders_quantity_check
  check (quantity between 1 and 50);
create index if not exists orders_checkout_group_idx
  on public.orders(checkout_group_id) where checkout_group_id is not null;

-- Snapshot cost when an order is created. Historical rows remain NULL so reports
-- never pretend that an unknown historical cost is zero.
create or replace function public.snapshot_anbui_order_cost()
returns trigger language plpgsql security definer set search_path=public
as $$
declare v_cost bigint;
begin
  if new.product_id is not null and new.cost_amount is null then
    select cost_price into v_cost from public.products where id=new.product_id;
    if v_cost is not null then
      new.cost_amount := v_cost * coalesce(new.quantity,1);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_snapshot_anbui_order_cost on public.orders;
create trigger trg_snapshot_anbui_order_cost
before insert on public.orders
for each row execute function public.snapshot_anbui_order_cost();

-- Public stock information exposes counts only, never inventory usernames/passwords.
create or replace function public.get_public_account_stock()
returns table(product_id uuid, available_count bigint)
language sql stable security definer set search_path=public
as $$
  select ai.product_id, count(*)::bigint
  from public.account_inventory ai
  where ai.status='available'
  group by ai.product_id;
$$;
revoke all on function public.get_public_account_stock() from public;
grant execute on function public.get_public_account_stock() to anon, authenticated;

-- Atomically check out a cart in one transaction. Account listings are one-per-product
-- because each listing represents one unique account. Wallet debit and all order rows
-- succeed together or roll back together.
create or replace function public.place_cart_order(
  p_items jsonb,
  p_roblox_username text,
  p_note text default ''
)
returns jsonb
language plpgsql security definer set search_path=public
as $$
declare
  v_item jsonb;
  v_product public.products%rowtype;
  v_stock public.account_inventory%rowtype;
  v_product_id uuid;
  v_quantity integer;
  v_total bigint := 0;
  v_line_amount bigint;
  v_group_id uuid := gen_random_uuid();
  v_order_id uuid;
  v_last_order timestamptz;
  v_result jsonb := '[]'::jsonb;
  v_order_status text;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập.'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 15 then
    raise exception 'Giỏ hàng phải có từ 1 đến 15 sản phẩm.';
  end if;
  if length(trim(coalesce(p_roblox_username,''))) < 3 or length(p_roblox_username) > 32 then
    raise exception 'Username Roblox không hợp lệ.';
  end if;
  if length(coalesce(p_note,'')) > 500 then raise exception 'Ghi chú quá dài.'; end if;

  perform 1 from public.profiles where id=auth.uid() for update;
  if not found then raise exception 'Không tìm thấy hồ sơ tài khoản.'; end if;

  select created_at into v_last_order
  from public.orders where user_id=auth.uid()
  order by created_at desc limit 1;
  if v_last_order is not null and v_last_order > now()-interval '60 seconds' then
    raise exception 'Bạn chỉ được tạo 1 lần thanh toán trong mỗi phút. Vui lòng thử lại sau % giây.',
      greatest(1,ceil(extract(epoch from (v_last_order+interval '60 seconds'-now())))::integer);
  end if;

  if exists (
    select 1 from (
      select value->>'product_id' as product_id
      from jsonb_array_elements(p_items)
      group by value->>'product_id'
      having count(*) > 1
    ) duplicated
  ) then raise exception 'Giỏ hàng có sản phẩm bị lặp. Hãy tải lại giỏ hàng.'; end if;

  -- Validation/locking pass: locks every product and one available account row if needed.
  for v_item in select value from jsonb_array_elements(p_items) order by value->>'product_id'
  loop
    if coalesce(v_item->>'product_id','') = '' then raise exception 'Thiếu mã sản phẩm trong giỏ hàng.'; end if;
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := coalesce(nullif(v_item->>'quantity','')::integer,1);
    if v_quantity < 1 or v_quantity > 10 then raise exception 'Số lượng sản phẩm không hợp lệ.'; end if;

    select * into v_product from public.products
    where id=v_product_id and active=true for update;
    if not found then raise exception 'Có sản phẩm không còn được bán. Hãy cập nhật giỏ hàng.'; end if;

    if v_product.category='account' then
      if v_quantity <> 1 then raise exception 'Mỗi tài khoản Roblox là một sản phẩm riêng, số lượng chỉ được là 1.'; end if;
      select * into v_stock from public.account_inventory
      where product_id=v_product.id and status='available'
      order by created_at,id for update skip locked limit 1;
      if not found then raise exception 'Acc Roblox "'||v_product.name||'" đã hết hàng.'; end if;
    end if;

    v_total := v_total + (v_product.price * v_quantity);
    if v_total > 100000000 then raise exception 'Tổng giỏ hàng vượt giới hạn thanh toán 100.000.000đ.'; end if;
  end loop;

  update public.profiles
  set wallet_balance=wallet_balance-v_total
  where id=auth.uid() and wallet_balance>=v_total;
  if not found then raise exception 'Số dư ví không đủ. Vui lòng nạp thêm tiền.'; end if;

  -- Insert pass: the locks acquired above remain held until this transaction commits.
  for v_item in select value from jsonb_array_elements(p_items) order by value->>'product_id'
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := coalesce(nullif(v_item->>'quantity','')::integer,1);
    select * into v_product from public.products where id=v_product_id and active=true;
    v_line_amount := v_product.price * v_quantity;
    v_order_status := case when v_product.category='account' then 'completed' else 'pending' end;

    if v_product.category='account' then
      select * into v_stock from public.account_inventory
      where product_id=v_product.id and status='available'
      order by created_at,id for update skip locked limit 1;
      if not found then raise exception 'Kho tài khoản vừa thay đổi. Giao dịch đã được hoàn tác, vui lòng thử lại.'; end if;
      insert into public.orders(
        user_id,product_id,product_name,amount,roblox_username,customer_note,
        category,delivered_username,delivered_password,status,quantity,checkout_group_id
      ) values (
        auth.uid(),v_product.id,v_product.name,v_line_amount,trim(p_roblox_username),coalesce(p_note,''),
        v_product.category,v_stock.username,v_stock.password,v_order_status,v_quantity,v_group_id
      ) returning id into v_order_id;
      update public.account_inventory
      set status='sold',sold_order_id=v_order_id,sold_at=now()
      where id=v_stock.id;
    else
      insert into public.orders(
        user_id,product_id,product_name,amount,roblox_username,customer_note,
        category,status,quantity,checkout_group_id
      ) values (
        auth.uid(),v_product.id,v_product.name,v_line_amount,trim(p_roblox_username),coalesce(p_note,''),
        v_product.category,v_order_status,v_quantity,v_group_id
      ) returning id into v_order_id;
    end if;

    insert into public.wallet_transactions(user_id,amount,type,reference_id,description)
    values(auth.uid(),-v_line_amount,'purchase',v_order_id,
      'Thanh toán giỏ hàng: '||v_product.name||case when v_quantity>1 then ' × '||v_quantity else '' end);

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'id',v_order_id,'product_name',v_product.name,'amount',v_line_amount,
      'quantity',v_quantity,'status',v_order_status
    ));
  end loop;

  return jsonb_build_object(
    'checkout_group_id',v_group_id,
    'total',v_total,
    'orders',v_result
  );
end;
$$;
revoke all on function public.place_cart_order(jsonb,text,text) from public,anon;
grant execute on function public.place_cart_order(jsonb,text,text) to authenticated;

notify pgrst,'reload schema';
