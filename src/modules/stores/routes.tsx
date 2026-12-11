import type { ReactElement } from "react";
import { Route } from "react-router";
import { PropertyScope } from "@/components/app/PropertyScope";
import { RequireAccess } from "@/components/app/RequireAccess";
import StoresPage from "@/modules/stores/pages/Stores";
import StoreDaysPage from "@/modules/stores/pages/StoreDays";
import InventoryPage from "@/modules/stores/pages/Inventory";
import BarStockPage from "@/modules/stores/pages/BarStock";
import KitchenStockPage from "@/modules/stores/pages/KitchenStock";
import StoreBookPage from "@/modules/stores/pages/StoreBook";
import StoreNotePage from "@/modules/stores/pages/StoreNote";
import SupplierBillPage from "@/modules/stores/pages/SupplierBill";
import StoreDocumentPage from "@/modules/stores/pages/StoreDocument";
import StoreAsksPage from "@/modules/stores/pages/StoreAsks";
import ReorderPage from "@/modules/stores/pages/Reorder";
import StockRegisterPage from "@/modules/stores/pages/StockRegister";

/* The store's paperwork (release 43): under the Store's own address, its
   menu entry and its guard. */
const PAPERWORK: [string, ReactElement][] = [
  ["book", <StoreBookPage />], ["note/:kind", <StoreNotePage />], ["bill", <SupplierBillPage />],
  ["doc/:id", <StoreDocumentPage />], ["asks", <StoreAsksPage />], ["reorder", <ReorderPage />],
  ["register", <StockRegisterPage />],
];

/* The store's screen address. Mounted by App.tsx inside the signed-in
   shell. */
export const routes = (
  <>
    {/* What the property keeps, and where it went. GUARDED (STO-1): a role
        with no `stock` grant — reception, the till, the revenue manager — is
        told so rather than shown the page. The server refuses them too. */}
    <Route
      path="/h/:code/stores"
      element={
        <RequireAccess path="/h/:code/stores" resource="stock">
          <PropertyScope /><StoresPage />
        </RequireAccess>
      }
    />
    {/* The Store's fourteen days (D27-238): the Shelf's pair, like Rooms and
        the Calendar, under the same menu entry and the same grant. */}
    <Route
      path="/h/:code/stores/days"
      element={
        <RequireAccess path="/h/:code/stores" resource="stock">
          <PropertyScope /><StoreDaysPage />
        </RequireAccess>
      }
    />
    {PAPERWORK.map(([path, page]) => (
      <Route key={path} path={`/h/:code/stores/${path}`}
        element={<RequireAccess path="/h/:code/stores" resource="stock"><PropertyScope />{page}</RequireAccess>} />
    ))}
    {/* Inventory: the bar's stock, the restaurant's to come (D27-354). */}
    <Route
      path="/h/:code/inventory"
      element={
        <RequireAccess path="/h/:code/inventory" resource="stock">
          <PropertyScope /><InventoryPage />
        </RequireAccess>
      }
    />
    {/* Bar stock, in the Restaurant menu (D27-354): the bar's sheet, bills
        and set up - Inventory's Bar tab, reached from where the bar works. */}
    <Route
      path="/pos/:code/bar-stock"
      element={
        <RequireAccess path="/pos/:code/bar-stock" resource="stock">
          <PropertyScope /><BarStockPage />
        </RequireAccess>
      }
    />
    {/* Kitchen stock, in the kitchen manager's and the chef's Restaurant menu
        (D27-378): Inventory's Restaurant tab, reached from where the kitchen works. */}
    <Route
      path="/pos/:code/kitchen-stock"
      element={
        <RequireAccess path="/pos/:code/kitchen-stock" resource="stock">
          <PropertyScope /><KitchenStockPage />
        </RequireAccess>
      }
    />
  </>
);
