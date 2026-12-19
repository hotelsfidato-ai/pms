# Decisions, 19 December 2026

| # | Question | The owner's decision |
|---|---|---|
| D19-1 | Item sales' Till and Taken by lists did not offer the Owner to a GM (MEMORY 518, REP-23), fixed on cp6 after release 45 was gated at 08340d8c: does the fix go out with release 45? | **Yes, as recommended.** Release 45 moves to the commit that carries the fix, with a new full gate run and a new COMMIT in the launch sheet; the owner's steps stay the same |
| D19-2 | The other reports read a person's name the same way (Bar stock, Petty cash, the stock registers, NC bills, Voids, the report email schedule's "changed by", a "posted by" name in `reports.ts`), so a GM probably reads a blank or a dash where the Owner did the thing | **Yes, as recommended: the same change, in release 46, each checked on the screen first** |
