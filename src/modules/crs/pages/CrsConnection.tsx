import { Page, PageHeader } from "@/components/ui";
import { useUi } from "@/lib/ui";
import { Setup } from "./CrsBookings";

/* Settings → Modules and connections → CRS connection (R30): the mapping
   that sat on CRS bookings, for the hotel chosen in the top bar. */
export default function CrsConnection() {
  const code = useUi((s) => s.hotelId);
  return (
    <Page>
      <PageHeader title="CRS connection"
        description="Which hotel and room types this is in the CRS, and whether its bookings are read." />
      <Setup code={code} />
    </Page>
  );
}
