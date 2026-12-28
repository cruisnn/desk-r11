// Direct standardisation. Keep exact fractions through aggregation and round only for display.
globalThis.MixCheck = (() => {
  "use strict";
  const header = ["Group", "Before successes", "Before total", "After successes", "After total"];
  const samples = {
    trials: {
      name: "Trial activation",
      context: "Activated accounts / new trials by acquisition channel",
      rows: [["Self-serve", 80, 800, 18, 200], ["Partners", 80, 200, 304, 800]]
    },
    support: {
      name: "Support response",
      context: "Tickets answered on time / tickets received by complexity",
      rows: [["Routine", 760, 800, 194, 200], ["Escalated", 120, 200, 520, 800]]
    },
    research: {
      name: "Study retention",
      context: "Completed follow-ups / participants enrolled by study site",
      rows: [["North site", 270, 300, 240, 300], ["South site", 140, 200, 170, 200]]
    }
  };

  function parse(text) {
    if (typeof text !== "string" || text.length > 12000) throw Error("Use up to 12,000 characters.");
    const groups = new Set();
    const rows = [];
    let first = true;
    for (const [i, raw] of text.replace(/\r\n?/g, "\n").split("\n").entries()) {
      if (!raw.trim()) continue;
      const line = i + 1;
      const fail = message => { throw Error("Line " + line + " · " + message); };
      const cells = raw.split(raw.includes("\t") ? "\t" : ",").map(cell => cell.trim());
      if (cells.length !== 5) fail("Expected five columns separated by tabs or commas.");
      if (first) {
        first = false;
        if (header.every((label, j) => cells[j].toLowerCase() === label.toLowerCase())) continue;
      }
      const group = cells[0];
      const key = group.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
      if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&()_/-]{0,39}$/u.test(group)) {
        fail("Use a short group label starting with a letter or digit, up to 40 characters.");
      }
      if (groups.has(key)) fail("Combine duplicate group labels before comparing.");
      groups.add(key);
      if (rows.length === 50) fail("Use at most 50 groups.");
      if (!cells.slice(1).every(value => /^\d{1,9}$/.test(value))) {
        fail("Use whole counts up to nine digits, without separators, percentages or formulas.");
      }
      const [a, n, b, m] = cells.slice(1).map(BigInt);
      if (!n || !m) fail("Both totals must be positive. A missing group needs separate review.");
      if (a > n || b > m) fail("Successes cannot exceed the corresponding total.");
      rows.push({line, group, a, n, b, m});
    }
    if (rows.length < 2) throw Error("Enter at least two groups with counts for both periods.");
    return rows;
  }

  function format(n, d, delta = false) {
    const sign = n < 0n ? "−" : delta && n > 0n ? "+" : "";
    const rounded = ((n < 0n ? -n : n) * 20000n + d) / (2n * d);
    const value = rounded === 0n && n !== 0n ? "<0.01" :
      String(rounded / 100n) + "." + String(rounded % 100n).padStart(2, "0");
    return sign + value + (delta ? " pp" : "%");
  }

  function analyse(text) {
    const rows = parse(text);
    const sum = field => rows.reduce((total, row) => total + row[field], 0n);
    const a = sum("a"), n = sum("n"), b = sum("b"), m = sum("m");
    // Expected successes at the original volumes: sum(before total × after rate).
    let x = 0n, y = 1n;
    const evidence = rows.map(row => {
      x = x * row.m + row.n * row.b * y;
      y *= row.m;
      const change = row.b * row.n - row.a * row.m;
      return {
        line: row.line, group: row.group,
        before: format(row.a, row.n), after: format(row.b, row.m),
        counts: [row.a + "/" + row.n, row.b + "/" + row.m],
        change: format(change, row.m * row.n, true),
        direction: Math.sign(Number(change)),
        shares: [format(row.n, n), format(row.m, m)]
      };
    });
    const raw = b * n - a * m;
    const adjusted = x - a * y;
    const mixed = evidence.some(r => r.direction < 0) && evidence.some(r => r.direction > 0);
    const reversed = raw * adjusted < 0n;
    const every = evidence.every(r => r.direction === (raw > 0n ? -1 : 1));
    let title;
    if (reversed && every) title = raw > 0n ? "The overall rate rose. Every group fell." : "The overall rate fell. Every group rose.";
    else if (reversed) title = "The direction reverses at a fixed mix.";
    else if (mixed) title = "The groups moved in opposite directions.";
    else if (!raw && !adjusted) title = "Both comparisons are flat.";
    else if (!adjusted) title = "The change disappears at a fixed mix.";
    else if (!raw) title = "The overall rate hides a change.";
    else title = "Both comparisons point the same way.";
    const before = format(a, n);
    const after = format(b, m);
    const fixed = format(x, n * y);
    const observedChange = format(raw, n * m, true);
    const fixedChange = format(adjusted, n * y, true);
    const source = "Lines " + evidence.map(row => row.line).join(", ");
    const summary = "The overall rate moved from " + before + " to " + after +
      " (" + observedChange + "). At the original group shares, the second rate is " +
      fixed + " (" + fixedChange + ").";
    const caveat = "Use distinct groups and the same outcome definition in both periods. This comparison alone cannot establish cause or statistical significance.";
    const notes = [
      "[Maths · " + source + "] " + title, summary,
      "Overall counts: " + a + "/" + n + " before and " + b + "/" + m + " after.",
      "Fixed mix: weight each after rate by that group’s share of the before total. pp = percentage points.",
      "", ...evidence.map(r => "[Maths · Line " + r.line + "] " + r.group + " · " +
        r.counts[0] + " (" + r.before + ") → " + r.counts[1] + " (" + r.after + "), " +
        r.change + ". Share of total: " + r.shares.join(" → ") + "."),
      "", "[Logic · " + source + "] " + caveat
    ].join("\n");
    return {title, evidence, before, after, fixed, observedChange, fixedChange, summary, source, caveat, notes};
  }

  return {header, samples, analyse};
})();
