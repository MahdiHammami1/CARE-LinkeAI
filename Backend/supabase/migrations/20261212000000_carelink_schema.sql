-- =====================================================================
-- CareLink AI — Supabase schema, RLS, secure functions, storage, realtime
-- Mirrors Frontend/src/lib/types.ts and the demo backend (local.ts) 1:1.
-- All state-changing booking logic runs in SECURITY DEFINER functions
-- (single transaction each); tables expose read access through RLS only.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
#variable_conflict use_column
begin new.updated_at := now(); return new; end $$;

create or replace function public.haversine_km(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 2 * 6371 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('patient','nurse','admin')),
  full_name text not null check (char_length(full_name) between 2 and 120),
  phone text not null default '' check (char_length(phone) <= 30),
  email text not null,
  avatar_url text,
  language text not null default 'fr' check (language in ('fr','en','ar')),
  account_status text not null default 'active' check (account_status in ('active','suspended')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.profiles(role);

create table public.patients (
  id uuid primary key references public.profiles(id) on delete cascade,
  address text not null check (char_length(address) between 5 and 300),
  city text not null,
  lat float8 not null check (lat between -90 and 90),
  lng float8 not null check (lng between -180 and 180),
  gender text not null default 'unspecified' check (gender in ('female','male','unspecified')),
  birth_year int check (birth_year between 1900 and 2100),
  created_at timestamptz not null default now()
);

create table public.nurses (
  id uuid primary key references public.profiles(id) on delete cascade,
  bio text not null default '' check (char_length(bio) <= 2000),
  years_experience int not null default 0 check (years_experience between 0 and 60),
  gender text not null check (gender in ('female','male')),
  languages text[] not null default '{}',
  communication_methods text[] not null default '{}',
  accessibility_skills text[] not null default '{}',
  sign_language boolean not null default false,
  qualifications text[] not null default '{}',
  verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected')),
  verification_note text,
  is_online boolean not null default false,
  service_radius_km int not null default 15 check (service_radius_km between 1 and 100),
  base_lat float8 not null,
  base_lng float8 not null,
  city text not null,
  rating_avg numeric(2,1) not null default 0,
  rating_count int not null default 0,
  prices jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.nurses(verification_status, is_online);
create index on public.nurses(city);

create table public.services (
  id text primary key,
  slug text not null unique,
  name_fr text not null, name_en text not null, name_ar text not null,
  icon text not null default 'Plus',
  avg_price numeric(8,3) not null,
  min_price numeric(8,3) not null,
  max_price numeric(8,3) not null,
  duration_min int not null default 45 check (duration_min > 0),
  requires_prescription boolean not null default false,
  active boolean not null default true,
  sort_order int not null default 99,
  check (min_price > 0 and min_price <= avg_price and avg_price <= max_price)
);

create table public.nurse_specialties (
  id uuid primary key default gen_random_uuid(),
  nurse_id uuid not null references public.nurses(id) on delete cascade,
  service_id text not null references public.services(id),
  unique (nurse_id, service_id)
);

create table public.nurse_documents (
  id uuid primary key default gen_random_uuid(),
  nurse_id uuid not null references public.nurses(id) on delete cascade,
  kind text not null check (kind in ('id_card','diploma','license','other')),
  file_name text not null,
  file_path text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create index on public.nurse_documents(nurse_id);

create table public.nurse_availability (
  id uuid primary key default gen_random_uuid(),
  nurse_id uuid not null references public.nurses(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  start_time text not null check (start_time ~ '^\d{2}:\d{2}$'),
  end_time text not null check (end_time ~ '^\d{2}:\d{2}$'),
  check (start_time < end_time)
);
create index on public.nurse_availability(nurse_id);

create table public.accessibility_preferences (
  id uuid not null default gen_random_uuid(),
  user_id uuid primary key references public.profiles(id) on delete cascade,
  modes text[] not null default '{}',
  font_scale numeric(3,2) not null default 1 check (font_scale between 0.8 and 2),
  preferred_communication text not null default 'text',
  share_with_nurse boolean not null default true,
  notes text not null default '' check (char_length(notes) <= 1000),
  updated_at timestamptz not null default now()
);

create table public.app_settings (
  id text primary key default 'global' check (id = 'global'),
  commission_rate numeric(4,3) not null default 0.1 check (commission_rate between 0 and 0.5),
  travel_fee_per_km numeric(6,3) not null default 0.5 check (travel_fee_per_km >= 0),
  free_travel_km numeric(6,2) not null default 5 check (free_travel_km >= 0),
  offer_expiry_minutes int not null default 60 check (offer_expiry_minutes between 5 and 1440),
  min_offer_ratio numeric(4,2) not null default 0.7 check (min_offer_ratio > 0 and min_offer_ratio < 1),
  max_offer_ratio numeric(4,2) not null default 2 check (max_offer_ratio > 1),
  ai_confidence_threshold numeric(3,2) not null default 0.7 check (ai_confidence_threshold between 0.3 and 0.99),
  ai_model_version text not null default 'not connected',
  matching_weights jsonb not null default '{"distance":0.2,"rating":0.2,"price":0.1,"accessibility":0.2,"communication":0.15,"continuity":0.1,"experience":0.05}'
);
insert into public.app_settings(id) values ('global') on conflict do nothing;

create sequence public.booking_ref_seq start 1001;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('CL-' || to_char(now(), 'YYYY') || '-' || nextval('public.booking_ref_seq')),
  patient_id uuid not null references public.patients(id),
  nurse_id uuid not null references public.nurses(id),
  service_id text not null references public.services(id),
  description text not null default '' check (char_length(description) <= 3000),
  address text not null check (char_length(address) between 5 and 300),
  lat float8 not null, lng float8 not null,
  scheduled_at timestamptz not null,
  is_immediate boolean not null default false,
  accessibility_requirements text[] not null default '{}',
  communication_method text not null default 'text',
  instructions text not null default '' check (char_length(instructions) <= 1000),
  attachments jsonb not null default '[]'::jsonb,
  estimated_price numeric(8,3) not null,
  current_price numeric(8,3) not null,
  agreed_price numeric(8,3),
  status text not null default 'pending' check (status in ('pending','negotiating','confirmed','on_the_way','arrived','in_progress','completed','cancelled','rejected','expired')),
  location_consent boolean not null default false,
  assisted boolean not null default false,
  patient_confirmed_at timestamptz,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (patient_id <> nurse_id),
  check (agreed_price is null or status not in ('pending','negotiating'))
);
create index on public.bookings(patient_id, created_at desc);
create index on public.bookings(nurse_id, status);
create index on public.bookings(status, expires_at);
create trigger bookings_touch before update on public.bookings for each row execute function public.touch_updated_at();

create table public.booking_offers (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  author_role text not null check (author_role in ('patient','nurse')),
  amount numeric(8,3) not null check (amount > 0),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'active' check (status in ('active','superseded','accepted','rejected','expired')),
  created_at timestamptz not null default now()
);
create index on public.booking_offers(booking_id, created_at);
-- Only ONE active offer per booking, enforced by the database
create unique index one_active_offer_per_booking on public.booking_offers(booking_id) where status = 'active';

create table public.booking_status_history (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  status text not null,
  actor_id uuid references public.profiles(id),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index on public.booking_status_history(booking_id, created_at);

create table public.nurse_locations (
  id uuid primary key default gen_random_uuid(),
  nurse_id uuid not null references public.nurses(id) on delete cascade,
  booking_id uuid not null unique references public.bookings(id) on delete cascade,
  lat float8 not null, lng float8 not null,
  updated_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete set null,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  nurse_id uuid not null references public.profiles(id) on delete cascade,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (patient_id, nurse_id)
);
create index on public.conversations(nurse_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id),
  kind text not null default 'text' check (kind in ('text','voice','image','document','sign','pictogram')),
  body text not null default '' check (char_length(body) <= 4000),
  attachment jsonb,
  ai_assisted boolean not null default false,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.messages(conversation_id, created_at);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  payer_id uuid not null references public.profiles(id),
  nurse_id uuid not null references public.profiles(id),
  amount numeric(8,3) not null check (amount > 0),
  commission numeric(8,3) not null check (commission >= 0),
  method text not null check (method in ('cash','online')),
  status text not null default 'paid' check (status in ('pending','paid','refunded')),
  receipt_no text not null unique,
  simulated boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index one_paid_payment_per_booking on public.payments(booking_id) where status = 'paid';
create index on public.payments(nurse_id, created_at);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  target_id uuid not null references public.profiles(id),
  direction text not null check (direction in ('patient_to_nurse','nurse_to_patient')),
  rating int not null check (rating between 1 and 5),
  criteria jsonb not null default '{}'::jsonb,
  comment text not null default '' check (char_length(comment) <= 1000),
  created_at timestamptz not null default now(),
  unique (booking_id, direction)
);
create index on public.reviews(target_id, direction);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id),
  reporter_role text not null check (reporter_role in ('patient','nurse','admin')),
  booking_id uuid references public.bookings(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  target_user_id uuid references public.profiles(id),
  category text not null check (category in ('behavior','accessibility','communication','pricing','cancellation','quality','safety','technical','other')),
  description text not null check (char_length(description) between 10 and 4000),
  attachments jsonb not null default '[]'::jsonb,
  status text not null default 'submitted' check (status in ('submitted','under_review','resolved','closed')),
  priority text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  responses jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.reports(status, created_at desc);
create trigger reports_touch before update on public.reports for each row execute function public.touch_updated_at();

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text not null default '/',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.notifications(user_id, read, created_at desc);

create table public.sign_language_vocabulary (
  id text primary key,
  key text not null unique,
  label_fr text not null, label_en text not null, label_ar text not null,
  description text not null default '',
  keywords text[] not null default '{}',
  language text not null default 'LST' check (language = 'LST'),
  category text not null default 'basic',
  pictogram text not null default '',
  video_url text,
  validation_status text not null default 'pending_validation' check (validation_status in ('validated','pending_validation','demo_placeholder')),
  created_at timestamptz not null default now(),
  check (validation_status <> 'validated' or video_url is not null)
);

-- Anonymised AI usage: never media, never text content.
create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('sign_to_text','speech_to_sign','transcribe','matching')),
  demo_mode boolean not null default true,
  confidence numeric(4,3) check (confidence between 0 and 1),
  success boolean not null,
  created_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.audit_logs(created_at desc);

-- ---------------------------------------------------------------------
-- Auth & role helpers
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and account_status = 'active')
$$;

create or replace function public.require_active() returns public.profiles language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles;
begin
  select * into p from profiles where id = auth.uid();
  if p.id is null then raise exception 'Not authenticated'; end if;
  if p.account_status = 'suspended' then raise exception 'Account suspended. Contact support.'; end if;
  return p;
end $$;

-- New auth user → profile. Public sign-up can only ever create patient or nurse.
create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r text := coalesce(new.raw_user_meta_data->>'role', 'patient');
begin
  if r not in ('patient','nurse') then r := 'patient'; end if;
  insert into profiles(id, role, full_name, phone, email)
  values (new.id, r, coalesce(nullif(new.raw_user_meta_data->>'full_name',''), split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'phone',''), new.email);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- Users cannot escalate privileges by editing their own rows.
create or replace function public.guard_profile_update() returns trigger language plpgsql as $$
#variable_conflict use_column
begin
  if auth.uid() is not null and not public.is_admin() then
    new.role := old.role; new.account_status := old.account_status; new.is_demo := old.is_demo; new.email := old.email;
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles for each row execute function public.guard_profile_update();

create or replace function public.guard_nurse_update() returns trigger language plpgsql as $$
#variable_conflict use_column
declare k text; s record;
begin
  if auth.uid() is not null and not public.is_admin() then
    new.verification_status := old.verification_status; new.verification_note := old.verification_note;
    new.rating_avg := old.rating_avg; new.rating_count := old.rating_count;
    if new.is_online and old.verification_status <> 'verified' then new.is_online := false; end if;
    -- price bounds; no accessibility surcharge can be encoded in prices
    for k in select jsonb_object_keys(new.prices) loop
      select * into s from services where id = k;
      if s.id is null or (new.prices->>k)::numeric < s.min_price or (new.prices->>k)::numeric > s.max_price then
        raise exception 'Price for % must be between % and %', k, s.min_price, s.max_price;
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger nurses_guard before update on public.nurses for each row execute function public.guard_nurse_update();

create or replace function public.push_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = public as $$
  insert into notifications(user_id, kind, title, body, link) values (p_user, p_kind, p_title, p_body, p_link)
$$;

create or replace function public.audit(p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}') returns void
language sql security definer set search_path = public as $$
  insert into audit_logs(actor_id, action, entity, entity_id, details) values (auth.uid(), p_action, p_entity, p_entity_id, p_details)
$$;

create or replace function public.shares_booking(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from bookings where (patient_id = a and nurse_id = b) or (patient_id = b and nurse_id = a))
      or exists (select 1 from conversations where (patient_id = a and nurse_id = b) or (patient_id = b and nurse_id = a))
$$;

-- ---------------------------------------------------------------------
-- Pricing (no surge, no accessibility/disability factor — by design)
-- ---------------------------------------------------------------------
create or replace function public.estimate_price(p_service text, p_nurse uuid, p_lat float8, p_lng float8,
  out total numeric, out min_price numeric, out max_price numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare s services; n nurses; st app_settings; base numeric; travel numeric;
begin
  select * into s from services where id = p_service;
  select * into n from nurses where id = p_nurse;
  select * into st from app_settings where id = 'global';
  base := coalesce((n.prices->>p_service)::numeric, s.avg_price);
  travel := round(greatest(0, haversine_km(p_lat, p_lng, n.base_lat, n.base_lng) - st.free_travel_km) * st.travel_fee_per_km);
  total := round(base + travel);
  min_price := greatest(s.min_price, floor(total * st.min_offer_ratio));
  max_price := greatest(s.max_price, ceil(total * st.max_offer_ratio));
end $$;

-- ---------------------------------------------------------------------
-- Secure RPC functions (each runs in one transaction)
-- ---------------------------------------------------------------------
create or replace function public.complete_registration(payload jsonb) returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); s text; d jsonb; ad record; i int;
begin
  if p.role = 'patient' then
    insert into patients(id, address, city, lat, lng, gender)
    values (p.id, payload->>'address', payload->>'city', (payload->>'lat')::float8, (payload->>'lng')::float8, coalesce(payload->>'gender','unspecified'));
  elsif p.role = 'nurse' then
    insert into nurses(id, bio, years_experience, gender, languages, communication_methods, accessibility_skills, sign_language, qualifications, base_lat, base_lng, city)
    values (p.id, coalesce(payload->>'bio',''), coalesce((payload->>'years_experience')::int,0), coalesce(payload->>'gender','female'),
      coalesce(array(select jsonb_array_elements_text(payload->'languages')), '{}'),
      coalesce(array(select jsonb_array_elements_text(payload->'communication_methods')), '{}'),
      coalesce(array(select jsonb_array_elements_text(payload->'accessibility_skills')), '{}'),
      coalesce((payload->>'sign_language')::boolean,false),
      coalesce(array(select jsonb_array_elements_text(payload->'qualifications')), '{}'),
      (payload->>'lat')::float8, (payload->>'lng')::float8, payload->>'city');
    for s in select jsonb_array_elements_text(coalesce(payload->'specialties','[]')) loop
      insert into nurse_specialties(nurse_id, service_id) values (p.id, s);
    end loop;
    for i in 1..5 loop insert into nurse_availability(nurse_id, weekday, start_time, end_time) values (p.id, i, '08:00', '17:00'); end loop;
    for d in select * from jsonb_array_elements(coalesce(payload->'documents','[]')) loop
      insert into nurse_documents(nurse_id, kind, file_name, file_path) values (p.id, d->>'kind', d->>'file_name', d->>'file_path');
    end loop;
    for ad in select id from profiles where role = 'admin' loop
      perform push_notify(ad.id, 'verification_request', 'New nurse verification', p.full_name, '/admin/nurses');
    end loop;
  else
    raise exception 'Invalid role';
  end if;
  if payload ? 'avatar_url' and payload->>'avatar_url' is not null then update profiles set avatar_url = payload->>'avatar_url' where id = p.id; end if;
  insert into accessibility_preferences(user_id, modes, preferred_communication, share_with_nurse, notes)
  values (p.id, coalesce(array(select jsonb_array_elements_text(payload->'accessibility_modes')), '{}'),
          coalesce(payload->>'preferred_communication','text'), coalesce((payload->>'share_with_nurse')::boolean, true), coalesce(payload->>'accessibility_notes',''))
  on conflict (user_id) do nothing;
  perform audit('registration_completed', 'profiles', p.id::text, jsonb_build_object('role', p.role));
  return true;
end $$;

create or replace function public.expire_stale_bookings() returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b record;
begin
  for b in update bookings set status = 'expired' where status in ('pending','negotiating') and expires_at < now() returning id loop
    update booking_offers set status = 'expired' where booking_id = b.id and status = 'active';
    insert into booking_status_history(booking_id, status, note) values (b.id, 'expired', 'Offer expired');
  end loop;
  return true;
end $$;

create or replace function public.create_booking(nurse_id uuid, service_id text, description text, address text, lat float8, lng float8,
  is_immediate boolean, scheduled_at timestamptz, accessibility_requirements text[], communication_method text, instructions text,
  attachments jsonb, proposed_price numeric, location_consent boolean, assisted boolean default false, note text default '')
returns public.bookings language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); n nurses; np profiles; s services; e record; b bookings; st app_settings; v_when timestamptz;
begin
  if p.role <> 'patient' then raise exception 'Only patients can create bookings'; end if;
  select * into n from nurses where id = create_booking.nurse_id;
  select * into np from profiles where id = create_booking.nurse_id;
  if n.id is null or n.verification_status <> 'verified' then raise exception 'This nurse is not verified yet and cannot accept bookings'; end if;
  if np.account_status <> 'active' then raise exception 'This nurse is not available'; end if;
  select * into s from services where id = create_booking.service_id and active;
  if s.id is null then raise exception 'Service unavailable'; end if;
  if not exists (select 1 from nurse_specialties ns where ns.nurse_id = n.id and ns.service_id = s.id) then raise exception 'This nurse does not provide this service'; end if;
  if s.requires_prescription and jsonb_array_length(coalesce(attachments,'[]')) = 0 then raise exception 'A prescription is required for this service'; end if;
  select * into e from estimate_price(s.id, n.id, lat, lng);
  if proposed_price < e.min_price or proposed_price > e.max_price then raise exception 'Proposed price must be between % and % TND', e.min_price, e.max_price; end if;
  v_when := case when is_immediate then now() else scheduled_at end;
  if not is_immediate and (v_when is null or v_when < now() - interval '1 minute') then raise exception 'Scheduled time must be in the future'; end if;
  select * into st from app_settings where id = 'global';
  insert into bookings(patient_id, nurse_id, service_id, description, address, lat, lng, scheduled_at, is_immediate, accessibility_requirements,
    communication_method, instructions, attachments, estimated_price, current_price, location_consent, assisted, expires_at)
  values (p.id, n.id, s.id, coalesce(description,''), address, lat, lng, v_when, is_immediate, coalesce(accessibility_requirements,'{}'),
    coalesce(communication_method,'text'), coalesce(instructions,''), coalesce(attachments,'[]'), e.total, proposed_price,
    coalesce(location_consent,false), coalesce(assisted,false), now() + make_interval(mins => st.offer_expiry_minutes))
  returning * into b;
  insert into booking_offers(booking_id, author_id, author_role, amount, note) values (b.id, p.id, 'patient', proposed_price, coalesce(note,''));
  insert into booking_status_history(booking_id, status, actor_id, note) values (b.id, 'pending', p.id, 'Request sent');
  insert into conversations(patient_id, nurse_id, booking_id) values (p.id, n.id, b.id)
    on conflict (patient_id, nurse_id) do update set booking_id = excluded.booking_id;
  perform push_notify(n.id, 'new_request', 'New care request', s.name_fr || ' — ' || proposed_price || ' TND', '/nurse/requests/' || b.id);
  perform audit('booking_created', 'bookings', b.id::text, jsonb_build_object('amount', proposed_price));
  return b;
end $$;

create or replace function public.booking_party(b public.bookings) returns text language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active();
begin
  if p.role = 'admin' then return 'admin'; end if;
  if b.patient_id = p.id then return 'patient'; end if;
  if b.nurse_id = p.id then return 'nurse'; end if;
  raise exception 'Not allowed: you are not a participant of this booking';
end $$;

create or replace function public.submit_offer(booking_id uuid, amount numeric, note text default '') returns public.booking_offers
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; r text; e record; o booking_offers; st app_settings; other uuid;
begin
  select * into b from bookings where id = submit_offer.booking_id for update;
  if b.id is null then raise exception 'Booking not found'; end if;
  r := booking_party(b);
  if r = 'admin' then raise exception 'Admins cannot negotiate'; end if;
  if b.status in ('pending','negotiating') and b.expires_at < now() then perform expire_stale_bookings(); raise exception 'This request has expired'; end if;
  if b.status not in ('pending','negotiating') then raise exception 'Negotiation is closed for this booking'; end if;
  select * into e from estimate_price(b.service_id, b.nurse_id, b.lat, b.lng);
  if amount < e.min_price or amount > e.max_price then raise exception 'Offer must be between % and % TND', e.min_price, e.max_price; end if;
  update booking_offers set status = 'superseded' where booking_offers.booking_id = b.id and status = 'active';
  insert into booking_offers(booking_id, author_id, author_role, amount, note) values (b.id, auth.uid(), r, amount, coalesce(note,'')) returning * into o;
  if b.status <> 'negotiating' then insert into booking_status_history(booking_id, status, actor_id, note) values (b.id, 'negotiating', auth.uid(), 'Counteroffer ' || amount || ' TND'); end if;
  select * into st from app_settings where id = 'global';
  update bookings set status = 'negotiating', current_price = amount, expires_at = now() + make_interval(mins => st.offer_expiry_minutes) where id = b.id;
  other := case when auth.uid() = b.patient_id then b.nurse_id else b.patient_id end;
  perform push_notify(other, 'new_offer', 'New price offer', amount || ' TND', case when r = 'patient' then '/nurse/requests/' else '/patient/bookings/' end || b.id);
  return o;
end $$;

create or replace function public.accept_offer(offer_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare o booking_offers; b bookings; r text; other uuid;
begin
  select * into o from booking_offers where id = offer_id for update;
  if o.id is null then raise exception 'Offer not found'; end if;
  select * into b from bookings where id = o.booking_id for update;
  r := booking_party(b);
  if r = 'admin' then raise exception 'Admins cannot accept offers'; end if;
  if b.status in ('pending','negotiating') and b.expires_at < now() then perform expire_stale_bookings(); raise exception 'This request has expired'; end if;
  if o.status <> 'active' then raise exception 'This offer is no longer active'; end if;
  if o.author_id = auth.uid() then raise exception 'You cannot accept your own offer'; end if;
  if b.status not in ('pending','negotiating') then raise exception 'Booking is not open for negotiation'; end if;
  update booking_offers set status = 'accepted' where id = o.id;
  update bookings set status = 'confirmed', agreed_price = o.amount, current_price = o.amount where id = b.id;
  insert into booking_status_history(booking_id, status, actor_id, note) values (b.id, 'confirmed', auth.uid(), 'Agreed price ' || o.amount || ' TND');
  other := case when auth.uid() = b.patient_id then b.nurse_id else b.patient_id end;
  perform push_notify(other, 'booking_confirmed', 'Booking confirmed', o.amount || ' TND', case when other = b.nurse_id then '/nurse/missions/' else '/patient/bookings/' end || b.id);
  perform audit('offer_accepted', 'bookings', b.id::text, jsonb_build_object('amount', o.amount));
  return true;
end $$;

create or replace function public.reject_booking(booking_id uuid, reason text default '') returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; r text;
begin
  select * into b from bookings where id = reject_booking.booking_id for update;
  r := booking_party(b);
  if b.status not in ('pending','negotiating') then raise exception 'Only open requests can be rejected'; end if;
  update booking_offers set status = 'rejected' where booking_offers.booking_id = b.id and status = 'active';
  update bookings set status = 'rejected' where id = b.id;
  insert into booking_status_history(booking_id, status, actor_id, note) values (b.id, 'rejected', auth.uid(), coalesce(reason,''));
  if r <> 'admin' then
    perform push_notify(case when r = 'patient' then b.nurse_id else b.patient_id end, 'booking_rejected', 'Request declined', '',
      case when r = 'patient' then '/nurse/requests/' else '/patient/bookings/' end || b.id);
  end if;
  return true;
end $$;

create or replace function public.cancel_booking(booking_id uuid, reason text default '') returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; r text; allowed text[];
begin
  select * into b from bookings where id = cancel_booking.booking_id for update;
  r := booking_party(b);
  allowed := case r when 'nurse' then array['pending','negotiating','confirmed']
                    when 'patient' then array['pending','negotiating','confirmed','on_the_way']
                    else array['pending','negotiating','confirmed','on_the_way','arrived','in_progress'] end;
  if not b.status = any(allowed) then raise exception 'This booking can no longer be cancelled'; end if;
  update booking_offers set status = 'rejected' where booking_offers.booking_id = b.id and status = 'active';
  update bookings set status = 'cancelled' where id = b.id;
  delete from nurse_locations where nurse_locations.booking_id = b.id;
  insert into booking_status_history(booking_id, status, actor_id, note) values (b.id, 'cancelled', auth.uid(), coalesce(reason,''));
  if auth.uid() <> b.patient_id then perform push_notify(b.patient_id, 'booking_cancelled', 'Booking cancelled', '', '/patient/bookings/' || b.id); end if;
  if auth.uid() <> b.nurse_id then perform push_notify(b.nurse_id, 'booking_cancelled', 'Booking cancelled', '', '/nurse/missions/' || b.id); end if;
  perform audit('booking_cancelled', 'bookings', b.id::text, jsonb_build_object('by', r));
  return true;
end $$;

-- Enforced transitions: confirmed → on_the_way → arrived → in_progress → completed (nurse only)
create or replace function public.update_booking_status(booking_id uuid, status text) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; nxt text;
begin
  select * into b from bookings where id = update_booking_status.booking_id for update;
  if booking_party(b) <> 'nurse' then raise exception 'Only the assigned nurse can update the mission status'; end if;
  nxt := case b.status when 'confirmed' then 'on_the_way' when 'on_the_way' then 'arrived' when 'arrived' then 'in_progress' when 'in_progress' then 'completed' end;
  if nxt is null or nxt <> update_booking_status.status then raise exception 'Invalid transition % → %', b.status, update_booking_status.status; end if;
  update bookings set status = nxt where id = b.id;
  insert into booking_status_history(booking_id, status, actor_id) values (b.id, nxt, auth.uid());
  perform push_notify(b.patient_id, 'status_' || nxt, 'Booking update', '', '/patient/bookings/' || b.id);
  if nxt in ('in_progress','completed') then delete from nurse_locations where nurse_locations.booking_id = b.id; end if;
  return true;
end $$;

create or replace function public.update_nurse_location(booking_id uuid, lat float8, lng float8) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings;
begin
  select * into b from bookings where id = update_nurse_location.booking_id;
  if booking_party(b) <> 'nurse' then raise exception 'Not allowed'; end if;
  if not b.location_consent then raise exception 'Patient did not consent to location sharing'; end if;
  if b.status not in ('on_the_way','arrived') then raise exception 'Location is shared only during the journey'; end if;
  insert into nurse_locations(booking_id, nurse_id, lat, lng) values (b.id, b.nurse_id, lat, lng)
  on conflict (booking_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
  return true;
end $$;

create or replace function public.confirm_completion(booking_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings;
begin
  select * into b from bookings where id = confirm_completion.booking_id for update;
  if booking_party(b) <> 'patient' then raise exception 'Only the patient can confirm completion'; end if;
  if b.status <> 'completed' then raise exception 'The nurse has not completed the intervention yet'; end if;
  update bookings set patient_confirmed_at = now() where id = b.id;
  perform push_notify(b.nurse_id, 'completion_confirmed', 'Patient confirmed completion', '', '/nurse/missions/' || b.id);
  return true;
end $$;

create or replace function public.pay_booking(booking_id uuid, method text) returns public.payments language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; st app_settings; pay payments;
begin
  select * into b from bookings where id = pay_booking.booking_id for update;
  if booking_party(b) <> 'patient' then raise exception 'Only the patient can pay'; end if;
  if b.status <> 'completed' or b.patient_confirmed_at is null then raise exception 'Confirm completion before paying'; end if;
  if method not in ('cash','online') then raise exception 'Invalid payment method'; end if;
  if exists (select 1 from payments where payments.booking_id = b.id and status = 'paid') then raise exception 'This booking is already paid'; end if;
  select * into st from app_settings where id = 'global';
  -- amount is ALWAYS the agreed price: no unilateral change after confirmation
  insert into payments(booking_id, payer_id, nurse_id, amount, commission, method, receipt_no, simulated)
  values (b.id, b.patient_id, b.nurse_id, b.agreed_price, round(b.agreed_price * st.commission_rate, 3), method,
          'RC-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), true)
  returning * into pay;
  perform push_notify(b.nurse_id, 'payment_received', 'Payment received (simulated)', b.agreed_price || ' TND — ' || method, '/nurse/missions/' || b.id);
  perform audit('payment_simulated', 'payments', pay.id::text, jsonb_build_object('amount', b.agreed_price, 'method', method));
  return pay;
end $$;

create or replace function public.submit_review(booking_id uuid, rating int, comment text default '', criteria jsonb default '{}') returns public.reviews
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare b bookings; r text; dir text; tgt uuid; rv reviews;
begin
  select * into b from bookings where id = submit_review.booking_id;
  r := booking_party(b);
  if r = 'admin' then raise exception 'Not allowed'; end if;
  if b.status <> 'completed' then raise exception 'You can rate only completed interventions'; end if;
  dir := case when r = 'patient' then 'patient_to_nurse' else 'nurse_to_patient' end;
  tgt := case when r = 'patient' then b.nurse_id else b.patient_id end;
  insert into reviews(booking_id, author_id, target_id, direction, rating, criteria, comment)
  values (b.id, auth.uid(), tgt, dir, rating, case when r = 'nurse' then coalesce(criteria,'{}') else '{}' end, left(coalesce(comment,''), 1000))
  returning * into rv;
  if dir = 'patient_to_nurse' then
    update nurses set rating_avg = sub.avg, rating_count = sub.cnt
    from (select round(avg(rating)::numeric, 1) avg, count(*) cnt from reviews where target_id = tgt and direction = 'patient_to_nurse') sub
    where nurses.id = tgt;
    perform push_notify(tgt, 'new_review', 'New review', rating || '/5', '/nurse/profile');
  end if;
  return rv;
end $$;

create or replace function public.get_or_create_conversation(patient_id uuid default null, nurse_id uuid default null, booking_id uuid default null)
returns public.conversations language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); pid uuid := patient_id; nid uuid := nurse_id; c conversations;
begin
  if p.role = 'patient' then pid := p.id; elsif p.role = 'nurse' then nid := p.id; end if;
  if pid is null or nid is null then raise exception 'Missing participant'; end if;
  if p.role = 'nurse' and not exists (select 1 from bookings b where b.nurse_id = nid and b.patient_id = pid) then
    raise exception 'Nurses can only message patients who contacted them';
  end if;
  if p.role = 'patient' and not exists (select 1 from nurses n where n.id = nid and n.verification_status = 'verified') then
    raise exception 'Nurse not available';
  end if;
  insert into conversations(patient_id, nurse_id, booking_id) values (pid, nid, booking_id)
  on conflict (patient_id, nurse_id) do update set booking_id = coalesce(excluded.booking_id, conversations.booking_id)
  returning * into c;
  return c;
end $$;

create or replace function public.send_message(conversation_id uuid, body text default '', kind text default 'text', attachment jsonb default null, ai_assisted boolean default false)
returns public.messages language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); c conversations; m messages; other uuid;
begin
  select * into c from conversations where id = send_message.conversation_id;
  if c.id is null or (c.patient_id <> p.id and c.nurse_id <> p.id) then raise exception 'Not a participant'; end if;
  if coalesce(trim(body),'') = '' and attachment is null then raise exception 'Empty message'; end if;
  insert into messages(conversation_id, sender_id, kind, body, attachment, ai_assisted)
  values (c.id, p.id, kind, left(coalesce(body,''), 4000), attachment, coalesce(ai_assisted,false)) returning * into m;
  update conversations set last_message_at = m.created_at where id = c.id;
  other := case when c.patient_id = p.id then c.nurse_id else c.patient_id end;
  perform push_notify(other, 'new_message', p.full_name, coalesce(nullif(left(body, 80),''), '[' || kind || ']'),
    case when other = c.patient_id then '/patient/messages/' else '/nurse/messages/' end || c.id);
  return m;
end $$;

create or replace function public.mark_read(conversation_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare c conversations;
begin
  select * into c from conversations where id = mark_read.conversation_id;
  if c.id is null or (c.patient_id <> auth.uid() and c.nurse_id <> auth.uid()) then raise exception 'Not a participant'; end if;
  update messages set read_at = now() where messages.conversation_id = c.id and sender_id <> auth.uid() and read_at is null;
  return true;
end $$;

create or replace function public.submit_report(category text, description text, booking_id uuid default null, conversation_id uuid default null,
  target_user_id uuid default null, attachments jsonb default '[]') returns public.reports language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); r reports; ad record;
begin
  if booking_id is not null and not exists (select 1 from bookings b where b.id = submit_report.booking_id and (b.patient_id = p.id or b.nurse_id = p.id)) then
    raise exception 'Not your booking';
  end if;
  insert into reports(reporter_id, reporter_role, booking_id, conversation_id, target_user_id, category, description, attachments, priority)
  values (p.id, p.role, booking_id, conversation_id, target_user_id, category, description, coalesce(attachments,'[]'),
          case when category = 'safety' then 'high' else 'medium' end) returning * into r;
  for ad in select id from profiles where role = 'admin' loop perform push_notify(ad.id, 'new_report', 'New report', category, '/admin/reports'); end loop;
  return r;
end $$;

create or replace function public.respond_report(report_id uuid, body text) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare p profiles := require_active(); r reports;
begin
  select * into r from reports where id = report_id for update;
  if r.id is null or (p.role <> 'admin' and r.reporter_id <> p.id) then raise exception 'Not allowed'; end if;
  update reports set responses = responses || jsonb_build_array(jsonb_build_object('author_id', p.id, 'author_role', p.role, 'body', left(body, 2000), 'created_at', now())),
    status = case when p.role = 'admin' and status = 'submitted' then 'under_review' else status end
  where id = r.id;
  if p.role = 'admin' then perform push_notify(r.reporter_id, 'report_update', 'Report update', left(body, 80), '/' || r.reporter_role || '/reports'); end if;
  return true;
end $$;

create or replace function public.admin_update_report(report_id uuid, status text default null, priority text default null) returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r reports;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  update reports set status = coalesce(admin_update_report.status, reports.status), priority = coalesce(admin_update_report.priority, reports.priority)
  where id = report_id returning * into r;
  perform push_notify(r.reporter_id, 'report_update', 'Report status', r.status, '/' || r.reporter_role || '/reports');
  perform audit('report_updated', 'reports', report_id::text, jsonb_build_object('status', status, 'priority', priority));
  return true;
end $$;

create or replace function public.admin_verify_nurse(nurse_id uuid, decision text, note text default null) returns boolean
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare st text := case when decision = 'verified' then 'verified' else 'rejected' end;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  update nurses set verification_status = st, verification_note = note, is_online = case when st = 'verified' then is_online else false end where id = nurse_id;
  update nurse_documents set status = case when st = 'verified' then 'approved' else 'rejected' end where nurse_documents.nurse_id = admin_verify_nurse.nurse_id;
  perform push_notify(nurse_id, 'verification_' || st, 'Verification', coalesce(note,''), '/nurse/profile');
  perform audit('nurse_verification', 'nurses', nurse_id::text, jsonb_build_object('status', st, 'note', note));
  return true;
end $$;

create or replace function public.admin_set_account_status(user_id uuid, status text) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  if user_id = auth.uid() then raise exception 'You cannot suspend yourself'; end if;
  if status not in ('active','suspended') then raise exception 'Invalid status'; end if;
  update profiles set account_status = status where id = user_id;
  if status = 'suspended' then update nurses set is_online = false where id = user_id; end if;
  perform audit('account_status', 'profiles', user_id::text, jsonb_build_object('status', status));
  return true;
end $$;

create or replace function public.admin_update_settings(patch jsonb) returns boolean language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  update app_settings set
    commission_rate = coalesce((patch->>'commission_rate')::numeric, commission_rate),
    travel_fee_per_km = coalesce((patch->>'travel_fee_per_km')::numeric, travel_fee_per_km),
    free_travel_km = coalesce((patch->>'free_travel_km')::numeric, free_travel_km),
    offer_expiry_minutes = coalesce((patch->>'offer_expiry_minutes')::int, offer_expiry_minutes),
    min_offer_ratio = coalesce((patch->>'min_offer_ratio')::numeric, min_offer_ratio),
    max_offer_ratio = coalesce((patch->>'max_offer_ratio')::numeric, max_offer_ratio),
    ai_confidence_threshold = coalesce((patch->>'ai_confidence_threshold')::numeric, ai_confidence_threshold),
    matching_weights = coalesce(patch->'matching_weights', matching_weights)
  where id = 'global';
  perform audit('settings_updated', 'app_settings', 'global', patch);
  return true;
end $$;

create or replace function public.admin_upsert_service(service jsonb) returns public.services language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare s services;
begin
  if not is_admin() then raise exception 'Admin only'; end if;
  insert into services(id, slug, name_fr, name_en, name_ar, icon, avg_price, min_price, max_price, duration_min, requires_prescription, active, sort_order)
  values (service->>'id', coalesce(service->>'slug', service->>'id'), service->>'name_fr', service->>'name_en', service->>'name_ar', coalesce(service->>'icon','Plus'),
          (service->>'avg_price')::numeric, (service->>'min_price')::numeric, (service->>'max_price')::numeric, coalesce((service->>'duration_min')::int,45),
          coalesce((service->>'requires_prescription')::boolean,false), coalesce((service->>'active')::boolean,true), coalesce((service->>'sort_order')::int,99))
  on conflict (id) do update set name_fr = excluded.name_fr, name_en = excluded.name_en, name_ar = excluded.name_ar, avg_price = excluded.avg_price,
    min_price = excluded.min_price, max_price = excluded.max_price, duration_min = excluded.duration_min,
    requires_prescription = excluded.requires_prescription, active = excluded.active
  returning * into s;
  perform audit('service_upserted', 'services', s.id, jsonb_build_object('avg_price', s.avg_price));
  return s;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.nurses enable row level security;
alter table public.nurse_documents enable row level security;
alter table public.nurse_specialties enable row level security;
alter table public.nurse_availability enable row level security;
alter table public.services enable row level security;
alter table public.accessibility_preferences enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_offers enable row level security;
alter table public.booking_status_history enable row level security;
alter table public.nurse_locations enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.payments enable row level security;
alter table public.reviews enable row level security;
alter table public.reports enable row level security;
alter table public.notifications enable row level security;
alter table public.sign_language_vocabulary enable row level security;
alter table public.ai_interactions enable row level security;
alter table public.audit_logs enable row level security;
alter table public.app_settings enable row level security;

-- profiles: self, admin, nurses are public to signed-in users, counterparts of a booking/conversation
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or is_admin() or role = 'nurse' or shares_booking(id, auth.uid()));
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid() or is_admin());

-- patients: self, admin, nurses with a booking with them
create policy patients_select on public.patients for select to authenticated
  using (id = auth.uid() or is_admin() or exists (select 1 from bookings b where b.patient_id = patients.id and b.nurse_id = auth.uid()));
create policy patients_update on public.patients for update to authenticated using (id = auth.uid());

-- nurses: verified nurses are discoverable; own row; admin
create policy nurses_select on public.nurses for select to authenticated
  using (verification_status = 'verified' or id = auth.uid() or is_admin() or shares_booking(id, auth.uid()));
create policy nurses_update on public.nurses for update to authenticated using (id = auth.uid() or is_admin());

create policy nurse_docs_select on public.nurse_documents for select to authenticated using (nurse_id = auth.uid() or is_admin());
create policy nurse_docs_insert on public.nurse_documents for insert to authenticated with check (nurse_id = auth.uid() and status = 'pending');

create policy specialties_select on public.nurse_specialties for select to authenticated using (true);
create policy specialties_write on public.nurse_specialties for all to authenticated using (nurse_id = auth.uid()) with check (nurse_id = auth.uid());
create policy availability_select on public.nurse_availability for select to authenticated using (true);
create policy availability_write on public.nurse_availability for all to authenticated using (nurse_id = auth.uid()) with check (nurse_id = auth.uid());

create policy services_select on public.services for select to authenticated using (true);
create policy settings_select on public.app_settings for select to authenticated using (true);
create policy vocab_select on public.sign_language_vocabulary for select to authenticated using (true);
create policy vocab_admin on public.sign_language_vocabulary for update to authenticated using (is_admin());

-- accessibility preferences: own; nurse only with an active/related booking AND patient consent; admin
create policy a11y_select on public.accessibility_preferences for select to authenticated
  using (user_id = auth.uid() or is_admin()
         or (share_with_nurse and exists (select 1 from bookings b where b.patient_id = user_id and b.nurse_id = auth.uid())));
create policy a11y_insert on public.accessibility_preferences for insert to authenticated with check (user_id = auth.uid());
create policy a11y_update on public.accessibility_preferences for update to authenticated using (user_id = auth.uid());

-- bookings & negotiation: participants + admin; writes ONLY through functions
create policy bookings_select on public.bookings for select to authenticated using (patient_id = auth.uid() or nurse_id = auth.uid() or is_admin());
create policy offers_select on public.booking_offers for select to authenticated
  using (exists (select 1 from bookings b where b.id = booking_id and (b.patient_id = auth.uid() or b.nurse_id = auth.uid())) or is_admin());
create policy history_select on public.booking_status_history for select to authenticated
  using (exists (select 1 from bookings b where b.id = booking_id and (b.patient_id = auth.uid() or b.nurse_id = auth.uid())) or is_admin());

-- live location: nurse self; patient only while the journey is active and with consent
create policy locations_select on public.nurse_locations for select to authenticated
  using (nurse_id = auth.uid() or is_admin() or exists (
    select 1 from bookings b where b.id = booking_id and b.patient_id = auth.uid() and b.location_consent and b.status in ('on_the_way','arrived')));

create policy conv_select on public.conversations for select to authenticated using (patient_id = auth.uid() or nurse_id = auth.uid() or is_admin());
create policy msg_select on public.messages for select to authenticated
  using (exists (select 1 from conversations c where c.id = conversation_id and (c.patient_id = auth.uid() or c.nurse_id = auth.uid())));

create policy payments_select on public.payments for select to authenticated using (payer_id = auth.uid() or nurse_id = auth.uid() or is_admin());

-- reviews of nurses are public; reviews of patients are private (author + admin only)
create policy reviews_select on public.reviews for select to authenticated
  using (direction = 'patient_to_nurse' or author_id = auth.uid() or is_admin());

create policy reports_select on public.reports for select to authenticated using (reporter_id = auth.uid() or is_admin());
create policy notif_select on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notif_update on public.notifications for update to authenticated using (user_id = auth.uid());

create policy ai_insert on public.ai_interactions for insert to authenticated with check (user_id = auth.uid());
create policy ai_select on public.ai_interactions for select to authenticated using (is_admin());
create policy audit_select on public.audit_logs for select to authenticated using (is_admin());

-- Table privileges (least privilege; RLS above filters rows). Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
grant select on all tables in schema public to authenticated;
grant update on public.profiles, public.patients, public.nurses, public.notifications, public.accessibility_preferences, public.sign_language_vocabulary to authenticated;
grant insert on public.accessibility_preferences, public.nurse_documents, public.ai_interactions to authenticated;
grant insert, update, delete on public.nurse_specialties, public.nurse_availability to authenticated;
-- users may not change who they are or their verification data, even on their own row (column-level guard + triggers)
revoke update on public.profiles from authenticated;
grant update (full_name, phone, avatar_url, language) on public.profiles to authenticated;

-- Functions are callable by signed-in users only
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.bookings, public.booking_offers, public.booking_status_history, public.nurse_locations,
  public.messages, public.conversations, public.notifications, public.nurses, public.profiles, public.payments, public.reviews, public.reports;

-- ---------------------------------------------------------------------
-- Storage (private buckets for medical / identity documents)
-- Path convention: <bucket>/<user-or-conversation-id>/<file>
-- Camera recordings for Sign Language AI are NEVER uploaded.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public) values
  ('avatars','avatars', true),
  ('nurse-documents','nurse-documents', false),
  ('booking-attachments','booking-attachments', false),
  ('chat-attachments','chat-attachments', false),
  ('report-attachments','report-attachments', false)
on conflict (id) do nothing;

create policy avatars_read on storage.objects for select using (bucket_id = 'avatars');
create policy avatars_write on storage.objects for insert to authenticated with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update on storage.objects for update to authenticated using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy nurse_docs_rw on storage.objects for all to authenticated
  using (bucket_id = 'nurse-documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))
  with check (bucket_id = 'nurse-documents' and (storage.foldername(name))[1] = auth.uid()::text);

create policy chat_files on storage.objects for all to authenticated
  using (bucket_id = 'chat-attachments' and exists (select 1 from public.conversations c where c.id::text = (storage.foldername(name))[1] and (c.patient_id = auth.uid() or c.nurse_id = auth.uid())))
  with check (bucket_id = 'chat-attachments' and exists (select 1 from public.conversations c where c.id::text = (storage.foldername(name))[1] and (c.patient_id = auth.uid() or c.nurse_id = auth.uid())));

-- booking & report attachments: owner folder; signed URLs are generated at upload time for the counterpart
create policy booking_files on storage.objects for all to authenticated
  using (bucket_id in ('booking-attachments','report-attachments') and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()))
  with check (bucket_id in ('booking-attachments','report-attachments') and (storage.foldername(name))[1] = auth.uid()::text);
