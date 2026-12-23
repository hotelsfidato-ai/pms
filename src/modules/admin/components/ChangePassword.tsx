import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { Dialog, DialogContent, Field, fieldProps, Input, Button } from "@/components/ui";
import { auth } from "@/lib/firebase";
import { useSession } from "@/lib/session";
import { getPasswordDue } from "@/modules/admin/data/admin";

/* ══════════════════════════════════════════════════════════════════
   CHANGE MY PASSWORD (release 42, lane REP; pan-old-soft build 12)

   Five shared PCs at Hill Top: a person changes their own password from the
   account menu. Firebase's own change: it checks the current password first
   (reauthenticate), then sets the new one, and the person signs in with it
   (D23D-3): the change ends every sign-in made before it, this one included.
   Rules: at least 8 characters - 10 for the owner, an Admin or a GM, the
   server's own minimum for this person (D27-243, GET /api/me/password) - and
   not the same as the current one. Only for a person who signs in with a
   password: one signed in with Google has none here to change.
   ══════════════════════════════════════════════════════════════════ */

/** Whether the person signed in now has a password of their own to change. */
export function signsInWithPassword(): boolean {
  const providers = auth?.currentUser?.providerData.map((p) => p.providerId) ?? [];
  return providers.includes("password") && !providers.includes("google.com");
}

/** After a person's OWN password ended this sign-in (D23D-3, ADM-26): out, and
    the sign-in page says why, instead of every screen reading "Signed out"
    within a minute. Work held on this computer stays (session.ts, signOut). */
export function useSignInAgain(): () => Promise<void> {
  const qc = useQueryClient();
  const signOut = useSession((s) => s.signOut);
  return () => signOut("Your password is set. Sign in with it.").then(() => qc.clear());
}

/** The refusal, in words, or null when the change may go ahead. */
export function newPasswordProblem(current: string, next: string, min: number): string | null {
  if (!current) return "Type your current password first.";
  if (next.length < min) return `The new password is at least ${min} characters.`;
  if (next === current) return "The new password must not be the same as the current one.";
  return null;
}

const FIREBASE_SAYS: Record<string, string> = {
  "auth/wrong-password": "That is not your current password.",
  "auth/invalid-credential": "That is not your current password.",
  "auth/invalid-login-credentials": "That is not your current password.",
  "auth/too-many-requests": "Too many tries. Wait a few minutes and try again.",
  "auth/weak-password": "Firebase refused it as too weak. Choose a longer one.",
  "auth/network-request-failed": "No connection. Try again when you are online.",
};

export function ChangePasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const rule = useQuery({ queryKey: ["password-due"], queryFn: getPasswordDue, enabled: open, staleTime: Infinity });
  const min = Math.max(8, rule.data?.min ?? 8);
  const signInAgain = useSignInAgain();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = (to: boolean) => {
    if (!to) { setCurrent(""); setNext(""); setError(null); }
    onOpenChange(to);
  };

  const submit = async () => {
    const problem = newPasswordProblem(current, next, min);
    if (problem) return setError(problem);
    const user = auth?.currentUser;
    if (!user?.email) return setError("You are not signed in with a password.");
    setBusy(true);
    setError(null);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await updatePassword(user, next);
      close(false);
      await signInAgain();
    } catch (e) {
      setError(FIREBASE_SAYS[(e as { code?: string }).code ?? ""] ?? "The password was not changed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent title="Change my password" size="sm"
        description={`Your current password first, then the new one: at least ${min} characters, not the same as now.`}
        footer={
          <Button variant="primary" size="lg" loading={busy} onClick={() => void submit()}>
            Change it
          </Button>
        }>
        <div className="space-y-3">
          <Field label="Current password">
            {(f) => (
              <Input {...fieldProps(f)} type="password" autoComplete="current-password" value={current}
                     className="h-12 text-base" onChange={(e) => setCurrent(e.target.value)} />
            )}
          </Field>
          <Field label="New password" hint={`At least ${min} characters.`}>
            {(f) => (
              <Input {...fieldProps(f)} type="password" autoComplete="new-password" value={next}
                     className="h-12 text-base" onChange={(e) => setNext(e.target.value)} />
            )}
          </Field>
          {error && <p role="alert" className="text-sm text-brand-red-700">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
