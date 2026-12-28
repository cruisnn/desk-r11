// Each example stays readable for a full circuit of the three stations.
(() => {
  "use strict";
  const tour = document.getElementById("walkthrough");
  const stations = [...tour.querySelectorAll(".station")];
  const choices = [...tour.querySelectorAll(".case-list button")];
  const stories = [...tour.querySelectorAll(".story")];
  const motion = document.getElementById("motion");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let step = 0;
  let current = 0;
  let visible = true;
  let paused = false;
  let timer;

  function schedule() {
    clearTimeout(timer);
    if (paused || reduced.matches || document.hidden || !visible) return;
    timer = setTimeout(() => {
      if (step === stations.length - 1) showCase((current + 1) % stories.length);
      else select(step + 1);
    }, 5800);
  }

  function showCase(index) {
    current = index;
    stories.forEach((story, i) => {
      story.setAttribute("aria-hidden", String(i !== index));
      choices[i].setAttribute("aria-pressed", String(i === index));
    });
    select(0);
  }

  function select(index) {
    step = index;
    tour.dataset.step = index;
    stations.forEach((el, i) => el.setAttribute("aria-pressed", String(i === index)));
    schedule();
  }

  function updateMotion() {
    motion.hidden = reduced.matches;
    motion.classList.toggle("paused", paused);
    motion.title = paused ? "Resume walkthrough" : "Pause walkthrough";
    motion.setAttribute("aria-label", motion.title);
    schedule();
  }

  choices.forEach((button, i) => button.addEventListener("click", () => showCase(i)));
  stations.forEach((station, index) => {
    station.addEventListener("pointerenter", event => {
      if (event.pointerType !== "touch") select(index);
    });
    station.addEventListener("click", () => select(index));
    station.addEventListener("focus", () => select(index));
  });
  motion.addEventListener("click", () => {
    paused = !paused;
    updateMotion();
  });
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    }).observe(tour);
  }
  reduced.addEventListener("change", updateMotion);
  document.addEventListener("visibilitychange", schedule);
  updateMotion();
})();
