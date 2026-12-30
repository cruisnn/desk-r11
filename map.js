// Pure map checks with no DOM, network, storage or clock. Keep in step with review_desk/map_engine.py.
globalThis.AuditMap = (() => {
  "use strict";
  const {limits, blocked, states, aliases, checks, method, presets} = globalThis.ReviewDeskMapRules;
  const {disclaimer} = globalThis.ReviewDeskRules;
  // Line and paragraph separators join the scanner's control set because every map field is one line.
  const hidden = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/gu;
  const arrow = /(-{1,3}>|=>|→|~>)/;
  const details = ["layer", "fact", "gap", "source"];

  class Refusal extends Error {}
  const fail = message => { throw new Refusal(message); };
  const size = text => [...text].length;
  const lower = text => text.replace(/[A-Z]/g, c => c.toLowerCase());
  const trim = text => text.replace(/^ +| +$/g, "");
  const clean = text => trim(text.replace(/[ \t\u00a0]+/g, " ").replace(hidden, c =>
    "⟦U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + "⟧"
  ));

  // Spaces and invisible characters alone cite nothing. `clean` has already turned the invisible ones into codes.
  const cited = text => text.replace(/⟦U\+[0-9A-F]{4,6}⟧/g, "").trim() ? text : "";

  function capped(text, limit, where) {
    if (size(text) > limit) fail(where + " is over " + limit + " characters.");
    return text;
  }

  function addNode(nodes, item) {
    if (nodes.length >= limits.nodes) fail("Use " + limits.nodes + " nodes or fewer.");
    nodes.push(item);
    return item;
  }

  function addEdge(edges, item) {
    if (item.from === item.to) fail(item.ref + " links a node to itself.");
    if (edges.some(edge => edge.from === item.from && edge.to === item.to)) fail(item.ref + " repeats a link.");
    if (edges.length >= limits.edges) fail("Use " + limits.edges + " links or fewer.");
    edges.push(item);
  }

  // One node or link per line: `Name [live] : fact | source: text` or `A -> B : impact`.
  function readLines(text) {
    const nodes = [], edges = [], known = new Map(), marked = new Set(), declared = new Set();

    function mention(written, ref) {
      const match = /^([^[\]]*)(?:\[([^[\]]*)\])?$/.exec(trim(written));
      if (!match) fail(ref + " needs its states after the name, such as Checkout [live, verified].");
      const name = capped(trim(match[1]), limits.name, ref + " name");
      if (!name) fail(ref + " is missing a node name.");
      const key = lower(name);
      if (blocked.includes(key)) fail(ref + " uses a reserved name.");
      if (!known.has(key)) {
        known.set(key, addNode(nodes, {
          id: "n" + (nodes.length + 1), name, layer: "",
          states: Object.fromEntries(states.map(state => [state, false])),
          fact: "", gap: "", source: "", ref, state_ref: ""
        }));
      }
      const item = known.get(key);
      if (match[2] === undefined) return item;
      if (marked.has(key)) fail(ref + " repeats the states of a node.");
      marked.add(key);
      item.state_ref = ref;
      for (const part of match[2].split(",")) {
        const word = lower(trim(part));
        const state = Object.hasOwn(aliases, word) ? aliases[word] : word;
        if (!states.includes(state)) fail(ref + " can use only " + states.join(", ") + " inside [ ].");
        // A live or verified node must already exist, so the earlier stages follow.
        item.states.designed = true;
        if (state !== "designed") item.states.implemented = true;
        item.states[state] = true;
      }
      return item;
    }

    text.split(/\r\n?|\n/).forEach((raw, index) => {
      const ref = "Line " + (index + 1);
      const line = clean(raw).replace(/^[-*•] /, "");
      if (!line || line.startsWith("#")) return;
      const head = line.split(/[:|]/)[0];
      if (/<-|←/.test(head)) fail(ref + " points backwards. Write A -> B when B relies on A.");
      const parts = head.split(arrow);
      if (parts.length > 1) {
        const impact = capped(trim(line.slice(head.length + 1)), limits.text, ref + " impact");
        let from = mention(parts[0], ref);
        for (let i = 1; i < parts.length; i += 2) {
          const to = mention(parts[i + 1], ref);
          addEdge(edges, {from: from.id, to: to.id, kind: parts[i] === "~>" ? "soft" : "hard", label: "", impact, ref});
          from = to;
        }
        return;
      }
      const [first, ...extra] = line.split("|");
      if (arrow.test(first)) fail(ref + " needs its arrow before the colon.");
      const item = mention(head, ref);
      // The first line about the node itself outranks a link that mentions it. Later lines never move it.
      if (!declared.has(item)) item.ref = ref;
      declared.add(item);
      const fields = extra.map(trim);
      if (first.includes(":")) fields.unshift("fact:" + first.slice(head.length + 1));
      for (const field of fields) {
        const key = lower(trim(field.split(":")[0]));
        if (!details.includes(key) || !field.includes(":")) {
          fail(ref + " can use only " + details.join(", ") + " after |, such as | source: test run 4.");
        }
        if (item[key]) fail(ref + " repeats the " + key + " of a node.");
        item[key] = capped(trim(field.slice(field.indexOf(":") + 1)), key === "layer" ? limits.layer : limits.text, ref + " " + key);
        if (key === "source") item.source = cited(item.source);
      }
    });
    return {title: "Your system", nodes, edges};
  }

  // Check nesting first, then syntax. JSON.parse keeps the last of two repeated fields, so reject those too.
  function readJson(text) {
    const tokens = text.match(/"[^"\\]*(?:\\[\s\S][^"\\]*)*"?|[{}[\]:]/g) || [];
    let depth = 0;
    for (const token of tokens) {
      if (token === "{" || token === "[") depth++;
      if (token === "}" || token === "]") depth--;
      if (depth > limits.depth) fail("The JSON is nested too deeply.");
    }
    let value;
    try { value = JSON.parse(text); } catch { fail("This is not valid JSON. Check the brackets, quotes and commas."); }
    const open = [];
    tokens.forEach((token, i) => {
      if (token === "{" || token === "[") open.push(new Set());
      else if (token === "}" || token === "]") open.pop();
      else if (token === ":") {
        const key = JSON.parse(tokens[i - 1]);
        if (open.at(-1).has(key)) fail("The JSON repeats a field.");
        open.at(-1).add(key);
      }
    });
    return value;
  }

  // Copy known fields into an object without a prototype, so inherited values never count.
  function record(value, allowed, where) {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail(where + " must be an object.");
    const keys = Reflect.ownKeys(value);
    if (keys.some(key => blocked.includes(key))) fail(where + " uses a reserved field name.");
    if (keys.some(key => !allowed.includes(key))) fail(where + " has an unknown field. Use " + allowed.join(", ") + ".");
    return Object.assign(Object.create(null), value);
  }

  function field(source, key, limit, where) {
    if (!(key in source)) return "";
    if (typeof source[key] !== "string") fail(where + " must be text.");
    if (source[key].length > limits.bytes) fail(where + " is over " + limit + " characters.");
    return capped(clean(source[key]), limit, where);
  }

  function list(source, key) {
    if (!(key in source)) return [];
    if (!Array.isArray(source[key])) fail(key + " must be a list.");
    if (source[key].length > limits[key]) {
      fail("Use " + limits[key] + (key === "nodes" ? " nodes" : " links") + " or fewer.");
    }
    return Array.from(source[key]);
  }

  function readObject(input) {
    const root = record(input, ["title", "nodes", "edges"], "The map");
    const title = field(root, "title", limits.title, "title") || "Your system";
    const nodes = [], edges = [], ids = new Set();
    list(root, "nodes").forEach((value, i) => {
      const ref = "nodes[" + i + "]";
      const item = record(value, ["id", "name", "layer", "states", "fact", "gap", "source"], ref);
      if (blocked.includes(item.id)) fail(ref + ".id uses a reserved name.");
      if (typeof item.id !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(item.id)) {
        fail(ref + ".id must start with a letter and use up to 40 letters, digits, hyphens or underscores.");
      }
      if (ids.has(item.id)) fail(ref + ".id repeats another node.");
      ids.add(item.id);
      const given = "states" in item ? record(item.states, states, ref + ".states") : {};
      const known = {};
      for (const state of states) {
        if (state in given && typeof given[state] !== "boolean") fail(ref + ".states." + state + " must be true or false.");
        known[state] = given[state] === true;
      }
      addNode(nodes, {
        id: item.id,
        name: field(item, "name", limits.name, ref + ".name") || item.id,
        layer: field(item, "layer", limits.layer, ref + ".layer"),
        states: known,
        fact: field(item, "fact", limits.text, ref + ".fact"),
        gap: field(item, "gap", limits.text, ref + ".gap"),
        source: cited(field(item, "source", limits.text, ref + ".source")),
        ref, state_ref: "states" in item ? ref : ""
      });
    });
    list(root, "edges").forEach((value, i) => {
      const ref = "edges[" + i + "]";
      const item = record(value, ["from", "to", "kind", "label", "impact"], ref);
      for (const end of ["from", "to"]) {
        if (!ids.has(item[end])) fail(ref + "." + end + " does not match a node id.");
      }
      const kind = "kind" in item ? item.kind : "hard";
      if (kind !== "hard" && kind !== "soft") fail(ref + ".kind must be hard or soft.");
      addEdge(edges, {
        from: item.from, to: item.to, kind,
        label: field(item, "label", limits.text, ref + ".label"),
        impact: field(item, "impact", limits.text, ref + ".impact"),
        ref
      });
    });
    return {title, nodes, edges};
  }

  // Accept a map object, JSON text or plain lines. Any doubt refuses the whole map.
  function validateGraph(input) {
    try {
      let graph;
      if (typeof input === "string") {
        if (input.length > limits.bytes || new TextEncoder().encode(input).length > limits.bytes) {
          fail("Keep the map to " + limits.bytes / 1024 + " KB or less.");
        }
        const text = input.replace(/^\ufeff/, "");
        graph = /^[ \t\r\n]*[{[]/.test(text) ? readObject(readJson(text)) : readLines(text);
      } else {
        graph = readObject(input);
      }
      if (!graph.nodes.length) fail("Enter at least one node or link.");
      for (const item of [...graph.nodes, ...graph.edges]) Object.freeze(item);
      for (const item of graph.nodes) Object.freeze(item.states);
      Object.freeze(graph.nodes);
      Object.freeze(graph.edges);
      return {valid: true, error: null, graph: Object.freeze(graph), findings: cycles(graph).map(loop => cycleFinding(graph, loop))};
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return {valid: false, error: error.message, graph: null, findings: []};
    }
  }

  // Breadth first, in the order the links were written. Hard links break the next node.
  // Soft links degrade it, and that carries on through hard links only.
  function simulateFailure(graph, nodeId) {
    if (!graph.nodes.some(item => item.id === nodeId)) throw new Error("Choose a node on the map.");
    const links = graph.edges.map((edge, index) => ({...edge, index}));
    const leaving = (id, kind) => links.filter(edge => edge.from === id && edge.kind === kind);
    const depth = new Map([[nodeId, 0]]);
    const cascade = [];
    for (const id of depth.keys()) {
      for (const {to, index, impact} of leaving(id, "hard")) {
        if (depth.has(to)) continue;
        depth.set(to, depth.get(id) + 1);
        cascade.push({node: to, via: id, edge: index, depth: depth.get(to), impact});
      }
    }
    const degraded = new Set(), degraded_paths = [];
    const degrade = ({from, to, index, impact}) => {
      if (depth.has(to)) return;
      degraded.add(to);
      degraded_paths.push({node: to, via: from, edge: index, impact});
    };
    for (const id of depth.keys()) leaving(id, "soft").forEach(degrade);
    for (const id of degraded) leaving(id, "hard").forEach(degrade);
    const total = graph.nodes.length - 1;
    return {
      failed: nodeId, broken: cascade.map(step => step.node), cascade,
      broken_paths: links.filter(edge => edge.kind === "hard" && depth.has(edge.from)).map(edge => edge.index),
      degraded: [...degraded], degraded_paths, total,
      percent: total ? Math.floor((200 * cascade.length + total) / (2 * total)) : 0
    };
  }

  // Report the shortest loop through the first node of each group that can reach itself.
  function cycles(graph) {
    const reach = new Map(graph.nodes.map(item => [item.id, simulateFailure(graph, item.id)]));
    const seen = new Set(), loops = [];
    for (const {id} of graph.nodes) {
      const group = reach.get(id).broken.filter(other => reach.get(other).broken.includes(id));
      if (!group.length || seen.has(id)) continue;
      [id, ...group].forEach(member => seen.add(member));
      const steps = new Map(reach.get(id).cascade.map(step => [step.node, step]));
      for (const last of reach.get(id).broken) {
        const back = graph.edges.findIndex(edge => edge.kind === "hard" && edge.from === last && edge.to === id);
        if (back < 0) continue;
        const nodes = [], edges = [back];
        for (let at = last; at !== id; at = steps.get(at).via) {
          nodes.unshift(at);
          edges.unshift(steps.get(at).edge);
        }
        loops.push({nodes: [id, ...nodes], edges});
        break;
      }
    }
    return loops;
  }

  function finding(code, nodes, edges, evidence, values) {
    const {tag, severity, title, detail} = checks[code];
    const fill = text => text.replace(/\{(\w+)\}/g, (_, key) => values[key]);
    return {code, tag, severity, title: fill(title), detail: fill(detail), nodes, edges, evidence};
  }

  const nameOf = (graph, id) => graph.nodes.find(item => item.id === id).name;
  const linkEvidence = (graph, index) => {
    const {from, to, kind, ref} = graph.edges[index];
    return {ref, quote: nameOf(graph, from) + (kind === "hard" ? " → " : " ⇢ ") + nameOf(graph, to)};
  };
  const cycleFinding = (graph, loop) => finding("cycle", loop.nodes, loop.edges,
    loop.edges.map(index => linkEvidence(graph, index)),
    {path: [...loop.nodes, loop.nodes[0]].map(id => nameOf(graph, id)).join(" → ")});

  function auditReadiness(graph) {
    const spofs = graph.nodes.map(item => ({item, result: simulateFailure(graph, item.id)}))
      .filter(({result}) => result.broken.length && result.broken.length * 100 >= limits.spof_percent * result.total)
      .sort((a, b) => b.result.broken.length - a.result.broken.length);
    const unverified = graph.nodes.filter(({states: s}) => s.live && !s.verified);
    const unsupported = graph.nodes.filter(item => !item.source);
    const loops = cycles(graph);
    const findings = [
      ...loops.map(loop => cycleFinding(graph, loop)),
      ...spofs.map(({item, result}) => finding("spof", [item.id], result.cascade.map(step => step.edge),
        result.cascade.map(step => linkEvidence(graph, step.edge)),
        {name: item.name, broken: result.broken.length, total: result.total, percent: result.percent, threshold: limits.spof_percent})),
      ...unverified.map(item => finding("live_unverified", [item.id], [],
        [{ref: item.state_ref, quote: "live: yes, verified: no"}], {name: item.name})),
      ...unsupported.map(item => finding(item.states.verified ? "verified_no_source" : "no_evidence", [item.id], [],
        [{ref: item.states.verified ? item.state_ref : item.ref, quote: "source: not stated"}], {name: item.name}))
    ];
    return {
      verdict: findings.length ? "Review required" : "No rule matches",
      node_count: graph.nodes.length, edge_count: graph.edges.length, findings,
      cycles: loops.map(loop => loop.nodes),
      spofs: spofs.map(({item, result}) => ({node: item.id, broken: result.broken.length, percent: result.percent})),
      live_unverified: unverified.map(item => item.id), no_evidence: unsupported.map(item => item.id)
    };
  }

  // Map text stays literal in the report: no links, images, HTML, headings or table cells.
  const literal = text => text.replace(/[\\`*_[\]<>#|~!&]/g, "\\$&");
  const tally = (n, word) => n + " " + word + (n === 1 ? "" : "s");

  function exportAuditMarkdown(graph, analysis, failedNodeId = null) {
    const name = id => literal(nameOf(graph, id));
    const high = analysis.findings.filter(item => item.severity === "high").length;
    const soft = graph.edges.filter(edge => edge.kind === "soft").length;
    const out = [
      "# Desk 13 · System map audit", "",
      "- System: " + literal(graph.title),
      "- Scope: " + tally(analysis.node_count, "node") + ", " + tally(analysis.edge_count - soft, "hard link") + ", " + tally(soft, "soft link"),
      "- Result: " + analysis.verdict + ". " + tally(analysis.findings.length, "finding") +
        " (" + high + " high, " + (analysis.findings.length - high) + " medium)", ""
    ];
    if (failedNodeId !== null) {
      const result = simulateFailure(graph, failedNodeId);
      const step = ({node, via, edge, impact}) => name(via) + " → " + name(node) +
        " (" + graph.edges[edge].ref + ")." + (impact ? " " + literal(impact) : "");
      out.push("## Failure test: " + name(failedNodeId), "",
        "[Maths] Blast radius: " + result.broken.length + " of " + tally(result.total, "other node") + " break (" + result.percent + "%).", "");
      if (result.cascade.length) {
        out.push("[Logic] Nodes break in this order:", "", ...result.cascade.map((item, i) => (i + 1) + ". " + step(item)), "");
      }
      if (result.degraded_paths.length) {
        out.push("[Logic] These links degrade but do not break:", "", ...result.degraded_paths.map(item => "- " + step(item)), "");
      }
    }
    out.push("## Findings", "");
    if (!analysis.findings.length) out.push("No findings from these rules.", "");
    analysis.findings.forEach((item, i) => {
      const severity = item.severity === "high" ? "High" : "Medium";
      out.push("### " + (i + 1) + ". [" + item.tag + "] " + severity + ": " + literal(item.title), "", literal(item.detail), "");
      const gap = item.nodes.length === 1 && graph.nodes.find(node => node.id === item.nodes[0]).gap;
      if (gap) out.push("[Fact] Gap stated on the map: " + literal(gap), "");
      if (item.code === "spof") out.push("[Logic] Hard links alone connect it to every node that breaks.", "");
      out.push(...item.evidence.map(({ref, quote}) => "- Evidence, " + ref + ": " + literal(quote)), "");
    });
    const mark = value => value ? "Yes" : "No";
    out.push("## Nodes", "",
      "| Node | Layer | Designed | Implemented | Verified | Live | Source |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...graph.nodes.map(item => "| " + [
        literal(item.name), literal(item.layer) || "Not stated", ...states.map(state => mark(item.states[state])),
        literal(item.source) || "Not stated"
      ].join(" | ") + " |"), "",
      "## Method and limits", "", method, "", disclaimer, "");
    return out.join("\n");
  }

  return {validateGraph, simulateFailure, auditReadiness, exportAuditMarkdown, presets, limits};
})();
