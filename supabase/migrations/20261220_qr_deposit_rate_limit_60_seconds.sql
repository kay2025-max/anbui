-- ANBUI: limit QR deposit request creation to one request per user every 60 seconds.
-- The profile row lock serializes concurrent requests from the same account.
create or replace function public.create_deposit_request(p_amount bigint)
returns table(deposit_code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_last_request timestamptz;
  v_wait_seconds integer;
begin
  if auth.uid() is null then
    raise exception 'Bạn cần đăng nhập.';
  end if;

  if p_amount is null or p_amount < 10000 or p_amount > 50000000 then
    raise exception 'Số tiền nạp không hợp lệ.';
  end if;

  perform 1 from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'Không tìm thấy hồ sơ tài khoản.';
  end if;

  select created_at into v_last_request
  from public.deposit_requests
  where user_id = auth.uid()
  order by created_at desc
  limit 1;

  if v_last_request is not null and v_last_request > now() - interval '60 seconds' then
    v_wait_seconds := greatest(1, ceil(extract(epoch from (v_last_request + interval '60 seconds' - now())))::integer);
    raise exception 'Bạn chỉ được tạo 1 mã QR mỗi phút. Vui lòng thử lại sau % giây.', v_wait_seconds;
  end if;

  v_code := 'AB' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.deposit_requests(user_id, deposit_code, amount)
  values (auth.uid(), v_code, p_amount);

  return query select v_code;
end;
$$;

revoke all on function public.create_deposit_request(bigint) from public, anon;
grant execute on function public.create_deposit_request(bigint) to authenticated;
notify pgrst, 'reload schema';
