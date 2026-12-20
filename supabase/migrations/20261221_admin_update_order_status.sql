-- ANBUI: admin-only order status updates for Robux and other orders.
create or replace function public.admin_update_order_status(
 p_order_id uuid,
 p_status text
) returns text
language plpgsql
security definer
set search_path=public
as $$
declare
 v_order public.orders%rowtype;
begin
 if auth.uid() is null or not exists (
   select 1 from public.profiles where id=auth.uid() and role='admin'
 ) then
   raise exception 'Bạn không có quyền quản trị.';
 end if;

 if p_status not in ('pending','processing','completed','cancelled','refunded') then
   raise exception 'Trạng thái đơn hàng không hợp lệ.';
 end if;

 select * into v_order from public.orders where id=p_order_id for update;
 if not found then raise exception 'Không tìm thấy đơn hàng.'; end if;

 update public.orders set status=p_status where id=p_order_id;
 return 'Đã cập nhật trạng thái đơn hàng.';
end;
$$;

revoke all on function public.admin_update_order_status(uuid,text) from public,anon;
grant execute on function public.admin_update_order_status(uuid,text) to authenticated;
notify pgrst,'reload schema';
