import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button, Dialog, DialogContent } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   LEAVE WITHOUT SAVING? (PAT-15, D27-400)

   A phone booking half-typed, a walk-in at the counter, a click on the
   menu: the booking was gone without a word. While `when` holds, a click
   on a link to another screen asks first, and closing or reloading the
   tab gets the browser's own question. Nothing is kept on the PC: guest
   details stay off the shared desk computer (the owner's rule for stays).

   ponytail: catches link clicks and the tab closing, not the browser's
   Back button or a screen opened from Ctrl K - those need react-router's
   useBlocker, which needs the app moved to a data router (App.tsx).
   ══════════════════════════════════════════════════════════════════ */

export function LeaveGuard({ when }: { when: boolean }) {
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
    const onUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, [when, pathname]);

  /* The same link, clicked again: the menu closes its drawer and the
     router moves exactly as it would have. */
  const leave = () => {
    setAsking(false);
    const a = link.current;
    if (a?.isConnected) { letGo.current = true; a.click(); }
    else if (a) navigate(a.pathname + a.search + a.hash);
  };

  return (
    <Dialog open={asking} onOpenChange={setAsking}>
      <DialogContent
        title="Leave without saving?"
        description="What you typed in this booking is lost."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={leave}>Leave</Button>
            <Button variant="primary" onClick={() => setAsking(false)}>Stay</Button>
          </>
        }
      >
        <p className="text-sm text-grey-700">Save it first to keep it.</p>
      </DialogContent>
    </Dialog>
  );
}
