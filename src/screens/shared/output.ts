import { toast } from "../../ui/index.tsx";

export function saveFile(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name.replace(/[\\/:*?"<>|]+/g, " ").trim() }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function copyText(text: string, done = "Copied to the clipboard", blocked = "The browser blocked copying. Select the text and copy it.") {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast(blocked, { tone: "bad" });
  }
}
