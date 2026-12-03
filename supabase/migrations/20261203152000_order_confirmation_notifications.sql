alter table public.orders
  add column if not exists notification_channels text[] not null default '{}'::text[];

alter table public.orders
  drop constraint if exists orders_notification_channels_check;

alter table public.orders
  add constraint orders_notification_channels_check
  check (
    notification_channels <@ array['email', 'sms', 'whatsapp']::text[]
    and array_position(notification_channels, null) is null
  );

create table if not exists public.order_notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms', 'whatsapp')),
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  provider_message_id text,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (order_id, channel)
);

create index if not exists order_notification_deliveries_order_idx
  on public.order_notification_deliveries (order_id);

alter table public.order_notification_deliveries enable row level security;

revoke all on public.order_notification_deliveries from anon, authenticated;
grant select on public.order_notification_deliveries to authenticated;
grant all on public.order_notification_deliveries to service_role;

drop policy if exists "Admins can read notification delivery results"
  on public.order_notification_deliveries;
create policy "Admins can read notification delivery results"
  on public.order_notification_deliveries for select to authenticated
  using ((select public.is_admin()));

create or replace function public.claim_order_notification_delivery(p_delivery_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_claimed_id uuid;
begin
  update public.order_notification_deliveries
  set status = 'sending',
      attempt_count = attempt_count + 1,
      last_error = null,
      updated_at = now()
  where id = p_delivery_id
    and (
      status in ('pending', 'failed')
      or (status = 'sending' and updated_at < now() - interval '15 minutes')
    )
  returning id into v_claimed_id;

  return v_claimed_id is not null;
end;
$$;

revoke all on function public.claim_order_notification_delivery(uuid)
  from public, anon, authenticated;
grant execute on function public.claim_order_notification_delivery(uuid)
  to service_role;

create or replace function public.create_order_request_with_notifications(
  p_request_key uuid,
  p_ip_hash text,
  p_email_hash text,
  p_customer_name text,
  p_email text,
  p_phone text,
  p_delivery_address text,
  p_payment_method text,
  p_privacy_consent boolean,
  p_items jsonb,
  p_notification_channels text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order jsonb;
begin
  if p_notification_channels is null
    or cardinality(p_notification_channels) > 3
    or array_position(p_notification_channels, null) is not null
    or not (p_notification_channels <@ array['email', 'sms', 'whatsapp']::text[]) then
    raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
  end if;

  v_order := public.create_order_request(
    p_request_key,
    p_ip_hash,
    p_email_hash,
    p_customer_name,
    p_email,
    p_phone,
    p_delivery_address,
    p_payment_method,
    p_privacy_consent,
    p_items
  );

  update public.orders
  set notification_channels = p_notification_channels
  where id = (v_order->>'id')::uuid
    and status = 'requested';

  return v_order;
end;
$$;

revoke all on function public.create_order_request_with_notifications(
  uuid, text, text, text, text, text, text, text, boolean, jsonb, text[]
) from public, anon, authenticated;
grant execute on function public.create_order_request_with_notifications(
  uuid, text, text, text, text, text, text, text, boolean, jsonb, text[]
) to service_role;
