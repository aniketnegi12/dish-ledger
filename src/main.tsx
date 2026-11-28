import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { applyTheme, captureAttribution, readTheme } from "./lib/prefs";
import "./styles.css";

// Applied before the first paint so a saved theme never flashes the wrong way.
applyTheme(readTheme());
captureAttribution();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
