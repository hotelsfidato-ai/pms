/* The front door of the Night audit service — the only file another service
   may import (src/test/boundaries.test.ts). It grows as the service's files
   move in; see MODULE.md. */

/* The Admin section's card for cancelling an audit (D27-390). */
export { CancelAudits } from "./components/CancelAudits";
/* The cancels, for the Accounting export's Tally warning (D27-390). */
export { listUndos, tallyDays, type AuditUndoRecord } from "./data/nightAudit";
/* My shift (the owner, 4 December): the checklist's blockers and counts and
   the desk's drawers, read as the Night audit screen reads them. */
export { getNightAudit, type CashDrawer, type AuditBlocker } from "./data/nightAudit";
/* Settings › Times and rules: the night audit's automatic steps (D22D-8). */
export { AutomaticCard } from "./components/AutomaticCard";
