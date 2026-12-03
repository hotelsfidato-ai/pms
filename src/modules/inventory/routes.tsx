import { Navigate, Route } from "react-router";
import { PropertyScope } from "@/components/app/PropertyScope";
import CancellationTermsPage from "@/modules/inventory/pages/CancellationTerms";
import RatesPage from "@/modules/inventory/pages/Rates";
import GroupRatesPage from "@/modules/inventory/pages/GroupRates";
import { RequireAccess } from "@/components/app/RequireAccess";
import { ToConsole } from "@/components/app/ToConsole";

/* Inventory and rates' screen addresses. Mounted by App.tsx inside the
   signed-in shell. */
export const routes = (
  <>
    {/* In the settings console since D27-258 (P3). */}
    <Route path="/h/:code/room-types" element={<Navigate to="/settings/rooms/room-types" replace />} />
    <Route
      path="/h/:code/cancellation-terms"
      element={<><PropertyScope />
        <ToConsole page="/settings/property/cancellation-terms"><CancellationTermsPage /></ToConsole></>}
    />
    {/* D27-188, D27-194: one Rates screen - the setup, each day's price and
        how it sold, rooms left and restrictions. Everyone who reads prices
        sees it; only the rate setters change anything (the screen asks
        setsRates, and every write route asks the gate). In Settings since R30
        for whoever has it (ToConsole). */}
    <Route
      path="/h/:code/rates"
      element={<><PropertyScope /><ToConsole page="/settings/rates/rates"><RatesPage /></ToConsole></>}
    />
    {/* One price change at several properties (D27-383 item 6): above any one hotel. */}
    <Route
      path="/group-rates"
      element={<RequireAccess path="/group-rates" resource="rate"><GroupRatesPage /></RequireAccess>}
    />
    {/* The four screens it replaced: their addresses open it. */}
    <Route path="/h/:code/grids" element={<Navigate to="../rates" relative="path" replace />} />
    <Route path="/h/:code/pricing" element={<Navigate to="../rates" relative="path" replace />} />
    <Route path="/h/:code/rate-plans" element={<Navigate to="../rates" relative="path" replace />} />
  </>
);
