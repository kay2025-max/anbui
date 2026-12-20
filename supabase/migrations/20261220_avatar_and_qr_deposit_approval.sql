-- ANBUI: customer avatar storage and manual QR deposit review.
-- Run this migration once in Supabase SQL Editor.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can view ANBUI avatars" on storage.objects;
create policy "Public can view ANBUI avatars" on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists "Members upload own ANBUI avatar" on storage.objects;
create policy "Members upload own ANBUI avatar" on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "Members update own ANBUI avatar" on storage.objects;
create policy "Members update own ANBUI avatar" on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text) with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

drop function if exists public.admin_review_deposit(uuid, boolean, text);
create or replace function public.admin_review_deposit(p_deposit_id uuid, p_approve boolean, p_bank_reference text default null)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deposit public.deposit_requests%rowtype;
  v_reference text;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') then
    raise exception 'Bạn không có quyền quản trị.';
  end if;
  select * into v_deposit from public.deposit_requests where id = p_deposit_id for update;
  if not found then raise exception 'Không tìm thấy yêu cầu nạp tiền.'; end if;
  if v_deposit.status <> 'pending' then raise exception 'Yêu cầu này đã được xử lý trước đó.'; end if;
  if p_approve then
    v_reference := coalesce(nullif(trim(p_bank_reference), ''), 'ADMIN-' || replace(v_deposit.id::text, '-', ''));
    if exists(select 1 from public.deposit_requests where bank_reference = v_reference and id <> v_deposit.id) then
      raise exception 'Mã giao dịch này đã được sử dụng.';
    end if;
    update public.deposit_requests set status = 'paid', bank_reference = v_reference, paid_at = now() where id = v_deposit.id;
    update public.profiles set wallet_balance = wallet_balance + v_deposit.amount where id = v_deposit.user_id;
    insert into public.wallet_transactions(user_id, amount, type, reference_id, description)
      values(v_deposit.user_id, v_deposit.amount, 'deposit', v_deposit.id, 'Admin xác nhận nạp QR · ' || v_reference);
    return 'Đã xác nhận thanh toán và cộng ' || v_deposit.amount::text || 'đ vào ví khách.';
  else
    update public.deposit_requests set status = 'cancelled' where id = v_deposit.id;
    return 'Đã từ chối yêu cầu nạp tiền.';
  end if;
end;
$$;
revoke all on function public.admin_review_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_deposit(uuid, boolean, text) to authenticated;
