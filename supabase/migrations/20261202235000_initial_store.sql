create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  created_at timestamptz not null default now()
);

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_profile_after_signup on auth.users;
create trigger create_profile_after_signup
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

create table if not exists public.products (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  name text not null check (char_length(name) between 2 and 120),
  category text not null check (char_length(category) between 2 and 60),
  price_mwk bigint not null check (price_mwk > 0),
  stock_on_hand integer not null default 0 check (stock_on_hand >= 0),
  rating numeric(2, 1) check (rating between 0 and 5),
  review_count integer not null default 0 check (review_count >= 0),
  badge text check (badge is null or char_length(badge) <= 40),
  image_url text not null check (image_url ~ '^https://'),
  image_alt text not null check (char_length(image_alt) between 1 and 250),
  description text not null check (char_length(description) between 1 and 1200),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_active_sort_idx
  on public.products (is_active, sort_order, name);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number bigint generated always as identity unique,
  request_key uuid not null unique,
  status text not null default 'requested'
    check (status in ('requested', 'confirmed', 'processing', 'completed', 'cancelled')),
  payment_method text not null
    check (payment_method in ('manual', 'cash_on_delivery', 'airtel_money', 'tnm_mpamba', 'card')),
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  email text not null check (char_length(email) between 3 and 254),
  phone text not null check (char_length(phone) between 5 and 40),
  delivery_address text not null check (char_length(delivery_address) between 8 and 600),
  privacy_consent_at timestamptz not null default now(),
  consent_version text not null default 'order-request-v1',
  total_mwk bigint not null default 0 check (total_mwk >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_email_created_at_idx on public.orders (lower(email), created_at desc);

create table if not exists public.order_items (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id text not null references public.products (id) on delete restrict,
  product_name text not null,
  unit_price_mwk bigint not null check (unit_price_mwk > 0),
  quantity integer not null check (quantity between 1 and 10),
  line_total_mwk bigint not null check (line_total_mwk > 0),
  unique (order_id, product_id)
);

create index if not exists order_items_order_id_idx on public.order_items (order_id);

create table if not exists public.order_request_limits (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  email_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists order_request_limits_ip_created_idx
  on public.order_request_limits (ip_hash, created_at desc);
create index if not exists order_request_limits_email_created_idx
  on public.order_request_limits (email_hash, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

create or replace function public.guard_order_status_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if (old.status = 'requested' and new.status in ('confirmed', 'cancelled'))
    or (old.status = 'confirmed' and new.status in ('processing', 'cancelled'))
    or (old.status = 'processing' and new.status in ('completed', 'cancelled')) then
    return new;
  end if;

  raise exception using message = 'INVALID_ORDER_STATUS_TRANSITION', errcode = 'P0001';
end;
$$;

drop trigger if exists guard_order_status_before_update on public.orders;
create trigger guard_order_status_before_update
before update of status on public.orders
for each row execute function public.guard_order_status_change();

create or replace function public.restore_stock_on_order_cancellation()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'cancelled' and old.status not in ('cancelled', 'completed') then
    update public.products as products
    set stock_on_hand = products.stock_on_hand + order_items.quantity
    from public.order_items as order_items
    where order_items.order_id = new.id
      and products.id = order_items.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists restore_stock_after_order_cancellation on public.orders;
create trigger restore_stock_after_order_cancellation
after update of status on public.orders
for each row execute function public.restore_stock_on_order_cancellation();

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_request_limits enable row level security;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Anyone can read active products" on public.products;
create policy "Anyone can read active products"
  on public.products for select to anon, authenticated
  using (is_active);

drop policy if exists "Admins can read hidden products" on public.products;
create policy "Admins can read hidden products"
  on public.products for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can insert products" on public.products;
create policy "Admins can insert products"
  on public.products for insert to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Admins can update products" on public.products;
create policy "Admins can update products"
  on public.products for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can read orders" on public.orders;
create policy "Admins can read orders"
  on public.orders for select to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can update order status" on public.orders;
create policy "Admins can update order status"
  on public.orders for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can read order items" on public.order_items;
create policy "Admins can read order items"
  on public.order_items for select to authenticated
  using ((select public.is_admin()));

revoke all on public.profiles, public.products, public.orders, public.order_items, public.order_request_limits
  from anon, authenticated;
grant select on public.profiles to authenticated;
grant select on public.products to anon, authenticated;
grant insert, update on public.products to authenticated;
grant select on public.orders, public.order_items to authenticated;
grant update (status) on public.orders to authenticated;
grant all on public.profiles, public.products, public.orders, public.order_items, public.order_request_limits
  to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

create or replace function public.create_order_request(
  p_request_key uuid,
  p_ip_hash text,
  p_email_hash text,
  p_customer_name text,
  p_email text,
  p_phone text,
  p_delivery_address text,
  p_payment_method text,
  p_privacy_consent boolean,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.orders%rowtype;
  v_order public.orders%rowtype;
  v_line jsonb;
  v_product public.products%rowtype;
  v_product_id text;
  v_quantity integer;
  v_total bigint := 0;
  v_ip_requests integer;
  v_email_requests integer;
begin
  if p_request_key is null
    or p_ip_hash !~ '^[a-f0-9]{64}$'
    or p_email_hash !~ '^[a-f0-9]{64}$'
    or p_payment_method not in ('manual', 'cash_on_delivery', 'airtel_money', 'tnm_mpamba', 'card')
    or p_privacy_consent is not true
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) < 1
    or jsonb_array_length(p_items) > 20 then
    raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(740219);

  select * into v_existing from public.orders where request_key = p_request_key;
  if found then
    return jsonb_build_object(
      'id', v_existing.id,
      'orderNumber', v_existing.order_number,
      'status', v_existing.status,
      'totalMwk', v_existing.total_mwk
    );
  end if;

  delete from public.order_request_limits
  where created_at < now() - interval '24 hours';

  select count(*) into v_ip_requests
  from public.order_request_limits
  where ip_hash = p_ip_hash and created_at > now() - interval '1 hour';

  select count(*) into v_email_requests
  from public.order_request_limits
  where email_hash = p_email_hash and created_at > now() - interval '1 hour';

  if v_ip_requests >= 5 or v_email_requests >= 3 then
    raise exception using message = 'RATE_LIMITED', errcode = 'P0001';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as items(value)
    group by value->>'productId'
    having count(*) > 1
  ) then
    raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
  end if;

  if char_length(trim(p_customer_name)) not between 2 and 120
    or char_length(trim(p_email)) not between 3 and 254
    or char_length(trim(p_phone)) not between 5 and 40
    or char_length(trim(p_delivery_address)) not between 8 and 600 then
    raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
  end if;

  insert into public.order_request_limits (ip_hash, email_hash)
  values (p_ip_hash, p_email_hash);

  insert into public.orders (
    request_key,
    payment_method,
    customer_name,
    email,
    phone,
    delivery_address,
    privacy_consent_at
  )
  values (
    p_request_key,
    p_payment_method,
    trim(p_customer_name),
    lower(trim(p_email)),
    trim(p_phone),
    trim(p_delivery_address),
    now()
  )
  returning * into v_order;

  for v_line in
    select value
    from jsonb_array_elements(p_items) as items(value)
    order by value->>'productId'
  loop
    v_product_id := v_line->>'productId';

    if v_product_id is null or v_product_id !~ '^[a-z0-9][a-z0-9-]{0,79}$'
      or coalesce(v_line->>'quantity', '') !~ '^[1-9][0-9]?$' then
      raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
    end if;

    v_quantity := (v_line->>'quantity')::integer;
    if v_quantity > 10 then
      raise exception using message = 'INVALID_ORDER', errcode = 'P0001';
    end if;

    select * into v_product
    from public.products
    where id = v_product_id and is_active
    for update;

    if not found then
      raise exception using message = 'PRODUCT_UNAVAILABLE', errcode = 'P0001';
    end if;

    if v_product.stock_on_hand < v_quantity then
      raise exception using message = 'INSUFFICIENT_STOCK', errcode = 'P0001';
    end if;

    update public.products
    set stock_on_hand = stock_on_hand - v_quantity
    where id = v_product.id;

    insert into public.order_items (
      order_id, product_id, product_name, unit_price_mwk, quantity, line_total_mwk
    )
    values (
      v_order.id,
      v_product.id,
      v_product.name,
      v_product.price_mwk,
      v_quantity,
      v_product.price_mwk * v_quantity
    );

    v_total := v_total + v_product.price_mwk * v_quantity;
  end loop;

  update public.orders set total_mwk = v_total where id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'orderNumber', v_order.order_number,
    'status', v_order.status,
    'totalMwk', v_total
  );
end;
$$;

revoke all on function public.create_order_request(uuid, text, text, text, text, text, text, text, boolean, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_order_request(uuid, text, text, text, text, text, text, text, boolean, jsonb)
  to service_role;
