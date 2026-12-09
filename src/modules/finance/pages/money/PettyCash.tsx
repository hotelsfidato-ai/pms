import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useUi } from "@/lib/ui";
import { Page, PageHeader, Card, Skeleton, Switch, toast } from "@/components/ui";
import { getPettyCashRules, setPettyCashRules } from "@/modules/finance/data/money";

/* ══════════════════════════════════════════════════════════════════
   PETTY CASH (the owner, 3 December): one switch. On, an expense from the
   desk's drawer or a restaurant's tin is not saved without its bill's
   photo - the server refuses it, not only the screen. Off by default,
   what every hotel did before. It saves as it is tapped.
   ══════════════════════════════════════════════════════════════════ */

export default function PettyCashSettingsPage() {
  const hotelId = useUi((s) => s.hotelId);
  const qc = useQueryClient();
  const view = useQuery({ queryKey: ["petty-cash-rules", hotelId], queryFn: () => getPettyCashRules(hotelId) });

  const save = async (photoRequired: boolean) => {
    const res = await setPettyCashRules(hotelId, photoRequired);
    if (!res.ok) return void toast.error("Not saved", res.reason);
    toast.success(photoRequired ? "A photo is now required" : "A photo is now optional");
    await qc.invalidateQueries({ queryKey: ["petty-cash-rules", hotelId] });
  };

  return (
    <Page>
      <PageHeader title="Petty cash rules"
        description="What an expense paid from the front desk's drawer or a restaurant's tin must carry." />
      {!view.data ? <Skeleton className="h-24" /> : (
        <Card className="p-4" data-petty-cash-settings>
          <Switch checked={view.data.photoRequired} onCheckedChange={(v) => void save(v)}
            label="A photo of the bill is required for an expense"
            description="On: Cashiering and Close restaurant day will not save an expense without its photo. Off: the photo can be added later. The Petty cash report shows which expenses have none." />
        </Card>
      )}
    </Page>
  );
}
