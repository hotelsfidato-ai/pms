import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";
import { useRole } from "@/lib/session";
import { mayReach } from "./navigation";

/** A screen moved into the Settings console (a page's `replaces`, R30): its
    old address sends whoever may open the console page there, and still
    draws the screen for a role that may not (its own guard inside). */
export function ToConsole({ page, children }: { page: string; children: ReactNode }) {
  const role = useRole();
  const { search, hash } = useLocation();
  return mayReach(role, page) ? <Navigate to={{ pathname: page, search, hash }} replace /> : <>{children}</>;
}
