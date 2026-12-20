-- Limit each customer to one successful order creation per 60 seconds.
-- The profile row lock serializes simultaneous requests from the same account.
create or replace function public.place_order(
  p_product_id uuid,
  p_roblox_username text,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.products%rowtype;
  v_order_id uuid;
  v_last_order timestamptz;
begin
  if auth.uid() is null then
    raise exception 'Bạn cần đăng nhập.';
  end if;

  -- Lock this customer's profile so two concurrent requests cannot bypass the limit.
  perform 1 from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'Không tìm thấy hồ sơ tài khoản.';
  end if;

  select created_at into v_last_order
  from public.orders
  where user_id = auth.uid()
  order by created_at desc
  limit 1;

  if v_last_order is not null and v_last_order > now() - interval '60 seconds' then
    raise exception 'Bạn chỉ được tạo 1 đơn trong mỗi phút. Vui lòng thử lại sau % giây.',
      greatest(1, ceil(extract(epoch from (v_last_order + interval '60 seconds' - now())))::integer);
  end if;

  if length(trim(coalesce(p_roblox_username, ''))) < 3
     or length(p_roblox_username) > 32 then
    raise exception 'Username Roblox không hợp lệ.';
  end if;
  if length(coalesce(p_note, '')) > 500 then
    raise exception 'Ghi chú quá dài.';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and active = true;

  if not found then
    raise exception 'Sản phẩm không còn khả dụng.';
  end if;

  update public.profiles
  set wallet_balance = wallet_balance - v_product.price
  where id = auth.uid() and wallet_balance >= v_product.price;

  if not found then
    raise exception 'Số dư không đủ. Vui lòng nạp thêm tiền.';
  end if;

  insert into public.orders(user_id, product_id, product_name, amount, roblox_username, customer_note)
  values (auth.uid(), v_product.id, v_product.name, v_product.price,
          trim(p_roblox_username), coalesce(p_note, ''))
  returning id into v_order_id;

  insert into public.wallet_transactions(user_id, amount, type, reference_id, description)
  values (auth.uid(), -v_product.price, 'purchase', v_order_id, 'Thanh toán: ' || v_product.name);

  return v_order_id;
end;
$$;

revoke all on function public.place_order(uuid, text, text) from public;
grant execute on function public.place_order(uuid, text, text) to authenticated;
