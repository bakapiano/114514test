import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Ensure AudioManager's `/assets/maimai/chart/*.wav` resolves properly under GitHub Pages subpaths
const baseUrl = import.meta.env.BASE_URL.replace(/\/+$/, "");
if (baseUrl && baseUrl !== "") {
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/assets/maimai/chart/")) {
      return origFetch(`${baseUrl}${input}`, init);
    }
    return origFetch(input, init);
  };
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
