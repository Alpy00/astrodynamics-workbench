"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Fills the window, and the whole screen where the browser allows it, with the surrounding view. */
export function ExpandButton() {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const stage = button.current?.closest<HTMLElement>(".stage");
    if (!open || !stage) return;
    stage.dataset.expanded = "";
    document.documentElement.style.overflow = "hidden";
    let native = false;
    // Some hosts refuse real full screen. The view still fills the window then.
    stage.requestFullscreen?.().then(() => { native = true; }, () => undefined);
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const change = () => { if (native && !document.fullscreenElement) setOpen(false); };
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", change);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("fullscreenchange", change);
      delete stage.dataset.expanded;
      document.documentElement.style.overflow = "";
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [open]);
  const text = open ? "Leave full screen" : "Full screen";
  return (
    <button ref={button} type="button" className="scene-button" onClick={() => setOpen(!open)} aria-pressed={open} aria-label={text} title={text}>
      {open ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  );
}
