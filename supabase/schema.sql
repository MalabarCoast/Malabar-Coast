create table if not exists public.orders (
  id text primary key,
  status text not null,
  provider text not null,
  idempotency_key_hash text,
  request_fingerprint text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders add column if not exists idempotency_key_hash text;
alter table public.orders add column if not exists request_fingerprint text;
alter table public.orders add column if not exists deleted_at timestamptz;
alter table public.orders add column if not exists deleted_by uuid references auth.users(id) on delete set null;

update public.orders
set
  idempotency_key_hash = coalesce(idempotency_key_hash, data->>'idempotencyKeyHash'),
  request_fingerprint = coalesce(request_fingerprint, data->>'requestFingerprint')
where idempotency_key_hash is null or request_fingerprint is null;

create index if not exists orders_status_created_at_idx on public.orders (status, created_at desc);

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_active_created_at_idx on public.orders (created_at desc) where deleted_at is null;
-- Support lookups by customer contact, without exposing a separate PII column.
create index if not exists orders_customer_email_idx on public.orders ((lower(data->'customer'->>'email')));
create unique index if not exists orders_idempotency_key_hash_uidx
  on public.orders (idempotency_key_hash)
  where idempotency_key_hash is not null;

do $$ begin
  alter table public.orders add constraint orders_status_check check (status in (
    'pending_payment', 'paid', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed',
    'payment_failed', 'cancelled', 'expired', 'payment_partially_refunded', 'refunded',
    'payment_disputed', 'payment_reversed'
  )) not valid;
exception when duplicate_object then null; end $$;

alter table public.orders drop constraint if exists orders_provider_check;
alter table public.orders add constraint orders_provider_check check (provider = 'stripe') not valid;

do $$ begin
  alter table public.orders add constraint orders_id_shape_check
    check (id ~ '^ord_[A-Za-z0-9_-]{20,60}$') not valid;
exception when duplicate_object then null; end $$;

alter table public.orders enable row level security;

revoke all on table public.orders from anon, authenticated;

create table if not exists public.order_payment_events (
  provider text not null,
  event_id text not null,
  order_id text not null references public.orders(id) on delete cascade,
  payment_status text not null,
  outcome text not null,
  provider_reference text,
  amount_pence integer,
  currency text,
  created_at timestamptz not null default now(),
  primary key (provider, event_id)
);

alter table public.order_payment_events add column if not exists provider_reference text;
alter table public.order_payment_events add column if not exists amount_pence integer;
alter table public.order_payment_events add column if not exists currency text;

create index if not exists order_payment_events_order_id_idx
  on public.order_payment_events (order_id, created_at desc);

alter table public.order_payment_events drop constraint if exists order_payment_events_provider_check;
alter table public.order_payment_events add constraint order_payment_events_provider_check check (provider = 'stripe') not valid;

do $$ begin
  alter table public.order_payment_events add constraint order_payment_events_status_check
    check (payment_status in (
      'pending', 'paid', 'failed', 'cancelled', 'expired',
      'partially_refunded', 'refunded', 'disputed', 'reversed'
    )) not valid;
exception when duplicate_object then null; end $$;

alter table public.order_payment_events enable row level security;
revoke all on table public.order_payment_events from anon, authenticated;

-- Supabase Auth owns credentials and identity. This profile table owns only the
-- application authorization decision. New Auth users start inactive and cannot
-- enter the operations portal until an owner explicitly assigns and activates a role.
create table if not exists public.admin_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  role text not null default 'viewer',
  is_active boolean not null default false,
  session_version integer not null default 1,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

alter table public.admin_profiles add column if not exists email text;
alter table public.admin_profiles add column if not exists display_name text;
alter table public.admin_profiles add column if not exists role text not null default 'viewer';
alter table public.admin_profiles add column if not exists is_active boolean not null default false;
alter table public.admin_profiles add column if not exists session_version integer not null default 1;
alter table public.admin_profiles add column if not exists last_login_at timestamptz;
alter table public.admin_profiles add column if not exists created_at timestamptz not null default now();
alter table public.admin_profiles add column if not exists updated_at timestamptz not null default now();
alter table public.admin_profiles add column if not exists created_by uuid references auth.users(id) on delete set null;

create unique index if not exists admin_profiles_email_uidx on public.admin_profiles ((lower(email)));
create index if not exists admin_profiles_active_role_idx on public.admin_profiles (is_active, role);

do $$ begin
  alter table public.admin_profiles add constraint admin_profiles_role_check
    check (role in ('owner', 'admin', 'manager', 'kitchen', 'viewer'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.admin_profiles add constraint admin_profiles_session_version_check
    check (session_version >= 1);
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.admin_profiles add constraint admin_profiles_display_name_check
    check (char_length(display_name) between 1 and 100);
exception when duplicate_object then null; end $$;

alter table public.admin_profiles enable row level security;
revoke all on table public.admin_profiles from anon, authenticated;

create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text not null,
  actor_role text not null,
  action text not null,
  target_type text not null,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_log_actor_created_idx on public.admin_audit_log (actor_user_id, created_at desc);
create index if not exists admin_audit_log_target_created_idx on public.admin_audit_log (target_type, target_id, created_at desc);
create index if not exists admin_audit_log_action_created_idx on public.admin_audit_log (action, created_at desc);

do $$ begin
  alter table public.admin_audit_log add constraint admin_audit_log_actor_role_check
    check (actor_role in ('owner', 'admin', 'manager', 'kitchen', 'viewer'));
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.admin_audit_log add constraint admin_audit_log_action_check
    check (action ~ '^[a-z][a-z0-9_.-]{2,79}$');
exception when duplicate_object then null; end $$;

alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from anon, authenticated;

create table if not exists public.app_schema_versions (
  version text primary key,
  description text not null,
  applied_at timestamptz not null default now()
);

alter table public.app_schema_versions enable row level security;
revoke all on table public.app_schema_versions from anon, authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_updated_at() from public;
drop trigger if exists admin_profiles_touch_updated_at on public.admin_profiles;
create trigger admin_profiles_touch_updated_at
before update on public.admin_profiles
for each row execute function public.touch_updated_at();

create or replace function public.create_admin_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null or btrim(new.email) = '' then
    return new;
  end if;

  insert into public.admin_profiles (user_id, email, display_name, role, is_active)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    left(coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(coalesce(new.email, 'Staff'), '@', 1)), 100),
    'viewer',
    false
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

revoke all on function public.create_admin_profile_for_auth_user() from public;
drop trigger if exists create_admin_profile_after_auth_user on auth.users;
create trigger create_admin_profile_after_auth_user
after insert on auth.users
for each row execute function public.create_admin_profile_for_auth_user();

-- Backfill existing Auth users as inactive viewers. Activation is always explicit.
insert into public.admin_profiles (user_id, email, display_name, role, is_active)
select
  id,
  lower(coalesce(email, '')),
  left(coalesce(nullif(raw_user_meta_data->>'display_name', ''), split_part(coalesce(email, 'Staff'), '@', 1)), 100),
  'viewer',
  false
from auth.users
where email is not null
on conflict (user_id) do nothing;

create or replace function public.record_admin_login(p_actor_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_email text;
  actor_role text;
begin
  select email, role into actor_email, actor_role
  from public.admin_profiles
  where user_id = p_actor_user_id and is_active = true
  for update;

  if not found then raise exception 'Administrator is not active'; end if;

  update public.admin_profiles set last_login_at = now() where user_id = p_actor_user_id;
  insert into public.admin_audit_log (actor_user_id, actor_email, actor_role, action, target_type, target_id)
  values (p_actor_user_id, actor_email, actor_role, 'auth.login', 'admin_profile', p_actor_user_id::text);
end;
$$;

revoke all on function public.record_admin_login(uuid) from public;
grant execute on function public.record_admin_login(uuid) to service_role;

create or replace function public.record_admin_logout(p_actor_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_email text;
  actor_role text;
begin
  select email, role into actor_email, actor_role
  from public.admin_profiles
  where user_id = p_actor_user_id;

  if not found then return; end if;
  insert into public.admin_audit_log (actor_user_id, actor_email, actor_role, action, target_type, target_id)
  values (p_actor_user_id, actor_email, actor_role, 'auth.logout', 'admin_profile', p_actor_user_id::text);
end;
$$;

revoke all on function public.record_admin_logout(uuid) from public;
grant execute on function public.record_admin_logout(uuid) to service_role;

create or replace function public.create_checkout_order(
  p_id text,
  p_provider text,
  p_idempotency_key_hash text,
  p_request_fingerprint text,
  p_data jsonb,
  p_created_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inserted_data jsonb;
  existing_data jsonb;
  existing_fingerprint text;
begin
  if p_id is null or p_id !~ '^ord_[A-Za-z0-9_-]{20,60}$'
    or p_provider is null or p_provider <> 'stripe'
    or p_idempotency_key_hash is null or p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or p_request_fingerprint is null or p_request_fingerprint !~ '^[a-f0-9]{64}$'
    or p_data->>'id' is distinct from p_id
    or p_data->>'provider' is distinct from p_provider
    or p_data->>'status' is distinct from 'pending_payment'
    or p_data->>'paymentStatus' is distinct from 'pending' then
    raise exception 'Invalid checkout order';
  end if;

  insert into public.orders (
    id, status, provider, idempotency_key_hash, request_fingerprint, data, created_at, updated_at
  ) values (
    p_id, 'pending_payment', p_provider, p_idempotency_key_hash, p_request_fingerprint,
    p_data, p_created_at, p_created_at
  )
  on conflict (idempotency_key_hash) where idempotency_key_hash is not null do nothing
  returning data into inserted_data;

  if inserted_data is not null then
    return jsonb_build_object('result', 'created', 'order', inserted_data);
  end if;

  select data, request_fingerprint into existing_data, existing_fingerprint
  from public.orders
  where idempotency_key_hash = p_idempotency_key_hash
  for update;

  if existing_data is null then
    raise exception 'Checkout idempotency claim could not be resolved';
  end if;

  return jsonb_build_object(
    'result', case when existing_fingerprint = p_request_fingerprint then 'existing' else 'conflict' end,
    'order', existing_data
  );
end;
$$;

revoke all on function public.create_checkout_order(text, text, text, text, jsonb, timestamptz) from public;
grant execute on function public.create_checkout_order(text, text, text, text, jsonb, timestamptz) to service_role;

create or replace function public.attach_checkout_provider_reference(
  p_order_id text,
  p_provider text,
  p_provider_reference text default null,
  p_provider_checkout_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  current_data jsonb;
  changed_at timestamptz := now();
  changed_at_iso text := to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  if (p_provider_reference is null and p_provider_checkout_url is null)
    or (p_provider_reference is not null and (length(p_provider_reference) < 3 or length(p_provider_reference) > 180))
    or (p_provider_checkout_url is not null and (length(p_provider_checkout_url) > 2048 or p_provider_checkout_url !~ '^https://')) then
    raise exception 'Invalid provider checkout identity';
  end if;

  select data into current_data
  from public.orders
  where id = p_order_id and provider = p_provider
  for update;

  if not found or (
    current_data->>'providerReference' is not null
    and p_provider_reference is not null
    and current_data->>'providerReference' <> p_provider_reference
  ) or (
    current_data->>'providerCheckoutUrl' is not null
    and p_provider_checkout_url is not null
    and current_data->>'providerCheckoutUrl' <> p_provider_checkout_url
  ) then
    return null;
  end if;

  update public.orders
  set
    updated_at = changed_at,
    data = data || jsonb_strip_nulls(jsonb_build_object(
      'providerReference', p_provider_reference,
      'providerCheckoutUrl', coalesce(p_provider_checkout_url, data->>'providerCheckoutUrl'),
      'updatedAt', changed_at_iso
    ))
  where id = p_order_id and provider = p_provider
  returning data into current_data;

  return current_data;
end;
$$;

revoke all on function public.attach_checkout_provider_reference(text, text, text, text) from public;
grant execute on function public.attach_checkout_provider_reference(text, text, text, text) to service_role;

-- Validates administrator role and advances fulfilment while holding the same order
-- row lock used by payment events, so an admin action can never overwrite a refund
-- or reversal. The audit insert is part of the same transaction as the order update.
drop function if exists public.transition_order_status(text, text);
drop function if exists public.transition_order_status(text, text, uuid);
create function public.transition_order_status(p_order_id text, p_next_status text, p_actor_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_email text;
  actor_role text;
  current_data jsonb;
  current_status text;
  current_payment text;
  fulfilment_method text;
  changed_at timestamptz := now();
  changed_at_iso text := to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  recent_history jsonb;
begin
  select email, role into actor_email, actor_role
  from public.admin_profiles
  where user_id = p_actor_user_id and is_active = true
  for share;

  if not found or actor_role not in ('owner', 'admin', 'manager', 'kitchen') then
    return null;
  end if;

  select status, data into current_status, current_data
  from public.orders
  where id = p_order_id
  for update;

  if not found then return null; end if;

  current_payment := coalesce(current_data->>'paymentStatus', case
    when current_status in ('paid', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed') then 'paid'
    else 'pending'
  end);
  fulfilment_method := current_data->>'fulfilment';

  if current_payment <> 'paid' or not (
    (current_status = 'paid' and p_next_status = 'confirmed')
    or (current_status = 'confirmed' and p_next_status = 'preparing')
    or (current_status = 'preparing' and p_next_status = 'ready')
    or (current_status = 'ready' and fulfilment_method = 'delivery' and p_next_status = 'out_for_delivery')
    or (current_status = 'ready' and p_next_status = 'completed')
    or (current_status = 'out_for_delivery' and fulfilment_method = 'delivery' and p_next_status = 'completed')
  ) then
    return null;
  end if;

  select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb)
  into recent_history
  from (
    select value, ordinality
    from jsonb_array_elements(coalesce(current_data->'statusHistory', '[]'::jsonb)) with ordinality
    order by ordinality desc
    limit 99
  ) recent;

  update public.orders
  set
    status = p_next_status,
    updated_at = changed_at,
    data = data || jsonb_build_object(
      'status', p_next_status,
      'updatedAt', changed_at_iso,
      'statusHistory', recent_history || jsonb_build_array(jsonb_build_object(
        'status', p_next_status, 'at', changed_at_iso, 'actor', 'admin', 'actorUserId', p_actor_user_id
      ))
    )
  where id = p_order_id
  returning data into current_data;

  insert into public.admin_audit_log (
    actor_user_id, actor_email, actor_role, action, target_type, target_id, metadata
  ) values (
    p_actor_user_id, actor_email, actor_role, 'order.status.transition', 'order', p_order_id,
    jsonb_build_object('from', current_status, 'to', p_next_status)
  );

  return current_data;
end;
$$;

revoke all on function public.transition_order_status(text, text, uuid) from public;
grant execute on function public.transition_order_status(text, text, uuid) to service_role;

drop function if exists public.update_order_admin_notes(text, text);
drop function if exists public.update_order_admin_notes(text, text, uuid);
create function public.update_order_admin_notes(p_order_id text, p_admin_notes text, p_actor_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor_email text;
  actor_role text;
  current_data jsonb;
  changed_at timestamptz := now();
  changed_at_iso text := to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
begin
  select email, role into actor_email, actor_role
  from public.admin_profiles
  where user_id = p_actor_user_id and is_active = true
  for share;

  if not found or actor_role not in ('owner', 'admin', 'manager') then
    return null;
  end if;

  if p_admin_notes is null or length(p_admin_notes) > 2000 then
    raise exception 'Invalid administrator notes';
  end if;

  update public.orders
  set
    updated_at = changed_at,
    data = data || jsonb_build_object(
      'adminNotes', p_admin_notes,
      'updatedAt', changed_at_iso
    )
  where id = p_order_id
  returning data into current_data;

  if current_data is not null then
    insert into public.admin_audit_log (
      actor_user_id, actor_email, actor_role, action, target_type, target_id, metadata
    ) values (
      p_actor_user_id, actor_email, actor_role, 'order.notes.update', 'order', p_order_id,
      jsonb_build_object('length', char_length(p_admin_notes))
    );
  end if;

  return current_data;
end;
$$;

revoke all on function public.update_order_admin_notes(text, text, uuid) from public;
grant execute on function public.update_order_admin_notes(text, text, uuid) to service_role;

drop function if exists public.apply_order_payment_event(text, text, text, text, text, text);

create or replace function public.apply_order_payment_event(
  p_provider text,
  p_event_id text,
  p_order_id text,
  p_payment_status text,
  p_outcome text,
  p_provider_reference text default null,
  p_amount_pence integer default null,
  p_currency text default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_status text;
  current_payment text;
  effective_payment text;
  next_status text;
  current_data jsonb;
  stored_reference text;
  stored_amount integer;
  stored_currency text;
  changed_at timestamptz := now();
  changed_at_iso text := to_char(changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  recent_event_ids jsonb;
  next_history jsonb;
begin
  if p_provider is null or p_provider <> 'stripe'
    or p_payment_status is null or p_payment_status not in ('pending', 'paid', 'failed', 'cancelled', 'expired', 'partially_refunded', 'refunded', 'disputed', 'reversed')
    or p_event_id is null or length(p_event_id) < 3 or length(p_event_id) > 180
    or p_order_id is null or length(p_order_id) < 16 or length(p_order_id) > 80
    or p_outcome is null then
    raise exception 'Invalid payment event';
  end if;

  select status, data into current_status, current_data
  from public.orders
  where id = p_order_id and provider = p_provider
  for update;

  if not found then return false; end if;

  stored_reference := current_data->>'providerReference';
  stored_amount := (current_data->>'totalPence')::integer;
  stored_currency := upper(current_data->>'currency');

  if (stored_reference is not null and p_provider_reference is not null and stored_reference <> p_provider_reference)
    or (p_amount_pence is not null and p_amount_pence <> stored_amount)
    or (p_currency is not null and upper(p_currency) <> stored_currency) then
    return false;
  end if;

  if p_payment_status in ('paid', 'partially_refunded', 'refunded', 'disputed', 'reversed')
    and (p_provider_reference is null or p_amount_pence is null or p_currency is null) then
    return false;
  end if;

  insert into public.order_payment_events (
    provider, event_id, order_id, payment_status, outcome, provider_reference, amount_pence, currency
  ) values (
    p_provider, p_event_id, p_order_id, p_payment_status, left(p_outcome, 180),
    p_provider_reference, p_amount_pence, upper(p_currency)
  )
  on conflict (provider, event_id) do nothing;

  if not found then return false; end if;

  current_payment := coalesce(current_data->>'paymentStatus', case
    when current_status in ('paid', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed') then 'paid'
    when current_status = 'payment_failed' then 'failed'
    when current_status = 'cancelled' then 'cancelled'
    when current_status = 'expired' then 'expired'
    when current_status = 'payment_partially_refunded' then 'partially_refunded'
    when current_status = 'refunded' then 'refunded'
    when current_status = 'payment_disputed' then 'disputed'
    when current_status = 'payment_reversed' then 'reversed'
    else 'pending'
  end);
  effective_payment := p_payment_status;
  next_status := current_status;

  if current_payment = 'refunded' then
    effective_payment := current_payment;
  elsif current_payment in ('partially_refunded', 'disputed', 'reversed') and p_payment_status = 'paid' then
    effective_payment := current_payment;
  elsif p_payment_status = 'refunded' then
    next_status := 'refunded';
  elsif p_payment_status = 'disputed' then
    next_status := 'payment_disputed';
  elsif p_payment_status = 'reversed' then
    next_status := 'payment_reversed';
  elsif p_payment_status = 'partially_refunded' then
    next_status := 'payment_partially_refunded';
  elsif p_payment_status in ('failed', 'cancelled', 'expired') and current_payment = 'paid' then
    effective_payment := 'reversed';
    next_status := 'payment_reversed';
  elsif p_payment_status = 'paid' and current_status in ('pending_payment', 'payment_failed', 'cancelled', 'expired') then
    next_status := 'paid';
  elsif p_payment_status = 'failed' and current_status = 'pending_payment' then
    next_status := 'payment_failed';
  elsif p_payment_status = 'cancelled' and current_status in ('pending_payment', 'payment_failed') then
    next_status := 'cancelled';
  elsif p_payment_status = 'expired' and current_status in ('pending_payment', 'payment_failed') then
    next_status := 'expired';
  elsif p_payment_status = 'pending' and current_payment <> 'pending' then
    effective_payment := current_payment;
  end if;

  select coalesce(jsonb_agg(value order by ordinality), '[]'::jsonb)
  into recent_event_ids
  from (
    select value, ordinality
    from jsonb_array_elements(coalesce(current_data->'processedWebhookIds', '[]'::jsonb)) with ordinality
    order by ordinality desc
    limit 49
  ) recent;

  next_history := coalesce(current_data->'statusHistory', '[]'::jsonb);
  if next_status <> current_status then
    next_history := next_history || jsonb_build_array(jsonb_build_object(
      'status', next_status, 'at', changed_at_iso, 'actor', 'payment_provider'
    ));
  end if;

  update public.orders
  set
    status = next_status,
    updated_at = changed_at,
    data = data || jsonb_build_object(
      'status', next_status,
      'paymentStatus', effective_payment,
      'providerOutcome', left(p_outcome, 180),
      'providerReference', coalesce(p_provider_reference, stored_reference),
      'processedWebhookIds', recent_event_ids || jsonb_build_array(p_event_id),
      'statusHistory', next_history,
      'updatedAt', changed_at_iso
    )
  where id = p_order_id and provider = p_provider;

  return true;
end;
$$;

revoke all on function public.apply_order_payment_event(text, text, text, text, text, text, integer, text) from public;
grant execute on function public.apply_order_payment_event(text, text, text, text, text, text, integer, text) to service_role;

-- Retention. Customer name, email, phone and delivery address are stored inside `data`
-- and would otherwise be kept for the life of the project. This removes the personal
-- fields from settled orders older than the retention window while keeping the
-- reference, totals, basket and payment audit trail needed for accounting.
-- Schedule it, for example with pg_cron:
--   select cron.schedule('redact-old-orders', '0 3 * * *', $$select public.redact_old_order_personal_data(365)$$);
create or replace function public.redact_old_order_personal_data(p_retain_days integer default 365)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  redacted integer;
begin
  if p_retain_days is null or p_retain_days < 30 then
    raise exception 'Refusing to redact orders newer than 30 days';
  end if;

  with cleared as (
    update public.orders
    set data = (data - 'deliveryAddress') || jsonb_build_object(
      'customer', jsonb_build_object('name', 'redacted', 'email', 'redacted', 'phone', 'redacted'),
      'orderNote', '',
      'personalDataRedactedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    )
    where created_at < now() - make_interval(days => p_retain_days)
      and status in ('completed', 'cancelled', 'expired', 'refunded', 'payment_failed')
      and data->>'personalDataRedactedAt' is null
    returning 1
  )
  select count(*)::integer into redacted from cleared;

  return redacted;
end;
$$;

revoke all on function public.redact_old_order_personal_data(integer) from public;
grant execute on function public.redact_old_order_personal_data(integer) to service_role;

create or replace function public.admin_auth_health()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'version', '2026-08-15-supabase-admin-auth-v1',
    'adminProfilesTable', to_regclass('public.admin_profiles') is not null,
    'adminAuditLogTable', to_regclass('public.admin_audit_log') is not null,
    'activeAdministrators', (select count(*) from public.admin_profiles where is_active = true)
  );
$$;

revoke all on function public.admin_auth_health() from public;
grant execute on function public.admin_auth_health() to service_role;

-- Constraints created NOT VALID protect new rows immediately. Validate them before
-- advancing the schema version so legacy invalid data cannot be mistaken for ready.
alter table public.orders validate constraint orders_status_check;
alter table public.orders validate constraint orders_id_shape_check;
alter table public.order_payment_events validate constraint order_payment_events_status_check;

create table if not exists public.restaurant_booking_settings (
  id smallint primary key default 1 check (id = 1),
  capacity integer not null default 40 check (capacity between 1 and 500),
  sitting_minutes integer not null default 90 check (sitting_minutes in (60, 90, 120, 150, 180)),
  slot_minutes integer not null default 30 check (slot_minutes in (15, 30, 60)),
  minimum_party_size integer not null default 1 check (minimum_party_size between 1 and 20),
  maximum_party_size integer not null default 12 check (maximum_party_size between 1 and 100),
  first_sitting time not null default '12:00',
  last_sitting time not null default '21:00',
  minimum_lead_minutes integer not null default 120 check (minimum_lead_minutes between 0 and 10080),
  advance_days integer not null default 90 check (advance_days between 1 and 365),
  booking_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint booking_settings_party_range check (maximum_party_size >= minimum_party_size),
  constraint booking_settings_time_range check (last_sitting > first_sitting)
);
insert into public.restaurant_booking_settings (id) values (1) on conflict (id) do nothing;
revoke all on table public.restaurant_booking_settings from anon, authenticated;

create table if not exists public.table_reservations (
  id text primary key,
  reference text not null unique,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled', 'completed', 'no_show')),
  name text not null, email text not null, phone text not null,
  booking_date date not null, start_time time not null, end_time time not null,
  party_size integer not null check (party_size between 1 and 100),
  occasion text not null default '', accessibility_needs text not null default '',
  dietary_requirements text not null default '', notes text not null default '', admin_notes text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint table_reservation_time_range check (end_time > start_time)
);
alter table public.table_reservations add column if not exists deleted_at timestamptz;
alter table public.table_reservations add column if not exists deleted_by uuid references auth.users(id) on delete set null;
create index if not exists table_reservations_slot_idx on public.table_reservations (booking_date, start_time, end_time) where status = 'confirmed';
create index if not exists table_reservations_active_created_idx on public.table_reservations (created_at desc) where deleted_at is null;
revoke all on table public.table_reservations from anon, authenticated;

create table if not exists public.hall_enquiries (
  id text primary key, reference text not null unique,
  status text not null default 'new' check (status in ('new', 'contacted', 'approved', 'declined')),
  name text not null, email text not null, phone text not null,
  preferred_date date not null, preferred_time text not null default '', alternative_date date,
  guest_count integer check (guest_count between 1 and 500), occasion text not null default '',
  message text not null, contact_preference text not null default 'phone' check (contact_preference in ('phone', 'email')),
  admin_notes text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
alter table public.hall_enquiries add column if not exists deleted_at timestamptz;
alter table public.hall_enquiries add column if not exists deleted_by uuid references auth.users(id) on delete set null;
create index if not exists hall_enquiries_status_created_idx on public.hall_enquiries (status, created_at desc);
create index if not exists hall_enquiries_active_created_idx on public.hall_enquiries (created_at desc) where deleted_at is null;
revoke all on table public.hall_enquiries from anon, authenticated;

create table if not exists public.email_delivery_log (
  event_key text primary key,
  category text not null,
  recipient text not null,
  status text not null default 'sending' check (status in ('sending','sent','failed')),
  attempts integer not null default 1,
  last_error text not null default '',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), sent_at timestamptz
);
revoke all on table public.email_delivery_log from anon, authenticated;

create or replace function public.claim_email_delivery(p_event_key text,p_category text,p_recipient text)
returns boolean language plpgsql security definer set search_path=public as $$
declare claimed_rows integer := 0;
begin
  insert into public.email_delivery_log(event_key,category,recipient) values(left(p_event_key,180),left(p_category,60),lower(left(p_recipient,160)))
  on conflict(event_key) do update set status='sending',attempts=email_delivery_log.attempts+1,updated_at=now(),last_error=''
    where email_delivery_log.status='failed' and email_delivery_log.attempts < 5;
  get diagnostics claimed_rows = row_count;
  return claimed_rows > 0;
end $$;
revoke all on function public.claim_email_delivery(text,text,text) from public; grant execute on function public.claim_email_delivery(text,text,text) to service_role;

create or replace function public.complete_email_delivery(p_event_key text,p_sent boolean,p_error text default '')
returns void language sql security definer set search_path=public as $$
  update public.email_delivery_log set status=case when p_sent then 'sent' else 'failed' end,last_error=left(coalesce(p_error,''),300),sent_at=case when p_sent then now() else sent_at end,updated_at=now() where event_key=p_event_key;
$$;
revoke all on function public.complete_email_delivery(text,boolean,text) from public; grant execute on function public.complete_email_delivery(text,boolean,text) to service_role;

create or replace function public.create_table_reservation(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.restaurant_booking_settings%rowtype; r public.table_reservations%rowtype; occupied integer;
begin
  select * into s from public.restaurant_booking_settings where id = 1;
  if not s.booking_enabled then raise exception 'BOOKING_DISABLED'; end if;
  if (p_data->>'partySize')::integer < s.minimum_party_size or (p_data->>'partySize')::integer > s.maximum_party_size then raise exception 'INVALID_PARTY_SIZE'; end if;
  if (p_data->>'endTime')::time <= (p_data->>'startTime')::time then raise exception 'INVALID_TIME'; end if;
  perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
  select coalesce(sum(party_size), 0) into occupied from public.table_reservations
    where booking_date = (p_data->>'bookingDate')::date and status = 'confirmed' and deleted_at is null
      and start_time < (p_data->>'endTime')::time and end_time > (p_data->>'startTime')::time;
  if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  insert into public.table_reservations (id, reference, name, email, phone, booking_date, start_time, end_time, party_size, occasion, accessibility_needs, dietary_requirements, notes)
  values ('res_' || replace(gen_random_uuid()::text, '-', ''), 'MC-TABLE-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), left(p_data->>'name',100), lower(left(p_data->>'email',160)), left(p_data->>'phone',40), (p_data->>'bookingDate')::date, (p_data->>'startTime')::time, (p_data->>'endTime')::time, (p_data->>'partySize')::integer, left(coalesce(p_data->>'occasion',''),80), left(coalesce(p_data->>'accessibilityNeeds',''),400), left(coalesce(p_data->>'dietaryRequirements',''),400), left(coalesce(p_data->>'notes',''),600)) returning * into r;
  return jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
end $$;
revoke all on function public.create_table_reservation(jsonb) from public; grant execute on function public.create_table_reservation(jsonb) to service_role;

create or replace function public.update_table_reservation(p_reservation_id text, p_status text, p_admin_notes text, p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.table_reservations%rowtype; actor_email text; actor_role text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  if p_status not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  update public.table_reservations set status=p_status, admin_notes=left(coalesce(p_admin_notes,''),1000), updated_at=now() where id=p_reservation_id and deleted_at is null returning * into r;
  if r.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.updated','table_reservation',r.id,jsonb_build_object('status',p_status));
  return jsonb_build_object('id',r.id,'reference',r.reference,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'adminNotes',r.admin_notes);
end $$;
revoke all on function public.update_table_reservation(text,text,text,uuid) from public; grant execute on function public.update_table_reservation(text,text,text,uuid) to service_role;

create or replace function public.admin_create_table_reservation(p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.table_reservations%rowtype; s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text; occupied integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  select * into s from public.restaurant_booking_settings where id=1;
  if p_data->>'status' not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  if (p_data->>'partySize')::integer not between 1 and 100 or (p_data->>'endTime')::time <= (p_data->>'startTime')::time then return null; end if;
  if p_data->>'status'='confirmed' then
    perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
    select coalesce(sum(party_size),0) into occupied from public.table_reservations where booking_date=(p_data->>'bookingDate')::date and status='confirmed' and deleted_at is null and start_time < (p_data->>'endTime')::time and end_time > (p_data->>'startTime')::time;
    if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  end if;
  insert into public.table_reservations(id,reference,status,name,email,phone,booking_date,start_time,end_time,party_size,occasion,accessibility_needs,dietary_requirements,notes,admin_notes)
  values(left(p_data->>'id',80),left(p_data->>'reference',40),p_data->>'status',left(p_data->>'name',100),lower(left(p_data->>'email',160)),left(p_data->>'phone',40),(p_data->>'bookingDate')::date,(p_data->>'startTime')::time,(p_data->>'endTime')::time,(p_data->>'partySize')::integer,left(coalesce(p_data->>'occasion',''),80),left(coalesce(p_data->>'accessibilityNeeds',''),400),left(coalesce(p_data->>'dietaryRequirements',''),400),left(coalesce(p_data->>'notes',''),600),left(coalesce(p_data->>'adminNotes',''),1000)) returning * into r;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.created','table_reservation',r.id,jsonb_build_object('status',r.status,'reference',r.reference));
  return jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
end $$;
revoke all on function public.admin_create_table_reservation(jsonb,uuid) from public; grant execute on function public.admin_create_table_reservation(jsonb,uuid) to service_role;

create or replace function public.admin_update_table_reservation(p_reservation_id text,p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.table_reservations%rowtype; s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text; occupied integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  select * into s from public.restaurant_booking_settings where id=1;
  if p_data->>'status' not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  if (p_data->>'partySize')::integer not between 1 and 100 or (p_data->>'endTime')::time <= (p_data->>'startTime')::time then return null; end if;
  if p_data->>'status'='confirmed' then
    perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
    select coalesce(sum(party_size),0) into occupied from public.table_reservations where id<>p_reservation_id and booking_date=(p_data->>'bookingDate')::date and status='confirmed' and deleted_at is null and start_time < (p_data->>'endTime')::time and end_time > (p_data->>'startTime')::time;
    if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  end if;
  update public.table_reservations set status=p_data->>'status',name=left(p_data->>'name',100),email=lower(left(p_data->>'email',160)),phone=left(p_data->>'phone',40),booking_date=(p_data->>'bookingDate')::date,start_time=(p_data->>'startTime')::time,end_time=(p_data->>'endTime')::time,party_size=(p_data->>'partySize')::integer,occasion=left(coalesce(p_data->>'occasion',''),80),accessibility_needs=left(coalesce(p_data->>'accessibilityNeeds',''),400),dietary_requirements=left(coalesce(p_data->>'dietaryRequirements',''),400),notes=left(coalesce(p_data->>'notes',''),600),admin_notes=left(coalesce(p_data->>'adminNotes',''),1000),updated_at=now() where id=p_reservation_id and deleted_at is null returning * into r;
  if r.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.updated','table_reservation',r.id,jsonb_build_object('status',r.status,'fullRecord',true));
  return jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
end $$;
revoke all on function public.admin_update_table_reservation(text,jsonb,uuid) from public; grant execute on function public.admin_update_table_reservation(text,jsonb,uuid) to service_role;

create or replace function public.admin_delete_table_reservation(p_reservation_id text,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare actor_email text; actor_role text; affected integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  update public.table_reservations set deleted_at=now(),deleted_by=p_actor_user_id,updated_at=now() where id=p_reservation_id and deleted_at is null;
  get diagnostics affected = row_count;
  if affected=0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.deleted','table_reservation',p_reservation_id,jsonb_build_object('retained',true));
  return true;
end $$;
revoke all on function public.admin_delete_table_reservation(text,uuid) from public; grant execute on function public.admin_delete_table_reservation(text,uuid) to service_role;

create or replace function public.update_restaurant_booking_settings(p_settings jsonb, p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  update public.restaurant_booking_settings set capacity=(p_settings->>'capacity')::integer,sitting_minutes=(p_settings->>'sittingMinutes')::integer,slot_minutes=(p_settings->>'slotMinutes')::integer,minimum_party_size=(p_settings->>'minimumPartySize')::integer,maximum_party_size=(p_settings->>'maximumPartySize')::integer,first_sitting=(p_settings->>'firstSitting')::time,last_sitting=(p_settings->>'lastSitting')::time,minimum_lead_minutes=(p_settings->>'minimumLeadMinutes')::integer,advance_days=(p_settings->>'advanceDays')::integer,booking_enabled=(p_settings->>'bookingEnabled')::boolean,updated_at=now() where id=1 returning * into s;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'booking.settings.updated','booking_settings','1',p_settings);
  return p_settings;
end $$;
revoke all on function public.update_restaurant_booking_settings(jsonb,uuid) from public; grant execute on function public.update_restaurant_booking_settings(jsonb,uuid) to service_role;

create or replace function public.create_hall_enquiry(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.hall_enquiries%rowtype;
begin
  insert into public.hall_enquiries(id,reference,name,email,phone,preferred_date,preferred_time,alternative_date,guest_count,occasion,message,contact_preference)
  values(left(p_data->>'id',80),left(p_data->>'reference',40),left(p_data->>'name',100),lower(left(p_data->>'email',160)),left(p_data->>'phone',40),(p_data->>'preferredDate')::date,left(coalesce(p_data->>'preferredTime',''),40),nullif(p_data->>'alternativeDate','')::date,nullif(p_data->>'guestCount','')::integer,left(coalesce(p_data->>'occasion',''),100),left(p_data->>'message',1000),case when p_data->>'contactPreference'='email' then 'email' else 'phone' end) returning * into h;
  return jsonb_build_object('id',h.id,'reference',h.reference,'createdAt',h.created_at,'updatedAt',h.updated_at,'status',h.status,'name',h.name,'email',h.email,'phone',h.phone,'preferredDate',h.preferred_date,'preferredTime',h.preferred_time,'alternativeDate',coalesce(h.alternative_date::text,''),'guestCount',h.guest_count,'occasion',h.occasion,'message',h.message,'contactPreference',h.contact_preference,'adminNotes',h.admin_notes);
end $$;
revoke all on function public.create_hall_enquiry(jsonb) from public; grant execute on function public.create_hall_enquiry(jsonb) to service_role;

create or replace function public.update_hall_enquiry(p_enquiry_id text,p_status text,p_admin_notes text,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare h public.hall_enquiries%rowtype; actor_email text; actor_role text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  if p_status not in ('new','contacted','approved','declined') then return null; end if;
  update public.hall_enquiries set status=p_status,admin_notes=left(coalesce(p_admin_notes,''),1000),updated_at=now() where id=p_enquiry_id and deleted_at is null returning * into h;
  if h.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'hall.enquiry.updated','hall_enquiry',h.id,jsonb_build_object('status',p_status));
  return jsonb_build_object('id',h.id,'reference',h.reference,'status',h.status,'name',h.name,'email',h.email,'phone',h.phone,'preferredDate',h.preferred_date,'preferredTime',h.preferred_time,'guestCount',h.guest_count,'occasion',h.occasion,'message',h.message,'contactPreference',h.contact_preference,'adminNotes',h.admin_notes);
end $$;
revoke all on function public.update_hall_enquiry(text,text,text,uuid) from public; grant execute on function public.update_hall_enquiry(text,text,text,uuid) to service_role;

create or replace function public.admin_create_hall_enquiry(p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hall_enquiries%rowtype; actor_email text; actor_role text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found or p_data->>'status' not in ('new','contacted','approved','declined') then return null; end if;
  insert into public.hall_enquiries(id,reference,status,name,email,phone,preferred_date,preferred_time,alternative_date,guest_count,occasion,message,contact_preference,admin_notes)
  values(left(p_data->>'id',80),left(p_data->>'reference',40),p_data->>'status',left(p_data->>'name',100),lower(left(p_data->>'email',160)),left(p_data->>'phone',40),(p_data->>'preferredDate')::date,left(coalesce(p_data->>'preferredTime',''),40),nullif(p_data->>'alternativeDate','')::date,nullif(p_data->>'guestCount','')::integer,left(coalesce(p_data->>'occasion',''),100),left(p_data->>'message',1000),case when p_data->>'contactPreference'='email' then 'email' else 'phone' end,left(coalesce(p_data->>'adminNotes',''),1000)) returning * into h;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'hall.enquiry.created','hall_enquiry',h.id,jsonb_build_object('status',h.status,'reference',h.reference));
  return jsonb_build_object('id',h.id,'reference',h.reference,'createdAt',h.created_at,'updatedAt',h.updated_at,'status',h.status,'name',h.name,'email',h.email,'phone',h.phone,'preferredDate',h.preferred_date,'preferredTime',h.preferred_time,'alternativeDate',coalesce(h.alternative_date::text,''),'guestCount',h.guest_count,'occasion',h.occasion,'message',h.message,'contactPreference',h.contact_preference,'adminNotes',h.admin_notes);
end $$;
revoke all on function public.admin_create_hall_enquiry(jsonb,uuid) from public; grant execute on function public.admin_create_hall_enquiry(jsonb,uuid) to service_role;

create or replace function public.admin_update_hall_enquiry(p_enquiry_id text,p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hall_enquiries%rowtype; actor_email text; actor_role text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found or p_data->>'status' not in ('new','contacted','approved','declined') then return null; end if;
  update public.hall_enquiries set status=p_data->>'status',name=left(p_data->>'name',100),email=lower(left(p_data->>'email',160)),phone=left(p_data->>'phone',40),preferred_date=(p_data->>'preferredDate')::date,preferred_time=left(coalesce(p_data->>'preferredTime',''),40),alternative_date=nullif(p_data->>'alternativeDate','')::date,guest_count=nullif(p_data->>'guestCount','')::integer,occasion=left(coalesce(p_data->>'occasion',''),100),message=left(p_data->>'message',1000),contact_preference=case when p_data->>'contactPreference'='email' then 'email' else 'phone' end,admin_notes=left(coalesce(p_data->>'adminNotes',''),1000),updated_at=now() where id=p_enquiry_id and deleted_at is null returning * into h;
  if h.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'hall.enquiry.updated','hall_enquiry',h.id,jsonb_build_object('status',h.status,'fullRecord',true));
  return jsonb_build_object('id',h.id,'reference',h.reference,'createdAt',h.created_at,'updatedAt',h.updated_at,'status',h.status,'name',h.name,'email',h.email,'phone',h.phone,'preferredDate',h.preferred_date,'preferredTime',h.preferred_time,'alternativeDate',coalesce(h.alternative_date::text,''),'guestCount',h.guest_count,'occasion',h.occasion,'message',h.message,'contactPreference',h.contact_preference,'adminNotes',h.admin_notes);
end $$;
revoke all on function public.admin_update_hall_enquiry(text,jsonb,uuid) from public; grant execute on function public.admin_update_hall_enquiry(text,jsonb,uuid) to service_role;

create or replace function public.admin_delete_hall_enquiry(p_enquiry_id text,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare actor_email text; actor_role text; affected integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  update public.hall_enquiries set deleted_at=now(),deleted_by=p_actor_user_id,updated_at=now() where id=p_enquiry_id and deleted_at is null;
  get diagnostics affected = row_count;
  if affected=0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'hall.enquiry.deleted','hall_enquiry',p_enquiry_id,jsonb_build_object('retained',true));
  return true;
end $$;
revoke all on function public.admin_delete_hall_enquiry(text,uuid) from public; grant execute on function public.admin_delete_hall_enquiry(text,uuid) to service_role;

create or replace function public.admin_delete_order(p_order_id text,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare actor_email text; actor_role text; affected integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  update public.orders set deleted_at=now(),deleted_by=p_actor_user_id,updated_at=now() where id=p_order_id and deleted_at is null;
  get diagnostics affected = row_count;
  if affected=0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'order.deleted','order',p_order_id,jsonb_build_object('paymentRecordRetained',true));
  return true;
end $$;
revoke all on function public.admin_delete_order(text,uuid) from public; grant execute on function public.admin_delete_order(text,uuid) to service_role;

insert into public.app_schema_versions (version, description)
values ('2026-08-23-admin-delete-v5', 'Recoverable audited admin deletion and newest-first booking registers')
on conflict (version) do nothing;

-- Readiness contract. Keep this last: if applying any required table or function above
-- fails, the version is never advanced and the matching application stays not-ready.
create or replace function public.order_database_health()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'version', '2026-09-06-booking-crud-v6',
    'ordersTable', to_regclass('public.orders') is not null,
    'paymentEventsTable', to_regclass('public.order_payment_events') is not null,
    'adminProfilesTable', to_regclass('public.admin_profiles') is not null,
    'adminAuditLogTable', to_regclass('public.admin_audit_log') is not null,
    'reservationsTable', to_regclass('public.table_reservations') is not null,
    'hallEnquiriesTable', to_regclass('public.hall_enquiries') is not null,
    'emailDeliveryLogTable', to_regclass('public.email_delivery_log') is not null
  );
$$;

revoke all on function public.order_database_health() from public;
grant execute on function public.order_database_health() to service_role;

-- Private, audited controls for customer booking and ordering channels.
create table if not exists public.service_availability (
  id integer primary key check (id = 1),
  data jsonb not null,
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.service_availability enable row level security;
revoke all on table public.service_availability from anon, authenticated;
grant select on table public.service_availability to service_role;

insert into public.service_availability(id, data)
select 1, jsonb_build_object(
  'channels', jsonb_build_object(
    'table', jsonb_build_object(
      'enabled', coalesce((select booking_enabled from public.restaurant_booking_settings where id = 1), true),
      'message', case when not coalesce((select booking_enabled from public.restaurant_booking_settings where id = 1), true) then 'Online table booking is temporarily paused. Please contact the restaurant.' else '' end
    ),
    'hall', jsonb_build_object('enabled', true, 'message', ''),
    'collection', jsonb_build_object('enabled', true, 'message', ''),
    'delivery', jsonb_build_object('enabled', true, 'message', '')
  ),
  'closures', '[]'::jsonb
)
on conflict (id) do nothing;

-- Service availability is now the single operational switch. Preserve a legacy
-- paused table state above, then keep this older capacity-settings flag enabled.
update public.restaurant_booking_settings set booking_enabled = true where id = 1;

create or replace function public.admin_update_service_availability(
  p_data jsonb,
  p_expected_revision integer,
  p_actor_user_id uuid
)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; affected integer;
begin
  select email, role into actor_email, actor_role from public.admin_profiles
    where user_id = p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return false; end if;
  if jsonb_typeof(p_data->'channels') <> 'object'
    or jsonb_typeof(p_data->'closures') <> 'array'
    or not (p_data->'channels' ?& array['table','hall','collection','delivery']) then
    return false;
  end if;
  update public.service_availability
    set data = p_data - 'revision', revision = revision + 1, updated_at = now()
    where id = 1 and revision = p_expected_revision;
  get diagnostics affected = row_count;
  if affected = 0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
    values(p_actor_user_id,actor_email,actor_role,'service.availability.updated','service_availability','1',jsonb_build_object('revision',p_expected_revision + 1,'channels',p_data->'channels','closureCount',jsonb_array_length(p_data->'closures')));
  return true;
end $$;
revoke all on function public.admin_update_service_availability(jsonb,integer,uuid) from public;
grant execute on function public.admin_update_service_availability(jsonb,integer,uuid) to service_role;

insert into public.app_schema_versions(version, description)
values ('2026-10-09-service-availability-v9', 'Audited immediate and scheduled controls for table, hall, collection and delivery channels')
on conflict (version) do nothing;

create or replace function public.order_database_health()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'version', '2026-10-09-service-availability-v9',
    'ordersTable', to_regclass('public.orders') is not null,
    'paymentEventsTable', to_regclass('public.order_payment_events') is not null,
    'adminProfilesTable', to_regclass('public.admin_profiles') is not null,
    'adminAuditLogTable', to_regclass('public.admin_audit_log') is not null,
    'reservationsTable', to_regclass('public.table_reservations') is not null,
    'hallEnquiriesTable', to_regclass('public.hall_enquiries') is not null,
    'emailDeliveryLogTable', to_regclass('public.email_delivery_log') is not null,
    'restaurantScheduleTable', to_regclass('public.restaurant_schedule') is not null,
    'careerOpportunitiesTable', to_regclass('public.career_opportunities') is not null,
    'discountCodesTable', to_regclass('public.discount_codes') is not null,
    'serviceAvailabilityTable', to_regclass('public.service_availability') is not null
  );
$$;
revoke all on function public.order_database_health() from public;
grant execute on function public.order_database_health() to service_role;


-- Private, administrator-managed checkout discount codes.
create table if not exists public.discount_codes (
  id text primary key,
  code text not null,
  percent_off smallint not null check (percent_off between 1 and 99),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references auth.users(id) on delete set null,
  constraint discount_codes_id_format check (id ~ '^dsc_[A-Za-z0-9_-]{16,80}$'),
  constraint discount_codes_code_format check (code ~ '^[A-Z0-9]{3,32}$')
);
create unique index if not exists discount_codes_active_code_uidx on public.discount_codes(code) where deleted_at is null;
create index if not exists discount_codes_active_updated_idx on public.discount_codes(is_active, updated_at desc) where deleted_at is null;
alter table public.discount_codes enable row level security;
revoke all on table public.discount_codes from anon, authenticated;
grant select on table public.discount_codes to service_role;

create or replace function public.admin_save_discount_code(p_id text,p_code text,p_percent_off integer,p_is_active boolean,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; affected integer; normalized_code text;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  normalized_code := upper(trim(p_code));
  if p_id !~ '^dsc_[A-Za-z0-9_-]{16,80}$' or normalized_code !~ '^[A-Z0-9]{3,32}$' or p_percent_off not between 1 and 99 then return false; end if;
  begin
    insert into public.discount_codes(id,code,percent_off,is_active) values(p_id,normalized_code,p_percent_off,p_is_active)
    on conflict (id) do update set code=excluded.code,percent_off=excluded.percent_off,is_active=excluded.is_active,updated_at=now() where public.discount_codes.deleted_at is null;
  exception when unique_violation then return false;
  end;
  get diagnostics affected = row_count;
  if affected = 0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
  values(p_actor_user_id,actor_email,actor_role,'discount.saved','discount_code',p_id,jsonb_build_object('code',normalized_code,'percentOff',p_percent_off,'active',p_is_active));
  return true;
end $$;
revoke all on function public.admin_save_discount_code(text,text,integer,boolean,uuid) from public;
grant execute on function public.admin_save_discount_code(text,text,integer,boolean,uuid) to service_role;

create or replace function public.admin_delete_discount_code(p_id text,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; previous_code text; previous_percent integer;
begin
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  select code,percent_off into previous_code,previous_percent from public.discount_codes where id=p_id and deleted_at is null for update;
  if not found then return false; end if;
  update public.discount_codes set is_active=false,deleted_at=now(),deleted_by=p_actor_user_id,updated_at=now() where id=p_id;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
  values(p_actor_user_id,actor_email,actor_role,'discount.deleted','discount_code',p_id,jsonb_build_object('code',previous_code,'percentOff',previous_percent,'retained',true));
  return true;
end $$;
revoke all on function public.admin_delete_discount_code(text,uuid) from public;
grant execute on function public.admin_delete_discount_code(text,uuid) to service_role;

insert into public.app_schema_versions(version,description) values ('2026-09-21-discount-codes-v8','Private administrator discount-code CRUD and checkout redemption') on conflict (version) do nothing;

create or replace function public.order_database_health()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'version','2026-09-21-discount-codes-v8',
    'ordersTable',to_regclass('public.orders') is not null,
    'paymentEventsTable',to_regclass('public.order_payment_events') is not null,
    'adminProfilesTable',to_regclass('public.admin_profiles') is not null,
    'adminAuditLogTable',to_regclass('public.admin_audit_log') is not null,
    'reservationsTable',to_regclass('public.table_reservations') is not null,
    'hallEnquiriesTable',to_regclass('public.hall_enquiries') is not null,
    'emailDeliveryLogTable',to_regclass('public.email_delivery_log') is not null,
    'restaurantScheduleTable',to_regclass('public.restaurant_schedule') is not null,
    'careerOpportunitiesTable',to_regclass('public.career_opportunities') is not null,
    'discountCodesTable',to_regclass('public.discount_codes') is not null
  );
$$;
revoke all on function public.order_database_health() from public;
grant execute on function public.order_database_health() to service_role;

-- Restaurant calendar and careers. Apply before deploying the matching app release.
create table if not exists public.restaurant_schedule (
  id integer primary key check (id = 1),
  data jsonb not null,
  revision integer not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.restaurant_schedule enable row level security;
revoke all on public.restaurant_schedule from anon, authenticated;
grant select on public.restaurant_schedule to service_role;
insert into public.restaurant_schedule(id, data) values (1, '{"weekly":[{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":true,"opens":"","closes":"","secondOpens":"","secondCloses":""},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"22:00"},{"closed":false,"opens":"11:00","closes":"22:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"22:00"}],"exceptions":[]}'::jsonb)
on conflict (id) do nothing;
update public.restaurant_schedule
set data = jsonb_set(data, '{weekly}', '[{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":true,"opens":"","closes":"","secondOpens":"","secondCloses":""},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"21:00"},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"22:00"},{"closed":false,"opens":"11:00","closes":"22:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"11:00","closes":"15:00","secondOpens":"16:00","secondCloses":"22:00"}]'::jsonb), revision = revision + 1, updated_at = now()
where id = 1 and not exists (
  select 1 from jsonb_array_elements(data->'weekly') as day
  where coalesce(day->>'opens', '') <> '' or coalesce(day->>'closes', '') <> ''
);

create or replace function public.admin_update_restaurant_schedule(p_data jsonb, p_expected_revision integer, p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; affected integer;
begin
  select email, role into actor_email, actor_role from public.admin_profiles where user_id = p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return false; end if;
  if jsonb_typeof(p_data->'weekly') <> 'array' or jsonb_array_length(p_data->'weekly') <> 7 or jsonb_typeof(p_data->'exceptions') <> 'array' then return false; end if;
  update public.restaurant_schedule set data = p_data - 'revision', revision = revision + 1, updated_at = now() where id = 1 and revision = p_expected_revision;
  get diagnostics affected = row_count;
  if affected = 0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
  values(p_actor_user_id,actor_email,actor_role,'restaurant.schedule.updated','restaurant_schedule','1',jsonb_build_object('revision',p_expected_revision + 1));
  return true;
end $$;
revoke all on function public.admin_update_restaurant_schedule(jsonb,integer,uuid) from public;
grant execute on function public.admin_update_restaurant_schedule(jsonb,integer,uuid) to service_role;

create table if not exists public.career_opportunities (
  id text primary key,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint career_id_format check (id ~ '^job_[A-Za-z0-9_-]{16,80}$')
);
create index if not exists career_opportunities_created_idx on public.career_opportunities(created_at desc);
alter table public.career_opportunities add column if not exists slug text generated always as (lower(data->>'slug')) stored;
create unique index if not exists career_opportunities_slug_unique on public.career_opportunities(slug) where slug is not null and slug <> '';
alter table public.career_opportunities enable row level security;
revoke all on public.career_opportunities from anon, authenticated;
grant select on public.career_opportunities to service_role;

create or replace function public.admin_save_career_opportunity(p_data jsonb, p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; job_id text; affected integer;
begin
  select email, role into actor_email, actor_role from public.admin_profiles where user_id = p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  job_id := p_data->>'id';
  if job_id !~ '^job_[A-Za-z0-9_-]{16,80}$' or p_data->>'status' not in ('draft','published','closed') then return false; end if;
  insert into public.career_opportunities(id,data) values(job_id,p_data)
  on conflict (id) do update set data = jsonb_set(excluded.data,'{createdAt}',coalesce(public.career_opportunities.data->'createdAt',to_jsonb(public.career_opportunities.created_at::text))), updated_at = now()
  where coalesce(public.career_opportunities.data->>'deletedAt','') = '';
  get diagnostics affected = row_count;
  if affected = 0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
  values(p_actor_user_id,actor_email,actor_role,'career.saved','career_opportunity',job_id,jsonb_build_object('status',p_data->>'status'));
  return true;
end $$;
revoke all on function public.admin_save_career_opportunity(jsonb,uuid) from public;
grant execute on function public.admin_save_career_opportunity(jsonb,uuid) to service_role;

create or replace function public.admin_delete_career_opportunity(p_career_id text, p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare actor_email text; actor_role text; previous_data jsonb;
begin
  select email, role into actor_email, actor_role from public.admin_profiles where user_id = p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  select data into previous_data from public.career_opportunities where id = p_career_id and coalesce(data->>'deletedAt','') = '' for update;
  if not found then return false; end if;
  update public.career_opportunities
  set data = jsonb_set(jsonb_set(jsonb_set(data,'{status}',to_jsonb('closed'::text),true),'{deletedAt}',to_jsonb(now()::text),true),'{deletedBy}',to_jsonb(p_actor_user_id::text),true), updated_at = now()
  where id = p_career_id;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
  values(p_actor_user_id,actor_email,actor_role,'career.deleted','career_opportunity',p_career_id,jsonb_build_object('retained',true,'title',previous_data->>'title','previousStatus',previous_data->>'status'));
  return true;
end $$;
revoke all on function public.admin_delete_career_opportunity(text,uuid) from public;
grant execute on function public.admin_delete_career_opportunity(text,uuid) to service_role;

insert into public.app_schema_versions(version, description)
values ('2026-09-14-schedule-careers-v7', 'Restaurant opening calendar and career opportunity publishing')
on conflict (version) do nothing;

insert into public.app_schema_versions(version, description)
values ('2026-09-19-career-management-v2', 'Audited recoverable removal of career opportunities')
on conflict (version) do nothing;

create or replace function public.order_database_health()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'version', '2026-10-09-service-availability-v9',
    'ordersTable', to_regclass('public.orders') is not null,
    'paymentEventsTable', to_regclass('public.order_payment_events') is not null,
    'adminProfilesTable', to_regclass('public.admin_profiles') is not null,
    'adminAuditLogTable', to_regclass('public.admin_audit_log') is not null,
    'reservationsTable', to_regclass('public.table_reservations') is not null,
    'hallEnquiriesTable', to_regclass('public.hall_enquiries') is not null,
    'emailDeliveryLogTable', to_regclass('public.email_delivery_log') is not null,
    'restaurantScheduleTable', to_regclass('public.restaurant_schedule') is not null,
    'careerOpportunitiesTable', to_regclass('public.career_opportunities') is not null,
    'discountCodesTable', to_regclass('public.discount_codes') is not null,
    'serviceAvailabilityTable', to_regclass('public.service_availability') is not null
  );
$$;
revoke all on function public.order_database_health() from public;
grant execute on function public.order_database_health() to service_role;
-- Durable staff alerts and leased Web Push outbox. Apply before the matching app.
begin;

create table if not exists public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('order','reservation','hall')),
  record_id text not null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid references auth.users(id) on delete set null,
  unique(kind,record_id)
);
create table if not exists public.admin_push_subscriptions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_version integer not null,
  session_hash text not null,
  subscription jsonb not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.admin_push_deliveries (
  alert_id uuid not null references public.admin_alerts(id) on delete cascade,
  subscription_id text not null references public.admin_push_subscriptions(id) on delete cascade,
  attempts integer not null default 0,
  available_at timestamptz not null default now(),
  lease_token uuid,
  leased_until timestamptz,
  delivered_at timestamptz,
  primary key(alert_id,subscription_id)
);
alter table public.admin_alerts enable row level security;
alter table public.admin_push_subscriptions enable row level security;
alter table public.admin_push_deliveries enable row level security;
revoke all on public.admin_alerts,public.admin_push_subscriptions,public.admin_push_deliveries from public,anon,authenticated;
grant select,insert,update,delete on public.admin_alerts,public.admin_push_subscriptions,public.admin_push_deliveries to service_role;
create index if not exists admin_alerts_pending_idx on public.admin_alerts(created_at) where acknowledged_at is null;
create index if not exists admin_push_due_idx on public.admin_push_deliveries(available_at) where delivered_at is null;

create or replace function public.admin_alert_is_actionable(p_kind text,p_record_id text)
returns boolean language sql stable security definer set search_path=public as $$
  select case p_kind
    when 'order' then exists(select 1 from public.orders where id=p_record_id and deleted_at is null and status in ('paid','confirmed','preparing','ready','out_for_delivery') and coalesce(data->>'paymentStatus','paid')='paid')
    when 'reservation' then exists(select 1 from public.table_reservations where id=p_record_id and deleted_at is null and status='confirmed' and booking_date >= (now() at time zone 'Europe/London')::date)
    when 'hall' then exists(select 1 from public.hall_enquiries where id=p_record_id and deleted_at is null and status='new')
    else false end;
$$;
revoke all on function public.admin_alert_is_actionable(text,text) from public,anon,authenticated;
grant execute on function public.admin_alert_is_actionable(text,text) to service_role;

create or replace function public.queue_admin_activity_alert()
returns trigger language plpgsql security definer set search_path=public as $$
declare k text;
begin
  if tg_table_name='orders' then
    if new.data->>'paymentStatus' is distinct from 'paid' then return new; end if;
    if tg_op='UPDATE' then
      if old.data->>'paymentStatus'='paid' then return new; end if;
    end if;
    k:='order';
  elsif tg_table_name='table_reservations' then
    if new.status<>'confirmed' then return new; end if;
    k:='reservation';
  else
    if new.status<>'new' then return new; end if;
    k:='hall';
  end if;
  insert into public.admin_alerts(kind,record_id) values(k,new.id) on conflict(kind,record_id) do nothing;
  return new;
end $$;
revoke all on function public.queue_admin_activity_alert() from public,anon,authenticated;
drop trigger if exists queue_paid_order_alert on public.orders;
create trigger queue_paid_order_alert after insert or update on public.orders for each row execute function public.queue_admin_activity_alert();
drop trigger if exists queue_reservation_alert on public.table_reservations;
create trigger queue_reservation_alert after insert on public.table_reservations for each row execute function public.queue_admin_activity_alert();
drop trigger if exists queue_hall_alert on public.hall_enquiries;
create trigger queue_hall_alert after insert on public.hall_enquiries for each row execute function public.queue_admin_activity_alert();

create or replace function public.queue_admin_push_deliveries()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.admin_push_deliveries(alert_id,subscription_id)
    select new.id,s.id from public.admin_push_subscriptions s join public.admin_profiles p on p.user_id=s.user_id
    where p.is_active and p.session_version=s.session_version and s.expires_at>now()
      and (new.kind='order' or p.role in ('owner','admin','manager','viewer'));
  return new;
end $$;
revoke all on function public.queue_admin_push_deliveries() from public,anon,authenticated;
drop trigger if exists queue_push_for_admin_alert on public.admin_alerts;
create trigger queue_push_for_admin_alert after insert on public.admin_alerts for each row execute function public.queue_admin_push_deliveries();

create or replace function public.pending_admin_alerts(p_actor_user_id uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select coalesce(jsonb_agg(item order by created_at),'[]'::jsonb) from (
    select a.created_at,jsonb_build_object('id',a.id,'kind',a.kind,'recordId',a.record_id,'createdAt',a.created_at,
      'title',case a.kind when 'order' then 'New paid food order' when 'reservation' then 'New table booking' else 'New hall enquiry' end,
      'href',case a.kind when 'order' then '/admin/orders/'||a.record_id when 'reservation' then '/admin/reservations' else '/admin/hall-enquiries' end,
      'canAcknowledge',p.role in ('owner','admin','manager') or (p.role='kitchen' and a.kind='order')) as item
    from public.admin_alerts a join public.admin_profiles p on p.user_id=p_actor_user_id and p.is_active
    where a.acknowledged_at is null and public.admin_alert_is_actionable(a.kind,a.record_id)
      and (a.kind='order' or p.role in ('owner','admin','manager','viewer'))
    order by a.created_at limit 100
  ) pending;
$$;
revoke all on function public.pending_admin_alerts(uuid) from public,anon,authenticated;
grant execute on function public.pending_admin_alerts(uuid) to service_role;

create or replace function public.acknowledge_admin_alert(p_actor_user_id uuid,p_alert_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare actor public.admin_profiles%rowtype; affected integer;
begin
  select * into actor from public.admin_profiles where user_id=p_actor_user_id and is_active;
  if not found then return false; end if;
  update public.admin_alerts set acknowledged_at=now(),acknowledged_by=p_actor_user_id
    where id=p_alert_id and acknowledged_at is null and (actor.role in ('owner','admin','manager') or (actor.role='kitchen' and kind='order'));
  get diagnostics affected=row_count;
  if affected=0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata)
    values(actor.user_id,actor.email,actor.role,'alert.acknowledged','admin_alert',p_alert_id::text,'{}'::jsonb);
  return true;
end $$;
revoke all on function public.acknowledge_admin_alert(uuid,uuid) from public,anon,authenticated;
grant execute on function public.acknowledge_admin_alert(uuid,uuid) to service_role;

create or replace function public.save_admin_push_subscription(p_id text,p_actor_user_id uuid,p_session_version integer,p_session_hash text,p_subscription jsonb,p_expires_at timestamptz)
returns boolean language plpgsql security definer set search_path=public as $$
declare affected integer;
begin
  if not exists(select 1 from public.admin_profiles where user_id=p_actor_user_id and is_active and session_version=p_session_version)
    or p_id !~ '^[a-f0-9]{64}$' or p_session_hash !~ '^[a-f0-9]{64}$' or p_expires_at<=now() or p_expires_at>now()+interval '30 days 1 minute' then return false; end if;
  -- Bound devices per identity. Existing-device renewals do not consume a slot.
  perform pg_advisory_xact_lock(hashtext(p_actor_user_id::text));
  if not exists(select 1 from public.admin_push_subscriptions where id=p_id) and (select count(*) from public.admin_push_subscriptions where user_id=p_actor_user_id and expires_at>now())>=20 then return false; end if;
  insert into public.admin_push_subscriptions(id,user_id,session_version,session_hash,subscription,expires_at)
    values(p_id,p_actor_user_id,p_session_version,p_session_hash,p_subscription,p_expires_at)
    on conflict(id) do update set user_id=excluded.user_id,session_version=excluded.session_version,session_hash=excluded.session_hash,subscription=excluded.subscription,expires_at=excluded.expires_at,updated_at=now()
    where admin_push_subscriptions.user_id=p_actor_user_id or admin_push_subscriptions.expires_at<=now();
  get diagnostics affected=row_count;
  return affected>0;
end $$;
revoke all on function public.save_admin_push_subscription(text,uuid,integer,text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.save_admin_push_subscription(text,uuid,integer,text,jsonb,timestamptz) to service_role;

create or replace function public.remove_admin_push_subscriptions(p_actor_user_id uuid,p_session_hash text)
returns void language sql security definer set search_path=public as $$
  delete from public.admin_push_subscriptions where user_id=p_actor_user_id and session_hash=p_session_hash;
$$;
revoke all on function public.remove_admin_push_subscriptions(uuid,text) from public,anon,authenticated;
grant execute on function public.remove_admin_push_subscriptions(uuid,text) to service_role;

create or replace function public.get_admin_push_subscription(p_id text,p_actor_user_id uuid,p_session_hash text)
returns jsonb language sql stable security definer set search_path=public as $$
  select s.subscription from public.admin_push_subscriptions s join public.admin_profiles p on p.user_id=s.user_id
    where s.id=p_id and s.user_id=p_actor_user_id and s.session_hash=p_session_hash
      and s.expires_at>now() and p.is_active and p.session_version=s.session_version;
$$;
revoke all on function public.get_admin_push_subscription(text,uuid,text) from public,anon,authenticated;
grant execute on function public.get_admin_push_subscription(text,uuid,text) to service_role;

create or replace function public.claim_admin_push_deliveries()
returns jsonb language plpgsql security definer set search_path=public as $$
declare result jsonb;
begin
  delete from public.admin_push_subscriptions where expires_at<now()-interval '1 day';
  delete from public.admin_alerts where created_at<now()-interval '30 days' and acknowledged_at is not null;
  with candidates as (
    select d.alert_id,d.subscription_id from public.admin_push_deliveries d
    join public.admin_alerts a on a.id=d.alert_id
    join public.admin_push_subscriptions s on s.id=d.subscription_id
    join public.admin_profiles p on p.user_id=s.user_id
    where d.delivered_at is null and d.attempts<8 and d.available_at<=now() and (d.leased_until is null or d.leased_until<=now())
      and a.acknowledged_at is null and a.created_at>now()-interval '24 hours' and public.admin_alert_is_actionable(a.kind,a.record_id)
      and p.is_active and p.session_version=s.session_version and s.expires_at>now()
      and (a.kind='order' or p.role in ('owner','admin','manager','viewer'))
    order by a.created_at limit 20 for update of d skip locked
  ), claimed as (
    update public.admin_push_deliveries d set attempts=attempts+1,lease_token=gen_random_uuid(),leased_until=now()+interval '2 minutes'
    from candidates c where d.alert_id=c.alert_id and d.subscription_id=c.subscription_id returning d.*
  ) select coalesce(jsonb_agg(jsonb_build_object('alertId',c.alert_id,'subscriptionId',c.subscription_id,'leaseToken',c.lease_token,'subscription',s.subscription)),'[]'::jsonb)
    into result from claimed c join public.admin_push_subscriptions s on s.id=c.subscription_id;
  return result;
end $$;
revoke all on function public.claim_admin_push_deliveries() from public,anon,authenticated;
grant execute on function public.claim_admin_push_deliveries() to service_role;

create or replace function public.complete_admin_push_delivery(p_alert_id uuid,p_subscription_id text,p_lease_token uuid,p_success boolean,p_expired boolean default false)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not exists(select 1 from public.admin_push_deliveries where alert_id=p_alert_id and subscription_id=p_subscription_id and lease_token=p_lease_token) then return; end if;
  if p_expired then delete from public.admin_push_subscriptions where id=p_subscription_id; return; end if;
  update public.admin_push_deliveries set delivered_at=case when p_success then now() else null end,
    available_at=now()+make_interval(secs=>least(3600,30*power(2,attempts)::integer)),leased_until=null,lease_token=null
    where alert_id=p_alert_id and subscription_id=p_subscription_id and lease_token=p_lease_token;
end $$;
revoke all on function public.complete_admin_push_delivery(uuid,text,uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.complete_admin_push_delivery(uuid,text,uuid,boolean,boolean) to service_role;

-- Recover recent actionable records when enabling alerts on an existing restaurant.
insert into public.admin_alerts(kind,record_id,created_at)
select 'order',id,created_at from public.orders where created_at>now()-interval '24 hours' and public.admin_alert_is_actionable('order',id)
union all select 'reservation',id,created_at from public.table_reservations where created_at>now()-interval '24 hours' and public.admin_alert_is_actionable('reservation',id)
union all select 'hall',id,created_at from public.hall_enquiries where created_at>now()-interval '24 hours' and public.admin_alert_is_actionable('hall',id)
on conflict(kind,record_id) do nothing;
create or replace function public.admin_alerts_health()
returns boolean language sql stable security definer set search_path=public as $$
  select to_regclass('public.admin_alerts') is not null
    and to_regclass('public.admin_push_subscriptions') is not null
    and to_regclass('public.admin_push_deliveries') is not null
    and exists(select 1 from pg_trigger where tgrelid='public.orders'::regclass and tgname='queue_paid_order_alert' and tgenabled='O')
    and exists(select 1 from pg_trigger where tgrelid='public.table_reservations'::regclass and tgname='queue_reservation_alert' and tgenabled='O')
    and exists(select 1 from pg_trigger where tgrelid='public.hall_enquiries'::regclass and tgname='queue_hall_alert' and tgenabled='O');
$$;
revoke all on function public.admin_alerts_health() from public,anon,authenticated;
grant execute on function public.admin_alerts_health() to service_role;
insert into public.app_schema_versions(version,description) values('2026-10-26-admin-alerts-push-v1','Durable staff alerts, audited acknowledgement and leased push delivery') on conflict(version) do nothing;
commit;

-- Apply the revised weekly timetable once. Preserve every dated exception.
-- Explicit business change: replaces the weekly pattern, including staff edits.
-- Re-running this migration will not overwrite subsequent admin changes.
begin;
update public.restaurant_schedule
set data = jsonb_set(data, '{weekly}', '[{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":true,"opens":"","closes":"","secondOpens":"","secondCloses":""},{"closed":false,"opens":"16:00","closes":"21:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"}]'::jsonb),
    revision = revision + 1,
    updated_at = now()
where id = 1 and not exists (
  select 1 from public.app_schema_versions where version = '2026-12-16-service-hours-v1'
);
insert into public.app_schema_versions(version, description)
values ('2026-12-16-service-hours-v1', 'Tuesday 16-21, Wednesday 12:30-21, Thursday-Sunday 12:30-21 and 21-23:30; Monday closed')
on conflict (version) do nothing;
commit;

-- Booking integrity: exact concurrent capacity, safe retries and current rules.
begin;
alter table public.table_reservations add column if not exists request_key_hash text;
alter table public.table_reservations add column if not exists request_fingerprint text;
create unique index if not exists reservation_request_key_idx on public.table_reservations(request_key_hash) where request_key_hash is not null;

create or replace function public.reservation_peak_occupancy(p_date date,p_start time,p_end time,p_exclude text default null)
returns integer language sql stable security definer set search_path=public as $$
  select coalesce(max(occupied),0)::integer from (
    select sum(delta) over(order by at) as occupied from (
      select at,sum(delta) as delta from (
        select greatest(start_time,p_start) as at,party_size as delta
        from public.table_reservations where booking_date=p_date and status='confirmed' and deleted_at is null
          and id is distinct from p_exclude and start_time<p_end and end_time>p_start
        union all
        select least(end_time,p_end) as at,-party_size as delta
        from public.table_reservations where booking_date=p_date and status='confirmed' and deleted_at is null
          and id is distinct from p_exclude and start_time<p_end and end_time>p_start
      ) events group by at
    ) grouped
  ) occupancy;
$$;
revoke all on function public.reservation_peak_occupancy(date,time,time,text) from public;
grant execute on function public.reservation_peak_occupancy(date,time,time,text) to service_role;

create or replace function public.reservation_public_result(r public.table_reservations)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,
    'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),
    'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,
    'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
$$;
revoke all on function public.reservation_public_result(public.table_reservations) from public;
grant execute on function public.reservation_public_result(public.table_reservations) to service_role;

create or replace function public.validate_public_sitting(p_data jsonb,s public.restaurant_booking_settings)
returns void language plpgsql security definer set search_path=public as $$
declare requested_date date := (p_data->>'bookingDate')::date; start_at time := (p_data->>'startTime')::time;
  end_at time := (p_data->>'endTime')::time; local_now timestamp := now() at time zone 'Europe/London';
  config jsonb; hours jsonb; availability jsonb; first_open time; first_close time; second_open time; second_close time;
begin
  if requested_date < local_now::date or requested_date > local_now::date + s.advance_days
    or requested_date + start_at <= local_now or requested_date + start_at < local_now + make_interval(mins=>s.minimum_lead_minutes)
    or start_at<s.first_sitting or start_at>s.last_sitting
    or mod(extract(epoch from (start_at-s.first_sitting))::integer,s.slot_minutes*60)<>0
    or end_at-start_at<>make_interval(mins=>s.sitting_minutes) then raise exception 'BOOKING_CHANGED'; end if;
  select data into config from public.restaurant_schedule where id=1 for share;
  select item into hours from jsonb_array_elements(config->'exceptions') item where item->>'date'=requested_date::text limit 1;
  if hours is null then hours := config->'weekly'->extract(dow from requested_date)::integer; end if;
  if hours is null or coalesce((hours->>'closed')::boolean,false) or hours->>'mode'='closed' then raise exception 'BOOKING_CHANGED'; end if;
  first_open := nullif(hours->>'opens','')::time; first_close := nullif(hours->>'closes','')::time;
  second_open := nullif(hours->>'secondOpens','')::time; second_close := nullif(hours->>'secondCloses','')::time;
  if not coalesce((start_at>=first_open and start_at<first_close and end_at<=first_close)
    or (start_at>=second_open and start_at<second_close and end_at<=second_close)
    or (first_close=second_open and start_at>=first_open and start_at<second_close and end_at<=second_close),false)
    then raise exception 'BOOKING_CHANGED'; end if;
  select data into availability from public.service_availability where id=1 for share;
  if availability is null or availability->'channels'->'table'->>'enabled'='false'
    or exists(select 1 from jsonb_array_elements(availability->'closures') item
      where item->'channels' ? 'table' and item->>'startsAt'<=to_char(local_now,'YYYY-MM-DD"T"HH24:MI')
        and item->>'endsAt'>to_char(local_now,'YYYY-MM-DD"T"HH24:MI')) then raise exception 'BOOKING_DISABLED'; end if;
end $$;
revoke all on function public.validate_public_sitting(jsonb,public.restaurant_booking_settings) from public;
grant execute on function public.validate_public_sitting(jsonb,public.restaurant_booking_settings) to service_role;

create or replace function public.guard_reservation_capacity()
returns trigger language plpgsql security definer set search_path=public as $$
declare capacity_limit integer;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  if tg_op='UPDATE' and old.deleted_at is null and new.deleted_at is not null and old.status='confirmed' then raise exception 'CANCEL_FIRST'; end if;
  if new.status='confirmed' and new.deleted_at is null then
    select capacity into capacity_limit from public.restaurant_booking_settings where id=1;
    if capacity_limit is null or public.reservation_peak_occupancy(new.booking_date,new.start_time,new.end_time,new.id)+new.party_size>capacity_limit then raise exception 'CAPACITY_EXCEEDED'; end if;
  end if;
  return new;
end $$;
revoke all on function public.guard_reservation_capacity() from public;
drop trigger if exists reservation_capacity_guard on public.table_reservations;
create trigger reservation_capacity_guard before insert or update on public.table_reservations for each row execute function public.guard_reservation_capacity();

create or replace function public.guard_booking_settings()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  if new.maximum_party_size>new.capacity or new.last_sitting-time '00:00'+make_interval(mins=>new.sitting_minutes)>=interval '24 hours' then raise exception 'BOOKING_CHANGED'; end if;
  if tg_op='UPDATE' and new.capacity<old.capacity and exists(
    select 1 from public.table_reservations where booking_date>=(now() at time zone 'Europe/London')::date
    and status='confirmed' and deleted_at is null group by booking_date
    having public.reservation_peak_occupancy(booking_date,time '00:00',time '24:00',null)>new.capacity
  ) then raise exception 'CAPACITY_BELOW_EXISTING_BOOKINGS'; end if;
  return new;
end $$;
revoke all on function public.guard_booking_settings() from public;
drop trigger if exists booking_settings_guard on public.restaurant_booking_settings;
create trigger booking_settings_guard before insert or update on public.restaurant_booking_settings for each row execute function public.guard_booking_settings();

create or replace function public.create_table_reservation(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.restaurant_booking_settings%rowtype; r public.table_reservations%rowtype; occupied integer; request_hash text; fingerprint text;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  if p_data ? 'requestKey' then
    if p_data->>'requestKey' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then raise exception 'REQUEST_CONFLICT'; end if;
    request_hash := encode(sha256(convert_to(lower(p_data->>'requestKey'),'UTF8')),'hex');
    fingerprint := encode(sha256(convert_to((p_data - 'requestKey')::text,'UTF8')),'hex');
    select * into r from public.table_reservations where request_key_hash=request_hash;
    if found then
      if r.request_fingerprint is distinct from fingerprint then raise exception 'REQUEST_CONFLICT'; end if;
      if r.deleted_at is not null or r.status <> 'confirmed' then raise exception 'REQUEST_ALREADY_CANCELLED'; end if;
      return public.reservation_public_result(r);
    end if;
  end if;
  select * into s from public.restaurant_booking_settings where id = 1;
  if s.id is null then raise exception 'BOOKING_DISABLED'; end if;
  if not s.booking_enabled then raise exception 'BOOKING_DISABLED'; end if;
  if (p_data->>'partySize')::integer < s.minimum_party_size or (p_data->>'partySize')::integer > s.maximum_party_size then raise exception 'INVALID_PARTY_SIZE'; end if;
  if (p_data->>'endTime')::time <= (p_data->>'startTime')::time then raise exception 'INVALID_TIME'; end if;
  perform public.validate_public_sitting(p_data, s);
  perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
  occupied := public.reservation_peak_occupancy((p_data->>'bookingDate')::date,(p_data->>'startTime')::time,(p_data->>'endTime')::time,null);
  if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  insert into public.table_reservations (id, reference, name, email, phone, booking_date, start_time, end_time, party_size, occasion, accessibility_needs, dietary_requirements, notes)
  values ('res_' || replace(gen_random_uuid()::text, '-', ''), 'MC-TABLE-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), left(p_data->>'name',100), lower(left(p_data->>'email',160)), left(p_data->>'phone',40), (p_data->>'bookingDate')::date, (p_data->>'startTime')::time, (p_data->>'endTime')::time, (p_data->>'partySize')::integer, left(coalesce(p_data->>'occasion',''),80), left(coalesce(p_data->>'accessibilityNeeds',''),400), left(coalesce(p_data->>'dietaryRequirements',''),400), left(coalesce(p_data->>'notes',''),600)) returning * into r;
  if request_hash is not null then
    update public.table_reservations set request_key_hash=request_hash, request_fingerprint=fingerprint where id=r.id;
  end if;
  return public.reservation_public_result(r);
end $$;

create or replace function public.admin_create_table_reservation(p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.table_reservations%rowtype; s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text; occupied integer;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  select * into s from public.restaurant_booking_settings where id=1;
  if p_data->>'status' not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  if (p_data->>'partySize')::integer not between 1 and 100 or (p_data->>'endTime')::time <= (p_data->>'startTime')::time then return null; end if;
  if p_data->>'status'='confirmed' then
    perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
    occupied := public.reservation_peak_occupancy((p_data->>'bookingDate')::date,(p_data->>'startTime')::time,(p_data->>'endTime')::time,null);
    if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  end if;
  insert into public.table_reservations(id,reference,status,name,email,phone,booking_date,start_time,end_time,party_size,occasion,accessibility_needs,dietary_requirements,notes,admin_notes)
  values(left(p_data->>'id',80),left(p_data->>'reference',40),p_data->>'status',left(p_data->>'name',100),lower(left(p_data->>'email',160)),left(p_data->>'phone',40),(p_data->>'bookingDate')::date,(p_data->>'startTime')::time,(p_data->>'endTime')::time,(p_data->>'partySize')::integer,left(coalesce(p_data->>'occasion',''),80),left(coalesce(p_data->>'accessibilityNeeds',''),400),left(coalesce(p_data->>'dietaryRequirements',''),400),left(coalesce(p_data->>'notes',''),600),left(coalesce(p_data->>'adminNotes',''),1000)) returning * into r;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.created','table_reservation',r.id,jsonb_build_object('status',r.status,'reference',r.reference));
  return jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
end $$;

create or replace function public.admin_update_table_reservation(p_reservation_id text,p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.table_reservations%rowtype; s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text; occupied integer;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  if p_data ? 'expectedUpdatedAt' then
    select * into r from public.table_reservations where id=p_reservation_id and deleted_at is null for update;
    if r.id is null then return null; end if;
    if r.updated_at is distinct from (p_data->>'expectedUpdatedAt')::timestamptz then raise exception 'BOOKING_CHANGED'; end if;
  end if;
  select * into s from public.restaurant_booking_settings where id=1;
  if p_data->>'status' not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  if (p_data->>'partySize')::integer not between 1 and 100 or (p_data->>'endTime')::time <= (p_data->>'startTime')::time then return null; end if;
  if p_data->>'status'='confirmed' then
    perform pg_advisory_xact_lock(hashtext(p_data->>'bookingDate'));
    occupied := public.reservation_peak_occupancy((p_data->>'bookingDate')::date,(p_data->>'startTime')::time,(p_data->>'endTime')::time,p_reservation_id);
    if occupied + (p_data->>'partySize')::integer > s.capacity then raise exception 'CAPACITY_EXCEEDED'; end if;
  end if;
  update public.table_reservations set status=p_data->>'status',name=left(p_data->>'name',100),email=lower(left(p_data->>'email',160)),phone=left(p_data->>'phone',40),booking_date=(p_data->>'bookingDate')::date,start_time=(p_data->>'startTime')::time,end_time=(p_data->>'endTime')::time,party_size=(p_data->>'partySize')::integer,occasion=left(coalesce(p_data->>'occasion',''),80),accessibility_needs=left(coalesce(p_data->>'accessibilityNeeds',''),400),dietary_requirements=left(coalesce(p_data->>'dietaryRequirements',''),400),notes=left(coalesce(p_data->>'notes',''),600),admin_notes=left(coalesce(p_data->>'adminNotes',''),1000),updated_at=now() where id=p_reservation_id and deleted_at is null returning * into r;
  if r.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.updated','table_reservation',r.id,jsonb_build_object('status',r.status,'fullRecord',true));
  return jsonb_build_object('id',r.id,'reference',r.reference,'createdAt',r.created_at,'updatedAt',r.updated_at,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'occasion',r.occasion,'accessibilityNeeds',r.accessibility_needs,'dietaryRequirements',r.dietary_requirements,'notes',r.notes,'adminNotes',r.admin_notes);
end $$;

create or replace function public.update_table_reservation(p_reservation_id text, p_status text, p_admin_notes text, p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r public.table_reservations%rowtype; actor_email text; actor_role text;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  if p_status not in ('confirmed','cancelled','completed','no_show') then return null; end if;
  update public.table_reservations set status=p_status, admin_notes=left(coalesce(p_admin_notes,''),1000), updated_at=now() where id=p_reservation_id and deleted_at is null returning * into r;
  if r.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.updated','table_reservation',r.id,jsonb_build_object('status',p_status));
  return jsonb_build_object('id',r.id,'reference',r.reference,'status',r.status,'name',r.name,'email',r.email,'phone',r.phone,'bookingDate',r.booking_date,'startTime',to_char(r.start_time,'HH24:MI'),'endTime',to_char(r.end_time,'HH24:MI'),'partySize',r.party_size,'adminNotes',r.admin_notes);
end $$;

create or replace function public.admin_delete_table_reservation(p_reservation_id text,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare actor_email text; actor_role text; affected integer;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin');
  if not found then return false; end if;
  update public.table_reservations set deleted_at=now(),deleted_by=p_actor_user_id,updated_at=now() where id=p_reservation_id and deleted_at is null;
  get diagnostics affected = row_count;
  if affected=0 then return false; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'reservation.deleted','table_reservation',p_reservation_id,jsonb_build_object('retained',true));
  return true;
end $$;

create or replace function public.update_restaurant_booking_settings(p_settings jsonb, p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.restaurant_booking_settings%rowtype; actor_email text; actor_role text;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found then return null; end if;
  update public.restaurant_booking_settings set capacity=(p_settings->>'capacity')::integer,sitting_minutes=(p_settings->>'sittingMinutes')::integer,slot_minutes=(p_settings->>'slotMinutes')::integer,minimum_party_size=(p_settings->>'minimumPartySize')::integer,maximum_party_size=(p_settings->>'maximumPartySize')::integer,first_sitting=(p_settings->>'firstSitting')::time,last_sitting=(p_settings->>'lastSitting')::time,minimum_lead_minutes=(p_settings->>'minimumLeadMinutes')::integer,advance_days=(p_settings->>'advanceDays')::integer,booking_enabled=(p_settings->>'bookingEnabled')::boolean,updated_at=now() where id=1 returning * into s;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'booking.settings.updated','booking_settings','1',p_settings);
  return p_settings;
end $$;

create or replace function public.admin_update_hall_enquiry(p_enquiry_id text,p_data jsonb,p_actor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare h public.hall_enquiries%rowtype; actor_email text; actor_role text;
begin
  perform pg_advisory_xact_lock(hashtext('restaurant-booking-capacity'));
  select email,role into actor_email,actor_role from public.admin_profiles where user_id=p_actor_user_id and is_active and role in ('owner','admin','manager');
  if not found or p_data->>'status' not in ('new','contacted','approved','declined') then return null; end if;
  if p_data ? 'expectedUpdatedAt' then
    select * into h from public.hall_enquiries where id=p_enquiry_id and deleted_at is null for update;
    if h.id is null then return null; end if;
    if h.updated_at is distinct from (p_data->>'expectedUpdatedAt')::timestamptz then raise exception 'BOOKING_CHANGED'; end if;
  end if;
  update public.hall_enquiries set status=p_data->>'status',name=left(p_data->>'name',100),email=lower(left(p_data->>'email',160)),phone=left(p_data->>'phone',40),preferred_date=(p_data->>'preferredDate')::date,preferred_time=left(coalesce(p_data->>'preferredTime',''),40),alternative_date=nullif(p_data->>'alternativeDate','')::date,guest_count=nullif(p_data->>'guestCount','')::integer,occasion=left(coalesce(p_data->>'occasion',''),100),message=left(p_data->>'message',1000),contact_preference=case when p_data->>'contactPreference'='email' then 'email' else 'phone' end,admin_notes=left(coalesce(p_data->>'adminNotes',''),1000),updated_at=now() where id=p_enquiry_id and deleted_at is null returning * into h;
  if h.id is null then return null; end if;
  insert into public.admin_audit_log(actor_user_id,actor_email,actor_role,action,target_type,target_id,metadata) values(p_actor_user_id,actor_email,actor_role,'hall.enquiry.updated','hall_enquiry',h.id,jsonb_build_object('status',h.status,'fullRecord',true));
  return jsonb_build_object('id',h.id,'reference',h.reference,'createdAt',h.created_at,'updatedAt',h.updated_at,'status',h.status,'name',h.name,'email',h.email,'phone',h.phone,'preferredDate',h.preferred_date,'preferredTime',h.preferred_time,'alternativeDate',coalesce(h.alternative_date::text,''),'guestCount',h.guest_count,'occasion',h.occasion,'message',h.message,'contactPreference',h.contact_preference,'adminNotes',h.admin_notes);
end $$;

create or replace function public.guard_hall_commitment_deletion()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null and old.status='approved' then raise exception 'CANCEL_FIRST'; end if;
  return new;
end $$;
revoke all on function public.guard_hall_commitment_deletion() from public;
drop trigger if exists hall_commitment_deletion_guard on public.hall_enquiries;
create trigger hall_commitment_deletion_guard before update on public.hall_enquiries for each row execute function public.guard_hall_commitment_deletion();

insert into public.app_schema_versions(version,description) values('2026-12-16-booking-integrity-v1','Atomic reservation capacity, safe public retries and current calendar rules') on conflict(version) do nothing;
commit;
