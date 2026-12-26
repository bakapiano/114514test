import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Rewrite AudioManager's `/assets/maimai/chart/*.wav` to compact `.m4a` (~435 KB vs 2.88 MB)
// and resolve under Vite BASE_URL (including GitHub Pages subpaths).
const baseUrl = import.meta.env.BASE_URL.replace(/\/+$/, "");
const origFetch = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === "string" && input.startsWith("/assets/maimai/chart/")) {
    const rewritten = input.endsWith(".wav") ? `${input.slice(0, -4)}.m4a` : input;
    return origFetch(`${baseUrl}${rewritten}`, init);
  }
  return origFetch(input, init);
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
