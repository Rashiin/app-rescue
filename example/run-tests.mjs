// Runs the same actions against the app before and after fix.sql, on a real Postgres.
// Usage: PGHOST=... PGPORT=... PGUSER=... node run-tests.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('.', import.meta.url).pathname;
const file = f => readFileSync(here + f, 'utf8');
const ID = n => `00000000-0000-0000-0000-00000000000${n}`;

const psql = (db, sql) => new Promise(done => {
  const p = spawn('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-d', db]);
  let out = '', err = '';
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
  p.on('close', code => done({ ok: code === 0, out: out.trim(), err: (err.match(/ERROR:\s+(.*)/) || [, err.trim()])[1] }));
  p.stdin.end(sql);
});
const must = async (db, sql) => { const r = await psql(db, sql); if (!r.ok) throw new Error(r.err); return r.out; };
// Run as a visitor (null), a signed-in user (number) or the server.
const as = (who, sql) => {
  const role = who === null ? 'anon' : who === 'server' ? 'service_role' : 'authenticated';
  const claims = typeof who === 'number' ? JSON.stringify({ sub: ID(who) }) : '';
  return `begin; do $$ begin perform set_config('request.jwt.claims', '${claims}', true); end $$; set local role ${role};\n${sql}\ncommit;`;
};
const rows = q => `select coalesce(json_agg(t), '[]') from (${q}) t;`;
const show = r => r.ok ? { rows: r.out ? JSON.parse(r.out) : [] } : { error: r.err };

async function fresh(db, fixed) {
  await must('postgres', `drop database if exists ${db};`);
  await must('postgres', `create database ${db};`);
  await must(db, file('setup.sql') + (fixed ? file('fix.sql') : ''));
}

async function attacks(fixed) {
  const db = fixed ? 'clay_after' : 'clay_before', res = {};
  await fresh(db, fixed);
  const SEE = 'select p.full_name, p.phone, b.note from public.bookings b join public.profiles p on p.id = b.user_id order by b.id';
  res.read = { sql: SEE + ';', ...show(await psql(db, as(null, rows(SEE)))) };

  const PRICE = `insert into public.bookings (class_id, user_id, price_cents, paid)\nvalues (2, '${ID(5)}', 1, true);`;
  const p = await psql(db, as(5, PRICE));
  res.price = { sql: PRICE, error: p.ok ? undefined : p.err,
    rows: JSON.parse(await must(db, rows(`select p.full_name, b.price_cents, b.paid from public.bookings b join public.profiles p on p.id = b.user_id where b.class_id = 2`))) };

  const ROLE = `update public.profiles set role = 'staff'\nwhere id = '${ID(5)}';`;
  const a = await psql(db, as(5, ROLE));
  res.role = { sql: ROLE, error: a.ok ? undefined : a.err,
    rows: JSON.parse(await must(db, rows(`select full_name, role from public.profiles where id = '${ID(5)}'`))) };

  // One seat is left. Two people press "Book" at the same moment.
  await fresh(db, fixed);
  const old = n => as(n, `select (select count(*) from public.bookings where class_id = 1) < 4 as free \\gset\nselect pg_sleep(1) \\g /dev/null\n\\if :free\ninsert into public.bookings (class_id, user_id, price_cents) values (1, '${ID(n)}', 6500);\n\\endif`);
  const now = n => as(n, `select public.book_class(1) \\g /dev/null\nselect pg_sleep(1) \\g /dev/null`);
  const both = await Promise.all([5, 6].map(n => psql(db, (fixed ? now : old)(n))));
  res.seat = {
    sql: fixed ? 'select book_class(1);   -- sent twice, at the same time' : 'count the bookings, then insert   -- sent twice, at the same time',
    error: both.find(r => !r.ok)?.err,
    rows: JSON.parse(await must(db, rows(`select c.seats, (select count(*) from public.bookings where class_id = c.id)::int as booked from public.classes c where id = 1`))) };
  return res;
}

// Fixing holes is only useful if the app still works for the people it's for.
async function stillWorks() {
  const db = 'clay_after'; await fresh(db, true);
  const q = async (who, sql) => psql(db, as(who, sql));
  const num = async (who, sql) => Number((await q(who, sql)).out);
  const out = [];
  const check = (name, ok) => out.push({ name, ok: !!ok });
  check('A visitor can see the classes', await num(null, 'select count(*) from public.classes;') === 2);
  check('A visitor can see how many seats are left', await num(null, 'select public.seats_left(1);') === 1);
  check('A visitor cannot book without signing in', !(await q(null, 'select public.book_class(2);')).ok);
  check('A customer can book a class', (await q(5, 'select public.book_class(2);')).ok);
  check('The booking has the real price and is unpaid', (await must(db, `select price_cents || ' ' || paid from public.bookings where class_id = 2`)) === '4800 false');
  check('The same customer cannot book the same seat twice', !(await q(5, 'select public.book_class(2);')).ok);
  check('A customer sees only their own booking', await num(5, 'select count(*) from public.bookings;') === 1);
  check('A customer can change their own phone number', (await q(5, `update public.profiles set phone = '555-0199' where id = '${ID(5)}';`)).ok
    && (await must(db, `select phone from public.profiles where id = '${ID(5)}'`)) === '555-0199');
  await q(5, `update public.profiles set phone = 'x' where id = '${ID(2)}';`);
  check("A customer cannot change someone else's", (await must(db, `select phone from public.profiles where id = '${ID(2)}'`)) === '555-0102');
  check('Staff can see every booking', await num(1, 'select count(*) from public.bookings;') === 4);
  check('A customer cannot mark a booking as paid', !(await q(5, 'update public.bookings set paid = true;')).ok);
  check('The payment webhook can mark it as paid', (await q('server', 'update public.bookings set paid = true where class_id = 2;')).ok
    && (await must(db, 'select paid from public.bookings where class_id = 2')) === 't');
  return out;
}

await must('postgres', `do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role bypassrls; end if;
end $$;`);
const result = { before: await attacks(false), after: await attacks(true), works: await stillWorks() };
const { before: b, after: a } = result;
const expected = [
  b.read.rows?.length === 3, !!a.read.error,
  b.price.rows[0]?.price_cents === 1 && b.price.rows[0].paid, !!a.price.error && a.price.rows.length === 0,
  b.role.rows[0].role === 'staff', !!a.role.error && a.role.rows[0].role === 'customer',
  b.seat.rows[0].booked === 5, a.seat.rows[0].booked === 4 && a.seat.error === 'This class is full',
  ...result.works.map(w => w.ok),
];
writeFileSync(here + 'results.json', JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify(result, null, 1));
console.log(`${expected.filter(Boolean).length} of ${expected.length} as expected`);
process.exit(expected.every(Boolean) ? 0 : 1);
