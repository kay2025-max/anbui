-- Fix payment/deposit code generation on Supabase PostgreSQL.
-- gen_random_uuid() is built into supported PostgreSQL versions and avoids
-- depending on pgcrypto's schema/search_path for gen_random_bytes().

create or replace function public.create_deposit_request(p_amount bigint)
returns table(deposit_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Bạn cần đăng nhập.';
  end if;

  if p_amount < 10000 or p_amount > 50000000 then
    raise exception 'Số tiền nạp không hợp lệ.';
  end if;

  v_code := 'AB' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));

  insert into public.deposit_requests(user_id, deposit_code, amount)
  values (auth.uid(), v_code, p_amount);

  return query select v_code;
end;
$$;

revoke all on function public.create_deposit_request(bigint) from public;
grant execute on function public.create_deposit_request(bigint) to authenticated;
