import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";

/* ══════════════════════════════════════════════════════════════════
   READ A QR TO ITS TEXT - the camera, or a photo or screenshot of it
   (the owner's D14-2: the Aadhaar Secure QR)

   The browser's own BarcodeDetector where it has one (Chrome on Android);
   else jsQR (Apache-2.0), loaded only when a guest or a clerk presses -
   with `import()`, so nobody else's page carries it (as `qrcode` is kept
   out of the guest's page, MODULE.md). This only READS: whether the QR is
   genuine is the server's question (api/src/aadhaarQr.ts).
   ══════════════════════════════════════════════════════════════════ */

type Source = HTMLVideoElement | HTMLCanvasElement;

/** The text of the first QR in the picture, or null. */
async function qrIn(source: Source, canvas: HTMLCanvasElement): Promise<string | null> {
  const Detector = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => {
    detect(s: Source): Promise<{ rawValue: string }[]>;
  } }).BarcodeDetector;
  if (Detector) {
    try {
      const found = await new Detector({ formats: ["qr_code"] }).detect(source);
      if (found[0]?.rawValue) return found[0].rawValue;
    } catch { /* this browser's detector cannot: jsQR below */ }
  }
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!w || !h) return null;
  if (source !== canvas) {
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d", { willReadFrequently: true })!.drawImage(source, 0, 0, w, h);
  }
  const { default: jsQR } = await import("jsqr");
  const image = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, w, h);
  return jsQR(image.data, w, h)?.data || null;
}

/** A photo drawn no larger than 2000px a side: an Aadhaar QR is dense, but a
    phone's full 12 megapixels only slow the reading down. */
async function drawn(file: File, canvas: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d", { willReadFrequently: true })!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

export function ReadQr(
  { onText, disabled = false }: { onText: (text: string) => void; disabled?: boolean },
) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const stop = () => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  };

  /* While the camera is on, look for a QR a few times a second. */
  useEffect(() => {
    if (!stream || !video.current) return;
    video.current.srcObject = stream;
    void video.current.play();
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || !video.current || !canvas.current) return;
      busy = true;
      const text = await qrIn(video.current, canvas.current).catch(() => null);
      busy = false;
      if (text) {
        window.clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        setStream(null);
        onText(text);
      }
    }, 300);
    return () => { window.clearInterval(timer); };
  }, [stream, onText]);

  /* The camera goes off when this leaves the page. */
  useEffect(() => () => { stream?.getTracks().forEach((t) => t.stop()); }, [stream]);

  const start = async () => {
    setProblem(null);
    try {
      setStream(await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
      }));
    } catch {
      setProblem("The camera could not be opened. Choose a photo of the QR instead.");
    }
  };

  const fromFile = async (f: File | undefined) => {
    if (!f || !canvas.current) return;
    setProblem(null);
    const text = await drawn(f, canvas.current).then((c) => qrIn(c, c)).catch(() => null);
    if (file.current) file.current.value = "";
    if (text) onText(text);
    else setProblem("No QR could be read in that picture. Take it closer, flat and in focus, with the whole QR in it.");
  };

  return (
    <div className="flex flex-col gap-2.5" data-read-qr>
      {stream ? (
        <>
          {/* The camera's own picture, so the QR can be held in view. */}
          <video ref={video} muted playsInline className="w-full rounded-lg bg-ink-900 aspect-[4/3] object-cover" />
          <Button type="button" variant="secondary" onClick={stop}>Stop the camera</Button>
        </>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <Button type="button" variant="primary" disabled={disabled} onClick={() => void start()}>
            Scan with the camera
          </Button>
          <Button type="button" variant="secondary" disabled={disabled} onClick={() => file.current?.click()}>
            Choose a photo of the QR
          </Button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => void fromFile(e.target.files?.[0])} />
      <canvas ref={canvas} hidden />
      {problem && <p className="text-sm text-brand-red-700">{problem}</p>}
    </div>
  );
}
