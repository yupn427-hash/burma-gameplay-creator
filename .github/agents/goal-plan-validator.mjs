const COMPLETION_CLAIM_KEYS = ["completed", "status", "completionEvidence", "completion_evidence", "completionClaim", "completion_claim"];
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function nonEmptyString(value) { return typeof value === "string" && value.trim().length > 0; }
function hasCompletionClaim(value) { return COMPLETION_CLAIM_KEYS.some((key) => Object.prototype.hasOwnProperty.call(value, key)); }
function validateCriteria(value, label, errors) {
  if (!Array.isArray(value) || value.length === 0 || value.some((item) => !nonEmptyString(item))) {
    errors.push(`${label} must be a non-empty array of non-empty strings.`);
    return [];
  }
  return value.map((item) => item.trim());
}

/** Validate a proposed goal plan without mutating input or performing I/O. */
export function validateGoalPlan(input) {
  const errors = [];
  if (!isRecord(input)) return { valid: false, errors: ["Goal plan must be a non-null object."] };

  const planningVersion = input.planning_version ?? 1;
  if (![1, 2].includes(planningVersion)) errors.push("Planning version must be 1 or 2.");

  const goal = input.goal;
  let goalDefinitionOfDone;
  if (isRecord(goal) && (planningVersion === 2 || goal.definition_of_done !== undefined)) {
    goalDefinitionOfDone = validateCriteria(goal.definition_of_done, "Goal definition_of_done", errors);
    if (goalDefinitionOfDone.length > 8) errors.push("Goal definition_of_done cannot contain more than 8 checks.");
  }
  if (!isRecord(goal)) {
    errors.push("Goal must be an object.");
  } else {
    if (!nonEmptyString(goal.id) || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(goal.id.trim())) errors.push("Goal ID must be a stable lowercase ID (3-64 characters).");
    if (!nonEmptyString(goal.title)) errors.push("Goal title must be a non-empty string.");
    if (!nonEmptyString(goal.outcome ?? goal.description)) errors.push("Goal must have a non-empty outcome or description.");
    if (!Array.isArray(goal.acceptance_criteria) || goal.acceptance_criteria.length === 0 || goal.acceptance_criteria.some((item) => !nonEmptyString(item))) {
      errors.push("Goal acceptance criteria must be a non-empty array of non-empty strings.");
    }
    if (planningVersion === 2 && Array.isArray(goal.acceptance_criteria) && goal.acceptance_criteria.length > 8) {
      errors.push("Goal acceptance_criteria cannot contain more than 8 checks.");
    }
    if (hasCompletionClaim(goal)) errors.push("Planner-supplied completion claims are prohibited; completion requires evidence.");
  }

  if (!Array.isArray(input.tasks) || input.tasks.length === 0) errors.push("Tasks must be a non-empty array.");

  const normalizedTasks = [];
  const taskById = new Map();
  if (Array.isArray(input.tasks)) {
    for (const [index, task] of input.tasks.entries()) {
      const label = `Task at index ${index}`;
      if (!isRecord(task)) { errors.push(`${label} must be an object.`); continue; }
      if (!nonEmptyString(task.id) || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(task.id.trim())) { errors.push(`${label} ID must be a stable lowercase ID (3-64 characters).`); continue; }
      const id = task.id.trim();
      if (taskById.has(id)) errors.push(`Duplicate task ID: ${id}.`);
      if (!nonEmptyString(task.title)) errors.push(`${label} title must be a non-empty string.`);
      const criteria = validateCriteria(task.acceptance_criteria, `${label} acceptance criteria`, errors);
      if (planningVersion === 2 && criteria.length > 8) errors.push(`${label} acceptance_criteria cannot contain more than 8 checks.`);
      const priorityValid = typeof task.priority === "number" && Number.isFinite(task.priority);
      if (!priorityValid) errors.push(`${label} priority must be a finite number.`);
      if (!nonEmptyString(task.risk)) errors.push(`${label} risk must be a non-empty string.`);
      const hasFileEstimate = Object.prototype.hasOwnProperty.call(task, "estimated_files");
      if (planningVersion === 2 && !hasFileEstimate) errors.push(`${label} estimated_files is required for planning version 2.`);
      if (hasFileEstimate && (!Number.isInteger(task.estimated_files) || task.estimated_files < 1 || task.estimated_files > 5)) {
        errors.push(`${label} estimated_files must be an integer from 1 to 5; split oversized tasks before queueing.`);
      }
      const hasDefinitionOfDone = Object.prototype.hasOwnProperty.call(task, "definition_of_done");
      let definitionOfDone;
      if (planningVersion === 2 && !hasDefinitionOfDone) errors.push(`${label} definition_of_done is required for planning version 2.`);
      if (hasDefinitionOfDone) {
        definitionOfDone = validateCriteria(task.definition_of_done, `${label} definition_of_done`, errors);
        if (definitionOfDone.length > 8) errors.push(`${label} definition_of_done cannot contain more than 8 checks.`);
      }
      if (!Array.isArray(task.dependencies)) errors.push(`${label} dependencies must be an array of task IDs.`);
      if (hasCompletionClaim(task)) errors.push(`${label} contains a prohibited planner-supplied completion claim.`);
      const dependencies = Array.isArray(task.dependencies) ? task.dependencies.map((dep) => {
        if (!nonEmptyString(dep)) { errors.push(`${label} dependency IDs must be non-empty strings.`); return ""; }
        return dep.trim();
      }) : [];
      if (new Set(dependencies).size !== dependencies.length) errors.push(`${label} contains duplicate dependency IDs.`);
      const normalized = { ...task, id, title: nonEmptyString(task.title) ? task.title.trim() : task.title, acceptance_criteria: criteria, dependencies, ...(definitionOfDone ? { definition_of_done: definitionOfDone } : {}) };
      normalizedTasks.push(normalized);
      if (!taskById.has(id)) taskById.set(id, normalized);
    }
  }

  for (const task of normalizedTasks) for (const dep of task.dependencies) {
    if (!dep) continue;
    if (!taskById.has(dep)) errors.push(`Task ${task.id} references missing dependency ID: ${dep}.`);
    else if (dep === task.id) errors.push(`Task ${task.id} has a self-dependency.`);
  }
  if (normalizedTasks.length > 25) errors.push("A goal plan cannot contain more than 25 tasks.");
  if (errors.length) return { valid: false, errors };

  const dependents = new Map([...taskById.keys()].map((id) => [id, []]));
  const inDegree = new Map([...taskById.keys()].map((id) => [id, 0]));
  for (const task of normalizedTasks) for (const dep of task.dependencies) {
    dependents.get(dep).push(task.id);
    inDegree.set(task.id, inDegree.get(task.id) + 1);
  }
  const ready = [...inDegree].filter(([, degree]) => degree === 0).map(([id]) => id).sort();
  const executionOrder = [];
  while (ready.length) {
    const id = ready.shift();
    executionOrder.push(id);
    for (const dependent of dependents.get(id)) {
      const degree = inDegree.get(dependent) - 1;
      inDegree.set(dependent, degree);
      if (degree === 0) { ready.push(dependent); ready.sort(); }
    }
  }
  if (executionOrder.length !== taskById.size) return { valid: false, errors: ["Dependency cycle detected in task graph."] };

  const normalizedGoal = {
    ...goal,
    id: goal.id.trim(),
    title: goal.title.trim(),
    outcome: (goal.outcome ?? goal.description).trim(),
    acceptance_criteria: goal.acceptance_criteria.map((item) => item.trim()),
    ...(goalDefinitionOfDone ? { definition_of_done: goalDefinitionOfDone } : {}),
  };
  return { valid: true, plan: { ...input, goal: normalizedGoal, tasks: normalizedTasks }, executionOrder };
}
