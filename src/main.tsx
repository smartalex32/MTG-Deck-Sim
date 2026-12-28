import "@fontsource-variable/instrument-sans/standard.css";
import "./ui/tokens.css";
import "./ui/ui.css";
import "./app/app.css";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
