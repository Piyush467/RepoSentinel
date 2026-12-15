"use client";

import * as React from "react";

import { THEME_STORAGE_KEY } from "@/lib/theme-script";

export type ThemePreference = "light" | "dark" | "system";

const CHANGE_EVENT = "reposentinel-theme-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readPreference(): ThemePreference {
  const value = document.documentElement.getAttribute("data-theme");
  return value === "dark" || value === "system" ? value : "light";
}

export function setThemePreference(theme: ThemePreference) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage can be blocked; the theme still applies until reload.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    media.removeEventListener("change", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

export function useThemePreference(): ThemePreference {
  return React.useSyncExternalStore(subscribe, readPreference, () => "light");
}

/** For libraries that need real colour values instead of CSS variables. */
export function useIsDarkTheme(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    () => {
      const theme = readPreference();
      return theme === "dark" || (theme === "system" && window.matchMedia(DARK_QUERY).matches);
    },
    () => false,
  );
}
