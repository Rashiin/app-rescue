-- 1. Lock every table, then open only what each person needs.
alter table public.classes  enable row level security;
alter table public.profiles enable row level security;
alter table public.bookings enable row level security;

revoke all on public.classes, public.profiles, public.bookings from anon, authenticated;
grant select on public.classes to anon, authenticated;
grant select on public.profiles, public.bookings to authenticated;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'staff'
  )
$$;

create policy "anyone can see classes" on public.classes
  for select to anon, authenticated using (true);
create policy "own profile, or staff" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_staff());
create policy "own bookings, or staff" on public.bookings
  for select to authenticated using (user_id = auth.uid() or public.is_staff());

-- 2. People can edit their name and phone. Nobody can edit their own role.
grant update (full_name, phone) on public.profiles to authenticated;
create policy "edit own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- 3 and 4. Booking goes through one function. The price comes from the class,
-- the row lock makes two people take turns, and "paid" starts as false.
alter table public.bookings add constraint one_seat_each unique (class_id, user_id);

create function public.book_class(p_class_id int, p_note text default null)
returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  c public.classes;
  b public.bookings;
begin
  if auth.uid() is null then
    raise exception 'Please sign in first';
  end if;
  select * into c from public.classes where id = p_class_id for update;
  if not found then
    raise exception 'This class does not exist';
  end if;
  if (select count(*) from public.bookings where class_id = p_class_id) >= c.seats then
    raise exception 'This class is full';
  end if;
  insert into public.bookings (class_id, user_id, note, price_cents)
  values (p_class_id, auth.uid(), p_note, c.price_cents)
  returning * into b;
  return b;
end $$;

-- The class page still needs "1 seat left" without seeing who booked.
create function public.seats_left(p_class_id int) returns int
language sql stable security definer set search_path = '' as $$
  select c.seats - (select count(*)::int from public.bookings where class_id = c.id)
  from public.classes c where c.id = p_class_id
$$;

revoke execute on function public.book_class, public.seats_left, public.is_staff from public;
grant execute on function public.book_class, public.is_staff to authenticated;
grant execute on function public.seats_left to anon, authenticated;
-- Only the payment provider's webhook (service_role, on the server) sets paid = true.
