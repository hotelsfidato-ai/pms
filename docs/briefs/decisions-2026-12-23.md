# Decisions, 23 December 2026

The owner: "yes to all five, and start the videos and give me one launch for all".

| # | Question | The owner's decision |
|---|---|---|
| D23D-1 | Launch 45, then 46 a day or two later? | **One launch for all.** Live goes from release 39 straight to `release/r46` a6284dea, which carries 45. Sheet: `.local/LAUNCH-ALL.md`; the sheets for 45 and 46 are replaced |
| D23D-2 | When an approved pricing rule stops applying | **Suggest going back to the hotel's own rate**, naming the rule that ended; a person approves it as any other. Release 47, lane `price-ended` |
| D23D-3 (Q-1) | After somebody sets their own password | **Take them to the sign-in page** with "Your password is set. Sign in with it." (closes ADM-26). Release 47, lane `passwords-47` |
| D23D-4 (Q-2) | A person's first password typed on People > Add | **Counts as temporary** for a person with a user ID. Release 47, lane `passwords-47` |
| D23D-5 (Q-3) | "Set a longer password" | **The server insists too, one release later**: release 47, lane `passwords-47` |
| D23D-6 (Q-5) | `lru-cache`'s BlueOak-1.0.0 licence | **Accepted**, and listed with the lawyer's points |
| D23D-7 | The "What is new" videos for release 46 | **Start them.** Lane `vid46`, recorded on a6284dea |

Q-4 (the failed sign-in numbers: five for an account, twenty for an address, 15 minutes) was not put to the owner in the
list of five. It stays as built; look again a month after the launch.

## Questions from lane price-ended, 23 December (merged; recommendations, nothing below is built)

- **P-1.** When a hotel switches Pricing rules off, nights still at a rule's price stay there, with no suggestion back. Recommended: keep, and later say how many such nights there are before switching off.
- **P-2.** An own rate now outside the floor and ceiling gets no suggestion, only the reason. Recommended: keep, as built.
- **P-3.** When somebody types over a rule's figure while a rule still fits, should the typed price become the hotel's own rate? Today the rule goes on from the earlier rate, as in release 46. Recommended: yes, in release 47.
- **Older fault, for the inventory service:** a night opened on Rates before the suggestions load shows an empty rate box and a greyed Approve until it is reopened. Fixed 23 December (INV-10).

## Questions from lane passwords-47, 23 December (merged as built; recommendations)

- **W-1.** Somebody made a manager while working is stopped within about a minute until they set 10 characters. Recommended: keep.
- **W-2.** Change my password always signs the person out (Google ends that sign-in anyway). Recommended: keep.
- **W-3.** Somebody taken off a manager's role still sets 10 characters once. Recommended: keep.
- **W-4.** A person added with an email address only keeps the password typed for them, as with a reset today. Recommended: keep.
- **W-5.** The phone app's password box has no Current password and no Sign out, so on a phone signed in more than five minutes ago it cannot be answered. Recommended: fix the app before release 47 goes live.

## From the videos of release 46, 23 December (lane vid46; nothing below is built)

Seven videos and their chapter are in `D:\fidato\final videos\R46 What is new`; sources at f7953e1a on `videos`.

- **V-1.** An automatic night audit set before midnight never checks out a paid guest: they are past the check-out time (NA-14). Video 4 says a time after midnight works best; the settings window does not. Recommended: say it there too, in release 47.
- **V-2.** Most items in the bell are stamped 09:00 of the hotel's day (`notifications.ts`, `at`), so a hold just released, or an automatic audit just stopped, reads "about 7 hours ago" at four in the afternoon. Recommended: give those two their real time, in release 47.
- **V-3.** After an audit that ran by itself, what it did is on the Night audit report and in Closed days, but not on the Night audit page: "Done automatically" shows only after a person's run. The manual (A7) reads as if both did. Recommended: put the last automatic run's list on the page, in release 47.
