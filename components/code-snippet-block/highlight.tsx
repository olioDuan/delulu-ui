const script = new Set("as async await break case catch class const continue default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private public readonly return static switch throw true try type typeof undefined var void while yield".split(" "));
const shell = new Set("case do done echo elif else esac export fi for function if in local then while".split(" "));
const json = new Set(["true", "false", "null"]);

const KEYWORD = "font-semibold text-[color-mix(in_srgb,var(--dl-hue-violet)_84%,var(--dl-ink-primary))]";
const STRING = "text-[color-mix(in_srgb,var(--dl-hue-green)_72%,var(--dl-ink-primary))]";
const NAME = "text-[color-mix(in_srgb,var(--dl-hue-blue)_86%,var(--dl-ink-primary))]";

export type Language = "tsx" | "ts" | "bash" | "json" | "css";

export function highlight(code: string, language: Language) {
  const keywords = language === "bash" ? shell : language === "json" ? json : script;
  const comments = language === "bash" ? /#[^\n]*/ :
    language === "css" ? /\/\*[\s\S]*?(?:\*\/|$)/ : /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/;
  const literals = /`(?:\\[\s\S]|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/;
  const other = /@[\w-]+|[\w$]+|\s+|./;
  const pattern = new RegExp([`(${comments.source})`, literals.source, other.source].join("|"), "g");
  const lines: { text: string; tone: string }[][] = [[]];
  let before = "";
  for (const [token, muted] of code.replace(/\r\n?/g, "\n").matchAll(pattern)) {
    const bold = language === "css" ? token.startsWith("@") : keywords.has(token);
    const tone = muted ? "text-dl-ink-muted" : bold ? KEYWORD : /^["'`]/.test(token) ? STRING
      : /^[A-Z][\w$]*$/.test(token) && /^[</{,]$|^function$/.test(before) ? NAME : "";
    if (token.trim()) before = token;
    token.split("\n").forEach((text, index) => {
      if (index) lines.push([]);
      const row = lines[lines.length - 1];
      const last = row.at(-1);
      if (last?.tone === tone) last.text += text;
      else if (text) row.push({ text, tone });
    });
  }
  return lines.map(row => row.map(({ text, tone }, i) => tone ? <span key={i} className={tone}>{text}</span> : text));
}
