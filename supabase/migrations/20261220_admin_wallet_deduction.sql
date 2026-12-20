-- ANBUI: admin-only wallet deduction with audit trail.
create or replace function public.admin_debit_wallet(
 p_email text,
 p_amount bigint,
 p_note text default ''
) returns text
language plpgsql
security definer
set search_path=public
as $$
declare v_user_id uuid; v_balance bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
  raise exception 'Bạn không có quyền quản trị.';
 end if;
 if p_amount is null or p_amount<1 or p_amount>50000000 then
  raise exception 'Số tiền trừ phải từ 1 đến 50.000.000 VNĐ.';
 end if;
 if length(coalesce(p_note,''))>120 then raise exception 'Lý do không được quá 120 ký tự.'; end if;
 select id,wallet_balance into v_user_id,v_balance
 from public.profiles where lower(email)=lower(trim(p_email)) for update;
 if v_user_id is null then raise exception 'Không tìm thấy tài khoản.'; end if;
 if coalesce(v_balance,0)<p_amount then raise exception 'Số dư ví khách không đủ. Số dư hiện tại: '||coalesce(v_balance,0)::text||'đ.'; end if;
 update public.profiles set wallet_balance=wallet_balance-p_amount where id=v_user_id;
 insert into public.wallet_transactions(user_id,amount,type,description)
 values(v_user_id,-p_amount,'admin_debit',
 'Admin trừ tiền'||case when nullif(trim(coalesce(p_note,'')),'') is not null then ': '||trim(p_note) else '' end);
 return 'Đã trừ '||p_amount::text||'đ. Số dư mới: '||(v_balance-p_amount)::text||'đ.';
end;
$$;
revoke all on function public.admin_debit_wallet(text,bigint,text) from public,anon;
grant execute on function public.admin_debit_wallet(text,bigint,text) to authenticated;
notify pgrst,'reload schema';
