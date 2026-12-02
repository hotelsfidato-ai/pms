# deploy/ changelog

The server's own scripts and their documentation. Newest first; the same entry
shape as the root `CHANGELOG.md`, which is the master's.

---

## 2026-12-03 · Release 29: Viman Nagar from its real opening day

**Asked for:** the owner's choice "B", 3 December: FXVM's first day is its opening date, in the past.
**Shipped:** `deploy/release-29-fxvm-first-day.sql`: `-v first_day=YYYY-MM-DD` (refused with an ERROR before anything when missing), one transaction, ON_ERROR_STOP: `owner_reset.counts('FXVM')`, checked-in stays checked out, `owner_reset.clear('FXVM', true, null, '<backup note with the day>', first_day)`, FXVM's line with `app.business_date` = the first day. Run after the backup:
`sudo -u postgres psql -d fidato -v ON_ERROR_STOP=1 -v first_day=YYYY-MM-DD -f /opt/fidato/deploy/release-29-fxvm-first-day.sql`
**Proved:** on a scratch database with 5EL in place of FXVM: no day → exit 3, nothing changed; 2099-01-01 → refused, nothing changed; 2026-11-15 → cleared, business date 2026-11-15, COMMIT.

## 2026-12-02 · Release 27: the six unused hotels deleted, Viman Nagar afresh (lane D)

**Asked for:** the owner, 2 December: delete AMRT, HGLM, SHI, SHIT, TEWST and THGLM, not hide them ("these were not used; only AMR and Fidato Xpress (new) are being used"), confirmed after being told it is permanent; and "Fidato Xpress Viman Nagar like new, today is day 1".

**Shipped**
- `deploy/release-27-delete-hotels.sql`: one transaction. Refuses unless the six are all here and shaped as on live (AMRT/SHIT/THGLM test copies of AMR/SHI/HGLM; no other hotel a test copy of one of them; a group administrator exists) - a second run says "None of the six is here" and changes nothing. Prints the six with counts, the people whose only hotels they were (accounts kept, no hotel), the ID photo files in Drive and the `sudo rm -rf` for their upload folders (or "none"). Empties the test copies with `app.reset_test_hotel` (as the first group administrator, as training-hotel.ts does), the real ones with `owner_reset.clear` after their backfill/import rows, SHI's lock lifted as release 23's A5c did and checked-in stays checked out; removes the equipment register and the Drive list rows; `app.delete_property` for each, test copies first; guard back on; prints the hotels left.
- `deploy/release-27-reset-fxvm.sql`: `owner_reset.counts`, checked-in stays checked out, `owner_reset.clear('FXVM', ...)`, FXVM's line after.
- `deploy/release-27-hide-hotels.sql` and `release-27-unhide-hotels.sql` removed (lane T's; the six are deleted, so a hide step would only mislead). Lane T's test keeps its hidden-hotel checks, hiding the six itself.
- The owner's steps: `.local/dec02/release27-hotels-steps.md` (backup, FXVM dry run, FXVM afresh, delete, files, training hotel, check).

**Found** - what a reset leaves and a delete cannot pass, each proved by taking its line out: backfill/import rows (`backfill_cash_hotel_id_fkey`), the equipment register (066/098's "has traded"), the Drive list (`id_photos_in_drive_hotel_id_fkey`), SHI's lock (D27-381). `owner_reset.orphans` takes any guest with no stay at ANOTHER hotel, so a full reset of a real hotel also removes the group's guests who never stayed anywhere, test hotels' included (existing behaviour; left open).

**Proved:** `api/test/release27Hotels.test.ts` (5 tests) runs both files with psql as the owner will, on six hotels shaped like the live read plus AMR/FXVM/DEMO with trade: every hotel_id row of AMR, DEMO and 5EL identical before/after, FXVM's after its own reset; the people kept; the guard on again.

**Left open:** the owner runs it (steps 1-7); nothing here touched the live server.

## 2026-12-02 · The file store on its own disk: the owner's steps, optional (lane S)

**Asked for:** the owner, 2 December: "partition 100 GB for storage, for the invoices and vouchers"; then: the volume is OPTIONAL for now, the account stays on Always Free.

**Shipped**
- `deploy/STORAGE-VOLUME.md`: A1-A7 and B, each labelled with where it runs, marked optional. Decision: the volume mounts AT today's `UPLOAD_DIR` (`/var/lib/fidato/uploads`), not `/srv/fidato-files`, so the API's env, its unit's writable path, the nightly copy's cron and its `.sent`/`.status` all stay as they are and survive the next `launch.sh`.
- `db/uploads-backup.sh`: `get` also takes a kept copy's name (`<hotel id>/kept/<id>.pdf`) and an encrypted ID bundle's (`id-photos/<CODE>/<id>.zip`). Proved: `db/uploads-backup.test.mjs`.
- `IF-THE-SERVER-DIES.md` and `README.md`: the kept copies, and ID photos on disk once `ID_PHOTO_STORE=disk`.

## 2026-11-26 · Guest links out of the logs; only the PMS's own link clickable in emails (SEC-40, SEC-24, D27-400)

**Asked for:** the council's plan, approved by the owner ("go with the council"; "build everything").

**Shipped**
- `nginx.conf`: `access_log off` on `/api/guest/` and the guest's gallery and ID-photo locations: their address
  holds the guest's own link, and a log line let anybody who reads the logs open the page (SEC-40, 2bb35687).
  launch.sh applies it with the next release.
- `n8n/pms-send-crs.json` ("Read the message"): an address in a line becomes a link only when it is the PMS's own
  check-in link (`d.link`); one a guest typed into a name or a note stays text, so nobody can plant a "pay your
  deposit" link in a Fidato email (SEC-24). The owner pastes the workflow into n8n with the next release.

**Proved**
- `customer.test.mjs` 4/4 (nginx); `n8n/dryrun.test.mjs` 14/14, the new SEC-24 case failing on the old workflow.

**Left open**
- The owner's n8n paste and A5 with the next release.

## 2026-11-25 · The monitor screen on the HP laptop (D27-401)

**Asked for:** the owner: the HP laptop as the server's screen (requests, errors,
storage, usage, crashes) and the machine to deploy from.

**Shipped**
- `MONITOR-SCREEN.md`: Netdata on `127.0.0.1:19999`, reached only through an SSH
  tunnel whose key can open that port and nothing else; the HP shows it full screen
  at sign-in. Steps A1-A8 for the owner; undo.
- `README.md` "Watching it": one line pointing to it.

**Left open**
- Not yet run on the server. Root `CHANGELOG.md` has the rest.

---

## 2026-10-29 · The one-hotel restore brings a guest's ID documents back (release 15, D27-376)

**Asked for:** the owner, D27-376: "a brought-back guest's ID documents come
back with the guest".

**Why they did not:** what a guest's ID says lives in `guest_documents`, one row
per guest, a shared ("group") table. The tool read a shared table only when
something points at it, and nothing points at `guest_documents`, so it was never
compared and never written. The ID photo's row (`guest_id_photos`) is the
hotel's own and already came back with its stay; the photo itself is encrypted
in Google Drive (D27-209), never on the server, and nothing in the PMS deletes
it when a guest's rows go.

**Shipped**
- `deploy/restore-hotel.sql`: `guest_documents` is read, and a missing one comes
  back exactly when its guest does, right after the guest; never for a guest
  still in live. The rules are unchanged: insert only, missing only, parents
  first, one transaction, triggers on; append-only, "never", people and
  properties listed, not written.
- The look lists the **ID photos coming back**, by booking reference (never a
  guest's name: the output may be sent on), and says the photo is in Google
  Drive, out of the tool's reach: the owner, an administrator or the GM opens
  each once in the PMS. The tool never reaches Google.
- `db/tests/restore-hotel.sh`: the guest also loses what their ID says and their
  ID photo's row, and a guest with no 5EL booking loses what their ID says
  alone. Both of the guest's rows come back identical, after the guest; the
  other guest's does not; the look lists the photo by its booking.
- `deploy/README.md`, "Bringing back one hotel": what comes back now, the ID
  photos list, and opening each photo once in step 4.

---

## 2026-10-29 · A4, the one-hotel restore tool (release 15, D27-373)

**Asked for:** plan A's A4 (`docs/plans/resilience-a.md`): when one hotel's data
is damaged, bring back what was deleted from a backup, the other six hotels
untouched.

**Shipped**
- `deploy/restore-hotel.sh <HOTEL> <backup file | database> [--bring-back]` and
  `deploy/restore-hotel.sql`. The backup (`db/backup.sh`'s .dump, or its
  --portable .sql) goes into a scratch database, dropped at the end; or a
  database already holding a copy (A3's `fidato_pitr`) is read and kept. One
  hotel's rows from every table `app.test_hotel_classes()` names are compared
  with live (live opened READ ONLY): missing, changed since, new since. With
  `--bring-back` and the code typed again, the missing rows go back, parents
  first, with the shared rows they need (guest, company), in one transaction.
  Never: a changed or new row, an append-only record (and what needs one), the
  "never" class (series, access, devices, outside systems, what was sent), a
  person, a property. It refuses a hotel whose own `hotels` row is gone and
  prints how to bring that row back first.
- `db/tests/restore-hotel.sh`: the proof on scratch databases (migrations, the
  suite's AGR and PUN, the demo 5EL; a booking, its bill and its guest deleted
  by mistake at 5EL).
- `deploy/README.md`, "Bringing back one hotel": the owner's steps, each
  labelled where it runs.

**Not wired** into `scripts/gates.sh` (the master's file): run it by hand.
