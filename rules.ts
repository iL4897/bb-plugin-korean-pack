import { SETTINGS } from "./settings.ts";
import { STRINGS } from "./strings.ts";
import { BRIEFS, STARTERS, TOOLS } from "./tools.ts";

const normalize = (text: string) => text.replace(/’/g, "'");
const NUMBER = /^(n|m|max|total|length|status|port|durationMs|usedPercent|remoteClients|\w+Count)$/;

type Table = { exact: Map<string, string>; patterns: { regex: RegExp; names: string[]; ko: string }[] };
const table = (strings: Record<string, string>, longest: number): Table => ({
  exact: new Map(Object.entries(strings).map(([en, ko]) => [normalize(en), ko])),
  patterns: Object.entries(strings)
    .filter(([en]) => en.includes("{"))
    .sort(([a], [b]) => b.length - a.length)
    .map(([en, ko]) => {
      const names: string[] = [];
      const source = normalize(en)
        .replace(/[.*+?^$()|[\]\\]/g, "\\$&")
        .replace("\\(s\\)", "s?")
        .replace(/\{(\w+)\}/g, (_, name: string) => {
          names.push(name);
          return NUMBER.test(name) ? "([\\d.,]+[kKmM]?)" : `(.{1,${longest}}?)`;
        });
      return { regex: new RegExp(`^${source}$`), names, ko };
    }),
});
const base = table(STRINGS, 60);
const settings = table(SETTINGS, 300);
const tools = table({ ...TOOLS, ...BRIEFS }, 300);
const { exact } = base;

const fill = ({ patterns }: Table, key: string, valueOf: (value: string) => string | null | undefined) => {
  for (const { regex, names, ko } of patterns) {
    const match = regex.exec(key);
    if (!match) continue;
    return names.reduce((out, name, i) => {
      const value = match[i + 1];
      return out.replace(`{${name}}`, () => (name === "n" || ko === "{name} 설정" ? value : valueOf(value) ?? value));
    }, ko);
  }
  return null;
};

const UNITS: Record<string, string> = { d: "일", h: "시간", m: "분", s: "초" };

export function duration(text: string): string | null {
  if (!/^\d+[dhms]( \d+[hms])*$/.test(text)) return null;
  return text.replace(/(\d+)([dhms])/g, (_, n: string, unit: string) => n + UNITS[unit]);
}

const withTail = (text: string | null, end: string) => text && text + end;

export function phrase(text: string): string | null {
  const key = normalize(text);
  const found = exact.get(key);
  if (found) return found;
  const more = /^(.+?)(…|\.\.\.)$/.exec(key);
  if (more && exact.has(more[1])) return exact.get(more[1]) + more[2];
  const time = duration(key);
  if (time) return time;
  const meta = /^(.+ · )(\d+[mhdw] ago|just now|Yesterday)$/.exec(key);
  if (meta) return meta[1] + phrase(meta[2]);
  const shortcut = /^(.+) (\((?:Ctrl|Alt|Shift|Cmd|⌘|⌥|⇧|⌃).*\))$/.exec(key);
  if (shortcut) return withTail(phrase(shortcut[1]), ` ${shortcut[2]}`);
  const changed = /^(Uncommitted|Untracked|Committed) · (\d+) files?(,?)$/.exec(key);
  if (changed) return `${exact.get(changed[1])} · 파일 ${changed[2]}개${changed[3]}`;
  const timed = /^(.+) \((\d[\dhms ]*)\)$/.exec(key);
  if (timed && duration(timed[2])) return withTail(phrase(timed[1]), ` (${duration(timed[2])})`);
  const labelled = /^(Environment|Project|Mode|Machine|Branch): (.+)$/.exec(key);
  if (labelled) return `${phrase(labelled[1])}: ${phrase(labelled[2]) ?? labelled[2]}`;
  const permission = /^Permission mode: (.+?) - (.+)$/.exec(key);
  if (permission) return `권한 모드: ${phrase(permission[1]) ?? permission[1]} - ${phrase(permission[2]) ?? permission[2]}`;
  const model = /^(.+: .+ · )(.+) reasoning$/.exec(key);
  if (model) return `${model[1]}추론 수준 ${phrase(model[2]) ?? model[2]}`;
  return fill(base, key, (value) => duration(value) ?? exact.get(value) ?? (/^[\d,]+ files?, /.test(value) ? phrase(value) : null));
}

function setting(key: string): string | null {
  return settings.exact.get(key) ?? exact.get(key)
    ?? fill(settings, key, (value) => duration(value) ?? settings.exact.get(value) ?? (/^\d+ [a-z]+$/.test(value) ? setting(value) : null) ?? phrase(value))
    ?? phrase(key);
}

export function settingsPhrase(text: string): string | null {
  const key = normalize(text);
  const whole = settings.exact.get(key) ?? exact.get(key);
  if (whole) return whole;
  const sentences = key.split(/(?<=[.?!]) /);
  if (sentences.length > 1) {
    const out = sentences.map(setting);
    if (out.every(Boolean)) return out.join(" ");
  }
  const parts = key.split(" · ");
  if (parts.length > 1) {
    const out = parts.map(setting);
    if (out.some(Boolean)) return out.map((part, i) => part ?? parts[i]).join(" · ");
  }
  return setting(key);
}

export function commandPhrase(text: string): string | null {
  const page = /^(.+) settings$/.exec(text);
  const known = page && settings.exact.get(page[1]);
  return known ? `${known} 설정` : phrase(text);
}

export const exactSetting = (text: string) => settings.exact.get(normalize(text)) ?? null;

export function toolsPhrase(text: string): string | null {
  const key = normalize(text);
  if (key.startsWith(": ")) return withTail(": ", toolsPhrase(key.slice(2)) ?? key.slice(2));
  return tools.exact.get(key) ?? settings.exact.get(key) ?? phrase(key) ?? fill(tools, key, toolsPhrase);
}

export function starterPrompt(text: string): string | null {
  const match = /^Create a new bb (plugin that|skill that|automation (?:to|that))\s*(.*)$/.exec(normalize(text));
  if (!match) return null;
  const start = STARTERS[match[1].split(" ")[0]];
  if (!match[2]) return `${start} `;
  const brief = tools.exact.get(match[2].replace(/\.$/, ""));
  return brief ? `${start} ${brief}.` : null;
}

type Verb = { done: string; doing: string };
const VERBS: Record<string, Verb> = {
  ran: { done: "실행", doing: "실행 중" },
  explored: { done: "읽음", doing: "읽는 중" },
  created: { done: "생성", doing: "생성 중" },
  edited: { done: "편집", doing: "편집 중" },
  deleted: { done: "삭제", doing: "삭제 중" },
  renamed: { done: "이름 변경", doing: "이름 변경 중" },
  researched: { done: "확인", doing: "확인 중" },
  viewed: { done: "확인", doing: "확인 중" },
  generated: { done: "생성", doing: "생성 중" },
};
const DOING: Record<string, string> = {
  running: "ran", exploring: "explored", creating: "created", editing: "edited", deleting: "deleted",
  renaming: "renamed", researching: "researched", viewing: "viewed", generating: "generated",
};
const NOUNS: Record<string, string> = {
  command: "명령", subagent: "서브에이전트", tool: "도구", "plugin step": "플러그인 단계",
  file: "파일", "file change": "파일 변경", image: "이미지", "web page": "웹페이지", list: "목록",
};

function count(n: string, unit: string, verb: Verb, doing: boolean): string | null {
  const noun = unit.replace(/^(search quer)ies$/, "$1y").replace(/^searches$/, "search").replace(/s$/, "");
  const tail = doing ? " 진행 중" : "";
  if (noun === "search") return `검색 ${n}회${tail}`;
  if (noun === "search query") return `웹 검색 ${n}회${tail}`;
  if (!NOUNS[noun]) return null;
  if (noun === "list") verb = { done: "확인", doing: "확인 중" };
  return `${NOUNS[noun]} ${n}개 ${doing ? verb.doing : verb.done}`;
}

export function summary(text: string): string | null {
  let verb: Verb | undefined;
  let doing = false;
  const out: string[] = [];
  for (const part of text.split(", ")) {
    if (/^updating plan$/i.test(part)) { out.push("계획 수정 중"); continue; }
    const plan = /^updated plan (\d+) times?$/i.exec(part);
    if (plan) { out.push(`계획 ${plan[1]}회 수정`); continue; }
    const match = /^(?:(waiting for approval on|[a-z]+) )?(\d+) ([a-z ]+)$/i.exec(part);
    if (!match) return null;
    if (match[1]) {
      const word = match[1].toLowerCase();
      doing = word in DOING;
      verb = word === "denied" ? { done: "거부됨", doing: "" }
        : word === "waiting for approval on" ? { done: "승인 대기 중", doing: "" }
        : VERBS[DOING[word] ?? word];
    }
    const piece = verb && count(match[2], match[3], verb, doing);
    if (!piece) return null;
    out.push(piece);
  }
  return out.join(", ");
}

const LEADS: Record<string, [string, string?]> = {
  "Worked for": ["동안 작업함"],
  Ran: ["실행"], Running: ["실행 중"],
  Read: ["읽음"], Reading: ["읽는 중"],
  Edited: ["편집"], Editing: ["편집 중"],
  Created: ["생성"], Creating: ["생성 중"],
  Deleted: ["삭제"], Deleting: ["삭제 중"],
  Renamed: ["이름 변경"], Renaming: ["이름 변경 중"],
  Searched: ["검색"], Searching: ["검색 중"],
  "Searched for": ["검색"], "Searching for": ["검색 중"],
  Listed: ["목록 확인"], Listing: ["목록 확인 중"],
  Fetched: ["가져옴"], Fetching: ["가져오는 중"],
  "Message from": ["에서 온 메시지"], "Sent to": ["에 보냄"], "Continued in": ["에서 계속"],
  "Read file": ["읽음", "파일 읽음"], "Reading file": ["읽는 중", "파일 읽는 중"],
  "Edited file": ["편집", "파일 편집"], "Editing file": ["편집 중", "파일 편집 중"],
  "Wrote file": ["작성", "파일 작성"], "Writing file": ["작성 중", "파일 작성 중"],
  "Deleted file": ["삭제", "파일 삭제"], "Deleting file": ["삭제 중", "파일 삭제 중"],
  "Moved file": ["이동", "파일 이동"], "Moving file": ["이동 중", "파일 이동 중"],
  "Ran command": ["실행", "명령 실행"], "Running command": ["실행 중", "명령 실행 중"],
  "Found files": ["파일 찾음"], "Finding files": ["파일 찾는 중"],
  "Searched files": ["파일 검색"], "Searching files": ["파일 검색 중"],
  "Searched the web": ["웹 검색"], "Searching the web": ["웹 검색 중"],
  "Searched tools": ["도구 검색"], "Searching tools": ["도구 검색 중"],
  "Fetched page": ["가져옴", "웹페이지 가져옴"], "Fetching page": ["가져오는 중", "웹페이지 가져오는 중"],
  "Listed directory": ["목록 확인", "폴더 목록 확인"], "Listing directory": ["목록 확인 중", "폴더 목록 확인 중"],
  "Loaded skill": ["스킬 불러옴"], "Loading skill": ["스킬 불러오는 중"],
  "Ran skill": ["스킬 실행"], "Running skill": ["스킬 실행 중"],
  "Ran script": ["스크립트 실행"], "Running script": ["스크립트 실행 중"],
  "Launched subagent": ["서브에이전트 시작"], "Launching subagent": ["서브에이전트 시작 중"],
  "Subagent finished": ["서브에이전트 완료"], "Agent finished": ["에이전트 완료"],
  "Background agent finished": ["백그라운드 에이전트 완료"], "Workflow finished": ["워크플로 완료"],
  "Background command finished": ["백그라운드 명령 완료"],
  "Started background command": ["백그라운드 실행 시작"], "Starting background command": ["백그라운드 실행 시작 중"],
  "Read shell output": ["출력 읽음"], "Reading shell output": ["출력 읽는 중"],
  "Updated todos": ["할 일 수정"], "Updating todos": ["할 일 수정 중"],
  "Updated plan": ["계획 수정"], "Updating plan": ["계획 수정 중"],
  "Viewed image": ["확인", "이미지 확인"], "Viewing image": ["확인 중", "이미지 확인 중"],
  "Generated image": ["이미지 생성"], "Generating image": ["이미지 생성 중"],
  "Ran background command": ["백그라운드 실행", "백그라운드 명령 실행"],
  "Running background command": ["백그라운드 실행 중", "백그라운드 명령 실행 중"],
  "Background command failed": ["백그라운드 실행 실패"], "Background command interrupted": ["백그라운드 실행 중단됨"],
  "Background agent failed": ["백그라운드 에이전트 실패"], "Background agent interrupted": ["백그라운드 에이전트 중단됨"],
  "Running in background": ["백그라운드 실행 중"], "Interrupted fetch": ["가져오기 중단됨"],
  Asked: ["질문함"], "Asked a question": ["질문함"], "Asking a question": ["질문 중"],
};
const KINDS: Record<string, string> = {
  subagent: "서브에이전트", tool: "도구", workflow: "워크플로", "web search": "웹 검색", "background agent": "백그라운드 에이전트",
};
const FILE_ACTIONS: Record<string, string> = {
  create: "생성", creating: "생성", delete: "삭제", deleting: "삭제", rename: "이름 변경", renaming: "이름 변경", edit: "편집", editing: "편집",
};

export function lead(text: string, hasTarget: boolean): string | null {
  const key = text.replace(/:$/, "");
  const known = LEADS[key];
  if (known) return hasTarget ? known[0] : known[1] ?? (key.includes(" ") ? known[0] : null);
  const kind = /^(Ran|Running|Failed|Interrupted) (.+)$/.exec(key);
  if (kind) {
    const name = KINDS[kind[2]];
    if (name === "웹 검색") return { Ran: name, Running: `${name} 중`, Failed: `${name} 실패` }[kind[1]] ?? `${name} 중단됨`;
    const state = { Ran: "실행", Running: "실행 중", Failed: "실패", Interrupted: "중단됨" }[kind[1]];
    if (name) return `${name} ${state}`;
    if ((hasTarget || !kind[2].includes(" ")) && kind[1].startsWith("R")) return `${kind[2]} ${state}`;
  }
  const failed = /^Failed to (\w+)$/.exec(key);
  if (failed && FILE_ACTIONS[failed[1]]) return `${FILE_ACTIONS[failed[1]]} 실패`;
  const stopped = /^Interrupted while (\w+)$/.exec(key);
  if (stopped && FILE_ACTIONS[stopped[1]]) return `${FILE_ACTIONS[stopped[1]]} 중단됨`;
  return null;
}

const TAILS: Record<string, string> = {
  finished: "완료됨", failed: "실패함", "was interrupted": "중단됨", "needs attention": "확인 필요",
  "assigned to you": "나에게 할당됨", unassigned: "할당 해제됨", error: "오류", interrupted: "중단됨",
};
export function tail(text: string): string | null {
  if (TAILS[text]) return TAILS[text];
  const counted = /^(\d+) (errors?|interrupted)$/.exec(text);
  if (counted) return counted[2] === "interrupted" ? `${counted[1]}건 중단됨` : `오류 ${counted[1]}개`;
  const questions = /^(\d+) questions$/.exec(text);
  if (questions) return `질문 ${questions[1]}개`;
  return duration(text);
}

export function target(leadText: string, text: string): string | null {
  if (/^List(ed|ing)$/.test(leadText)) return text === "files" ? "파일" : /^files in (.+)$/.exec(text)?.[1] ?? null;
  if (!/^Search(ed|ing)$/.test(leadText)) return null;
  if (text === "files") return "파일";
  const both = /^for (.+) in (.+)$/.exec(text);
  if (both) return `${both[2]}에서 ${both[1]}`;
  const only = /^(for|in) (.+)$/.exec(text);
  return only && (only[1] === "for" ? only[2] : `${only[2]}에서`);
}
