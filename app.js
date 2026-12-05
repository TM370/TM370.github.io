import { formatNumber, solveBranchAndBound } from "./solver.js";

const elements = {
  objectiveX: document.querySelector("#objective-x"),
  objectiveY: document.querySelector("#objective-y"),
  constraints: document.querySelector("#constraints"),
  addConstraint: document.querySelector("#add-constraint"),
  loadExample: document.querySelector("#load-example"),
  solveButton: document.querySelector("#solve-button"),
  error: document.querySelector("#error-message"),
  relaxation: document.querySelector("#relaxation-result"),
  treeEmpty: document.querySelector("#tree-empty"),
  treeScroll: document.querySelector("#tree-scroll"),
  treeSvg: document.querySelector("#tree-svg"),
  nodeDetails: document.querySelector("#node-details"),
  stepCount: document.querySelector("#step-count"),
  stepBack: document.querySelector("#step-back"),
  stepNext: document.querySelector("#step-next"),
  runAll: document.querySelector("#run-all"),
  finalResult: document.querySelector("#final-result"),
  exploredCount: document.querySelector("#explored-count"),
  trace: document.querySelector("#algorithm-trace")
};

const SVG_NS = "http://www.w3.org/2000/svg";
let constraintId = 0;
let search = null;
let currentStep = 0;
let selectedNodeId = null;

function addConstraintRow({ a = 1, b = 1, operator = "≤", rhs = 7 } = {}) {
  const id = constraintId++;
  const row = document.createElement("div");
  row.className = "constraint-row";
  row.dataset.constraintId = String(id);
  row.innerHTML = `
    <div class="constraint-equation">
      <label class="sr-only" for="constraint-${id}-x">Constraint ${id + 1} coefficient of x</label>
      <input id="constraint-${id}-x" data-field="a" type="number" step="any" value="${a}">
      <span>x</span><span class="operator">+</span>
      <label class="sr-only" for="constraint-${id}-y">Constraint ${id + 1} coefficient of y</label>
      <input id="constraint-${id}-y" data-field="b" type="number" step="any" value="${b}">
      <span>y</span>
    </div>
    <label class="sr-only" for="constraint-${id}-operator">Constraint ${id + 1} relation</label>
    <select id="constraint-${id}-operator" data-field="operator">
      <option value="≤" ${operator === "≤" ? "selected" : ""}>≤</option>
      <option value="≥" ${operator === "≥" ? "selected" : ""}>≥</option>
    </select>
    <label class="sr-only" for="constraint-${id}-rhs">Constraint ${id + 1} right-hand side</label>
    <input class="rhs-input" id="constraint-${id}-rhs" data-field="c" type="number" step="any" value="${rhs}">
    <button class="remove-constraint" type="button" aria-label="Remove constraint ${id + 1}" title="Remove constraint">×</button>`;
  row.querySelector(".remove-constraint").addEventListener("click", () => {
    row.remove();
    invalidateSearch();
  });
  row.addEventListener("input", invalidateSearch);
  row.addEventListener("change", invalidateSearch);
  elements.constraints.append(row);
}

function loadExample() {
  elements.objectiveX.value = "3";
  elements.objectiveY.value = "2";
  elements.constraints.replaceChildren();
  constraintId = 0;
  addConstraintRow({ a: 2, b: 1, rhs: 7 });
  addConstraintRow({ a: 1, b: 2, rhs: 7 });
  invalidateSearch();
}

function invalidateSearch() {
  search = null;
  currentStep = 0;
  selectedNodeId = null;
  elements.error.hidden = true;
  elements.relaxation.className = "relaxation-result empty-state";
  elements.relaxation.textContent = "Solve the model to see its LP relaxation.";
  elements.treeEmpty.hidden = false;
  elements.treeScroll.hidden = true;
  elements.treeSvg.replaceChildren();
  elements.nodeDetails.hidden = true;
  elements.stepCount.textContent = "No search run yet";
  elements.stepBack.disabled = true;
  elements.stepNext.disabled = true;
  elements.runAll.disabled = true;
  elements.finalResult.className = "final-result empty-state";
  elements.finalResult.textContent = "The optimal solution will appear when the search is complete.";
  elements.exploredCount.textContent = "0 nodes";
  elements.trace.innerHTML = '<li class="trace-placeholder">Solve the model to follow each branching and pruning decision.</li>';
}

function readModel() {
  const objective = {
    x: Number(elements.objectiveX.value),
    y: Number(elements.objectiveY.value)
  };
  if (!Number.isFinite(objective.x) || !Number.isFinite(objective.y)) {
    throw new Error("Enter a finite number for each objective coefficient.");
  }
  const rows = [...elements.constraints.querySelectorAll(".constraint-row")];
  if (rows.length === 0) throw new Error("Add at least one constraint to define the model.");
  const constraints = rows.map((row, index) => {
    const a = Number(row.querySelector('[data-field="a"]').value);
    const b = Number(row.querySelector('[data-field="b"]').value);
    const c = Number(row.querySelector('[data-field="c"]').value);
    const operator = row.querySelector('[data-field="operator"]').value;
    if (![a, b, c].every(Number.isFinite)) {
      throw new Error(`Enter finite numbers in constraint ${index + 1}.`);
    }
    if (a === 0 && b === 0) {
      throw new Error(`Constraint ${index + 1} must have a nonzero x or y coefficient.`);
    }
    const normalized = operator === "≥" ? { a: -a, b: -b, c: -c } : { a, b, c };
    return { ...normalized, label: `Constraint ${index + 1}` };
  });
  return { objective, constraints };
}

function svgElement(name, attributes = {}) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function appendSvgText(parent, className, x, y, text) {
  const element = svgElement("text", { class: className, x, y });
  element.textContent = text;
  parent.append(element);
}

function visibleNodeIds() {
  if (!search) return [];
  const visible = new Set([0]);
  for (let order = 0; order < currentStep; order += 1) {
    const node = search.nodes.find((entry) => entry.processedOrder === order);
    if (node?.status === "branched") node.children.forEach((id) => visible.add(id));
  }
  return [...visible];
}

function layoutTree(ids) {
  const visible = new Set(ids);
  const positions = new Map();
  let leafIndex = 0;
  const place = (nodeId) => {
    const node = search.nodes[nodeId];
    const children = node.children.filter((childId) => visible.has(childId));
    if (children.length === 0) {
      const x = 95 + leafIndex * 180;
      leafIndex += 1;
      positions.set(nodeId, { x, y: 48 + node.depth * 132 });
      return x;
    }
    const childX = children.map(place);
    const x = childX.reduce((sum, value) => sum + value, 0) / childX.length;
    positions.set(nodeId, { x, y: 48 + node.depth * 132 });
    return x;
  };
  place(0);
  return { positions, width: Math.max(190, leafIndex * 180), height: Math.max(135, ...[...positions.values()].map(({ y }) => y + 100)) };
}

function statusLabel(node) {
  if (node.status === "queued") return "Waiting";
  if (node.status === "branched") return `Branch on ${node.branch.variable}`;
  if (node.status === "integer") return "Integer solution";
  if (node.status === "pruned") return "Bound pruned";
  return "Infeasible";
}

function renderTree() {
  if (!search) return;
  const ids = visibleNodeIds();
  const { positions, width, height } = layoutTree(ids);
  elements.treeSvg.setAttribute("width", String(width));
  elements.treeSvg.setAttribute("height", String(height));
  elements.treeSvg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  elements.treeSvg.replaceChildren();
  elements.treeEmpty.hidden = true;
  elements.treeScroll.hidden = false;

  for (const id of ids) {
    const node = search.nodes[id];
    for (const childId of node.children) {
      if (!positions.has(childId)) continue;
      const from = positions.get(id);
      const to = positions.get(childId);
      elements.treeSvg.append(svgElement("line", {
        class: "tree-edge",
        x1: from.x,
        y1: from.y + 38,
        x2: to.x,
        y2: to.y - 2
      }));
      appendSvgText(elements.treeSvg, "edge-label", (from.x + to.x) / 2, from.y + 69, search.nodes[childId].edgeLabel);
    }
  }

  for (const id of ids) {
    const node = search.nodes[id];
    const { x, y } = positions.get(id);
    const group = svgElement("g", {
      class: `tree-node status-${node.status}${selectedNodeId === id ? " status-active" : ""}`,
      transform: `translate(${x - 76} ${y})`,
      tabindex: "0",
      role: "button",
      "aria-label": `Node ${id}: ${statusLabel(node)}${node.relaxation ? `, LP bound ${formatNumber(node.relaxation.value)}` : ""}`
    });
    group.append(svgElement("rect", { width: 152, height: 76, rx: 8 }));
    appendSvgText(group, "node-title", 76, 17, `Node ${id}`);
    if (node.relaxation?.status === "optimal") {
      appendSvgText(group, "node-detail", 76, 35, `(${formatNumber(node.relaxation.x)}, ${formatNumber(node.relaxation.y)})`);
      appendSvgText(group, "node-detail", 76, 49, `LP bound ${formatNumber(node.relaxation.value)}`);
    } else if (node.status === "queued") {
      appendSvgText(group, "node-detail", 76, 43, "Not solved yet");
    } else {
      appendSvgText(group, "node-detail", 76, 43, "No feasible point");
    }
    appendSvgText(group, "node-status", 76, 66, statusLabel(node));
    group.addEventListener("click", () => selectNode(id));
    group.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        selectNode(id);
      }
    });
    elements.treeSvg.append(group);
  }

  if (selectedNodeId !== null && ids.includes(selectedNodeId)) showNodeDetails(selectedNodeId);
  else elements.nodeDetails.hidden = true;
}

function showNodeDetails(id) {
  const node = search.nodes[id];
  const branch = node.branch
    ? `It branches on ${node.branch.variable} = ${formatNumber(node.branch.value)} into ${node.branch.variable} ≤ ${node.branch.floor} and ${node.branch.variable} ≥ ${node.branch.ceil}.`
    : "";
  const bound = node.relaxation?.status === "optimal"
    ? ` LP solution: x = ${formatNumber(node.relaxation.x)}, y = ${formatNumber(node.relaxation.y)}; objective bound = ${formatNumber(node.relaxation.value)}.`
    : "";
  elements.nodeDetails.innerHTML = `<strong>Node ${id} · ${statusLabel(node)}.</strong> ${node.reason || "This node is waiting to be explored."}${bound}${branch}`;
  elements.nodeDetails.hidden = false;
}

function selectNode(id) {
  selectedNodeId = id;
  renderTree();
}

function renderRelaxation() {
  const { x, y, value } = search.rootRelaxation;
  elements.relaxation.className = "relaxation-result";
  elements.relaxation.innerHTML = `
    <div class="relaxation-values">
      <div class="relaxation-value"><span>LP value of x</span><strong>${formatNumber(x)}</strong></div>
      <div class="relaxation-value"><span>LP value of y</span><strong>${formatNumber(y)}</strong></div>
    </div>
    <div class="relaxation-bound">Relaxed objective bound <strong>${formatNumber(value)}</strong></div>`;
}

function renderTrace() {
  const processed = search.nodes.filter((node) => node.processedOrder < currentStep);
  elements.exploredCount.textContent = `${processed.length} / ${search.explored} nodes`;
  if (processed.length === 0) {
    elements.trace.innerHTML = '<li class="trace-placeholder">Step forward to explore the root LP relaxation.</li>';
    return;
  }
  elements.trace.replaceChildren(...processed.map((node) => {
    const item = document.createElement("li");
    const number = document.createElement("span");
    number.className = "trace-number";
    number.textContent = String(node.processedOrder + 1);
    const text = document.createElement("span");
    let message = `Node ${node.id}: ${node.reason}`;
    if (node.branch) {
      message += ` Branching on ${node.branch.variable} = ${formatNumber(node.branch.value)}.`;
    }
    text.textContent = message;
    item.append(number, text);
    return item;
  }));
}

function renderFinalResult() {
  if (currentStep < search.explored) {
    elements.finalResult.className = "final-result empty-state";
    elements.finalResult.textContent = "Step through every node to reveal the final result.";
    return;
  }
  if (!search.incumbent) {
    elements.finalResult.className = "final-result empty-state";
    elements.finalResult.textContent = `No integer-feasible solution was found. ${search.explored} nodes explored.`;
    return;
  }
  const { x, y, value } = search.incumbent;
  elements.finalResult.className = "final-result";
  elements.finalResult.innerHTML = `
    <div class="final-solution">
      <div class="solution-badge" aria-hidden="true">✓</div>
      <div class="solution-values">
        <span>Optimal x<strong>${formatNumber(x)}</strong></span>
        <span>Optimal y<strong>${formatNumber(y)}</strong></span>
      </div>
      <div class="solution-objective">Optimal objective value <strong>${formatNumber(value)}</strong></div>
    </div>
    <p class="result-caption">${search.explored} nodes explored; all remaining branches are infeasible or bounded by this solution.</p>`;
}

function renderProgress() {
  const count = search.explored;
  elements.stepCount.textContent = currentStep === count
    ? `Complete · ${count} nodes explored`
    : `Step ${currentStep} of ${count} · ${count - currentStep} to explore`;
  elements.stepBack.disabled = currentStep === 0;
  elements.stepNext.disabled = currentStep === count;
  elements.runAll.disabled = currentStep === count;
  renderTree();
  renderTrace();
  renderFinalResult();
}

function solve() {
  elements.error.hidden = true;
  try {
    const { objective, constraints } = readModel();
    search = solveBranchAndBound(objective, constraints);
    currentStep = 0;
    selectedNodeId = 0;
    renderRelaxation();
    renderProgress();
  } catch (error) {
    elements.error.textContent = error instanceof Error ? error.message : "The model could not be solved.";
    elements.error.hidden = false;
  }
}

elements.addConstraint.addEventListener("click", () => {
  addConstraintRow();
  invalidateSearch();
});
elements.loadExample.addEventListener("click", loadExample);
elements.solveButton.addEventListener("click", solve);
elements.stepBack.addEventListener("click", () => {
  currentStep = Math.max(0, currentStep - 1);
  renderProgress();
});
elements.stepNext.addEventListener("click", () => {
  currentStep = Math.min(search.explored, currentStep + 1);
  renderProgress();
});
elements.runAll.addEventListener("click", () => {
  currentStep = search.explored;
  renderProgress();
});
elements.objectiveX.addEventListener("input", invalidateSearch);
elements.objectiveY.addEventListener("input", invalidateSearch);

loadExample();
