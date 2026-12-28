// Classic scripts run directly from disk. No network, storage, or HTML parser.
globalThis.ReviewDesk = (() => {
  "use strict";
  const { checks, patterns, plans, limits, disclaimer, intake } = globalThis.ReviewDeskRules;
  const units = Object.keys(intake.cap_codes);
  const rules = Object.fromEntries(
    Object.entries(patterns).map(([key, value]) => [key, new RegExp(value)])
  );
  const severity = ["critical", "high", "medium"];
  const controls = /(?![\t\n])[\p{Cc}\p{Cf}\p{Cs}]/gu;
  const visibleText = text => text.replace(controls, c =>
    "⟦U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + "⟧"
  );
  const linesOf = text => text.replace(/\r\n?/g, "\n").split("\n");

  // Use the same integer hundredths and half-away-from-zero rounding as Python.
  function hundredths(number) {
    const [whole, fraction = ""] = number.replace(/[-,]/g, "").split(".");
    const value = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
    return number.startsWith("-") ? -value : value;
  }

  const abs = n => n < 0n ? -n : n;
  function rounded(n, d) {
    const value = (2n * abs(n) + d) / (2n * d);
    return n < 0n ? -value : value;
  }

  function decimal(value) {
    const digits = String(abs(value)).padStart(3, "0");
    return (value < 0n ? "-" : "") + digits.slice(0, -2) + "." + digits.slice(-2);
  }

  function aud(cents) {
    const [whole, fraction] = decimal(abs(cents)).split(".");
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (cents < 0n ? "-" : "") + "A$" + grouped + "." + fraction;
  }

  function validateIntake(request) {
    const invalid = {allowed: false, reason_codes: ["INVALID_INPUT"], recommended_tier: null};
    if (!request || typeof request !== "object" || Array.isArray(request) ||
        Reflect.ownKeys(request).length !== units.length + 1 || !Object.hasOwn(request, "tier")) {
      return invalid;
    }
    const tier = request.tier;
    if (typeof tier !== "string" || !Object.hasOwn(intake.tiers, tier)) return invalid;
    for (const unit of units) {
      if (!Object.hasOwn(request, unit) || !Number.isSafeInteger(request[unit]) || request[unit] < 0) {
        return invalid;
      }
    }
    if (!units.some(unit => request[unit] > 0)) return invalid;

    const exceeded = caps => units.filter(unit => request[unit] > caps[unit]);
    const reasons = exceeded(intake.tiers[tier]).map(unit => intake.cap_codes[unit]);
    if (!reasons.length) return {allowed: true, reason_codes: [], recommended_tier: tier};
    const upgrade = Object.keys(intake.tiers).find(name => !exceeded(intake.tiers[name]).length);
    if (upgrade) reasons.push("UPGRADE_TIER_REQUIRED");
    return {allowed: false, reason_codes: reasons, recommended_tier: upgrade ?? null};
  }

  function receipt(tier, quantity = 1) {
    if (typeof tier !== "string" || !Object.hasOwn(plans, tier)) {
      throw new Error("Choose an existing plan.");
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > (tier === "single" ? 99 : 1)) {
      throw new Error("Choose 1–99 single audits or one plan.");
    }
    const plan = plans[tier];
    const total = plan.unit_cents === null ? null : quantity * plan.unit_cents;
    return {
      tier, ...plan, quantity, currency: "AUD", total_cents: total,
      total: total === null ? null : aud(BigInt(total)), processor: "Paddle", demo: true
    };
  }

  function trapCode(line, hasControls) {
    const matches = key => rules[key].test(line);
    if (matches("white_ink") && matches("white_paper")) {
      return matches("instruction") ? "white_ink" : "hidden";
    }
    if (matches("conceal")) return "hidden";
    if (matches("role")) return "role";
    if (matches("active")) return "active_html";
    if (matches("instruction")) return line.includes("<!--") ? "comment" : "instruction";
    return hasControls ? "controls" : null;
  }

  function checkEquation([, a, op, b, reported], line, add) {
    const left = hundredths(a);
    const right = hundredths(b);
    if (op === "/" && !right) return add("division_zero", line);
    let expected;
    if (op === "/") expected = rounded(left * 100n, right);
    else if ("×x*".includes(op)) expected = rounded(left * right, 100n);
    else expected = op === "+" ? left + right : left - right;
    const stated = hundredths(reported);
    if (expected !== stated) {
      add("equation", line, [], {expected: decimal(expected), stated: decimal(stated)});
    }
  }

  function financials(amounts, add) {
    if (amounts.revenue?.length !== 1 || amounts["cost of sales"]?.length !== 1) return;
    const [revenue, r] = amounts.revenue[0];
    const [cost, c] = amounts["cost of sales"][0];
    const profit = revenue - cost;
    for (const [stated, line] of amounts["gross profit"] || []) {
      if (stated !== profit) add("profit", line, [r, c], {expected: aud(profit), stated: aud(stated)});
    }
    for (const [stated, line] of amounts["gross margin"] || []) {
      if (revenue === 0n) {
        add("division_zero", line, [r, c]);
      } else {
        const expected = rounded(profit * 10000n, revenue);
        if (stated !== expected) {
          add("margin", line, [r, c], {expected: decimal(expected), stated: decimal(stated)});
        }
      }
    }
  }

  function scan(text) {
    if (typeof text !== "string") throw new Error("Provide plain text.");
    if (text.length > limits.characters * 2 || [...text].length > limits.characters) {
      throw new Error(`Limit the document to ${limits.characters} characters.`);
    }
    const lines = linesOf(text);
    if (lines.length > limits.lines) throw new Error(`Limit the document to ${limits.lines} lines.`);
    if (!/[^ \t\r\n]/.test(text)) throw new Error("Enter some text to audit.");
    const findings = [];
    function add(code, line, references = [], values = {}) {
      const check = checks[code];
      findings.push({
        code, ...check, trap: Boolean(check.trap), line,
        detail: check.detail.replace(/\{(\w+)\}/g, (_, key) => values[key]),
        evidence: [...references, line].map(n => ({line: n, quote: lines[n - 1]}))
      });
    }

    let firstTerm;
    const amounts = Object.create(null);
    lines.forEach((raw, index) => {
      const line = index + 1;
      const stripped = raw.replace(controls, "");
      const body = stripped.normalize("NFKC").toLowerCase().replace(/^[ \t]+|[ \t]+$/g, "");
      const trap = trapCode(body, stripped !== raw);
      if (trap) {
        add(trap, line);
        return;
      }
      if (!rules.deny.test(body)) {
        if (rules.fail_open.test(body) || (rules.outage.test(body) && rules.permit.test(body))) {
          add("fail_open", line);
        }
        if (rules.certainty.test(body)) add("certainty", line);
      }
      const terms = rules.terms.exec(body);
      if (terms) {
        const days = Number(terms[1]);
        if (!firstTerm) firstTerm = {days, line};
        else if (days !== firstTerm.days) {
          add("terms", line, [firstTerm.line], {first: firstTerm.days, second: days});
        }
      }
      const amount = rules.amount.exec(body);
      const margin = rules.margin.exec(body);
      if (amount || margin) {
        const [, key, whole, fraction] = amount || [null, "gross margin", margin[1], margin[2]];
        (amounts[key] ??= []).push([hundredths(whole + "." + (fraction || "")), line]);
      }
      const equation = rules.equation.exec(body);
      if (equation) checkEquation(equation, line, add);
    });
    financials(amounts, add);
    findings.sort((a, b) => severity.indexOf(a.severity) - severity.indexOf(b.severity) || a.line - b.line);
    return {
      verdict: findings.length ? "Review required" : "No rule matches",
      line_count: lines.length, sanitized_count: findings.filter(f => f.trap).length,
      findings, disclaimer
    };
  }

  return {scan, validateIntake, receipt, visibleText, linesOf};
})();
