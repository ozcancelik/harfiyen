import "@fontsource-variable/inter";
// First: the theme is in place before anything renders.
import "./lib/theme";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { T } from "./i18n";
import { setSpeakerName } from "./lib/speakers";
import "./index.css";

setSpeakerName(T.errors.speaker);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .then((reg) => {
        // An installed app resumes from the background without navigating, which
        // is the only time the browser checks for a new worker on its own.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });
}
