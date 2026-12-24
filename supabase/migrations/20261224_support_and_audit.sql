-- ANBUI: support inbox and product change audit history.
-- Run after admin control center and before enabling support/admin audit UI.

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  subject text not null check (length(subject) between 4 and 140),
  message text not null check (length(message) between 5 and 2000),
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  admin_reply text,
  replied_by uuid references public.profiles(id) on delete set null,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_user_created_idx on public.support_tickets(user_id,created_at desc);
create index if not exists support_tickets_status_created_idx on public.support_tickets(status,created_at desc);
alter table public.support_tickets enable row level security;
drop policy if exists "Users and admins read support tickets" on public.support_tickets;
create policy "Users and admins read support tickets" on public.support_tickets
for select to authenticated using (auth.uid()=user_id or public.is_anbui_admin());

create or replace function public.create_support_ticket(p_subject text,p_message text,p_order_id uuid default null)
returns uuid language plpgsql security definer set search_path=public
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Vui lòng đăng nhập để gửi yêu cầu hỗ trợ.'; end if;
  if length(trim(coalesce(p_subject,''))) not between 4 and 140 then raise exception 'Tiêu đề cần từ 4 đến 140 ký tự.'; end if;
  if length(trim(coalesce(p_message,''))) not between 5 and 2000 then raise exception 'Nội dung cần từ 5 đến 2.000 ký tự.'; end if;
  if p_order_id is not null and not exists(select 1 from public.orders where id=p_order_id and user_id=auth.uid()) then
    raise exception 'Đơn hàng không thuộc tài khoản của bạn.';
  end if;
  insert into public.support_tickets(user_id,order_id,subject,message)
  values(auth.uid(),p_order_id,trim(p_subject),trim(p_message))
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.create_support_ticket(text,text,uuid) from public,anon;
grant execute on function public.create_support_ticket(text,text,uuid) to authenticated;

create or replace function public.admin_reply_support_ticket(p_ticket_id uuid,p_reply text,p_status text default 'in_progress')
returns text language plpgsql security definer set search_path=public
as $$
begin
  if not public.is_anbui_admin() then raise exception 'Bạn không có quyền quản trị.'; end if;
  if length(trim(coalesce(p_reply,''))) not between 2 and 2000 then raise exception 'Phản hồi cần từ 2 đến 2.000 ký tự.'; end if;
  if p_status not in ('open','in_progress','resolved') then raise exception 'Trạng thái hỗ trợ không hợp lệ.'; end if;
  update public.support_tickets
  set admin_reply=trim(p_reply),status=p_status,replied_by=auth.uid(),replied_at=now(),updated_at=now()
  where id=p_ticket_id;
  if not found then raise exception 'Không tìm thấy yêu cầu hỗ trợ.'; end if;
  return 'Đã gửi phản hồi cho khách hàng.';
end;
$$;
revoke all on function public.admin_reply_support_ticket(uuid,text,text) from public,anon;
grant execute on function public.admin_reply_support_ticket(uuid,text,text) to authenticated;

create table if not exists public.product_audit_log (
  id uuid primary key default gen_random_uuid(),
  product_id uuid,
  product_name text not null,
  action text not null check (action in ('created','updated','deleted')),
  old_data jsonb,
  new_data jsonb,
  changed_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists product_audit_log_created_idx on public.product_audit_log(created_at desc);
alter table public.product_audit_log enable row level security;
drop policy if exists "Admins read product audit log" on public.product_audit_log;
create policy "Admins read product audit log" on public.product_audit_log
for select to authenticated using (public.is_anbui_admin());

create or replace function public.log_anbui_product_change()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  if TG_OP='INSERT' then
    insert into public.product_audit_log(product_id,product_name,action,new_data,changed_by)
    values(NEW.id,NEW.name,'created',to_jsonb(NEW),auth.uid());
    return NEW;
  elsif TG_OP='UPDATE' then
    if to_jsonb(OLD) is distinct from to_jsonb(NEW) then
      insert into public.product_audit_log(product_id,product_name,action,old_data,new_data,changed_by)
      values(NEW.id,NEW.name,'updated',to_jsonb(OLD),to_jsonb(NEW),auth.uid());
    end if;
    return NEW;
  else
    insert into public.product_audit_log(product_id,product_name,action,old_data,changed_by)
    values(OLD.id,OLD.name,'deleted',to_jsonb(OLD),auth.uid());
    return OLD;
  end if;
end;
$$;
drop trigger if exists trg_anbui_product_audit on public.products;
create trigger trg_anbui_product_audit
after insert or update or delete on public.products
for each row execute function public.log_anbui_product_change();

notify pgrst,'reload schema';
