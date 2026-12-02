# HANDOVER: Yanolja Cloud study (paste this whole file into a new chat)

You are taking over a **look-only study** of the hotel's current PMS, **Yanolja Cloud /
eZee Absolute** (https://live.ipms247.com, property "5 Elements By Fidato Hotels", 62100).
The owner signs in themselves; **you never type a password**.

## 0 · First: work out which machine you are on

Run one command and branch:

- **Windows PC with `D:\fidato pms`** (the main development machine): the project's own rules
  in `D:\fidato pms\CLAUDE.md` apply on top of this file: no git push, no deploy, commit
  locally only. The raw work is in `D:\fidato pms\.local\yanolja-study\` (`log.md`,
  `study.md`, `shots\`, 226 screenshots) and the clean docs in
  `D:\fidato pms\docs\research\yanolja\`.
- **Mac, or any machine without that folder:** the work lives in Google Drive:
  https://drive.google.com/drive/folders/1dqD0npGHIog50EkdTz48GNhQC3bXjswY
  (`log.md`, `study.md`, the three `0x-*.md` docs, and the screenshots). Download what you
  need from there; do not recreate it.

Either way you need **Claude in Chrome** connected to the owner's Chrome, where they are
signed in to Yanolja. Tabs you open sit in your own tab group; ask the owner to drag the
Yanolja tab in, or open `https://live.ipms247.com/unity/stayview` yourself.

## 1 · The owner's rules (2 Dec 2026). Never break them.

1. **Open, screenshot, close.** Never type into a field, never change a number, rate, status
   or setting.
2. **Never open anything that edits numbers**: Rates, Rate Threshold, Auto Stopsell, Channel
   Mapping Wizard, Cash Drawer, POS, Exchange Rate, Run Night Audit, Insert Transaction,
   Dynamic Pricing Tool, any pencil icon, Add/New/Create.
3. **Never click** Save, Update, Apply, Add, New, Delete, Void, Post, Check-in/out, Assign, Move,
   Send/Send Email, Confirm, Export, Print, Download, Logout, Switch property. On StayView,
   never click or drag the grid (a drag creates a booking).
4. **Reports are the exception:** on a report form you **may set the dates** (01/11/2026 to
   30/11/2026; single "As on" dates use 30/11/2026; month pickers use November 2026) and,
   where a report refuses to run, **pick its one required filter** ("All" if offered, else the
   first option). Then click the blue **Report** button. Never Export.
5. **Log every step BEFORE doing it** in `log.md` (`#NN · time · page · action · result · no data
   changed`), then save the screenshot as `shots/NN-name.jpg`.
6. If anything opens by accident: close it with ✕/Cancel/Esc (never Save), take a screenshot,
   log it, and tell the owner.
7. Ask the owner before any doubt, with a recommendation. Silence is not a yes.

## 2 · What is done

- Every view-only menu page, the Dashboard, Analytics, the top-bar menus and Exported Reports.
- All ~88 reports for 1–30 Nov 2026 (form + output), including the 5 re-run with a required filter.
- `01-site-architecture.md` (layout, menu tree, the separate reports site, status table),
  `02-design-language.md` (tokens, wording, why it is simple, strengths and weaknesses),
  `study.md` (the full write-up) and `log.md` (every action).
- Checked three times that nothing changed: StayView counts were All 17 / Vacant 16 /
  Occupied 1 / Dirty 16 at the start, middle and end.

## 3 · What is PENDING (do these, in this order)

1. **Export-only reports (4):** GST-India, Room Type Wise Daily Room Revenue, Transaction
   Detail Report, Rooms On Books. Their only button downloads a file. **Ask the owner** before
   downloading; if yes, keep the files in the study folder.
2. **Quick Menu pages (view only):** Guest Statistics, Guest Portal, User Activity,
   Reputation Management. Open from the ⋮⋮⋮ icon in the top bar, take a screenshot, close.
3. **Configuration area** (user menu → "Go to Configuration"): walk it **look-only**. This is
   the settings area, so the risk is higher: open sections and take screenshots, never Save.
   Ask the owner first.
4. **Scrolled-down parts** of Guest Database, Travel Agent Database, Business Source and House
   Status (scroll, take a screenshot).
5. Add the new screens to `01-site-architecture.md` § 5 and `study.md`, then upload them to the Drive folder.

## 4 · How-to (lessons learned, so you don't repeat the mistakes)

- **Menu:** ☰ at the top-left opens the drawer. Groups are an accordion, so clicking one
  moves the items below it. **Click by element ref** (`find` → `ref_…`), never by
  coordinates in the drawer; a shifted menu once opened Rates by accident.
- **Reports:** the menu item "Reports" opens `index.php/page/cenreport.report?unity=1` in a
  **new tab**. The form sits in an **iframe**: set the dates with JavaScript on
  `iframe.contentDocument` (inputs with class `hasDatepicker`, ids like `ctl0_popup_dtpFrom`
  / `…To`) and dispatch `change`. Find the Report button's centre by its exact text "Report"
  (it can sit next to Export / Send Email / Ageing Periods; never click those).
- **Report output** opens in **another new tab**. Take the screenshot there, then close that
  tab **as the last action of a batch** (closing it mid-batch breaks the batch).
- **Audit Trails** allows at most **15 days**; more freezes the tab with a pop-up only the
  owner can close.
- Some reports show **no output and no message** (Inclusion, Booking Source Wise,
  Source-wise Revenue, Owner Statement). That is normal; log it and move on.
- **Idle lock / logout:** after a long run Yanolja shows "Screen Locked" or the sign-in page.
  Stop and ask the owner to sign in. Never type a password.
- **Reports tab won't close:** the page asks "leave?". Leave it open and tell the owner to
  close it and choose Leave.
- Opening **Guest Messages** auto-opens the first chat; opening **What's new** may clear the
  badge. Both are harmless, but log them.
- Screenshots: forms at scale 0.4, outputs at 0.8, `save_to_disk: true`, then copy them into
  `shots/` under their log number.

## 5 · Privacy note

Many screenshots show guests' personal data (names, phones, emails; the Guest List and Police
Inquiry reports show ID numbers and addresses). The owner chose (2 Dec) to upload them all to
the shared Drive link. Do not copy them anywhere else, and do not put guest data into git.
