(() => {
  "use strict";
  const {scan, validateIntake, receipt} = globalThis.ReviewDesk;
  const {samples, limits, disclaimer, plans, intake} = globalThis.ReviewDeskRules;
  const {node, count, source, finding, printSheet} = globalThis.Broadsheet;
  const id = key => document.getElementById(key);
  const brand = getComputedStyle(document.documentElement);
  const name = JSON.parse(brand.getPropertyValue("--brand-name"));
  document.title = name + " — " + document.title;
  document.querySelectorAll(".brand-name").forEach(el => { el.textContent = name; });
  document.querySelector(".deck").textContent = JSON.parse(brand.getPropertyValue("--brand-tagline"));
  const controls = Array.from(document.querySelectorAll("[data-sample]"));
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = matchMedia("(max-width: 800px)");
  let selected = "contract";
  let runId = 0;

  const setText = (key, value) => { id(key).textContent = value; };
  function announce(message) {
    setText("status", message);
  }

  function setEditor(active) {
    id("editor").hidden = !active;
    id("source").hidden = active;
    id("sample-label").hidden = selected === "paste";
    id("byline").hidden = active;
    id("edit").hidden = active || selected !== "paste";
    id("clear").hidden = !active;
    setText("error", "");
    id("paste").removeAttribute("aria-invalid");
  }

  function reset() {
    runId++; // Invalidate any presentation in progress, including its print sheet.
    id("print").disabled = true;
    id("print-sheet").replaceChildren();
    id("findings").replaceChildren();
    id("source").replaceChildren();
    id("stamp").hidden = true;
    id("verdict").removeAttribute("aria-busy");
    id("run").removeAttribute("aria-disabled");
    id("run").querySelector("span").textContent = "Run audit";
  }

  function updateCounter() {
    const text = id("paste").value;
    const n = text.length > limits.characters * 2 ? "Over limit" : [...text].length.toLocaleString("en-AU");
    setText("counter", n + " / " + limits.characters.toLocaleString("en-AU"));
    id("paste").removeAttribute("aria-invalid");
    setText("error", "");
  }

  function edit() {
    reset();
    setEditor(true);
    setText("source-title", "Your document");
    setText("count", "Ready for plain text");
    id("findings").append(
      node("h3", "empty-title", "What will the desk check?"),
      node("p", "empty", "The rules flag reviewer instructions, conflicting invoice terms, fail-open access and absolute predictions."),
      node("p", "empty", "Use one equation per line. For a margin check, put Revenue, Cost of sales and Gross margin on separate lines, each followed by a colon and its value."),
      node("p", "empty", "Keep to 12,000 characters and 300 lines. Pasted text stays in this tab until cleared or closed.")
    );
    updateCounter();
    id("paste").focus();
  }

  function reveal(element) {
    element.focus({preventScroll: true});
    element.scrollIntoView({block: "nearest"});
  }

  function wireFindings(report, text) {
    const cards = report.findings.map(item => finding(item, () => {
      reveal(rows[item.line - 1]);
    }));
    const rows = source(text, report.findings, index => {
      cards[index].open = true;
      reveal(cards[index].querySelector("summary"));
    });
    function mark(index) {
      rows.forEach(row => row.classList.remove("current"));
      if (index >= 0) {
        for (const record of report.findings[index].evidence) {
          rows[record.line - 1].classList.add("current");
        }
      }
    }
    cards.forEach((card, i) => {
      card.addEventListener("toggle", () => {
        if (card.open) {
          cards.forEach(other => { if (other !== card) other.open = false; });
          mark(i);
        } else if (!cards.some(other => other.open)) mark(-1);
      });
    });
    id("source").replaceChildren(...rows);
    id("findings").replaceChildren(...cards);
    if (cards.length) {
      cards[0].open = true;
      mark(0);
    } else {
      id("findings").append(
        node("h3", "empty-title", "No rule matches"),
        node("p", "empty", "The desk found no issues covered by these rules. A human review can still uncover errors.")
      );
    }
  }

  async function run(animate = true, explicit = false) {
    if (id("run").hasAttribute("aria-disabled")) return;
    const sample = samples[selected];
    const text = sample ? sample.lines.join("\n") : id("paste").value;
    let report;
    try {
      report = scan(text);
    } catch (error) {
      edit();
      setText("error", error.message);
      id("paste").setAttribute("aria-invalid", "true");
      return;
    }

    reset();
    setEditor(false);
    const current = runId;
    const title = sample ? sample.title : "Your document";
    const byline = sample ? sample.source : "Pasted text · Local review";
    id("source").classList.toggle("pasted", !sample);
    setText("source-title", title);
    setText("byline", byline);
    if (animate && !reducedMotion.matches) {
      id("verdict").setAttribute("aria-busy", "true");
      id("run").setAttribute("aria-disabled", "true");
      id("run").querySelector("span").textContent = "Scanning";
      const rows = source(text, [], () => {});
      id("source").replaceChildren(...rows);
      setText("count", "Checking source lines…");
      announce("Checking source lines.");
      const step = Math.ceil(rows.length / 9);
      for (let n = 0; n < rows.length; n += step) {
        const group = rows.slice(n, n + step);
        group.forEach(row => row.classList.add("scanning"));
        for (const item of report.findings) {
          const last = Math.max(...item.evidence.map(record => record.line));
          if (last <= n || last > n + step) continue;
          const log = node("p", "scan-log");
          log.append(
            node("span", "tag " + item.tag.toLowerCase(), item.tag),
            node("span", "", item.title + " · Line " + item.line)
          );
          id("findings").append(log);
        }
        await new Promise(resolve => setTimeout(resolve, 90));
        if (current !== runId) return;
        group.forEach(row => row.classList.remove("scanning"));
      }
    }

    wireFindings(report, text);
    const stamp = id("stamp");
    stamp.hidden = !report.findings.length;
    stamp.textContent = report.verdict;
    setText("count", count(report));
    id("print-sheet").replaceChildren(printSheet(report, title, byline, name));
    id("print").disabled = false;
    id("run").removeAttribute("aria-disabled");
    id("run").querySelector("span").textContent = "Run audit";
    id("verdict").removeAttribute("aria-busy");
    announce(title + ". " + report.verdict + ". " + count(report));
    if (explicit && narrow.matches) reveal(id("verdict-title"));
  }

  function choose(button) {
    selected = button.dataset.sample;
    controls.forEach(el => el.setAttribute("aria-pressed", String(el === button)));
    if (selected === "paste") edit();
    else {
      reset();
      run();
    }
  }

  controls.forEach((button, index) => {
    button.addEventListener("click", () => choose(button));
    button.addEventListener("keydown", event => {
      const destinations = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: controls.length - 1};
      if (!Object.hasOwn(destinations, event.key)) return;
      event.preventDefault();
      controls[(destinations[event.key] + controls.length) % controls.length].focus();
    });
  });
  id("run").addEventListener("click", () => run(true, true));
  id("print").addEventListener("click", () => window.print());
  id("edit").addEventListener("click", edit);
  id("clear").addEventListener("click", () => {
    id("paste").value = "";
    edit();
    announce("Text cleared.");
  });
  id("paste").addEventListener("input", updateCounter);
  window.addEventListener("pagehide", () => {
    id("paste").value = "";
    if (selected === "paste") edit();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      run(true, true);
    }
  });
  id("theme").addEventListener("click", () => {
    const dark = document.documentElement.classList.toggle("dark");
    id("theme").setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    id("theme").querySelector("use").setAttribute("href", dark ? "#sun" : "#moon");
    id("theme").querySelector("span").textContent = dark ? "Light mode" : "Dark mode";
  });
  id("method").addEventListener("click", () => id("how").showModal());
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.querySelector(".close").addEventListener("click", () => dialog.close());
  });

  const meter = id("intake");
  const counts = Array.from(meter.querySelectorAll("input"));
  function updateIntake() {
    const tier = meter.dataset.review;
    const request = {tier};
    // Check the typed digits before numeric conversion can round away a fraction.
    for (const input of counts) {
      request[input.name] = /^[0-9]+$/.test(input.value) ? input.valueAsNumber : NaN;
    }
    const decision = validateIntake(request);
    const over = counts.filter(input => decision.reason_codes.includes(intake.cap_codes[input.name]));
    let message;
    if (decision.allowed) {
      message = "Fits " + tier + ".";
    } else if (over.length) {
      const labels = over.map(input => input.labels[0].textContent.trim().toLowerCase());
      message = "Over the limit for " + labels.join(", ") + ". " +
        (decision.recommended_tier ? "Choose " + decision.recommended_tier + "." : "No review tier fits.");
    } else {
      message = "Enter whole counts of zero or more, with at least one above zero.";
    }
    setText("intake-result", message);
  }
  meter.addEventListener("input", updateIntake);
  for (const [tier, caps] of Object.entries(intake.tiers)) {
    const card = node("article");
    const pages = node("p", "price", caps.pages);
    pages.append(node("span", "", "pages max"));
    const details = "Up to " + caps.words.toLocaleString("en-AU") + " words, " +
      caps.loc.toLocaleString("en-AU") + " lines of code and " + caps.slides + " slides.";
    const button = node("button", "outline", "Check size");
    button.setAttribute("aria-label", "Check size for " + tier);
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", () => {
      meter.dataset.review = tier;
      setText("intake-title", tier);
      updateIntake();
      meter.showModal();
    });
    card.append(node("h3", "", tier), pages, node("p", "", details), button);
    id("review-tiers").append(card);
  }

  const quantity = id("quantity");
  const order = id("order");
  function updateReceipt() {
    const tier = order.dataset.tier;
    const result = id("order-lines");
    if (tier === "single" && !quantity.validity.valid) {
      result.textContent = "Enter a whole number of audits from 1 to 99.";
      return;
    }
    const bill = receipt(tier, tier === "single" ? quantity.valueAsNumber : 1);
    if (bill.cadence === "quote") {
      result.replaceChildren(
        node("strong", "", "Scope before pricing"),
        node("p", "", "Prepare a document count, approximate page count, review priorities and deadline. Keep the documents private while requesting a quote.")
      );
      return;
    }
    const cadence = bill.cadence === "monthly" ? " per month" : " once";
    result.replaceChildren(
      node("p", "", bill.quantity + " × " + receipt(tier).total + cadence),
      node("strong", "", bill.total + " AUD" + cadence)
    );
  }

  quantity.addEventListener("input", updateReceipt);
  document.querySelectorAll("[data-tier]").forEach(button => {
    const tier = button.dataset.tier;
    const plan = plans[tier];
    const price = receipt(tier).total?.replace(/\.00$/, "");
    setText(tier + "-price", price || "By quote");
    if (tier === "team") id("team-price").append(node("span", "", "/mo"));
    button.addEventListener("click", () => {
      order.dataset.tier = tier;
      setText("order-title", plan.name);
      setText("order-note", {single: "One-time purchase", team: "Recurring monthly subscription", concierge: "Custom engagement"}[tier]);
      id("quantity-label").hidden = tier !== "single";
      quantity.value = 1;
      updateReceipt();
      order.showModal();
    });
  });
  document.querySelector(".disclaimer").textContent = disclaimer;
  run(false);
})();
