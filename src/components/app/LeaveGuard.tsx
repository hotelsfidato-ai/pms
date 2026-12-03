import { useContext, useEffect, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate, UNSAFE_DataRouterContext } from "react-router";
import { Button, Dialog, DialogContent } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   LEAVE WITHOUT SAVING? (PAT-15, D27-400)

   A phone booking half-typed, a walk-in at the counter, a click on the
   menu: the booking was gone without a word. While `when` holds, a move
   to another screen asks first, and closing or reloading the tab gets the
   browser's own question. Nothing is kept on the PC: guest details stay
   off the shared desk computer (the owner's rule for stays).

   In the app (a data router since wave 2) react-router's blocker asks for
   EVERY move: a link, the browser's Back button, a screen opened from
   Ctrl K. Outside one - a screen tested on its own - a link click is
   caught instead, as wave 1 did.
   ══════════════════════════════════════════════════════════════════ */

/** `what`: what is lost, in the question (a booking's words by default; a
    Settings page says its own, SettingsSave). */
export function LeaveGuard({ when, what = "What you typed in this booking is lost." }: { when: boolean; what?: string }) {
  const dataRouter = useContext(UNSAFE_DataRouterContext) !== null;
  useEffect(() => {
    if (!when) return;
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [when]);
  return dataRouter ? <BlockerGuard when={when} what={what} /> : <LinkGuard when={when} what={what} />;
}

function BlockerGuard({ when, what }: { when: boolean; what: string }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    when && currentLocation.pathname !== nextLocation.pathname);
  return (
    <Ask
      what={what}
      open={blocker.state === "blocked"}
      onStay={() => blocker.reset?.()}
      onLeave={() => blocker.proceed?.()}
    />
  );
}

function LinkGuard({ when, what }: { when: boolean; what: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const link = useRef<HTMLAnchorElement | null>(null);
  const letGo = useRef(false);

  useEffect(() => {
    if (!when) return;
    const onClick = (e: MouseEvent) => {
      if (letGo.current) { letGo.current = false; return; }
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || a.target === "_blank" || a.hasAttribute("download")) return;
      if (a.origin !== window.location.origin || a.pathname === pathname) return;
      e.preventDefault();
      e.stopPropagation();
      link.current = a;
      setAsking(true);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [when, pathname]);

  /* The same link, clicked again: the menu closes its drawer and the
     router moves exactly as it would have. */
  const leave = () => {
    setAsking(false);
    const a = link.current;
    if (a?.isConnected) { letGo.current = true; a.click(); }
    else if (a) navigate(a.pathname + a.search + a.hash);
  };

  return <Ask what={what} open={asking} onStay={() => setAsking(false)} onLeave={leave} />;
}

function Ask({ what, open, onStay, onLeave }: { what: string; open: boolean; onStay: () => void; onLeave: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onStay(); }}>
      <DialogContent
        title="Leave without saving?"
        description={what}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={onLeave}>Leave</Button>
            <Button variant="primary" onClick={onStay}>Stay</Button>
          </>
        }
      >
        <p className="text-sm text-grey-700">Save it first to keep it.</p>
      </DialogContent>
    </Dialog>
  );
}
