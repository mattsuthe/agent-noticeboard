// Keep code samples literal. Convert GitHub checklists to readable, inert text.
export function taskMarkdown(body: string) {
  let fenced = false;
  return body.replace(/\r\n?/g, "\n").split("\n").map(line => {
    if (/^\s*(`{3}|~~~)/.test(line)) {
      fenced = !fenced;
      return "```";
    }
    if (fenced) return line;
    return line.replace(/^(\s*)[-*+] \[([ xX])\]\s+/, (_, indent, mark) =>
      indent + (mark === " " ? "☐ " : "☑ "))
      .replace(/^>\s?/, "│ ");
  }).join("\n");
}
