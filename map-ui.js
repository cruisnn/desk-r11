// Draw the map and its findings. Map text reaches the page only through literal text nodes.
(() => {
  "use strict";
  const {node} = globalThis.Broadsheet;
  const {presets, limits, validateGraph, simulateFailure, auditReadiness, exportAuditMarkdown} = globalThis.AuditMap;
  const id = key => document.getElementById(key);
  const canvas = id("map-canvas"), draft = id("map-text");
  const tabs = Array.from(document.querySelectorAll("[data-map]"));
  const cardLimit = 9;
  const svg = (tag, attributes) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  };
  const setText = (key, value) => { id(key).textContent = value; };
  const many = (n, one, other) => n === 1 ? one : other;

  let choice = "payments", graph = null, audit = null;
  let selected = null, failure = null, traced = [], showAll = false;
  let items = new Map(), wires = [], perRow = 0, listed = null;
  const find = key => graph.nodes.find(item => item.id === key);

  function stage({live, verified, implemented, designed}) {
    if (live) return verified ? "Live, verified" : "Live, unverified";
    if (verified) return "Verified, not live";
    if (implemented) return "Built, not live";
    return designed ? "Design only" : "Status not given";
  }

  /* Layout: layers become bands and links run down the page. A link that skips a row
     gets an empty lane there, so its line never passes behind an unrelated node. */
  function arrange() {
    const ranks = members => {
      const rank = new Map(), open = new Set();
      const visit = key => {
        if (rank.has(key)) return rank.get(key);
        if (open.has(key)) return -1; // This link closes a loop, so it points back up the page.
        open.add(key);
        const above = graph.edges.filter(edge => edge.to === key && members.includes(edge.from)).map(edge => visit(edge.from));
        open.delete(key);
        rank.set(key, Math.max(-1, ...above) + 1);
        return rank.get(key);
      };
      members.forEach(visit);
      const groups = [];
      for (const key of members) (groups[rank.get(key)] ??= []).push(key);
      return groups.filter(Boolean);
    };
    const chunk = keys => {
      const rows = [], size = Math.ceil(keys.length / Math.ceil(keys.length / perRow));
      for (let i = 0; i < keys.length; i += size) rows.push(keys.slice(i, i + size));
      return rows;
    };
    let bands;
    if (graph.nodes.some(item => item.layer)) {
      const layers = new Map();
      for (const {id: key, layer} of graph.nodes) {
        const label = layer || "No layer given";
        if (!layers.has(label)) layers.set(label, []);
        layers.get(label).push(key);
      }
      bands = [...layers].map(([label, members]) => ({label, rows: ranks(members).flatMap(chunk)}));
    } else {
      bands = ranks(graph.nodes.map(item => item.id)).map((keys, i) => ({label: "Step " + (i + 1), rows: chunk(keys)}));
    }

    const rows = bands.flatMap(band => band.rows.map(keys => keys.map(key => ({key, up: [], down: []}))));
    const at = new Map();
    rows.forEach((row, r) => row.forEach(item => at.set(item.key, {item, r})));
    const lanes = new Map();
    const routes = graph.edges.map(edge => {
      const from = at.get(edge.from), to = at.get(edge.to), step = to.r > from.r ? 1 : -1;
      const route = [from.item];
      for (let r = from.r + step; r !== to.r; r += step) {
        const key = edge.from + " " + step + " " + r; // Links from one node share a lane.
        if (!lanes.has(key)) {
          lanes.set(key, {lane: true, up: [], down: []});
          rows[r].push(lanes.get(key));
        }
        route.push(lanes.get(key));
      }
      route.push(to.item);
      for (let i = 1; i < route.length; i++) {
        const [above, below] = step > 0 ? [route[i - 1], route[i]] : [route[i], route[i - 1]];
        above.down.push(below);
        below.up.push(above);
      }
      return {route, step};
    });

    // Move each item towards its neighbours to keep the lines from crossing.
    const place = row => row.forEach((item, i) => { item.x = (i + 0.5) / row.length; });
    const settle = (row, side) => {
      const pull = new Map(row.map(item => {
        const near = item[side];
        return [item, near.length ? near.reduce((sum, other) => sum + other.x, 0) / near.length : item.x];
      }));
      row.sort((a, b) => pull.get(a) - pull.get(b));
      place(row);
    };
    rows.forEach(place);
    for (let pass = 0; pass < 4; pass++) {
      rows.slice(1).forEach(row => settle(row, "up"));
      rows.slice(0, -1).reverse().forEach(row => settle(row, "down"));
    }
    rows.slice(1).forEach(row => settle(row, "up"));
    let next = 0;
    return {routes, bands: bands.map(({label, rows: own}) => ({label, rows: own.map(() => rows[next++])}))};
  }

  function build() {
    const {bands, routes} = arrange();
    const focused = document.activeElement?.dataset?.node;
    const art = svg("svg", {class: "map-wires", "aria-hidden": "true"});
    items = new Map();
    const elements = new Map();
    canvas.replaceChildren(art);
    for (const {label, rows} of bands) {
      const band = node("div", "map-band"), body = node("div");
      for (const row of rows) {
        const line = node("div", "map-row");
        for (const item of row) {
          let element;
          if (item.lane) {
            element = node("span", "map-lane");
          } else {
            element = node("button", "map-item");
            element.dataset.node = item.key;
            element.append(node("b", "", find(item.key).name), node("small"));
            element.addEventListener("click", () => select(item.key));
            items.set(item.key, element);
          }
          elements.set(item, element);
          line.append(element);
        }
        body.append(line);
      }
      band.append(node("p", "map-layer", label), body);
      canvas.append(band);
    }
    wires = routes.map(({route, step}, index) => {
      const group = svg("g", {});
      const line = svg("path", {class: "line"}), tip = svg("path", {class: "tip"});
      group.append(line, tip);
      art.append(group);
      return {group, line, tip, index, step, route: route.map(item => elements.get(item))};
    });
    paint();
    if (focused) items.get(focused)?.focus({preventScroll: true});
  }

  function draw() {
    if (!wires.length || canvas.hidden) return;
    const frame = canvas.getBoundingClientRect();
    const boxes = new Map();
    const box = element => {
      if (!boxes.has(element)) {
        const r = element.getBoundingClientRect();
        boxes.set(element, {x: r.left - frame.left + r.width / 2, width: r.width, top: r.top - frame.top, bottom: r.bottom - frame.top});
      }
      return boxes.get(element);
    };
    // Spread the links along a node's edge in the order they arrive. Links into one lane share a port.
    const ports = new Map();
    const port = (element, side, other) => {
      const key = side + element.dataset.node;
      if (!ports.has(key)) ports.set(key, {element, others: new Set()});
      ports.get(key).others.add(other);
      return () => {
        const others = [...ports.get(key).others].sort((a, b) => box(a).x - box(b).x);
        const gap = Math.min(18, box(element).width * 0.7 / others.length);
        return box(element).x + (others.indexOf(other) - (others.length - 1) / 2) * gap;
      };
    };
    const ends = wires.map(({route, step}) => [
      port(route[0], step > 0 ? "b" : "t", route[1]), port(route.at(-1), step > 0 ? "t" : "b", route.at(-2))
    ]);
    wires.forEach(({route, step, line, tip}, i) => {
      const near = step > 0 ? "top" : "bottom", far = step > 0 ? "bottom" : "top";
      let x = ends[i][0](), y = box(route[0])[far];
      let path = "M" + x + " " + y;
      const curve = (toX, toY) => {
        const middle = (y + toY) / 2;
        path += "C" + [x, middle, toX, middle, toX, toY].join(" ");
        x = toX;
        y = toY;
      };
      for (const lane of route.slice(1, -1)) {
        curve(box(lane).x, box(lane)[near]);
        y = box(lane)[far];
        path += "V" + y;
      }
      const endX = ends[i][1](), endY = box(route.at(-1))[near];
      curve(endX, endY - step * 7);
      line.setAttribute("d", path);
      tip.setAttribute("d", "M" + endX + " " + endY + "l-4 " + -step * 8 + "h8z");
    });
  }

  function select(key) {
    selected = key;
    traced = [];
    if (failure) fail(key);
    else paint();
  }

  function fail(key) {
    failure = simulateFailure(graph, key);
    paint();
    const degraded = failure.degraded.length;
    setText("map-status", "Simulated failure: " + find(key).name + ". " + failure.broken.length + " of " + failure.total + " other nodes break." +
      (degraded ? " " + degraded + many(degraded, " degrades.", " degrade.") : ""));
  }

  function toggle() {
    traced = [];
    if (!failure) return fail(selected);
    failure = null;
    paint();
    setText("map-status", "Simulation ended.");
  }

  /* Repaint in place so the focused control keeps focus. */
  function paint() {
    const steps = new Map((failure?.cascade || []).map(step => [step.node, step.depth]));
    const spofs = new Map(audit.spofs.map(item => [item.node, item.percent]));
    for (const [key, element] of items) {
      const {states} = find(key);
      const effect = !failure ? "" : key === failure.failed ? "failed" :
        steps.has(key) ? "broken" : failure.degraded.includes(key) ? "degraded" : "";
      element.className = ["map-item", effect || (states.live ? states.verified ? "sound" : "risky" : "idle")].join(" ");
      element.dataset.depth = Math.min(8, steps.get(key) ?? 0);
      element.setAttribute("aria-pressed", String(key === selected));
      const status = element.querySelector("small");
      status.replaceChildren(node("span", "", effect ? effect[0].toUpperCase() + effect.slice(1) : stage(states)));
      if (spofs.has(key)) status.append(" ", node("em", "", "SPOF " + spofs.get(key) + "%"));
    }
    const degraded = new Set((failure?.degraded_paths || []).map(step => step.edge));
    for (const wire of wires) {
      const {kind, from, to} = graph.edges[wire.index];
      const effect = failure?.broken_paths.includes(wire.index) ? "broken" : degraded.has(wire.index) ? "degraded" :
        traced.includes(wire.index) ? "traced" : !failure && (from === selected || to === selected) ? "near" : "";
      wire.group.setAttribute("class", [kind, effect].join(" ").trim());
      wire.group.setAttribute("data-depth", Math.min(8, steps.get(to) ?? 0));
    }
    // Later shapes sit on top, so raise the highlighted links.
    wires.filter(wire => wire.group.classList.length > 1).forEach(wire => wire.group.parentNode.append(wire.group));

    setText("map-affected", failure ? failure.broken.length : 0);
    id("map-affected").classList.toggle("alarm", Boolean(failure?.broken.length));
    const weak = failure?.degraded.length;
    setText("map-affected-note", "of " + (graph.nodes.length - 1) + " others" +
      (failure ? weak ? ", plus " + weak + " degraded" : "" : ". Nothing has failed."));
    setText("map-gaps", audit.live_unverified.length);
    setText("map-spofs", audit.spofs.length);
    const label = failure ? "End simulation" : "Simulate failure";
    id("map-run").querySelector("span").textContent = label;
    setText("map-toggle", label);
    renderPanel();
    renderFindings();
    id("map-download").href = "data:text/markdown;charset=utf-8," +
      encodeURIComponent(exportAuditMarkdown(graph, audit, failure ? failure.failed : null));
    draw();
  }

  function renderPanel() {
    const item = find(selected), panel = id("map-node");
    const facts = node("dl");
    const row = (term, text) => { if (text) facts.append(node("dt", "", term), node("dd", "", text)); };
    if (failure) {
      const list = node("ol");
      for (const step of failure.cascade) {
        const entry = node("li");
        entry.append(node("b", "", find(step.node).name), " ", step.impact);
        list.append(entry);
      }
      const total = node("p", "map-blast");
      total.append(node("strong", "", failure.percent + "%"),
        " " + failure.broken.length + " of " + failure.total + " other nodes would break");
      panel.replaceChildren(node("p", "eyebrow", "Failure test"), node("h3", "", "If " + item.name + " failed"), total);
      if (failure.cascade.length) panel.append(node("h4", "", "Breaks in this order"), list);
      if (failure.degraded_paths.length) {
        const soft = node("ul");
        for (const step of failure.degraded_paths) {
          const entry = node("li");
          entry.append(node("b", "", find(step.node).name), " ", step.impact);
          soft.append(entry);
        }
        panel.append(node("h4", "", "Still runs, but degraded"), soft);
      }
      if (!failure.cascade.length && !failure.degraded.length) {
        panel.append(node("p", "note", "Nothing else on this map relies on it."));
      }
      row("Known gap", item.gap);
    } else {
      const states = node("ul", "map-states");
      for (const [state, done] of Object.entries(item.states)) {
        const entry = node("li", done ? "yes" : "no");
        const icon = svg("svg", {class: "icon", "aria-hidden": "true"});
        icon.append(svg("use", {href: done ? "#check" : "#close"}));
        entry.append(icon, state[0].toUpperCase() + state.slice(1), node("span", "sr-only", done ? ": yes" : ": no"));
        states.append(entry);
      }
      const given = Object.values(item.states).some(Boolean);
      panel.replaceChildren(node("p", "eyebrow", "Selected node"), node("h3", "", item.name),
        given ? states : node("p", "note", "No status given for this node."));
      const links = (end, other) => graph.edges.filter(edge => edge[end] === selected)
        .map(edge => find(edge[other]).name + (edge.kind === "soft" ? " (soft)" : "")).join(", ");
      row("Fact", item.fact);
      row("Gap", item.gap);
      row("Source", item.source || "None given");
      row("Relies on", links("to", "from") || "Nothing on this map");
      row("Feeds", links("from", "to") || "Nothing on this map");
    }
    if (facts.childElementCount) panel.append(facts);
  }

  // Samples cite a layer. Pasted maps cite the exact line or JSON path.
  function cite(finding) {
    if (choice !== "paste") return [...new Set(finding.nodes.map(key => find(key).layer))].join(", ");
    const refs = [...new Set(finding.evidence.map(record => record.ref))];
    return refs[0] + (refs.length > 1 ? " + " + (refs.length - 1) + " more" : "");
  }

  function renderFindings() {
    const {findings} = audit;
    const list = id("map-findings");
    setText("map-count", findings.length ? findings.length + many(findings.length, " finding", " findings") : "No rule matches");
    id("map-more").hidden = showAll || findings.length <= cardLimit;
    setText("map-more", "Show all " + findings.length + " findings");
    // Cards change only with the map, so keep them and update the marks alone.
    const shown = findings.slice(0, showAll ? findings.length : cardLimit);
    if (list.childElementCount !== shown.length || listed !== graph) {
      listed = graph;
      list.replaceChildren(...shown.map(finding => {
        const card = node("article", "map-finding " + finding.severity);
        const meta = node("p", "meta");
        meta.append(node("span", "tag " + finding.tag.toLowerCase(), finding.tag),
          node("span", "severity", finding.severity), node("span", "map-ref", cite(finding)));
        const show = node("button", "text-button", "Show on map");
        show.setAttribute("aria-label", "Show on map: " + finding.title);
        show.addEventListener("click", () => {
          select(finding.nodes[0]);
          traced = finding.edges;
          paint();
          const target = items.get(selected);
          target.focus({preventScroll: true});
          target.scrollIntoView({block: "center"});
        });
        const gap = finding.tag !== "Maths" && finding.nodes.length === 1 && find(finding.nodes[0]).gap;
        card.append(meta, node("h4", "", finding.title), node("p", "", finding.detail + (gap ? " Gap: " + gap : "")), show);
        return card;
      }));
      if (!findings.length) {
        list.append(node("p", "empty", "These rules found no loops, single points of failure or missing evidence. A person can still find more."));
      }
    }
    shown.forEach((finding, i) => list.children[i].classList.toggle("related", finding.nodes.includes(selected)));
  }

  function show(value, title, brief, focus) {
    graph = value;
    audit = auditReadiness(graph);
    failure = null;
    traced = [];
    showAll = false;
    selected = focus || audit.spofs[0]?.node || graph.nodes[0].id;
    setMode(false);
    setText("map-title", title);
    setText("map-brief", brief);
    perRow = capacity();
    build();
  }

  function setMode(editing) {
    const custom = choice === "paste";
    id("map-editor").hidden = !editing;
    for (const key of ["map-canvas", "map-legend", "map-stats", "map-toggle", "map-report"]) id(key).hidden = editing;
    id("map-kind").hidden = custom;
    id("map-edit").hidden = editing || !custom;
    id("map-clear").hidden = !custom;
    setError("");
    if (editing) id("map-run").querySelector("span").textContent = "Build map";
  }

  function setError(message) {
    setText("map-error", message);
    if (message) draft.setAttribute("aria-invalid", "true");
    else draft.removeAttribute("aria-invalid");
  }

  function measure() {
    const kilobytes = new TextEncoder().encode(draft.value).length / 1024;
    setText("map-size", kilobytes.toFixed(1) + " / " + limits.bytes / 1024 + " KB");
    id("map-example").hidden = Boolean(draft.value);
    id("map-clear").hidden = !draft.value;
    setError("");
  }

  function edit() {
    graph = audit = selected = failure = listed = null; // Hold no copy of the map while editing or after clearing.
    traced = [];
    items = new Map();
    wires = [];
    canvas.replaceChildren();
    id("map-findings").replaceChildren();
    id("map-download").removeAttribute("href");
    setMode(true);
    setText("map-title", "Your system");
    setText("map-brief", "Up to " + limits.nodes + " nodes and " + limits.edges + " links.");
    const guide = node("dl", "map-guide");
    for (const [example, meaning] of [
      ["Form -> API : No bookings", "The API relies on the form. After the colon, say what breaks."],
      ["API ~> Reminders", "A soft link. Reminders still run, but worse."],
      ["API [live, verified]", "Mark a node as designed, implemented, verified or live."],
      ["API | source: test run 4", "Cite the evidence. You can also add layer, fact or gap."]
    ]) guide.append(node("dt", "", example), node("dd", "", meaning));
    id("map-node").replaceChildren(node("p", "eyebrow", "Four things to write"), guide);
    measure();
  }

  function submit() {
    const result = validateGraph(draft.value);
    if (!result.valid) {
      setError(result.error);
      draft.focus();
      return;
    }
    const {nodes, edges, title} = result.graph;
    show(result.graph, title, nodes.length + many(nodes.length, " node, ", " nodes, ") + edges.length + many(edges.length, " link", " links") + ". Pasted here, kept on this device.");
    id("map-title").focus({preventScroll: true});
    id("map").scrollIntoView({block: "start"});
    setText("map-status", "Map ready. " + audit.findings.length + many(audit.findings.length, " finding.", " findings."));
  }

  function choose(tab) {
    choice = tab.dataset.map;
    tabs.forEach(other => other.setAttribute("aria-pressed", String(other === tab)));
    if (choice === "paste") {
      edit();
      draft.focus();
      return;
    }
    const {brief, focus, ...spec} = presets[choice];
    show(validateGraph(spec).graph, spec.title, brief, focus);
  }

  function capacity() {
    return canvas.clientWidth < 480 ? 2 : canvas.clientWidth < 800 ? 3 : 4;
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => choose(tab));
    tab.addEventListener("keydown", event => {
      const targets = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1};
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      tabs[(targets[event.key] + tabs.length) % tabs.length].focus();
    });
  });
  id("map-run").addEventListener("click", () => graph ? toggle() : submit());
  id("map-toggle").addEventListener("click", toggle);
  id("map-more").addEventListener("click", () => {
    showAll = true;
    renderFindings();
    id("map-findings").children[cardLimit].querySelector("button").focus();
  });
  id("map-edit").addEventListener("click", () => { edit(); draft.focus(); });
  id("map-clear").addEventListener("click", () => {
    draft.value = "";
    edit();
    draft.focus();
    setText("map-status", "Map data cleared.");
  });
  id("map-example").addEventListener("click", () => {
    draft.value = [
      "Booking form -> Booking API : No new bookings",
      "Booking API -> Calendar : Staff miss new bookings",
      "Booking API -> Deposits : No deposits are taken",
      "Calendar ~> Reminder texts : Clients forget their visits",
      "Booking API [live]",
      "Calendar [live, verified] | source: March test run"
    ].join("\n");
    submit();
  });
  draft.addEventListener("input", measure);
  draft.addEventListener("keydown", event => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    event.stopPropagation(); // The document desk uses the same shortcut.
    submit();
  });
  window.addEventListener("pagehide", () => {
    draft.value = "";
    if (choice === "paste") choose(tabs[0]);
  });
  new ResizeObserver(() => {
    if (!graph) return;
    if (perRow === capacity()) return draw();
    perRow = capacity();
    build();
  }).observe(canvas);
  choose(tabs[0]);
})();
