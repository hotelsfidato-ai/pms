# Fidato PMS: security audit against the OWASP Top 10 (read-only, 18 December 2026)

Asked for by the owner. Scope: the code about to be launched (release 45, `release/r45` at
`f3fea797`) and the live system (release 39, `c9e3d26f`), read only. Nothing was changed, on
this PC or on the server. No `.env` file was opened. Three reviewers each read one area of the
code; I checked the deploy files, the packages and the live server, and re-read the three most
serious findings myself. The last audit is `2026-11-10-code-and-security-audit.md`.

## The short answer

- **Not everything is patched.** Nine things should be fixed in the code, three of them before
  launch in my view. Four things on the server are still open from November and are the owner's.
- **Nothing found lets a stranger in, or lets one hotel read another's data.** No SQL injection,
  no command injection, no cross-site scripting, no request forgery from the server.
- **The serious code findings are all "an insider with a sign-in can do more than they should".**
- **Three of November's code items are fixed and confirmed on live:** the API listens on the
  server itself only, the website's script rules are enforced, and every door has a request limit.

## 1 · Fix before launch (recommended)

| # | What | How it could be used | Fix |
|---|---|---|---|
| 1 | **An Admin at one hotel can switch off the owner's two-step sign-in**, read the owner's device history and sign the owner's devices out. On live today. | The guard `app.may_see_sign_ins` (migration 190) lets any owner or Admin role act on anyone rostered at their hotel, the group owner included. With the owner's password from elsewhere, that Admin then holds the whole group. Confirmed by reading the function. | One migration: the guard also asks `app.may_manage_person`, which already refuses a group administrator. |
| 2 | **A signed-in person can set their own password without typing the old one.** On live today. | The "Change my password" screen checks the old password in the browser only. The API route `POST /api/admin/staff/:id/password` takes the new one on the sign-in alone. A manager left signed in on a desk PC can be locked out of their own account by whoever sits down. | For your own id, refuse unless the sign-in is under 5 minutes old (the screen already signs in again first). |
| 3 | **Anyone who may attach a bill can replace the kept PDF of a tax invoice.** On live today. | The upload route takes the record's table and id from the form with no list of allowed tables. "Save PDF" on an invoice serves the newest attachment as the copy kept at issue. A hotel manager, kitchen manager or housekeeper could swap in an edited PDF. | A fixed list of tables, the record checked against this hotel, and the invoice reader serves kept copies only. |

## 2 · Fix in this release or the next

| # | What | Why it matters | Fix |
|---|---|---|---|
| 4 | **A GM or Admin can create a staff sign-in that People never shows.** | Any email ending `@service.invalid` is treated as a service account and hidden from People. A departing manager could leave themselves a hidden GM sign-in; only the audit log shows it. | Refuse that ending when a person is created. |
| 5 | **A crafted Excel file can stop the API for every hotel.** | Imports check only the file's compressed size (2 to 5 MB). A file built to expand to gigabytes exhausts the one API process. It needs a signed-in clerk to upload it, for example a "rooming list" emailed by an organiser. | Add up the declared unpacked sizes before opening; refuse above about 30 MB. |
| 6 | **Full Aadhaar numbers are copied into the audit log**, which can never be edited. | While the new guest ID rules are off, each full number typed is also stored in the audit log's before and after copies, and so in every backup. Switching the rules on later cannot remove them. | Going forward: keep only the last four in the audit copy. The copies already there are a question for the owner and the lawyer (see section 5). |
| 7 | **Packages with published fixes.** Website 6, API 19, printer 2. | None is reachable in how the PMS uses them (details in section 4). They should still be updated. | `npm audit fix` for the small ones now; the three large upgrades after launch. |
| 8 | **Fidato Printer updates are not code-signed.** | The app installs whatever the server's download folder holds. Someone with write access to that folder could run their program on every hotel's printing PC. | A code-signing certificate (the owner buys it), then one setting. |
| 9 | **Two small holes in the printer app.** | It hands any non-PMS address to Windows whatever its kind, and a printer name with a curly quote could run a command. Neither can be reached today without another fault first. | Two one-line fixes, in the next printer build. |

Smaller points, all low: a "temporary password" is not enforced by the server; making a file of a
whole guest list is not recorded; nobody is told when sign-ins start failing; three laundry tables
can be changed with no audit row; `/health` still tells anyone the API's start time and how many
screens are connected; two-step keys are stored unencrypted in the database; a signed-out device
works again if the database cannot be read at that moment.

## 3 · On the live server: the owner's

| # | What | Evidence today | Since |
|---|---|---|---|
| A | **The server has not been restarted for 108 days.** It runs August's kernel. | Up since 1 September. Running `204.92`, newest installed `209.119`. 16 "Important" security notices wait for a restart. | Open since November |
| B | **Backups never leave the server**, and are not encrypted. | The last six nights each end `uploaded=no`. 15 files, all in `/var/backups/fidato`. | Open since November |
| C | **"Restore to any minute" is off.** | `archive_mode = off`. | Open since November |
| D | **Two-step sign-in is not required.** One person has set it up. | `two_step_required = false`; 1 enrolled. | Open since November |
| E | Nothing blocks repeated SSH guessing. | 1,279 failed attempts in 24 hours; `fail2ban` not running. Password login is off, so none can succeed. | Low |

Found sound on live: HTTPS only, old TLS versions refused, certificate valid to 5 February 2027
with its renewal timer running; the firewall opens only web and SSH; the database and the API
listen on the server itself only; a website on another address gets no access; the test sign-in
header is refused; the settings file is readable by the API's own user only; the API's database
login is not a superuser; no privileged database function can be run by an outside login;
SELinux is enforcing.

## 4 · The OWASP Top 10 (2025 list), one by one

| | Risk | Verdict | Notes |
|---|---|---|---|
| A01 | Broken access control | **Not fully patched** | Items 1, 3 and 4. Also: emailing a report skips the download right (section 5). One hotel reading another: none found, in about 85 of the 248 routes that decide access themselves, plus all 40 new tables. |
| A02 | Security misconfiguration | **Server items open** | A, D and E. In the code: sound. November's items 5, 6, 7 and 10 are fixed. |
| A03 | Software supply chain | **Updates waiting** | Item 7. The "critical" one sits in a part of Firebase the PMS does not use. The Excel reader's one is about unpacking to disk; the PMS reads in memory. The API server's one I probed on live: it answers "No bearer token", so it fails closed. |
| A04 | Cryptographic failures | **Mostly sound** | ID photos and kept copies are properly encrypted and checked. Open: item 6, unencrypted backups (B), two-step keys in plain text. |
| A05 | Injection | **Sound** | 2,436 database calls; every inserted piece comes from a fixed list. No command execution from requests. No place where typed text is shown as HTML. Exports defuse spreadsheet formulas. |
| A06 | Insecure design | **One item** | Item 5. Also noted: a "verified" Aadhaar QR proves the QR is genuine, not who is holding it (new rules only, which are off). |
| A07 | Authentication failures | **Not fully patched** | Item 2, and D. Sound: tokens checked on every request, two-step enforced by the server when on, test sign-in impossible in production, guest codes cannot be guessed (5 tries a code, 5 codes an hour). |
| A08 | Software and data integrity | **One item** | Item 8. Sound: the UIDAI signature is checked before any field is trusted; outside doors each need their key. |
| A09 | Logging and alerting | **Gaps** | List exports unrecorded, no alert on failed sign-ins, three tables without an audit row. Sound: nothing secret in the logs; the audit log cannot be changed by the API. |
| A10 | Mishandling of errors | **Sound** | No stack trace or SQL reaches the caller; money transactions roll back whole; every outside call has a timeout. Two low cases let things through when the database cannot be read. |

## 5 · Questions for the owner

1. **Fix items 1 to 5 and the small package updates inside release 45, before launch?**
   Recommended. It costs one more full test run (about an hour).
2. **The Aadhaar copies already in the audit log.** D18-2 says old things stay as they are. Cut
   new copies to the last four from now on (recommended), and put "may the copies already kept
   stay" to the lawyer as LW-8?
3. **Emailing a report.** Reception or a Viewer can email the guest ledger, city ledger or a
   company statement to any address, though they cannot download it. Intended? Recommended: the
   same rule as the download.
4. **A code-signing certificate for Fidato Printer** (item 8) is yours to buy, under D14-29.

## 6 · Limits of this audit

- About 85 of the 248 routes that decide access themselves were read end to end. The rest
  (equipment, spa, reputation, channel and CRS setup, loyalty, bar and kitchen stock) were not.
- The money logic (`till.ts`, payments, night audit) was read for injection and file handling,
  not line by line.
- Not covered: the mobile app, n8n's own settings, the CRS and leads apps, the Firebase and
  Oracle consoles.
- Nothing was attacked beyond four harmless requests to the live site. A paid penetration test
  before selling to other hotel groups is still worth its cost.
