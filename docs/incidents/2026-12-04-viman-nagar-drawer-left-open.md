# 4 December 2026: a drawer left open at Viman Nagar, and one ₹2,000 counted twice

**In short:** Das took ₹2,000 in cash at 18:03 on 3 December and went off shift without closing his drawer. At 07:33 the night man, Harshal, opened his own drawer and typed in the same ₹2,000, then at 07:35 handed it to Das. The handover went into Das's drawer, which was still open, so the PMS expected ₹4,000 where there was ₹2,000. The Night audit for 3 December was blocked, because Das's drawer was open and only Das could close it. No guest, bill or payment was wrong. Only the drawer records were, and the owner corrected them at about 08:30 on 4 December.

## What happened (IST, from the server's own records, read-only)

| Time | What |
|---|---|
| 3 Dec 12:06 – 15:32 | Das's first drawer: ₹3,500 cash taken, counted ₹3,500, ₹0 kept (all deposited). He ran the Night audit for 2 December at 15:32. |
| 3 Dec 18:03 | Das takes ₹2,000 in cash. Taking cash opens a person's drawer by itself, so his second drawer opens on ₹0. After it he takes ₹6,000 UPI, ₹5,000 card, ₹3,000 UPI: no more cash. |
| 3 Dec, end of Das's shift | Das leaves. His drawer stays open, with the ₹2,000 in it. Nothing tells anyone. |
| 4 Dec 02:13 | Harshal takes ₹2,300 UPI (no drawer needed). |
| 4 Dec 07:33 | Harshal opens a drawer by hand and types ₹2,000: the notes he finds (3 × ₹500, 5 × ₹100). The PMS allows it while Das's drawer is open. |
| 4 Dec 07:35 | Harshal counts ₹2,000 and closes, keeping ₹2,000 for Das. Because Das's drawer is still open, the ₹2,000 is added to it. It now expects ₹4,000. |
| 4 Dec ~07:40 | Night audit for 3 December refuses: "A front-desk drawer is still open: Dikshyant Das · opened 18:03". Nobody but Das can close it. |

## Why the system allowed it

1. **A drawer has no end.** It opens when the person first takes cash, and closes only when that person closes it. The PMS doesn't know anyone's shift times, so nothing warns at the end of a shift and nothing flags an open drawer afterwards.
2. **A second person could open a drawer while the first was still open.** Harshal's opening ₹2,000 was the cash in Das's open drawer. The PMS had no way to see it was the same notes.
3. **A handover into an open drawer adds to it.** That is right when two people overlap on purpose, and wrong when the first person has gone home.
4. **Only the drawer's owner can close it.** A manager on site could not close Das's drawer for him, so the Night audit had no way forward without a backend correction.

## What it did

- The Night audit for 3 December was blocked from about 07:40 until the correction.
- Das's drawer would have closed ₹2,000 short, a difference that never happened.
- Nothing else was affected: room charges, bills, payments and the restaurant till were untouched.

## The fix on the day (`.local/fix-FXVM-drawers-4dec.sql`, run by the owner)

The owner confirmed there was one ₹2,000, not two, and chose the correction shift by shift:

| Drawer | Opening | Cash taken | Counted | Kept, handed to | Difference |
|---|---|---|---|---|---|
| Das, 3 Dec 18:03 – 4 Dec 07:33 | ₹0 | ₹2,000 | ₹2,000 | ₹2,000 → Harshal | ₹0 |
| Harshal, 4 Dec 07:33 – 07:35 | ₹2,000 from Das | ₹0 | ₹2,000 | ₹2,000 → Das | ₹0 |

The ₹2,000 Harshal kept now waits for Das's next drawer. The script checked every figure before and after, and refused if anything had changed. It was tested first on a local copy, run once as a dry run, then saved. Das's drawer carries the note "Closed by correction, 4 Dec 2026 (owner)". Checked afterwards, read-only: no drawer open at Viman Nagar, both drawers balance at ₹0, ₹2,000 waiting for Das, nothing for Harshal.

## What stops it from now on (the owner's decisions, 4 December)

- **No opening by hand over someone else's open drawer.** The PMS refuses and names the person: "Das's drawer is still open since 18:03. Das counts it and hands over to you, or a manager closes it."
- **A GM or the owner can close someone else's drawer:** they count it, write a reason, and hand over the float. The Night audit's "drawer still open" check offers this, so a forgotten drawer never needs a backend fix again.
- **A Cash section in the Night audit:** every drawer of the day, with its opening float and where it came from, cash in, cash out, expected, counted, difference and who it was handed to.
- **Shift times (proposed, for the owner):** each person's shift is entered under Settings › People, for example "Night, 21:00 – 09:00". The PMS reminds them to close their drawer before the shift ends. If it is still open after the shift, the manager is told, and the Night audit shows "shift ended 09:00, drawer still open".

## For the staff, until the new release is live

- **At the end of every shift, count and close your drawer**, and hand the float to the next person by name. Do this even if you took no cash.
- **If you find cash but no handover,** do not open a drawer with it. Call the person or the manager.
