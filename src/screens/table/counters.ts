// Official punch-out counter art, for the nine keywords that have it.
const files = import.meta.glob<string>("../../assets/counters/*.png", { eager: true, query: "?url", import: "default" });
const art = new Map(Object.entries(files).map(([path, url]) => [path.split("/").at(-1)!.replace(".png", ""), url]));

export const counterArt = (name: string): string | undefined => art.get(name.toLowerCase().replaceAll(" ", "-"));
