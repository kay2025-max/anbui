-- ANBUI Roblox Store database schema
-- Run in Supabase SQL Editor. Never expose the service_role key in browser code.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  wallet_balance bigint not null default 0 check (wallet_balance >= 0),
  role text not null default 'customer' check (role in ('customer','admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category text not null check (category in ('item','robux','service')),
  price bigint not null check (price > 0),
  active boolean not null default true,
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  deposit_code text not null unique,
  amount bigint not null check (amount >= 10000),
  status text not null default 'pending' check (status in ('pending','paid','expired','cancelled')),
  bank_reference text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  amount bigint not null,
  type text not null check (type in ('deposit','purchase','admin_adjustment')),
  reference_id uuid,
  description text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  product_id uuid references public.products(id),
  product_name text not null,
  amount bigint not null check (amount > 0),
  roblox_username text not null,
  customer_note text not null default '',
  status text not null default 'pending' check (status in ('pending','processing','completed','cancelled','refunded')),
  created_at timestamptz not null default now()
);

create index if not exists deposits_user_created on public.deposit_requests(user_id,created_at desc);
create index if not exists orders_user_created on public.orders(user_id,created_at desc);
create index if not exists wallet_user_created on public.wallet_transactions(user_id,created_at desc);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  insert into public.profiles(id,email,display_name)
  values(new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name',''))
  on conflict(id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.deposit_requests enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.orders enable row level security;

create policy "Profiles can view own profile" on public.profiles for select to authenticated using(auth.uid()=id);
create policy "Products visible when active" on public.products for select to anon,authenticated using(active);
create policy "Users view own deposit requests" on public.deposit_requests for select to authenticated using(auth.uid()=user_id);
create policy "Users view own wallet transactions" on public.wallet_transactions for select to authenticated using(auth.uid()=user_id);
create policy "Users view own orders" on public.orders for select to authenticated using(auth.uid()=user_id);

-- No client insert/update policy is intentionally provided for wallet, deposits, orders or profile balances.
-- All money-changing operations must go through the database functions below.

create or replace function public.create_deposit_request(p_amount bigint)
returns table(deposit_code text)
language plpgsql security definer set search_path=public
as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập.'; end if;
  if p_amount < 10000 or p_amount > 50000000 then raise exception 'Số tiền nạp không hợp lệ.'; end if;
  v_code := 'AB' || upper(substr(replace(gen_random_uuid()::text, '-', ''),1,12));
  insert into public.deposit_requests(user_id,deposit_code,amount)
  values(auth.uid(),v_code,p_amount);
  return query select v_code;
end;
$$;
revoke all on function public.create_deposit_request(bigint) from public;
grant execute on function public.create_deposit_request(bigint) to authenticated;

create or replace function public.place_order(p_product_id uuid,p_roblox_username text,p_note text default '')
returns uuid
language plpgsql security definer set search_path=public
as $$
declare v_product public.products%rowtype; v_order_id uuid;
begin
  if auth.uid() is null then raise exception 'Bạn cần đăng nhập.'; end if;
  if length(trim(coalesce(p_roblox_username,''))) < 3 or length(p_roblox_username)>32 then raise exception 'Username Roblox không hợp lệ.'; end if;
  if length(coalesce(p_note,''))>500 then raise exception 'Ghi chú quá dài.'; end if;
  select * into v_product from public.products where id=p_product_id and active=true;
  if not found then raise exception 'Sản phẩm không còn khả dụng.'; end if;
  update public.profiles set wallet_balance=wallet_balance-v_product.price
    where id=auth.uid() and wallet_balance>=v_product.price;
  if not found then raise exception 'Số dư không đủ. Vui lòng nạp thêm tiền.'; end if;
  insert into public.orders(user_id,product_id,product_name,amount,roblox_username,customer_note)
    values(auth.uid(),v_product.id,v_product.name,v_product.price,trim(p_roblox_username),coalesce(p_note,''))
    returning id into v_order_id;
  insert into public.wallet_transactions(user_id,amount,type,reference_id,description)
    values(auth.uid(),-v_product.price,'purchase',v_order_id,'Thanh toán: '||v_product.name);
  return v_order_id;
end;
$$;
revoke all on function public.place_order(uuid,text,text) from public;
grant execute on function public.place_order(uuid,text,text) to authenticated;

-- Admin setup: after creating your account, run:
-- update public.profiles set role='admin' where email='YOUR_LOGIN_EMAIL';
-- Add product examples (edit prices before going live):
insert into public.products(name,description,category,price) values
('Gói Robux mẫu','Gói Robux demo — cập nhật số lượng và giá trước khi mở bán.','robux',50000),
('Cày cấp Roblox','Dịch vụ cày cấp demo — trao đổi yêu cầu trước khi xử lý.','service',30000),
('Sản phẩm Roblox','Sản phẩm demo — thay bằng mặt hàng thực tế của shop.','item',20000)
on conflict do nothing;

-- Only the server-side bank webhook (service_role) may call this function.
create or replace function public.process_bank_deposit(p_deposit_code text,p_amount bigint,p_bank_reference text)
returns boolean
language plpgsql security definer set search_path=public
as $$
declare v_deposit public.deposit_requests%rowtype;
begin
  if p_deposit_code is null or p_bank_reference is null or p_amount <= 0 then return false; end if;
  select * into v_deposit from public.deposit_requests
    where deposit_code=upper(trim(p_deposit_code)) for update;
  if not found or v_deposit.status <> 'pending' or v_deposit.amount <> p_amount then return false; end if;
  if exists(select 1 from public.wallet_transactions where reference_id=v_deposit.id and type='deposit') then return false; end if;
  update public.deposit_requests set status='paid',bank_reference=p_bank_reference,paid_at=now() where id=v_deposit.id;
  update public.profiles set wallet_balance=wallet_balance+p_amount where id=v_deposit.user_id;
  insert into public.wallet_transactions(user_id,amount,type,reference_id,description)
    values(v_deposit.user_id,p_amount,'deposit',v_deposit.id,'Nạp tiền qua ngân hàng · '||p_bank_reference);
  return true;
end;
$$;
revoke all on function public.process_bank_deposit(text,bigint,text) from public,anon,authenticated;
grant execute on function public.process_bank_deposit(text,bigint,text) to service_role;


-- Admin/seller authorization and secure manual wallet crediting.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('customer','seller','admin'));

create or replace function public.admin_credit_wallet(p_email text,p_amount bigint,p_note text default 'Admin cộng tiền')
returns text language plpgsql security definer set search_path=public
as $$
declare v_user_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Bạn không có quyền quản trị.';
  end if;
  if p_amount is null or p_amount < 1000 or p_amount > 50000000 then raise exception 'Số tiền không hợp lệ.'; end if;
  select id into v_user_id from public.profiles where lower(email)=lower(trim(p_email)) for update;
  if v_user_id is null then raise exception 'Không tìm thấy tài khoản. Người dùng cần đăng ký trước.'; end if;
  update public.profiles set wallet_balance=wallet_balance+p_amount where id=v_user_id;
  insert into public.wallet_transactions(user_id,amount,type,description)
  values(v_user_id,p_amount,'admin_adjustment',left(coalesce(nullif(trim(p_note),''),'Admin cộng tiền'),120));
  return 'Đã cộng '||p_amount||'đ vào ví tài khoản '||p_email||'.';
end;
$$;
revoke all on function public.admin_credit_wallet(text,bigint,text) from public,anon;
grant execute on function public.admin_credit_wallet(text,bigint,text) to authenticated;

create or replace function public.admin_set_seller(p_email text)
returns text language plpgsql security definer set search_path=public
as $$
declare v_user_id uuid;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Bạn không có quyền quản trị.';
  end if;
  select id into v_user_id from public.profiles where lower(email)=lower(trim(p_email)) for update;
  if v_user_id is null then raise exception 'Không tìm thấy tài khoản. Người dùng cần đăng ký trước.'; end if;
  update public.profiles set role='seller' where id=v_user_id and role<>'admin';
  return 'Đã cấp quyền seller cho '||p_email||'.';
end;
$$;
revoke all on function public.admin_set_seller(text) from public,anon;
grant execute on function public.admin_set_seller(text) to authenticated;
