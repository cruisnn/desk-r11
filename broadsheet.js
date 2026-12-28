// The only route from source strings to the DOM is a literal text node.
globalThis.Broadsheet = (() => {
  "use strict";
  const {visibleText, linesOf} = globalThis.ReviewDesk;
  const node = (tag, className = "", text = "") => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  };
  const number = n => String(n).padStart(2, "0");
  const citation = f => (f.evidence.length === 1 ? "Line " : "Lines ") +
    f.evidence.map(record => number(record.line)).join(", ");
  const tally = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  const count = report =>
    tally(report.findings.length, "finding") + " · " + tally(report.line_count, "line") + " checked";

  function source(text, findings, select) {
    const marked = new Map();
    findings.forEach((finding, index) => {
      for (const record of finding.evidence) {
        if (!marked.has(record.line)) marked.set(record.line, index);
      }
    });
    return linesOf(text).map((raw, index) => {
      const n = index + 1;
      const ref = marked.get(n);
      const row = node(ref === undefined ? "div" : "button", "source-line");
      const body = node("span", "line-text");
      if (ref !== undefined) {
        const finding = findings[ref];
        row.classList.add(finding.trap ? "isolated" : "marked");
        row.title = "Inspect finding · " + finding.title;
        row.addEventListener("click", () => select(ref));
        body.append(node("mark", "", visibleText(raw)));
      } else {
        body.textContent = visibleText(raw);
      }
      row.append(node("span", "line-number", number(n)), body);
      return row;
    });
  }

  function finding(item, showEvidence) {
    const details = node("details", "finding " + item.severity);
    const summary = node("summary");
    const meta = node("span", "meta");
    meta.append(
      node("span", "tag " + item.tag.toLowerCase(), item.tag),
      node("span", "severity", item.severity),
      node("span", "citation", citation(item))
    );
    summary.append(meta, node("span", "finding-title", item.title));
    details.append(summary, node("p", "explanation", item.detail));
    if (item.trap) {
      details.append(node("span", "sanitized", "ZERO-TRUST SANITIZED"));
    }
    const jump = node("button", "jump", "See " + citation(item).toLowerCase());
    jump.addEventListener("click", showEvidence);
    const actions = node("div", "finding-actions");
    const feedback = node("a", "text-button", "Export feedback");
    const note = [item.tag + " · " + item.severity + " · " + citation(item), item.title, item.detail];
    feedback.href = "data:text/plain;charset=utf-8," + encodeURIComponent(note.join("\n"));
    feedback.download = "feedback-line-" + number(item.line) + ".txt";
    feedback.title = "Save this finding as text. Includes figures but no source quotes.";
    actions.append(jump, feedback);
    details.append(actions);
    return details;
  }

  function printSheet(report, title, byline, name) {
    const sheet = node("article");
    sheet.append(
      node("div", "print-masthead", name),
      node("h1", "", "Broadsheet Verdict Sheet"),
      node("h2", "", title),
      node("p", "", byline),
      node("strong", "", report.verdict + " · " + count(report))
    );
    if (report.sanitized_count) {
      sheet.append(node("p", "sanitized", "ZERO-TRUST SANITIZED · Flagged text kept as inert evidence."));
    }
    for (const item of report.findings) {
      const section = node("section");
      section.append(
        node("div", "print-meta", [item.tag, item.severity, citation(item)].join(" · ")),
        node("h3", "", item.title), node("p", "", item.detail)
      );
      for (const {line, quote} of item.evidence) {
        const record = node("div", "print-record");
        record.append(node("b", "", number(line)), node("pre", "", visibleText(quote)));
        section.append(record);
      }
      sheet.append(section);
    }
    sheet.append(node("p", "print-footer", report.disclaimer));
    return sheet;
  }

  return {node, count, source, finding, printSheet};
})();
