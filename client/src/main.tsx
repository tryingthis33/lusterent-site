import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { initAppMode } from "./lib/app-mode";

initAppMode();
createRoot(document.getElementById("root")!).render(<App />);
