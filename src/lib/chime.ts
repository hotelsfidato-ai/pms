import { useEffect, useRef } from "react";
import { useTitleCount } from "@/lib/documentTitle";

/* ══════════════════════════════════════════════════════════════════
   A CHIME FOR SOMETHING NEW (PAT-18, UXO-20, D27-400)

   A guest's room-service order waited on the Terminal until somebody
   looked, and a new ticket reached the Kitchen in silence - a chef with
   their back to the wall screen missed it until somebody shouted. One
   short tone, made here (no sound file to fetch), when the count of
   waiting things goes up; the count also goes in the tab's title.

   On or off for THIS device (a bar screen beside a quiet lobby), kept as
   the Kitchen's kind filter is. A browser plays nothing until the page
   has been touched once, so the first tap anywhere wakes the sound.
   ══════════════════════════════════════════════════════════════════ */

const KEY = "pms.chime";

export function chimeOn(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}

export function setChimeOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* this device keeps none */ }
}

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    void ctx.resume().catch(() => {});
    return ctx;
  } catch {
    return null; /* no sound on this device */
  }
}

/** Two short notes, under half a second. */
export function chime() {
  if (!chimeOn()) return;
  const a = audio();
  if (!a) return;
  try {
    const t = a.currentTime;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.setValueAtTime(1320, t + 0.15);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + 0.5);
  } catch { /* a tone that cannot play is not an error worth a screen */ }
}

/** Chimes when `count` goes up (never on the first read) and puts it in the
    tab's title. Undefined is "not read yet". */
export function useNewCount(source: string, count: number | undefined) {
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (count === undefined) return;
    if (last.current !== undefined && count > last.current) chime();
    last.current = count;
  }, [count]);

  /* The first touch of the page lets the sound play later. */
  useEffect(() => {
    const wake = () => { if (chimeOn()) audio(); };
    document.addEventListener("pointerdown", wake, { once: true });
    return () => document.removeEventListener("pointerdown", wake);
  }, []);

  useTitleCount(source, count ?? 0);
}
