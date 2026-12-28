// The invoice is synthetic. Only its plain-text equation enters the document checker.
(() => {
  "use strict";
  const id = key => document.getElementById(key);
  const tour = id("walkthrough");
  const stations = [...tour.querySelectorAll(".station")];
  const steps = [
    ["01 / Red team", "Challenge the total.", "The invoice claims $540 for 12 seats at $49 each. The red team checks the arithmetic.", "See fix"],
    ["02 / Blue team", "Correct the test.", "The blue team changes the expected total to $588. Edit the amount to try a different fix.", "Recheck"],
    ["03 / Recheck", "This check passes.", "The invoice total matches the calculation. This one line is ready for sign-off.", "Replay"]
  ];
  let step = 0;
  let proposed = "588";
  let timer;
  let paused = false;
  const label = id("play").querySelector("span");
  const equation = value => "12 × 49 = " + value;
  const passes = value => !ReviewDesk.scan(equation(value)).findings.length;

  function stop(pause = false) {
    paused = pause === true;
    clearTimeout(timer);
    timer = undefined;
    label.textContent = paused ? "Resume example" : "Play example";
    id("play").setAttribute("aria-pressed", "false");
  }

  function show(index) {
    const input = id("proposed");
    if (input) {
      if (index === 2 && !input.reportValidity()) return;
      proposed = input.validity.valid ? input.value : "588";
    }
    step = index;
    const value = step ? proposed : "540";
    const passed = step !== 1 && passes(value);
    const failed = step === 2 && !passed;
    const [phase, title, detail, next] = failed
      ? ["03 / Recheck", "The total is still off.", "12 seats at $49 cost $588. Go back and correct the expected total.", "Edit fix"]
      : steps[step];
    tour.dataset.step = step;
    tour.classList.toggle("failed", failed);
    stations.forEach((el, n) => el.setAttribute("aria-pressed", String(n === step)));
    id("phase").textContent = phase;
    id("step-title").textContent = title;
    id("explain").textContent = detail;
    id("advance").querySelector("span").textContent = next;
    id("back").disabled = !step;
    id("result").textContent = step === 1 ? "Proposed" : (passed ? "Passed" : "Mismatch");
    const row = id("calculation");
    const amount = document.createElement(step === 1 ? "input" : "strong");
    if (step === 1) {
      amount.id = "proposed";
      amount.inputMode = "numeric";
      amount.required = true;
      amount.pattern = "[0-9]{1,5}";
      amount.maxLength = 5;
      amount.title = "Enter a whole dollar amount, up to five digits.";
      amount.setAttribute("aria-label", "Expected total in whole dollars");
      amount.value = proposed;
      amount.addEventListener("focus", () => stop());
      amount.addEventListener("keydown", event => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          show(2);
          if (step === 2) id("advance").focus({preventScroll:true});
        }
      });
    } else {
      amount.textContent = value;
    }
    row.replaceChildren("expect(12 * 49).toBe(", amount, ")");
  }

  function revealExample() {
    id("example").scrollIntoView({block: "nearest"});
  }

  function play() {
    if (timer) return stop(true);
    if (!paused) {
      show(0);
      proposed = "588";
    }
    paused = false;
    revealExample();
    label.textContent = "Pause example";
    id("play").setAttribute("aria-pressed", "true");
    const advance = () => {
      show(step + 1);
      if (step === 2) stop();
      else timer = setTimeout(advance, 4300);
    };
    timer = setTimeout(advance, 3500);
  }
  stations.forEach((button, i) => button.addEventListener("click", () => { stop(); show(i); revealExample(); }));
  id("back").addEventListener("click", () => { stop(); show(step - 1); });
  id("advance").addEventListener("click", () => {
    stop();
    if (step < 2) show(step + 1);
    else if (tour.classList.contains("failed")) show(1);
    else {
      proposed = "588";
      show(0);
    }
  });
  id("play").addEventListener("click", play);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  if ("IntersectionObserver" in window) new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); }).observe(tour);
  show(0);
})();
