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

Not decided (the owner did not mention them): editable email templates with a Send button per booking (gap 7),
and the channel extras: daily stop-sell, a push log, travel agents with commission (gap 10).

## Open questions for the owner

1. **D22D-5, where reviews come from.** Recommendation: Google reviews through the Google Business Profile API
   (the owner registers the app and gives access, D14-29), plus the booking sites' reviews through the channel
   manager once it is connected. Not by reading the booking sites' pages (their terms forbid it). Until a
   source is connected the screen stays off.
2. **D22D-8, auto check-in.** Yanolja can check guests in on its own. Recommendation: do NOT build it. Indian
   hotels must see the guest and their ID at arrival (the guest register, Form C for foreigners). Auto
   check-out is built, only for a bill paid in full.
3. Gaps 7 and 10 above: build now, later, or not.
