"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect } from "react";

type Theme = "light" | "dark";

export function ThemeToggle() {
  useEffect(() => {
    try {
      const saved = localStorage.getItem("aw-theme");
      document.documentElement.dataset.theme = saved === "light" ? "light" : "dark";
    } catch { document.documentElement.dataset.theme = "dark"; }

  }, []);

  function toggleTheme() {
    const current = (document.documentElement.dataset.theme as Theme | undefined) ?? "dark";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("aw-theme", next); } catch { /* Storage is optional. */ }
  }

  return (
    <button
      className="icon-button"
      onClick={toggleTheme}
      type="button"
      aria-label="Toggle light and dark mode"
      title="Toggle light and dark mode"
    >
      <Sun className="theme-icon-light" size={17} />
      <Moon className="theme-icon-dark" size={17} />
    </button>
  );
}
