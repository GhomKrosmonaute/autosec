import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/atkinson-hyperlegible-next";
import "@autosec/theme/theme.css";
import "./app.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root") as HTMLElement).render(<App />);
