import { Fragment, type ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index} className="font-semibold text-slate-900">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={index} className="rounded bg-slate-100 px-1 py-0.5 text-[0.9em] text-emerald-900">{part.slice(1, -1)}</code>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

export default function AssistantAnswer({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    if (heading) {
      blocks.push(<p key={index} className="font-semibold text-slate-900">{inline(heading[1])}</p>);
      index += 1;
      continue;
    }
    const listMatch = line.match(/^(?:[-*]\s+|\d+[.)]\s+)/);
    if (listMatch) {
      const ordered = /^\d/.test(listMatch[0]);
      const items: ReactNode[] = [];
      const start = index;
      while (index < lines.length) {
        const match = lines[index].trim().match(ordered ? /^\d+[.)]\s+(.+)$/ : /^[-*]\s+(.+)$/);
        if (!match) break;
        items.push(<li key={index} className="pl-1">{inline(match[1])}</li>);
        index += 1;
      }
      const className = `${ordered ? "list-decimal" : "list-disc"} space-y-1.5 pl-5 marker:text-emerald-700`;
      blocks.push(ordered ? <ol key={start} className={className}>{items}</ol> : <ul key={start} className={className}>{items}</ul>);
      continue;
    }
    const start = index;
    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim()
      && !/^(?:#{1,4}\s+|[-*]\s+|\d+[.)]\s+)/.test(lines[index].trim())) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push(<p key={start}>{inline(paragraph.join(" "))}</p>);
  }
  return <div className="space-y-3 break-words text-sm leading-relaxed text-slate-700">{blocks}</div>;
}
