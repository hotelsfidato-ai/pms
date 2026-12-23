import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Dialog, DialogContent, Field, fieldProps, Input, Button, toast,
} from "@/components/ui";
import { PASSWORD_DUE } from "@/lib/api";
import { useSession } from "@/lib/session";
import { getPasswordDue, setStaffPassword } from "@/modules/admin/data/admin";
import { signsInWithPassword, useSignInAgain } from "@/modules/admin/components/ChangePassword";

/* ══════════════════════════════════════════════════════════════════
   A LONGER PASSWORD, BEFORE GOING ON (D27-245)

   Somebody given the owner's, an Admin's or a GM's role while holding a
   password shorter than 10 characters sets a new one at their next
   sign-in. The server says whether it is due (`GET /api/me/password`);
   this asks once per sign-in and cannot be closed until it is set. The
   new password goes through the same route as any other, which checks
   the length again and clears what is due.

   The current password first (D18-9), so whoever sits down at a desk left
   signed in cannot set it; the server checks it. Somebody signed in with
   Google has none to type: the server asks them for a recent sign-in
   instead, so the box, which cannot be closed, has a Sign out.

   While a TEMPORARY one stands the server refuses everything else too (audit
   18 Dec, api/src/modules/admin/twoStep.ts), and while a longer one is due
   (D23D-5). Once it is set the person signs in with it (D23D-3); somebody
   signed in with Google goes on, and the screens behind the box are read again.
   ══════════════════════════════════════════════════════════════════ */
export function PasswordDue() {
  const qc = useQueryClient();
  const me = useSession((s) => s.scope?.staffId);
  const signOut = useSession((s) => s.signOut);
  const signInAgain = useSignInAgain();
  const due = useQuery({
    queryKey: ["password-due", me],
    queryFn: getPasswordDue,
    enabled: Boolean(me),
    staleTime: Infinity,
  });
  /* Refused for it after "nothing due" was read: ask again. */
  useEffect(() => {
    const again = () => {
      const key = ["password-due", me];
      if (!qc.isFetching({ queryKey: key }) && !qc.getQueryData<{ due: boolean }>(key)?.due) {
        void qc.invalidateQueries({ queryKey: key });
      }
    };
    window.addEventListener(PASSWORD_DUE, again);
    return () => window.removeEventListener(PASSWORD_DUE, again);
  }, [qc, me]);
  const [current, setCurrent] = useState("");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  if (!me || !due.data?.due) return null;
  const min = due.data.min;
  const asksCurrent = signsInWithPassword();

  const submit = async () => {
    setBusy(true);
    const res = await setStaffPassword(me, value, asksCurrent ? current : undefined);
    setBusy(false);
    if (!res.ok) return toast.error("Not set", res.reason);
    if (res.signedOut) return signInAgain();
    toast.success("Your new password is set", "Use it the next time you sign in.");
    setCurrent("");
    setValue("");
    void qc.invalidateQueries();
  };

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        /* 287: a temporary one, set for them from People, is changed here too. */
        title={due.data.temporary ? "Set your own password" : "Set a longer password"}
        description={due.data.temporary
          ? `Your password was set for you by your manager. Choose your own, at least ${min} characters, to go on.`
          : `Your role now reaches more, so your password is at least ${min} characters. Set one to go on.`}
        size="sm"
        closable={false}
        footer={
          <>
            <Button variant="ghost" size="lg" onClick={() => void signOut().then(() => qc.clear())}>
              Sign out
            </Button>
            <Button variant="primary" size="lg" loading={busy}
                    disabled={value.length < min || (asksCurrent && !current)} onClick={() => void submit()}>
              Set it
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {asksCurrent && (
            <Field label="Current password">
              {(f) => (
                <Input {...fieldProps(f)} type="password" autoComplete="current-password"
                       value={current} className="h-12 text-base"
                       onChange={(e) => setCurrent(e.target.value)} />
              )}
            </Field>
          )}
          <Field label="A new password" hint={`At least ${min} characters.`}>
            {(f) => (
              <Input {...fieldProps(f)} type="password" autoComplete="new-password"
                     value={value} className="h-12 text-base"
                     onChange={(e) => setValue(e.target.value)} />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
