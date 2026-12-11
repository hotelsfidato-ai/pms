import { useQuery } from "@tanstack/react-query";
import { useCurrentHotel } from "@/lib/session";
import { Field, fieldProps, NativeSelect } from "@/components/ui";
import { getCardMachines } from "../data/money";

/* ══════════════════════════════════════════════════════════════════
   WHICH CARD MACHINE (330, release 44 FIN2): shown under a payment form
   when one of its ways of paying is a card and the hotel has a machine
   switched on. Optional, unless the hotel's switch makes it compulsory
   (Accounts › Setup › Card machines) - then the server refuses a card
   payment without it, in words. Every card line of the payment takes it.
   ══════════════════════════════════════════════════════════════════ */

export function CardMachineField({ hotelId, methods = [], forCard, value, onChange, className }: {
  hotelId: string;
  /** The ways of paying on the form, by their words ("Card", "Amex"). */
  methods?: string[];
  /** Said by the form itself: the restaurant's ways are its own (card, not a word). */
  forCard?: boolean;
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  const kinds = useCurrentHotel()?.deskRules?.paymentMethods ?? [];
  const card = forCard ?? methods.some((m) => kinds.find((k) => k.label === m)?.kind === "card");
  const q = useQuery({
    queryKey: ["card-machines", hotelId],
    queryFn: () => getCardMachines(hotelId),
    enabled: card && !!hotelId,
    staleTime: 60_000,
  });
  const on = (q.data?.machines ?? []).filter((m) => m.isActive);
  if (!card || !on.length) return null;
  const required = q.data!.required;
  return (
    <Field label="Card machine" required={required}
      hint={required ? "This hotel asks which machine took every card payment." : "Optional: for the card reconciliation."}>
      {(f) => (
        <NativeSelect {...fieldProps(f)} value={value} className={className} data-card-machine
          onChange={(e) => onChange(e.target.value)}>
          <option value="" disabled={required}>{required ? "Choose" : "Not named"}</option>
          {on.map((m) => <option key={m.id} value={m.id}>{m.bank ? `${m.name} · ${m.bank}` : m.name}</option>)}
        </NativeSelect>
      )}
    </Field>
  );
}

/** What the payment sends: the machine only when one is chosen. */
export const cardMachinePayload = (id: string) => (id ? { cardMachineId: id } : {});
