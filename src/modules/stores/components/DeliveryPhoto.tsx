import { useRef, useState } from "react";
import { Camera, Image as ImageIcon } from "lucide-react";
import { Button, Dialog, DialogContent, toast } from "@/components/ui";
import { attachDeliveryPhoto, deliveryPhoto } from "@/modules/stores/data/stores";

/* THE SUPPLIER'S BILL ON A DELIVERY (the owner, 5 December), as the bar's
   bills show theirs (BarBills.tsx): "Photo of the bill" opens it; a delivery
   without one offers to add it to whoever may receive, and says "No photo"
   to everybody else. Used on the Store's History and on a received purchase. */
export function DeliveryPhoto({ code, deliveryId, has, mayAttach, title, onAttached }: {
  code: string; deliveryId: string; has: boolean; mayAttach: boolean;
  /** The dialog's title: what the bill is for. */
  title: string;
  onAttached: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const show = async () => {
    const got = await deliveryPhoto(code, deliveryId);
    if (!got.ok) return toast.error("No photo", got.reason);
    setUrl(got.url);
  };
  const attach = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    const res = await attachDeliveryPhoto(code, deliveryId, file);
    setBusy(false);
    if (!res.ok) return toast.error("The photo was not saved", res.reason);
    toast.success("Photo of the bill saved");
    onAttached();
  };

  if (has) {
    return (
      <>
        <Button size="sm" variant="secondary" leadingIcon={<ImageIcon />}
                onClick={() => void show()}>Photo of the bill</Button>
        <Dialog open={url !== null} onOpenChange={(o) => { if (!o) setUrl(null); }}>
          <DialogContent title={title} className="max-w-3xl">
            {url && <img src={url} alt={title} className="w-full rounded-md" />}
          </DialogContent>
        </Dialog>
      </>
    );
  }
  if (!mayAttach) return <span className="text-sm text-grey-500">No photo</span>;
  return (
    <>
      <Button size="sm" variant="secondary" leadingIcon={<Camera />} loading={busy}
              onClick={() => picker.current?.click()}>Add the bill's photo</Button>
      <input ref={picker} type="file" accept="image/*" capture="environment" hidden
             aria-label="Photo of the bill"
             onChange={(e) => void attach(e.target.files?.[0])} />
    </>
  );
}
