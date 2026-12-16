# AI-built app, ready for real customers

A one-page site for an app fixing service, with a before and after example.

Clay Room is a fictional pottery studio. Its database was written for this page with four common mistakes, and every person in it is made up.

- `example/setup.sql`: the app with the mistakes
- `example/fix.sql`: the fixes
- `example/run-tests.mjs`: runs the same actions before and after, and saves `results.json`, which the page shows

To run the test you need Node and an empty local Postgres server. It creates the databases `clay_before` and `clay_after`, deleting any with those names, and three roles:

    PGHOST=localhost PGUSER=postgres node example/run-tests.mjs

The example copies Supabase's roles and `auth.uid()`, but it was tested on plain Postgres, not on Supabase. Unpaid bookings hold their seat until someone removes them.

## Sample receptionist report

`receptionist/` is a sample test report for an AI receptionist. The dental practice is made up; the test runs are real. `test.py` runs ten callers three times against two versions of the receptionist with a local Ollama model and writes `results.json`, which the page reads.
