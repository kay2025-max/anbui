-- TSR / NapTheSieuRe card top-ups. Run after the base schema.sql.
create table if not exists public.tsr_card_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  request_id text not null unique,
  card_fingerprint text not null unique,
  telco text not null,
  declared_amount bigint not null check (declared_amount > 0),
  credited_amount bigint,
  status text not null default 'pending' check (status in ('pending','success','failed')),
  provider_trans_id text unique,
  provider_message text not null default '',
  created_at timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists tsr_card_user_created on public.tsr_card_requests(user_id, created_at desc);
alter table public.tsr_card_requests enable row level security;
drop policy if exists "Users view own TSR card requests" on public.tsr_card_requests;
create policy "Users view own TSR card requests" on public.tsr_card_requests
  for select to authenticated using (auth.uid() = user_id);

create or replace function public.process_tsr_card_result(
  p_request_id text,
  p_card_fingerprint text,
  p_status integer,
  p_credit_amount bigint default 0,
  p_provider_trans_id text default null,
  p_message text default ''
) returns boolean
language plpgsql security definer set search_path = public
as $$
declare v_req public.tsr_card_requests%rowtype;
begin
  if p_request_id is null or p_card_fingerprint is null or p_status not in (1,2,3,4,99) then return false; end if;
  select * into v_req from public.tsr_card_requests where request_id = p_request_id for update;
  if not found or v_req.card_fingerprint <> p_card_fingerprint then return false; end if;
  if v_req.status <> 'pending' then return false; end if;
  if p_status = 99 then return false; end if;

  if p_status in (1,2) then
    if p_credit_amount is null or p_credit_amount <= 0 or p_credit_amount > 50000000 then
      raise exception 'Invalid verified receive amount';
    end if;
    if p_provider_trans_id is not null and exists(
      select 1 from public.tsr_card_requests
      where provider_trans_id = p_provider_trans_id and request_id <> p_request_id
    ) then return false; end if;

    update public.profiles set wallet_balance = wallet_balance + p_credit_amount where id = v_req.user_id;
    if not found then raise exception 'Wallet profile not found'; end if;
    insert into public.wallet_transactions(user_id, amount, type, reference_id, description)
      values(v_req.user_id, p_credit_amount, 'deposit', v_req.id,
        'Nạp thẻ TSR · ' || v_req.telco || ' · ' || p_request_id);
    update public.tsr_card_requests set status='success', credited_amount=p_credit_amount,
      provider_trans_id=p_provider_trans_id, provider_message=left(coalesce(p_message,''),240),
      processed_at=now() where id=v_req.id;
    return true;
  end if;

  update public.tsr_card_requests set status='failed',
    provider_trans_id=p_provider_trans_id, provider_message=left(coalesce(p_message,''),240),
    processed_at=now() where id=v_req.id;
  return true;
end;
$$;
revoke all on function public.process_tsr_card_result(text,text,integer,bigint,text,text) from public, anon, authenticated;
grant execute on function public.process_tsr_card_result(text,text,integer,bigint,text,text) to service_role;
