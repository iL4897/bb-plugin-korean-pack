import { commandPhrase, settingsPhrase } from "./rules.ts";

type Setting = { title: string; keywords: string[]; icon?: { kind: string } };
type Command = { title: string; group: string; bucket: string; id: string };
type Fiber = { return: Fiber | null; updateQueue?: { memoCache?: { data: unknown[][] } } | null };

const isSetting = (item: unknown): item is Setting =>
  typeof item === "object" && item !== null && "title" in item && "keywords" in item && Array.isArray(item.keywords);
const isCommand = (item: unknown): item is Command =>
  typeof item === "object" && item !== null && "title" in item && "group" in item && "bucket" in item;

function* searchItems(input: Element) {
  const key = Object.keys(input).find((name) => name.startsWith("__reactFiber$"));
  let fiber = key ? (input as unknown as Record<string, Fiber | null>)[key] : null;
  for (let depth = 0; fiber && depth < 15; depth++, fiber = fiber.return) {
    for (const cache of fiber.updateQueue?.memoCache?.data ?? []) {
      for (const value of cache) if (Array.isArray(value)) yield* value as unknown[];
    }
  }
}

export function startKoreanSearch(): () => void {
  const undo = new Map<string[], () => void>();
  const done = new WeakSet<Command>();
  const index = (event: Event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.getAttribute("role") !== "combobox") return;
    for (const item of searchItems(input)) {
      if (isSetting(item)) {
        const { keywords } = item;
        if (undo.has(keywords) || item.icon?.kind === "plugin") continue;
        const korean = settingsPhrase(item.title);
        if (!korean) continue;
        keywords.push(korean);
        undo.set(keywords, () => keywords.splice(keywords.indexOf(korean), 1));
      } else if (isCommand(item)) {
        if (done.has(item) || item.group === "Browser" || item.id.startsWith("plugin:")) continue;
        const korean = commandPhrase(item.title);
        if (!korean || !Object.isExtensible(item)) continue;
        item.group += ` ${korean}`;
        done.add(item);
      }
    }
  };
  document.addEventListener("focusin", index, true);
  document.addEventListener("input", index, true);
  return () => {
    document.removeEventListener("focusin", index, true);
    document.removeEventListener("input", index, true);
    undo.forEach((restore) => restore());
  };
}
