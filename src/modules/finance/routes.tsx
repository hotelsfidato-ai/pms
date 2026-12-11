import { Route } from "react-router";
import { PropertyScope } from "@/components/app/PropertyScope";
import { RequireAccess } from "@/components/app/RequireAccess";
import FoliosPage from "@/modules/finance/pages/Folios";
import CashieringPage from "@/modules/finance/pages/Cashiering";
import CashDepositsPage from "@/modules/finance/pages/CashDeposits";
import {
  PaymentsPage, PropertyCityLedgerPage,
} from "@/modules/finance/pages/Billing";
/* Invoices moved out of Billing.tsx when issuing landed. Three screens
   in one file was already a stretch; a fourth with a mutation in it
   was not. */
import InvoicesPage from "@/modules/finance/pages/Invoices";
import InvoicePage from "@/modules/finance/pages/Invoice";
import VatBillPage from "@/modules/finance/pages/VatBill";
import InterimBillPage from "@/modules/finance/pages/InterimBill";
import RefundReceiptPage from "@/modules/finance/pages/RefundReceipt";
import AdvanceReceiptPage from "@/modules/finance/pages/AdvanceReceipt";
import BtcPage from "@/modules/finance/pages/Btc";
import CardReconciliationPage from "@/modules/finance/pages/CardReconciliation";

/* Finance's screen addresses. Mounted by App.tsx inside the signed-in
   shell. */
export const routes = (
  <>
    <Route
      path="/h/:code/folios"
      element={<><PropertyScope /><FoliosPage /></>}
    />
    <Route
      path="/h/:code/payments"
      element={<><PropertyScope /><PaymentsPage /></>}
    />
    <Route
      path="/h/:code/invoices"
      element={<><PropertyScope /><InvoicesPage /></>}
    />
    {/* The front desk drawer: open with a float, take receipts,
        count, hand over. */}
    <Route
      path="/h/:code/cashiering"
      element={<><PropertyScope /><CashieringPage /></>}
    />
    {/* D27-190: each day's cash to deposit, the deposits, their checks.
        The server decides who reads it; the page shows its refusal. */}
    <Route
      path="/h/:code/cash-deposits"
      element={<><PropertyScope /><CashDepositsPage /></>}
    />
    {/* Release 44 FIN2 (330): each day's card money per machine against the bank. */}
    <Route
      path="/h/:code/card-reconciliation"
      element={<><PropertyScope /><CardReconciliationPage /></>}
    />
    {/* An invoice number contains slashes — 5EL/2026-27/00001 — so
        the segment has to swallow them. `*` after the param is how
        react-router spells "the rest of the path". */}
    <Route
      path="/h/:code/invoices/doc/*"
      element={<><PropertyScope /><InvoicePage /></>}
    />
    {/* D22-44: a VAT bill for alcohol, VAT/5EL/2026-27/0001. */}
    <Route
      path="/h/:code/invoices/vat/*"
      element={<><PropertyScope /><VatBillPage /></>}
    />
    {/* The interim bill, printable (QA FI-8): opened from the Bill tab.
        Guarded by In house's rule, its list (the owner's D27-279). */}
    <Route
      path="/h/:code/stays/:id/bill"
      element={<RequireAccess path="/h/:code/stays/:id/bill" resource="invoice"><PropertyScope /><InterimBillPage /></RequireAccess>}
    />
    {/* A refund's plain receipt (D27-315 B): opened from the bill's Refund.
        Guarded as the interim bill is. */}
    <Route
      path="/h/:code/stays/:id/refunds/:postingId"
      element={<RequireAccess path="/h/:code/stays/:id/bill" resource="invoice"><PropertyScope /><RefundReceiptPage /></RequireAccess>}
    />
    {/* An advance's numbered receipt (release 42, FIN-1): from a payment's line. */}
    <Route
      path="/h/:code/stays/:id/receipts/:postingId"
      element={<RequireAccess path="/h/:code/stays/:id/bill" resource="invoice"><PropertyScope /><AdvanceReceiptPage /></RequireAccess>}
    />
    <Route
      path="/h/:code/city-ledger"
      /* Guarded since it is money owed (D27-145). */
      element={<RequireAccess path="/h/:code/city-ledger" resource="invoice"><PropertyScope /><PropertyCityLedgerPage /></RequireAccess>}
    />
    {/* BTC (BT-1, 10 Dec): bills sent to a company, settled bill by bill. */}
    <Route
      path="/h/:code/btc"
      element={<RequireAccess path="/h/:code/btc" resource="invoice"><PropertyScope /><BtcPage /></RequireAccess>}
    />
  </>
);
