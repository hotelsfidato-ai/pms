# Decisions, 22 December 2026 (from the Yanolja Cloud Solution audit)

The audit: `.local/yanolja-audit/REPORT.md` (21 December). The owner, 22 December: "Add all the options, but
don't make it default right now. Whatever is being built, keep it that way... Don't break the current system."

Numbered D22D-n (D for December; D22-1 to D22-9 are 22 September's).

| # | Yanolja feature | The owner's decision | How it is built |
|---|---|---|---|
| D22D-1 | Booking engine with online payment | **Later, when Su comes online** | Not started |
| D22D-2 | Drag and drop on the room calendar | **Build it** | Lane `cal-drag`. A switch per hotel, OFF. A drag only opens the existing dialog, filled in; nothing is saved without its own confirm |
| D22D-3 | AI guest agents (WhatsApp, web) | **Not now** | Not started |
| D22D-4 | Automatic pricing rules | **Suggestions for now** | Lane `price-rules` (starts when a lane frees). Rules only make suggestions in Suggested rates; a person approves every price. Never applied on their own |
| D22D-5 | Review monitoring | **Add it, as an option, off** | Waits on the owner: where the reviews come from (see the open questions) |
| D22D-6 | Holds with a release date and time | **Build it** | Lane `booking-form`. Release date and time and a guest reminder on a Waiting booking; releasing on its own is a switch, OFF |
| D22D-7 | Required fields set by each hotel | **Build it** | Lane `booking-form`. A hotel may ADD required fields, separately for bookings and walk-ins; it cannot remove one the law or the code needs. Nothing extra is required until a hotel sets it |
| D22D-8 | Night audit on a timer, auto no-show, auto-extend, auto check-out | **Add the options, not default** | Lane `audit-timer`. Each a switch per hotel, OFF. The manual audit is unchanged |

## The three questions, answered 22 December: "yes to all three as recommended"

| # | Question | Answer |
|---|---|---|
| D22D-9 | Where reviews come from (D22D-5) | **Google first**, through the Google Business Profile API; the owner registers and gives access (D14-29). The booking sites' reviews later, through the channel manager once it is connected. Never by reading the sites' pages. Lane `reviews-google`, a switch per hotel, OFF |
| D22D-10 | Automatic check-in | **Not built.** The desk sees the guest and their ID at arrival |
| D22D-11 | Email templates each hotel can edit, with a Send button on the booking (gap 7) | **Build now.** Lane `email-templates`, a switch per hotel, OFF |
| D22D-12 | Channel extras: daily stop-sell, a log of updates sent, travel agents with commission (gap 10) | **Once the channel manager is connected**, not before |

## Open question, asked 22 December

- **Pricing rules (D22D-4): when an approved rule stops applying** (say the room type is no longer nearly full), the raised
  price stays until somebody changes it. Recommendation: Fidato suggests going back to the hotel's own rate, and a person
  approves it as any other. Not built.

## Questions from the last two lanes, asked 22 December (recommendations; nothing below is built)

- **Q-1. After setting your own password the website says "Signed out" within a minute** (not new, ADM-26). Recommended:
  go to the sign-in page with "Your password is set. Sign in with it."
- **Q-2. A person's FIRST password, typed on People > Add, is not marked temporary.** Recommended: mark it, for people
  with a user ID.
- **Q-3. Should the server also insist on "Set a longer password"?** Recommended: yes, one release later.
- **Q-4. Failed sign-ins: five for an account, twenty for an address, 15 minutes.** Built so. Look again after a month.
- **Q-5. `lru-cache` (server only) has the BlueOak-1.0.0 licence**, new to us. Recommended: accept, and list it with LW-7.

## What Google allows (read 22 December from developers.google.com/my-business/content/policies and /prereqs)

- Review content may be kept at most 30 days, and may not be manipulated or aggregated. So Fidato shows reviews as
  Google sends them and keeps none: no keyword cloud, no moods, no figures of our own from their text.
- No reply is sent on its own. A person writes and sends each one.
- A hotel outside the owner's group that uses Fidato needs its own Google project and its own sign-in (Kyadou).
- Access: a Google profile verified and active 60 days or more with the hotel's website on it, a Google Cloud project,
  then Google's contact form, "Application for Basic API Access". Approved = the quota reads 300 a minute, not 0.
