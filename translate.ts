import { commandPhrase, duration, exactSetting, lead, phrase, settingsPhrase, starterPrompt, summary, tail, target, toolsPhrase } from "./rules.ts";
import { STRINGS } from "./strings.ts";
import { TOOLS } from "./tools.ts";

const PROTECTED = [
  "pre", "code", "kbd", "script", "style", "svg", "textarea", "[contenteditable]", "[data-markdown-preview]",
  "[data-prompt-mention]", ".bb-thread-title:not(button *)", ".xterm", "diffs-container",
].join(",");
const ROW = "[data-timeline-row-id] span[title].inline-flex.whitespace-nowrap";
const TOOLS_PAGE = /^\/((plugins|skills|automations)(\/[^/]+)?|plugins\/bb--skills\/library(\/my-skills)?|plugins\/automations\/automations(\/.*)?)\/?$/;
const inTools = () => TOOLS_PAGE.test(location.pathname);
const outOfScope = (parent: Element) => {
  const path = location.pathname;
  if (!path.startsWith("/plugins")) return false;
  if (!inTools()) return parent.closest('[data-testid="plugin-panel-body"], main ol [aria-current="page"]') !== null;
  if (!/^\/plugins(\/[^/]+)?\/?$/.test(path)) return false;
  return parent.closest('[data-panel-id="thread-detail-secondary-panel"]') !== null
    || (path.length > "/plugins/".length && parent.closest('main ol [aria-current="page"]') !== null);
};
const isCard = (parent: Element) =>
  parent.closest('[data-testid^="plugin-row-"], [data-plugin-shelf-grid], [data-resource-row]') !== null
  || /^(Open .+ details|View details for .+)$/.test(parent.closest(".group")?.querySelector("button[aria-label]")?.getAttribute("aria-label") ?? "");
const inSettings = () => /^\/settings(\/|$)/.test(location.pathname);
const FLOATING = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="tooltip"], [data-sonner-toast], [data-sidebar="footer"]';
const COMPACT: Record<string, string> = { Full: "전체", Edits: "편집", Plan: "계획", Auto: "자동" };
const STATUS = /^(Work(ed|ing)|Think|Thought|Stop requested|Turn failed|Waiting for a(pproval|nswer)|Delivering answer|Answered$|Asked$|Approval needed|Permission |Provision|Context compacted|Compacting |(Running|Ran|Failed|Interrupted) (subagent|tool|workflow|background \w+):$|Background \w+ (failed|interrupted):$)/;
const ORDER = "data-korean-pack-order";
const DIFF_LABELS = "[data-unmodified-lines], [data-expand-all-button], [data-no-newline], [data-expand-line]";

const CSS = [
  `[${ORDER}="1"]{order:1}[${ORDER}="2"]{order:2}[${ORDER}="3"]{order:3}`,
  `[${ORDER}][data-korean-pack-tight]{margin-left:-0.25rem}`,
  ...Object.entries({ ...STRINGS, ...TOOLS })
    .filter(([en]) => /^(Ask |Describe the plugin|Send a follow|Queue a message|Setting up|Starting thread)/.test(en))
    .map(([en, ko]) => `[contenteditable] [data-placeholder=${JSON.stringify(en)}].is-editor-empty::before{content:${JSON.stringify(ko)}!important}`),
].join("\n");

const EDITOR = "main .tiptap[contenteditable]";
type Chain = { selectAll(): Chain; insertContent(text: string): Chain; focus(position: "end"): Chain; run(): boolean };
type EditorElement = Element & { editor?: { chain(): Chain } };

type Entry = { src: string; out: string };

const textRun = (first: Text) => {
  const run = [first];
  while (run[run.length - 1].nextSibling instanceof Text) run.push(run[run.length - 1].nextSibling as Text);
  return run;
};

const textIn = (element: Element) => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  return walker.nextNode() as Text | null;
};

const time = (text: string) => text.split(", ").map((part) => tail(part) ?? part).join(", ");
const system = (text: string) => {
  if (text === "System Message") return "시스템 메시지";
  const updated = /^(\d+) threads updated$/.exec(text);
  if (updated) return `스레드 ${updated[1]}개 업데이트됨`;
  const owner = /^Ownership changed for (\d+) threads$/.exec(text);
  return owner && `스레드 ${owner[1]}개의 상위 스레드 변경됨`;
};

const isName = (parent: Element, src: string) => {
  if (outOfScope(parent)) return true;
  if (inTools() && isCard(parent)) return true;
  if (parent.closest(".bb-thread-title")) return src !== "None";
  if (parent.closest('[data-sidebar="group-label"]')) return !/^(Threads|Pinned|Archived)$/.test(src);
  const option = parent.closest('[role="option"]');
  if (option?.querySelector("[data-palette-thread-details]")) return !parent.closest("[data-palette-thread-metadata]");
  if (parent.closest('section[aria-label="To-do list"]')) return !/^(\d+\/\d+ complete|To-do list)$/.test(src);
  if (parent.closest('section[aria-label="Provider usage"]') && /^(Max|High|Low|Medium)$/.test(src)) return true;
  if (parent.closest("li, button") && parent.closest(".flex-col.border")?.querySelector('[aria-label="Edit path"], [aria-label="Go to path"]')) return true;
  if (parent.closest("[data-question-form]")) {
    if (parent.matches("input, textarea")) return false;
    if (/^\d+ of \d+$/.test(src) && !parent.closest("button, label")) return false;
    return src !== "Other…" && !parent.closest("button:not([role]):not([aria-pressed])");
  }
  return false;
};
const isSettingsName = (parent: Element) => {
  if (parent.closest('[data-testid^="plugin-row-"], a[href*="/settings/plugins/"]')) return true;
  if (/^\/settings\/plugins\/./.test(location.pathname) && parent.closest("main") && !parent.closest('a[href="/settings"]')) return true;
  if (location.pathname === "/settings/archived" && parent.closest("main a[href*='/threads/'], main li")) return true;
  return false;
};
const settingsPart = (node: Text, src: string) => (src === "Install" && textRun(node).pop()!.nextSibling instanceof Element ? "~" : null);
const find = (parent: Element, src: string) => {
  if (parent.closest("[data-palette-results-viewport]")) return commandPhrase(src);
  if (inSettings()) return settingsPhrase(src);
  if (inTools() || location.pathname.startsWith("/plugins/")) return toolsPhrase(src);
  return phrase(src) ?? (parent.closest(FLOATING) ? exactSetting(src) : null);
};

export function startTranslation(): () => void {
  const texts = new WeakMap<Text, Entry>();
  const attributes = new WeakMap<Element, Record<string, Entry>>();

  const original = (node: Text) => {
    const entry = texts.get(node);
    return entry && node.data === entry.out ? entry.src : node.data;
  };
  const write = (node: Text, out: string) => {
    const src = original(node);
    texts.set(node, { src, out });
    if (node.data !== out) node.data = out;
  };
  const restore = (node: Text) => {
    const src = original(node);
    texts.delete(node);
    if (node.data !== src) node.data = src;
  };

  const setAttribute = (element: Element, name: string, translate: (src: string) => string | null) => {
    const value = element.getAttribute(name);
    if (!value) return;
    const entries = attributes.get(element) ?? {};
    const src = entries[name]?.out === value ? entries[name].src : value;
    const out = translate(src) ?? src;
    attributes.set(element, { ...entries, [name]: { src, out } });
    if (out !== value) element.setAttribute(name, out);
  };

  const translateRun = (first: Text, translate: (src: string) => string | null) => {
    const run = textRun(first);
    const src = run.map(original).join("");
    const out = src.trim() && translate(src.trim());
    if (!out) return run.forEach(restore);
    const text = out === "~" ? "\u200b" : out.startsWith("~") ? src.trimStart().replace(src.trim(), () => out.slice(1)) : src.replace(src.trim(), () => out);
    run.forEach((node, i) => write(node, i ? "" : text));
  };

  const sourceOf = (element: Element) => {
    const first = textIn(element);
    return first ? textRun(first).map(original).join("").trim() : "";
  };

  const translateRow = (row: HTMLElement) => {
    const parts = [...row.children].filter((part) => sourceOf(part));
    const sources = parts.map(sourceOf);
    const set = (i: number, out: string | null) => {
      const first = parts[i] && textIn(parts[i]);
      if (first) translateRun(first, () => out);
    };
    const order = parts.map(() => 0);
    const isTime = (i: number) => sources[i] !== undefined && duration(sources[i]) !== null;
    const hasTarget = parts.length > 1 && !isTime(1) && !/^[+\-−]\d+$/.test(sources[1]);
    let title: (src: string) => string | null = () => null;
    let tight = false;

    const whole = summary(sources[0]);
    const tool = /^(?:Ran|Running) (.+)$/.exec(sources[0])?.[1];
    const joined = !whole && hasTarget ? summary(`${sources[0]} ${sources[1]}`) : null;
    let rest = 1;
    if (whole || joined) {
      set(0, whole ?? joined);
      if (joined) { set(1, "\u200b"); rest = 2; }
      title = (src) => {
        const match = /^(.*?)( \(.*\))?$/.exec(src);
        return match && (summary(match[1]) ?? "") + (match[2] ? ` (${time(match[2].slice(2, -1))})` : "");
      };
    } else if (tool && sources[1] === `Run ${tool}`) {
      const ko = lead(sources[0], true);
      set(0, ko); set(1, "\u200b");
      rest = 2;
      title = () => ko;
    } else if (sources[0] === "Waiting for approval" && parts.length > 2) {
      set(0, "승인 대기 중");
      set(1, sources[1] === "to edit" ? "편집" : sources[1] === "to use" ? "사용" : "실행");
      order[0] = 2; order[1] = 1;
      order.fill(3, 3);
      rest = 3;
    } else if ((sources[0] === "Working" || sources[0] === "Worked for") && isTime(1)) {
      const ko = sources[0] === "Working" ? "동안 작업 중" : "동안 작업함";
      set(0, ko); set(1, duration(sources[1]));
      order[0] = 1; rest = 2;
      title = (src) => {
        const match = /\((.+)\)$/.exec(src);
        return match && `${time(match[1])} ${ko}`;
      };
    } else {
      const ko = lead(sources[0], hasTarget);
      if (ko) {
        set(0, ko);
        if (hasTarget) {
          order.fill(2, 2); order[0] = 1; rest = 2;
          set(1, target(sources[0], sources[1]));
          tight = /^에(서)? /.test(ko);
        }
        const head = sources[0];
        title = (src) => {
          if (!src.startsWith(head)) return null;
          const file = /^(Creat|Edit|Delet|Renam|Wr)/.test(head);
          const match = (file ? /^(.*?)((?: [+-]\d+)*)( \([^()]*\))?$/ : /^(.*?)()( \([^()]*\))?$/).exec(src.slice(head.length).trim());
          return match && [target(head, match[1]) ?? match[1], tight ? "" : " ", ko, match[2], match[3] ? ` (${time(match[3].slice(2, -1))})` : ""].join("").trim();
        };
      } else if (parts[0].matches("a") || parts[0].querySelector("a")) {
        restorePart(parts[0]);
        const end = sources[1];
        title = (src) => (end && tail(end) && src.endsWith(end) ? src.slice(0, -end.length) + tail(end) : null);
      } else {
        const known = STATUS.test(sources[0]) ? STRINGS[sources[0]] ?? null : system(sources[0]);
        const ko = sources[0] === "Permission denied:" ? "권한 거부됨:" : known;
        set(0, ko);
        title = (src) => ko && src.replace(sources[0], ko).replace(/\(([^()]*)\)$/, (_, inner: string) => `(${time(inner)})`);
      }
    }
    for (let i = rest; i < parts.length; i++) set(i, tail(sources[i]));
    parts.forEach((part, i) => {
      if (order[i]) part.setAttribute(ORDER, String(order[i]));
      else part.removeAttribute(ORDER);
      part.toggleAttribute("data-korean-pack-tight", tight && i === 0);
    });
    setAttribute(row, "title", title);
  };
  const restorePart = (part: Element) => {
    const first = textIn(part);
    if (first) textRun(first).forEach(restore);
  };

  const translateText = (node: Text) => {
    if (node.previousSibling instanceof Text) return;
    const parent = node.parentElement!;
    translateRun(node, (src) => {
      if (isName(parent, src)) return null;
      if (inSettings() && !parent.closest(FLOATING)) return isSettingsName(parent) ? null : settingsPart(node, src) ?? find(parent, src);
      const short = /^(\d+[dhms](?: \d+[hms])*)( · .+)?$/.exec(src);
      if (short) return duration(short[1]) + (short[2] ?? "");
      if (src === "now") return parent.closest('section[aria-label="Provider usage"]') ? "지금" : "방금";
      if (src === "New" && parent.closest('[data-testid^="git-diff"]')) return "이후";
      if (parent.closest("[data-promptbox-compact-label]") && COMPACT[src]) return COMPACT[src];
      if (src === "New" && parent.closest('[data-testid="thread-unread-divider"]')) return "새 메시지";
      if (src === "Other…" && parent.closest("[data-question-form]")) return "직접 입력…";
      if (src === "New" && /^(branch|브랜치)$/.test(parent.nextElementSibling?.textContent ?? "")) return "새";
      if (src === "branch" && parent.previousElementSibling) return "브랜치";
      if (!inSettings() && !(src in STRINGS)) {
        if (/^Remove [^"]/.test(src)) return null;
        if (/ settings$/.test(src) && !parent.closest('[role="option"]')) return null;
        if (/^(Set up .+ on .+|Switch to .+)$/.test(src) && !parent.closest('[role="dialog"], [role="option"]')) return null;
      }
      if (src === "Open" && parent.closest('[role="dialog"], [role="alertdialog"]')) return "열기";
      return find(parent, src);
    });
  };
  const translateAttributes = (element: Element) => {
    for (const name of ["title", "placeholder"]) {
      if (element.hasAttribute(name)) setAttribute(element, name, (src) => (isName(element, src) || (inSettings() && isSettingsName(element)) ? null : find(element, src)));
    }
  };

  const diffs = new Map<ShadowRoot, MutationObserver>();
  const translateDiff = (root: ShadowRoot) => {
    root.querySelectorAll(DIFF_LABELS).forEach((label) => {
      const first = textIn(label);
      if (first) translateRun(first, phrase);
    });
  };
  const watchDiff = (element: Element) => {
    const root = element.shadowRoot;
    if (!root || diffs.has(root)) return;
    for (const [old, watcher] of diffs) {
      if (old.host.isConnected) continue;
      watcher.disconnect();
      diffs.delete(old);
    }
    const watcher = new MutationObserver(() => {
      translateDiff(root);
      watcher.takeRecords();
    });
    diffs.set(root, watcher);
    translateDiff(root);
    watcher.observe(root, { subtree: true, childList: true, characterData: true });
  };

  const translateStarter = (editable: Element) => {
    const out = starterPrompt(editable.textContent ?? "");
    if (out) (editable as EditorElement).editor?.chain().selectAll().insertContent(out).focus("end").run();
  };

  const visit = (root: Node) => {
    const start = root instanceof Element ? root : root.parentElement;
    if (!start?.isConnected) return;
    if (start.matches("diffs-container")) return watchDiff(start);
    const row = start.closest<HTMLElement>(ROW);
    if (row) return translateRow(row);
    if (start.matches("textarea")) translateAttributes(start);
    const editable = start.closest(EDITOR);
    if (editable) translateStarter(editable);
    if (start.closest(PROTECTED)) return;
    if (root instanceof Text) {
      let first = root;
      while (first.previousSibling instanceof Text) first = first.previousSibling;
      return translateText(first);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
      if (node.matches("textarea")) translateAttributes(node);
      if (node.matches("diffs-container")) watchDiff(node);
      if (node.matches(EDITOR)) translateStarter(node);
      if (node.matches(PROTECTED)) return NodeFilter.FILTER_REJECT;
      if (node.matches(ROW)) {
        translateRow(node as HTMLElement);
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    });
    for (let node: Node | null = root; node; node = walker.nextNode()) {
      if (node instanceof Text) translateText(node);
      else if (node instanceof Element) translateAttributes(node);
    }
  };

  const observer = new MutationObserver((records) => {
    const targets = new Set<Node>();
    for (const record of records) {
      if (record.type !== "childList") targets.add(record.target);
      else if (record.target instanceof Element && record.target.closest(ROW)) targets.add(record.target);
      else record.addedNodes.forEach((node) => targets.add(node));
    }
    targets.forEach(visit);
    observer.takeRecords();
  });

  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  visit(document.body);
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["title", "placeholder"],
  });

  return () => {
    observer.disconnect();
    style.remove();
    for (const [root, watcher] of diffs) {
      watcher.disconnect();
      root.querySelectorAll(DIFF_LABELS).forEach(restorePart);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node: Node | null = document.body; node; node = walker.nextNode()) {
      if (node instanceof Text) restore(node);
      else if (node instanceof Element) {
        node.removeAttribute(ORDER);
        node.removeAttribute("data-korean-pack-tight");
        const entries = attributes.get(node);
        for (const name in entries) {
          if (node.getAttribute(name) === entries[name].out) node.setAttribute(name, entries[name].src);
        }
      }
    }
  };
}
