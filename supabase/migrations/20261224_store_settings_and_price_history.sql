-- ANBUI: public shop status/content, database-enforced maintenance mode and truthful price history.

create table if not exists public.store_settings (
  id boolean primary key default true check (id=true),
  hero_description text not null default 'Mua Robux, tài khoản và vật phẩm game tại ANBUI. Nạp ví, đặt hàng và theo dõi trạng thái đơn ngay trên website.',
  maintenance_mode boolean not null default false,
  maintenance_message text not null default 'ANBUI đang bảo trì. Vui lòng quay lại sau hoặc liên hệ fanpage hỗ trợ.',
  announcement text not null default 'Theo dõi trạng thái đơn hàng trong tài khoản ANBUI.',
  updated_at timestamptz not null default now()
);
insert into public.store_settings(id) values(true) on conflict(id) do nothing;
alter table public.store_settings drop column if exists updated_by;
alter table public.store_settings enable row level security;
drop policy if exists "Public can read store settings" on public.store_settings;
create policy "Public can read store settings" on public.store_settings
for select to anon,authenticated using (true);

create or replace function public.admin_update_store_settings(
  p_hero_description text,
  p_maintenance_mode boolean,
  p_maintenance_message text,
  p_announcement text
) returns text language plpgsql security definer set search_path=public
as $$
begin
  if not public.is_anbui_admin() then raise exception 'Bạn không có quyền quản trị.'; end if;
  if length(trim(coalesce(p_hero_description,''))) not between 10 and 300 then
    raise exception 'Mô tả trang chủ cần từ 10 đến 300 ký tự.';
  end if;
  if length(trim(coalesce(p_maintenance_message,''))) not between 5 and 300 then
    raise exception 'Thông báo bảo trì cần từ 5 đến 300 ký tự.';
  end if;
  if length(trim(coalesce(p_announcement,''))) > 180 then
    raise exception 'Thông báo shop tối đa 180 ký tự.';
  end if;
  update public.store_settings
  set hero_description=trim(p_hero_description),
      maintenance_mode=coalesce(p_maintenance_mode,false),
      maintenance_message=trim(p_maintenance_message),
      announcement=trim(coalesce(p_announcement,'')),
      updated_at=now()
  where id=true;
  return 'Đã lưu cài đặt cửa hàng.';
end;
$$;
revoke all on function public.admin_update_store_settings(text,boolean,text,text) from public,anon;
grant execute on function public.admin_update_store_settings(text,boolean,text,text) to authenticated;

-- Enforce maintenance on the database, not only by hiding checkout buttons.
create or replace function public.guard_anbui_maintenance_checkout()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  if exists(select 1 from public.store_settings where id=true and maintenance_mode=true)
     and not public.is_anbui_admin() then
    raise exception 'ANBUI đang bảo trì. Shop tạm dừng nhận đơn mới; vui lòng quay lại sau.';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_anbui_maintenance_checkout on public.orders;
create trigger trg_guard_anbui_maintenance_checkout
before insert on public.orders
for each row execute function public.guard_anbui_maintenance_checkout();

-- Price history is factual: only actual price edits are recorded. No artificial sale prices.
create table if not exists public.product_price_history (
  id uuid primary key default gen_random_uuid(),
  product_id uuid,
  product_name text not null,
  old_price bigint not null,
  new_price bigint not null,
  changed_at timestamptz not null default now()
);
create index if not exists product_price_history_product_idx
on public.product_price_history(product_id,changed_at desc);
alter table public.product_price_history drop column if exists changed_by;
alter table public.product_price_history enable row level security;
drop policy if exists "Public can read price history" on public.product_price_history;
create policy "Public can read price history" on public.product_price_history
for select to anon,authenticated using (true);

create or replace function public.log_anbui_price_change()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  if old.price is distinct from new.price then
    insert into public.product_price_history(product_id,product_name,old_price,new_price)
    values(new.id,new.name,old.price,new.price);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_anbui_price_history on public.products;
create trigger trg_anbui_price_history
after update of price on public.products
for each row execute function public.log_anbui_price_change();

notify pgrst,'reload schema';
