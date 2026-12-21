"use client";
import { useEffect } from "react";

/** Registers the service worker used for Web Push and the PWA shell. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("SW registration failed", e));
    }
  }, []);
  return null;
}
