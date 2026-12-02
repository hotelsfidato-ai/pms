import { useEffect, useLayoutEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useUi } from "@/lib/ui";
import { useRole, useSession } from "@/lib/session";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { OfflineBar } from "./OfflineBar";
import { CommandPalette } from "./CommandPalette";
import { PhoneBar } from "./PhoneBar";
import { hasFrontOffice } from "./navigation";
import { cn } from "@/lib/cn";
import { ScreenError } from "./ScreenError";
import { TestHotelStripe, TestPrintWatermark } from "./TestHotel";
import { PasswordDue } from "@/modules/admin";
import { QuickBookingProvider } from "@/modules/reservations";
import { Toaster, TooltipProvider } from "@/components/ui";
import { useBookingArrivals } from "@/lib/useBookingArrivals";

/* ══════════════════════════════════════════════════════════════════
   APP SHELL
   Fixed sidebar and top bar; the page scrolls inside. On tablet and
   below the sidebar becomes a drawer so the content keeps full width.
   ══════════════════════════════════════════════════════════════════ */

export function AppShell() {
  const mobileNavOpen = useUi((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUi((s) => s.setMobileNavOpen);
  const { pathname } = useLocation();
  const role = useRole();
  /* The Terminal and the Kitchen's wall screen: worked fast all day, full screen. */
  const fast = /^\/pos\/[^/]+\/(terminal|kitchen)/.test(pathname);
  /* The phone's bottom bar (2 December): not there, and not for somebody with
     the Restaurant alone, whose four screens are none of its. */
  const phoneBar = !fast && hasFrontOffice(role);
  /* A booking arriving: the toast, the lists, the flash (lane A). */
  useBookingArrivals();

  /* Safety net for a known Radix behaviour: a modal that unmounts while
     still open can leave `pointer-events: none` on <body>, which makes
     the entire application unclickable with no visible cause. On every
     route change, if nothing is actually open, clear the stale lock. */
  useEffect(() => {
    if (document.querySelector("[data-radix-focus-guard]")) return;
    if (document.body.style.pointerEvents === "none") {
      document.body.style.removeProperty("pointer-events");
    }
    document.body.removeAttribute("data-scroll-locked");
  }, [pathname]);

  /* A NEW SCREEN FADES IN, AT THE TOP (the owner, 2 December: smooth, not
     shaky). The page scrolls inside `main`, which stays mounted, so a screen
     opened from far down a long one opened half way down: it starts at the
     top now. Then a 200ms fade, opacity only, so nothing moves and it works
     under reduced motion too. The app routes with BrowserRouter, where the
     View Transitions API cannot see the old screen; the Web Animations API
     gives the same fade in every browser.
     NOT on the restaurant's Terminal or the Kitchen's wall screen, which are
     worked fast all day: there `data-motion="off"` stops every dialog, menu
     and toast animating too (theme.css), leaving only the press. */
  const mainRef = useRef<HTMLElement>(null);
  const firstScreen = useRef(true);
  useLayoutEffect(() => {
    if (fast) document.documentElement.dataset.motion = "off";
    else delete document.documentElement.dataset.motion;
    const main = mainRef.current;
    if (!main) return;
    if (firstScreen.current) { firstScreen.current = false; return; }
    main.scrollTop = 0;
    if (fast || typeof main.animate !== "function") return;
    main.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [pathname, fast]);

  /* THE BUSINESS DATE, re-read each time a screen opens (the owner, 28
     September). A device learned it at sign-in, so after the night audit
     on another desk this one went on showing yesterday. When it has moved,
     every list was computed for the old day: read them again. */
  const queryClient = useQueryClient();
  useEffect(() => {
    void useSession.getState().refreshDates().then((moved) => {
      if (moved) void queryClient.invalidateQueries();
    });
  }, [pathname, queryClient]);

  /* THE REMEMBERED HOTEL MUST BE ONE OF THIS PERSON'S (4 October). The
     browser keeps the last hotel, and the store starts on "5EL"; after the
     fresh start (D27-248) 5 Elements was gone from live, so Settings and
     every screen reading it asked for a hotel that does not exist and drew
     nothing. Once the person's hotels are known, a remembered hotel that is
     not among them becomes their first. */
  const hotels = useSession((s) => s.hotels);
  const remembered = useUi((s) => s.hotelId);
  const remember = useUi((s) => s.setHotelId);
  useEffect(() => {
    const first = hotels[0];
    if (first && !hotels.some((h) => h.code === remembered || h.id === remembered)) {
      remember(first.code);
    }
  }, [hotels, remembered, remember]);

  return (
    <TooltipProvider delayDuration={400}>
      {/* Quick booking, opened from any screen (lane Q): one dialog, one opener. */}
      <QuickBookingProvider>
      {/* A TEST HOTEL (the owner's D27-296 (9)): the orange stripe across
          the top of every screen, above the rail and the top bar, so it
          never scrolls away; nothing closes it. A real hotel draws none of
          it. The full-screen pages that cover the shell (the Kitchen's wall
          screen, the Terminal) draw their own. On paper, TEST · NOT VALID
          across every page printed from here, whatever the page. */}
      <div className="flex flex-col h-screen overflow-hidden print:block print:h-auto print:overflow-visible">
      <TestHotelStripe />
      <TestPrintWatermark />
      <div className="flex flex-1 min-h-0 overflow-hidden bg-grey-50 print:block print:h-auto print:overflow-visible">
        {/* Desktop rail. `no-print` because a printed tax invoice with a
            navigation sidebar down its left edge is not a tax invoice —
            and the invoice page cannot hide the shell from inside it. */}
        <div className="hidden lg:block no-print">
          <Sidebar desktop />
        </div>

        {/* Tablet / mobile drawer */}
        <DialogPrimitive.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink-900/40 backdrop-blur-[2px] motion-fade lg:hidden" />
            <DialogPrimitive.Content className="fixed left-0 top-0 z-50 h-full motion-drawer-left lg:hidden">
              <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">
                Main application navigation
              </DialogPrimitive.Description>
              <Sidebar onNavigate={() => setMobileNavOpen(false)} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        {/* "Find a screen". Opened by the top bar and by Ctrl K. */}
        <CommandPalette />

        {/* Main column */}
        <div className="flex flex-col flex-1 min-w-0">
          <div className="no-print contents">
            <TopBar />
          </div>
          {/* `overflow-y-auto` clips to the viewport, which on paper means
             ONE page and the rest silently gone. Released for print. */}
          {/* `relative`, and it is not cosmetic. An absolutely positioned
              element is clipped only by an ancestor that is its CONTAINING
              BLOCK, and a static ancestor's `overflow` does not apply to it.
              `main` was static, so every `sr-only` label on the page — they
              are `position: absolute` by definition — anchored to the page
              itself and escaped the shell's `overflow-hidden`.

              On Housekeeping, with one per room card down a long grid, the
              furthest sat at 1662px in a 900px window. The DOCUMENT then
              scrolled, which drags the sidebar off the top of the screen:
              the menu slides away and the whole thing looks unmoored. Every
              other page was fine, which is what made it look like a
              Housekeeping bug rather than a shell one.

              Anchoring them here fixes the class of fault, not the instance. */}
          {/* Below 768px the page ends above the phone's bar (h-14), so nothing hides behind it. */}
          <main ref={mainRef} className={cn("relative flex-1 overflow-y-auto scrollbar-quiet print:overflow-visible",
            phoneBar && "max-md:pb-[calc(3.5rem+env(safe-area-inset-bottom))] print:pb-0")}>
            {/* INSIDE the scroll region and sticky, so it rides the top
                of whatever screen is open rather than pushing the whole
                shell down. Held work belongs to the person, not to the
                page they happen to be on. Hidden when printing: an
                invoice does not carry the desk's sync state. */}
            <div className="print:hidden"><OfflineBar /></div>
            <ScreenError path={pathname}><Outlet /></ScreenError>
            <PasswordDue />
          </main>
        </div>

        {phoneBar && <PhoneBar />}
        <Toaster />
      </div>
      </div>
      </QuickBookingProvider>
    </TooltipProvider>
  );
}