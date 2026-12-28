(() => {
  "use strict";
  const {samples, header, analyse} = globalThis.MixCheck;
  const {node} = globalThis.Broadsheet;
  const id = key => document.getElementById("mix-" + key);
  const choices = [...document.querySelectorAll("[data-mix]")];
  const input = id("input");
  const file = (type, text) => "data:" + type + ";charset=utf-8," + encodeURIComponent(text);
  const actions = {
    trials: "Partners rose from 20% to 80% of trials. Check each channel before crediting a new onboarding flow.",
    support: "Escalated cases rose from 20% to 80% of tickets. Check the workload mix before concluding that service slipped.",
    research: "The flat total hides a 10-point drop at North and a 15-point gain at South. Review follow-up practices at each site."
  };

  id("template").href = file("text/tab-separated-values",
    [header, ...samples.trials.rows].map(row => row.join("\t")).join("\r\n"));

  function reset() {
    id("results").hidden = true;
    id("export").removeAttribute("href");
    id("rows").replaceChildren();
    for (const key of ["ref", "verdict", "raw", "delta", "overall", "fixed", "source", "context",
      "action", "limit", "status", "error"]) id(key).textContent = "";
    input.removeAttribute("aria-invalid");
  }

  function render(text, key) {
    reset();
    const sample = samples[key];
    let result;
    try {
      result = analyse(text);
    } catch (error) {
      id("error").textContent = error.message;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    const {title, source, evidence, before, after, fixed, observedChange, fixedChange} = result;
    const description = sample ? "Sample · " + sample.name : "Your comparison";
    const context = sample ? sample.context : "Successes / total in each period";
    const action = actions[key] || "Check how the mix changed before attributing the headline result to a new process.";
    id("ref").append(node("span", "tag maths", "Maths"), node("span", "", source));
    id("verdict").textContent = title;
    id("raw").textContent = observedChange;
    id("delta").textContent = fixedChange;
    id("overall").textContent = before + " → " + after;
    id("fixed").textContent = before + " → " + fixed;
    id("source").textContent = description;
    id("context").textContent = context;
    for (const row of evidence) {
      const tr = node("tr");
      const group = node("th", "", row.group);
      group.scope = "row";
      group.append(node("small", "", "Line " + row.line));
      tr.append(group);
      [row.before, row.after].forEach((rate, i) => {
        const cell = node("td", "", rate);
        cell.append(node("small", "", row.counts[i]));
        tr.append(cell);
      });
      tr.append(node("td", "change", row.change));
      id("rows").append(tr);
    }
    id("action").append(node("span", "tag logic", "Logic"), node("span", "citation", source),
      node("span", "advice", action));
    id("limit").textContent = result.caveat;
    id("export").href = file("text/plain", [description, context, "", result.notes,
      "[Logic · " + source + "] " + action].join("\n"));
    id("results").hidden = false;
    id("status").textContent = description + ". " + title + " " + result.summary;
  }

  function choose(key) {
    choices.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.mix === key)));
    id("form").hidden = key !== "custom";
    if (key === "custom") {
      reset();
      input.focus();
    } else {
      render(samples[key].rows.map(row => row.join("\t")).join("\n"), key);
    }
  }
  choices.forEach(button => button.addEventListener("click", () => choose(button.dataset.mix)));
  input.addEventListener("input", reset);
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      id("form").requestSubmit();
    }
  });
  id("form").addEventListener("submit", event => {
    event.preventDefault();
    render(input.value, "custom");
    if (!id("results").hidden) {
      id("verdict").focus({preventScroll: true});
      id("results").scrollIntoView({block: "nearest"});
    }
  });
  id("clear").addEventListener("click", () => {
    input.value = "";
    reset();
    input.focus();
  });
  window.addEventListener("pagehide", () => {
    input.value = "";
    choose("trials");
  });
  choose("trials");
})();
