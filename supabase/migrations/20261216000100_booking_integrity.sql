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
