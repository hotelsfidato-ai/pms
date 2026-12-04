import { Link, useLocation } from "react-router";
import { MapPinOff } from "lucide-react";
import { Page, EmptyState, Button } from "@/components/ui";
import { useUi } from "@/lib/ui";
import { useSession, useRole } from "@/lib/session";
import { homePath } from "@/lib/homeScreen";
import { useDocumentTitle } from "@/lib/documentTitle";
import { workingHomeFor } from "@/components/app/navigation";

/* ══════════════════════════════════════════════════════════════════
   NO SUCH SCREEN (PAT-01, UXF-32, D27-400)

   An old bookmark, a mistyped address or a link to a screen that has
   moved was sent quietly to the home screen, and the clerk thought the
   app had lost their place. Now it says so, inside the shell, with the
   address that was asked for and two ways on: this person's own first
   screen, and Find a screen (Ctrl K).
   ══════════════════════════════════════════════════════════════════ */

export default function NotFoundPage() {
  const { pathname } = useLocation();
  const role = useRole();
  const scope = useSession((s) => s.scope);
  const hotels = useSession((s) => s.hotels);
  const sessionHotelId = useSession((s) => s.hotelId);
  const code = useUi((s) => s.hotelId) ?? hotels.find((h) => h.id === sessionHotelId)?.code ?? null;
  const openFind = useUi((s) => s.setCommandOpen);
  useDocumentTitle("Page not found");

  /* The same first screen as signing in lands on (App.tsx). */
  const chosen = homePath(scope?.homeScreen, code, role);
  const home = chosen !== "/" ? chosen : (code ? workingHomeFor(role, code) : null) ?? "/";

  return (
    <Page>
      <EmptyState
        icon={<MapPinOff />}
        title="Page not found"
        description={`Nothing is at ${pathname}. It may have moved, or the address was mistyped.`}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" asChild><Link to={home}>Go to my first screen</Link></Button>
            <Button variant="secondary" onClick={() => openFind(true)}>Find a screen</Button>
          </div>
        }
      />
    </Page>
  );
}
