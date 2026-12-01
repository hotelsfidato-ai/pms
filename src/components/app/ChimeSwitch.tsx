import { useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/cn";
import { chime, chimeOn, setChimeOn } from "@/lib/chime";

/** The chime on or off on this device (PAT-18, UXO-20). Turning it on
    plays it once, so the person hears what it sounds like - and the tap
    is what lets the browser play it later. */
export function ChimeSwitch({ className }: { className?: string }) {
  const [on, setOn] = useState(chimeOn);
  const flip = () => {
    setChimeOn(!on);
    setOn(!on);
    if (!on) chime();
  };
  return (
    <button
      type="button"
      onClick={flip}
      title={on ? "Chime on: tap to turn off on this device" : "Chime off: tap to turn on on this device"}
      className={cn(
        "press inline-flex items-center gap-1.5 h-10 pointer-coarse:min-h-11 px-3 rounded-full border text-sm font-medium cursor-pointer shrink-0",
        on ? "border-grey-300 bg-white text-ink-900 hover:bg-grey-50"
          : "border-grey-200 bg-grey-100 text-grey-600 hover:text-ink-900",
        className,
      )}
    >
      {on ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
      {on ? "Chime on" : "Chime off"}
    </button>
  );
}
