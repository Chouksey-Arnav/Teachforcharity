# MUST READ — the live database and the repo always match

**The owner's standing rule: whatever a pull request changes must also be true in the production Supabase database.** Merging deploys the site (Vercel) but does **not** touch the database. A pull request with a migration isn't finished until the migration is applied and checked.

Production is the Supabase project named **Teach For Charity**, `nkpdiglnyqgblqcqvbdp`. **Never use the "Chouksey Family" Supabase account** or any project in it, not even for a read or a connection test: it has nothing to do with this site. With more than one Supabase connector, use only the one whose project list shows Teach For Charity. Real children's and parents' details are in it.

## Every time a pull request adds or changes anything in `supabase/`

1. **Put every change in a new file** in `supabase/migrations/`. Never change production by hand without a matching file, and never edit a migration that is already applied.
2. **Test it locally first** (`npx supabase start`), with the site's tests and a SQL test in `supabase/tests/`.
3. **Pick the order and write it in the pull request:**
   - New code needs the change (a new column or function): apply it just **before** merging.
   - The change needs the new code (it queues an email whose template is new, or removes something the live site still uses): merge, wait for the production deploy, then apply it.
4. **Apply it** with the Supabase connector's `apply_migration`: the file's exact contents, comments included, named after the file without its number.
5. **Prove it matches:** run `scripts/db-fingerprint.sql` (read-only) on production with `execute_sql`, and on a fresh local stack. Every row must be the same. The migration list alone isn't proof: its names and numbers differ from the filenames.
6. **Tell the owner** what was applied and whether the two match. If something couldn't be applied, say so plainly; never report the work as done.

Starting work that touches the database? Do step 5 first, so you don't build on a mismatch.

## Ask the owner first

The rule above covers ordinary migrations in a pull request the owner has asked to merge. Get a clear yes before applying one that:

- deletes or rewrites existing data, or drops a table or column that has data in it;
- makes emails or notifications go to real people;
- gives anyone access they didn't have.

## Traps

- **Never run `supabase db push` or `supabase db reset` against production.** Its history has different version numbers from these filenames, so `push` would run old migrations again.
- **Grant access explicitly.** A new table or function gives the service key nothing unless the migration grants it.
- `private.patch_function` edits a live function by finding exact text, so a function changed by hand in production breaks later migrations.
- Never run anything in `supabase/tests/` or `tests/e2e/*.sql` on production.
