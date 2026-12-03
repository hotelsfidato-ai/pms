import { Button } from "@/components/ui";
import { LeaveGuard } from "./LeaveGuard";

/* ══════════════════════════════════════════════════════════════════
   A SETTINGS FORM PAGE'S SAVE (R30, eZee's Configuration)

   The last thing on the page: Save at the bottom right, sticky, so it is in
   reach however long the form; it waits for a change, and while one is not
   saved a move to another screen asks first (LeaveGuard). A page whose
   switches save as they are tapped has none.
   ══════════════════════════════════════════════════════════════════ */

export function SettingsSave({ dirty, saving, onSave, label = "Save" }: {
  dirty: boolean; saving: boolean; onSave: () => void; label?: string;
}) {
  return (
    <>
      <LeaveGuard when={dirty && !saving} what="What you changed on this page is not saved." />
      <div data-settings-save
        className="sticky bottom-0 z-10 mt-5 -mx-5 sm:-mx-7 px-5 sm:px-7 py-3 bg-white/95 border-t border-grey-200 flex justify-end">
        <Button variant="primary" loading={saving} disabled={!dirty} onClick={onSave}>{label}</Button>
      </div>
    </>
  );
}
