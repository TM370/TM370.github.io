const EPSILON = 1e-8;
const INTEGER_EPSILON = 1e-7;
const NODE_LIMIT = 200;

function isFeasible(point, constraints) {
  return constraints.every(({ a, b, c }) => a * point.x + b * point.y <= c + EPSILON * Math.max(1, Math.abs(c)));
}

function hasImprovingDirection(objective, constraints) {
  const candidates = [
    { x: objective.x, y: objective.y },
    ...constraints.flatMap(({ a, b }) => [
      { x: b, y: -a },
      { x: -b, y: a }
    ])
  ];

  return candidates.some((direction) => {
    const length = Math.hypot(direction.x, direction.y);
    if (length <= EPSILON) return false;
    const unit = { x: direction.x / length, y: direction.y / length };
    const remainsFeasible = constraints.every(({ a, b }) => a * unit.x + b * unit.y <= EPSILON);
    return remainsFeasible && objective.x * unit.x + objective.y * unit.y > EPSILON;
  });
}

function solveRelaxation(objective, constraints) {
  if (hasImprovingDirection(objective, constraints)) return { status: "unbounded" };

  const points = [];
  for (let first = 0; first < constraints.length; first += 1) {
    for (let second = first + 1; second < constraints.length; second += 1) {
      const left = constraints[first];
      const right = constraints[second];
      const determinant = left.a * right.b - right.a * left.b;
      if (Math.abs(determinant) <= EPSILON) continue;

      const point = {
        x: (left.c * right.b - right.c * left.b) / determinant,
        y: (left.a * right.c - right.a * left.c) / determinant
      };
      if (Number.isFinite(point.x) && Number.isFinite(point.y) && isFeasible(point, constraints)) {
        points.push(point);
      }
    }
  }

  if (points.length === 0) return { status: "infeasible" };
  const best = points.reduce((current, point) => {
    const value = objective.x * point.x + objective.y * point.y;
    return value > current.value ? { point, value } : current;
  }, { point: points[0], value: objective.x * points[0].x + objective.y * points[0].y });

  return { status: "optimal", x: best.point.x, y: best.point.y, value: best.value };
}

function formatNumber(value, digits = 3) {
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

export function solveBranchAndBound(objective, modelConstraints) {
  const domainConstraints = [
    ...modelConstraints,
    { a: -1, b: 0, c: 0, label: "x ≥ 0" },
    { a: 0, b: -1, c: 0, label: "y ≥ 0" }
  ];
  const rootRelaxation = solveRelaxation(objective, domainConstraints);
  if (rootRelaxation.status === "unbounded") {
    throw new Error("The LP relaxation is unbounded. Add constraints that bound the objective.");
  }
  if (rootRelaxation.status === "infeasible") {
    throw new Error("This model is infeasible: no point satisfies all the constraints.");
  }

  const root = {
    id: 0,
    parentId: null,
    edgeLabel: "",
    constraints: domainConstraints,
    depth: 0,
    status: "queued",
    relaxation: null,
    reason: "",
    branch: null,
    children: []
  };
  const nodes = [root];
  const queue = [root];
  let incumbent = null;
  let processed = 0;
  let rootResult = null;

  while (queue.length > 0) {
    if (processed >= NODE_LIMIT) {
      throw new Error(`The search exceeded the ${NODE_LIMIT}-node teaching-demo limit. Try a smaller or tighter model.`);
    }

    const node = queue.shift();
    const relaxation = solveRelaxation(objective, node.constraints);
    node.relaxation = relaxation;
    node.processedOrder = processed;
    processed += 1;
    if (node.id === 0) rootResult = relaxation;

    if (relaxation.status === "infeasible") {
      node.status = "infeasible";
      node.reason = "No feasible point in this branch.";
      continue;
    }
    if (relaxation.status === "unbounded") {
      throw new Error("An LP relaxation became unbounded. Check that the model has a finite optimum.");
    }
    if (incumbent && relaxation.value <= incumbent.value + EPSILON) {
      node.status = "pruned";
      node.reason = `Bound ${formatNumber(relaxation.value)} cannot improve the incumbent ${formatNumber(incumbent.value)}.`;
      continue;
    }

    const fractionalX = Math.abs(relaxation.x - Math.round(relaxation.x)) > INTEGER_EPSILON;
    const fractionalY = Math.abs(relaxation.y - Math.round(relaxation.y)) > INTEGER_EPSILON;
    if (!fractionalX && !fractionalY) {
      node.status = "integer";
      node.reason = `Integer-feasible solution with value ${formatNumber(relaxation.value)}.`;
      incumbent = { x: Math.round(relaxation.x), y: Math.round(relaxation.y), value: relaxation.value };
      continue;
    }

    const variable = fractionalX ? "x" : "y";
    const value = variable === "x" ? relaxation.x : relaxation.y;
    const floor = Math.floor(value);
    const ceil = Math.ceil(value);
    node.status = "branched";
    node.branch = { variable, value, floor, ceil };

    const lowerConstraint = variable === "x"
      ? { a: 1, b: 0, c: floor, label: `${variable} ≤ ${floor}` }
      : { a: 0, b: 1, c: floor, label: `${variable} ≤ ${floor}` };
    const upperConstraint = variable === "x"
      ? { a: -1, b: 0, c: -ceil, label: `${variable} ≥ ${ceil}` }
      : { a: 0, b: -1, c: -ceil, label: `${variable} ≥ ${ceil}` };

    for (const constraint of [lowerConstraint, upperConstraint]) {
      const child = {
        id: nodes.length,
        parentId: node.id,
        edgeLabel: constraint.label,
        constraints: [...node.constraints, constraint],
        depth: node.depth + 1,
        status: "queued",
        relaxation: null,
        reason: "",
        branch: null,
        children: []
      };
      node.children.push(child.id);
      nodes.push(child);
      queue.push(child);
    }
  }

  return { nodes, incumbent, rootRelaxation: rootResult, explored: processed };
}

export { formatNumber };
