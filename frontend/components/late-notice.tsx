"use client";

import { useEffect, useState } from "react";

import { LATE_EVENT } from "@/lib/api";

/** Only the web version needs this: its server sleeps while nobody uses it. */
export function LateNotice() {
  const [late, setLate] = useState(0);
  useEffect(() => {
    const listen = (event: Event) => setLate((event as CustomEvent<number>).detail);
    window.addEventListener(LATE_EVENT, listen);
    return () => window.removeEventListener(LATE_EVENT, listen);
  }, []);
  return <p className="late-notice" role="status">{late ? "Still calculating. If the server was asleep, the first result can take up to a minute." : null}</p>;
}
