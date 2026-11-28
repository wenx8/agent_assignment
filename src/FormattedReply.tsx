// Presentation only: render text as React elements without injecting HTML.
// Supports the deterministic list format returned by server/agent.ts.
export function FormattedReply({ content }: { content: string }) {
  let group: "pending" | "completed" | undefined;
  return (
    <span style={{ display: "block" }}>
      {content.split(/\r?\n/).map((raw, index) => {
        const line = raw.trim();
        const heading = line.replace(/^\*\*(.*?)\*\*$/, "$1");
        const match = /^(待完成|已完成)\s*[（(](\d+)[）)]\s*[:：]?$/.exec(heading);

        if (match) {
          group = match[1] === "待完成" ? "pending" : "completed";
          const completed = group === "completed";
          return (
            <strong key={index} style={{ display: "block", color: completed ? "#16734a" : "#3452b3", margin: "6px 0 3px" }}>
              {match[1]}（{match[2]}）
            </strong>
          );
        }

        if (!line) {
          group = undefined;
          return <span key={index} style={{ display: "block", height: 8 }} />;
        }

        if (group && /^[-•]\s+/.test(line)) {
          const task = line.replace(/^[-•]\s+/, "");
          const completed = group === "completed";
          const empty = task === "暂无";
          return (
            <span key={index} style={{ display: "block", padding: "2px 0 2px 12px", color: completed || empty ? "#627086" : "inherit" }}>
              {!empty && <span aria-hidden="true" style={{ marginRight: 8, color: completed ? "#16734a" : "#3452b3" }}>{completed ? "✓" : "○"}</span>}
              <span>{task}</span>
            </span>
          );
        }

        group = undefined;
        const isTitle = /^(当前任务清单|你的任务清单|今日[（(].*[）)]到期任务)/.test(heading);
        if (isTitle) {
          return <strong key={index} style={{ display: "block", fontSize: "1.04em" }}>{heading}</strong>;
        }
        // A small, safe subset of inline Markdown: **bold** and ordinary text.
        return (
          <span key={index} style={{ display: "block" }}>
            {raw.split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
              part.startsWith("**") && part.endsWith("**") && part.length > 4
                ? <strong key={i}>{part.slice(2, -2)}</strong>
                : part,
            )}
          </span>
        );
      })}
    </span>
  );
}
