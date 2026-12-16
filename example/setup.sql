-- Clay Room: a fictional pottery studio. Everyone in here is made up.
-- The roles and auth.uid() copy how Supabase talks to Postgres.
create schema auth;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;

create table public.classes (
  id int primary key,
  title text not null,
  starts_at timestamptz not null,
  price_cents int not null,
  seats int not null
);
create table public.profiles (
  id uuid primary key,
  full_name text not null,
  phone text,
  role text not null default 'customer'
);
create table public.bookings (
  id int generated always as identity primary key,
  class_id int not null references public.classes,
  user_id uuid not null references public.profiles,
  note text,
  price_cents int not null,
  paid boolean not null default false
);
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

insert into public.classes values
  (1, 'Wheel throwing for beginners', '2027-02-06 10:00+00', 6500, 4),
  (2, 'Glazing workshop',             '2027-02-13 10:00+00', 4800, 8);
insert into public.profiles values
  ('00000000-0000-0000-0000-000000000001', 'Nora Bell',   '555-0101', 'staff'),
  ('00000000-0000-0000-0000-000000000002', 'Iris Tanner', '555-0102', 'customer'),
  ('00000000-0000-0000-0000-000000000003', 'Omar Field',  '555-0103', 'customer'),
  ('00000000-0000-0000-0000-000000000004', 'June Harlow', '555-0104', 'customer'),
  ('00000000-0000-0000-0000-000000000005', 'Theo Marsh',  '555-0105', 'customer'),
  ('00000000-0000-0000-0000-000000000006', 'Lena Frost',  '555-0106', 'customer');
insert into public.bookings (class_id, user_id, note, price_cents, paid) values
  (1, '00000000-0000-0000-0000-000000000002', 'Recovering from wrist surgery', 6500, true),
  (1, '00000000-0000-0000-0000-000000000003', 'Birthday surprise, please do not call', 6500, true),
  (1, '00000000-0000-0000-0000-000000000004', 'Needs step-free access', 6500, true);
