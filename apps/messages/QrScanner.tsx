// Scanning someone's profile code (or a conversation invite) from inside
// Desk, so nobody needs to leave for the camera app and come back.
//
// - Where the page may use the camera (a browser, the desktop app), it shows
//   the camera live and reads the code as soon as it's in view.
// - The Android app doesn't hold the camera permission (see
//   mobile/plugins/withCameraCapture.js): there, "Take a photo" opens the
//   phone's camera app, and the code is read from the photo. That button is
//   offered everywhere, with "Choose a picture" for a screenshot.
//
// A code that's a Desk link (#hello: or #share:) opens right here, in this
// vault; anything else is shown as not a Desk code.
import React, { useEffect, useRef, useState } from "react";
import { Camera, ImageIcon } from "lucide-react";
import jsQR from "jsqr";
import { inAndroidApp } from "@desk/platform/appNotifications";
import { HELLO_PREFIX } from "./hello";
import { Modal } from "./Modal";

/** Opens the scanner: /messages#scan (Contacts links here). */
export const SCAN_HASH = "#scan";

/** The Desk part of a scanned code (its #hello: or #share: hash), if any. */
export function deskHashOf(text: string): string | null {
  const at = text.indexOf("#");
  if (at < 0) return null;
  const hash = text.slice(at).trim();
  if (hash.startsWith(HELLO_PREFIX) || hash.startsWith("#share:")) return hash;
  return null;
}

/** A QR code's text in a picture, trying it smaller if it's big. */
function readImage(source: CanvasImageSource, w: number, h: number) {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  for (const max of [1200, 800, 1600]) {
    const scale = Math.min(1, max / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const found = jsQR(data, canvas.width, canvas.height, {
      inversionAttempts: "attemptBoth",
    });
    if (found?.data) return found.data;
  }
  return null;
}

async function readFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return readImage(img, img.naturalWidth, img.naturalHeight);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const canUseCamera = () =>
  !inAndroidApp() &&
  typeof navigator !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia;

export function QrScanner({
  onClose,
  onFound,
}: {
  onClose: () => void;
  /** A Desk code's hash (#hello:… or #share:…). */
  onFound: (hash: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLInputElement>(null);
  const [live, setLive] = useState<"off" | "starting" | "on" | "denied">(
    canUseCamera() ? "starting" : "off",
  );
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = useRef(false);

  const found = (text: string | null): boolean => {
    if (done.current) return true;
    if (!text) return false;
    const hash = deskHashOf(text);
    if (!hash) {
      setMessage(
        "That isn't a Desk code. Ask for the QR code under My profile in their Messages.",
      );
      return false;
    }
    done.current = true;
    onFound(hash);
    return true;
  };

  // The camera, live, read a few times a second
  useEffect(() => {
    if (live !== "starting") return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      })
      .then(async (s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        const v = video.current;
        if (!v) return;
        v.srcObject = s;
        await v.play().catch(() => {});
        setLive("on");
        timer = setInterval(() => {
          if (!v.videoWidth || done.current) return;
          const text = readImage(v, v.videoWidth, v.videoHeight);
          if (text) found(text);
        }, 300);
      })
      .catch(() => !stopped && setLive("denied"));
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live === "starting"]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setMessage(null);
    const text = await readFile(file).catch(() => null);
    setBusy(false);
    if (!text)
      setMessage(
        "No QR code found in that picture. Try again with the code filling most of the photo.",
      );
    else found(text);
  };

  return (
    <Modal title="Scan a code" onClose={onClose}>
      <div className="msg-form msg-profile">
        {live === "starting" || live === "on" ? (
          <div className="msg-scan-view">
            <video ref={video} muted playsInline aria-label="Camera" />
            <span className="msg-scan-frame" aria-hidden />
            {live === "starting" && (
              <div className="msg-scan-status">
                <span className="msg-spinner" /> Opening the camera…
              </div>
            )}
          </div>
        ) : (
          <p className="msg-hint msg-profile-hint">
            {live === "denied"
              ? "Desk can't use the camera here. Take a photo of the code instead."
              : "Take a photo of their profile code. Desk reads it and adds them."}
          </p>
        )}
        {live === "on" && (
          <p className="msg-hint msg-profile-hint">
            Point the camera at their profile code.
          </p>
        )}
        {message && (
          <p className="msg-error" role="alert">
            {message}
          </p>
        )}
        <div className="msg-actions msg-actions-center">
          <button
            className={`msg-btn${live === "on" || live === "starting" ? "" : " msg-btn-primary"}`}
            onClick={() => photo.current?.click()}
            disabled={busy}
          >
            <Camera size={16} /> {busy ? "Reading…" : "Take a photo"}
          </button>
          <button
            className="msg-btn"
            onClick={() => picture.current?.click()}
            disabled={busy}
          >
            <ImageIcon size={16} /> Choose a picture
          </button>
        </div>
        <input
          ref={photo}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={onFile}
        />
        <input
          ref={picture}
          type="file"
          accept="image/*"
          hidden
          onChange={onFile}
        />
        <div className="msg-actions">
          <button className="msg-btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
