export function validateGoalPlan(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { valid: false, errors: ["Goal plan must be a non-null object."] };
  }

  const errors = [];
  const cloned = structuredClone(input);

  // Validate Goal contract
  const goal = cloned.goal;
  if (!goal || typeof goal !== "object" || Array.isArray(goal)) {
    errors.push("Missing or malformed goal object.");
  } else {
    if (typeof goal.id !== "string" || !goal.id.trim()) {
      errors.push("Goal must have a stable non-empty goal ID.");
    }
    if (typeof goal.title !== "string" || !goal.title.trim()) {
      errors.push("Goal must have a non-empty title.");
    }
    if (typeof goal.outcome !== "string" && typeof goal.description !== "string") {
      errors.push("Goal must have an outcome or description.");
    } else {
      const outcome = String(goal.outcome ?? goal.description).trim();
      if (!outcome) errors.push("Goal outcome or description cannot be empty.");
    }
    if (!Array.isArray(goal.acceptance_criteria) || goal.acceptance_criteria.length === 0) {
      errors.push("Goal must have non-empty acceptance criteria array.");
    }
    if (Object.prototype.hasOwnProperty.call(goal, "completed") || Object.prototype.hasOwnProperty.call(goal, "status")) {
      errors.push("Planner-supplied completion status or claims are prohibited. Completion must be evidence-gated.");
    }
  }

  // Validate Tasks contract
  const tasks = cloned.tasks;
  if (!Array.isArray(tasks)) {
    errors.push("Tasks must be an array.");
  } else {
    const taskIds = new Set();
    for (const [index, task] of tasks.entries()) {
      const label = `Task at index ${index}`;
      if (!task || typeof task !== "object" || Array.isArray(task)) {
        errors.push(`${label}: task must be an object.`);
        continue;
      }
      if (typeof task.id !== "string" || !task.id.trim()) {
        errors.push(`${label}: task must have a stable non-empty ID.`);
      } else {
        if (taskIds.has(task.id)) {
          errors.push(`Duplicate task ID: ${task.id}.`);
        } else {
          taskIds.add(task.id);
        }
      }
      if (typeof task.title !== "string" || !task.title.trim()) {
        errors.push(`${label}: task must have a non-empty title.`);
      }
      if (!Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length === 0) {
        errors.push(`${label}: task must have explicit acceptance criteria.`);
      }
      if (task.priority === undefined || task.priority === null) {
        errors.push(`${label}: task must have priority.`);
      }
      if (task.risk === undefined || task.risk === null) {
        errors.push(`${label}: task must have risk classification.`);
      }
      if (!Array.isArray(task.dependencies)) {
        errors.push(`${label}: dependencies must be an array of dependency IDs.`);
      }
      if (Object.prototype.hasOwnProperty.call(task, "completed") || Object.prototype.hasOwnProperty.call(task, "status")) {
        errors.push(`${label}: planner-supplied completion status or claims are prohibited. Completion must be evidence-gated.`);
      }
    }

    if (errors.length === 0) {
      // Check dependency references
      for (const task of tasks) {
        for (const dep of task.dependencies) {
          if (!taskIds.has(dep)) {
            errors.push(`Task ${task.id} references missing dependency ID: ${dep}.`);
          }
          if (dep === task.id) {
            errors.push(`Task ${task.id} has a self-dependency.`);
          }
        }
      }

      // Check for cycles and compute topological sort
      if (errors.length === 0) {
        const adj = new Map();
        const inDegree = new Map();
        for (const tid of taskIds) {
          adj.set(tid, []);
          inDegree.set(tid, 0);
        }

        for (const task of tasks) {
          // If B depends on A (A in task.dependencies), then A must run before B.
          // Edge goes A -> B.
          for (const dep of task.dependencies) {
            adj.get(dep).push(task.id);
            inDegree.set(task.id, inDegree.get(task.id) + 1);
          }
        }

        // Kahn's algorithm with deterministic tie-breaking (alphabetical by task ID)
        const queue = [];
        for (const [tid, deg] of inDegree.entries()) {
          if (deg === 0) queue.push(tid);
        }
        queue.sort();

        const executionOrder = [];
        while (queue.length > 0) {
          const curr = queue.shift();
          executionOrder.push(curr);
          const neighbors = adj.get(curr) || [];
          for (const neighbor of neighbors) {
            inDegree.set(neighbor, inDegree.get(neighbor) - 1);
            if (inDegree.get(neighbor) === 0) {
              queue.push(neighbor);
            }
          }
          queue.sort();
        }

        if (executionOrder.length !== taskIds.size) {
          errors.push("Dependency cycle detected in task graph.");
        } else {
          return {
            valid: true,
            plan: cloned,
            executionOrder,
          };
        }
      }
    }
  }

  return { valid: false, errors };
}
