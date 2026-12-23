const PROTECTED = /(^|\/)(package\.json|package-lock\.json|bun\.lock|README\.md|ci\.yml|\.env[^/]*|secrets?)(\/|$)/i;

export function normalizeUnifiedPatch(value) {
  if (typeof value !== "string") return "";
  let patch = value.trim().replace(/^```(?:diff)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (patch && !patch.startsWith("diff --git ")) {
    patch = patch.replace(/^--- a\/(.+)\r?\n\+\+\+ b\/(.+)$/gm, (match, oldPath, newPath) =>
      oldPath === newPath ? "diff --git a/" + oldPath + " b/" + newPath + "\n" + match : match
    );
  }
  return patch && !patch.endsWith("\n") ? patch + "\n" : patch;
}

export function validateUnifiedPatch(value, allowedPaths) {
  const patch = normalizeUnifiedPatch(value);
  if (!patch.startsWith("diff --git ")) throw new Error("Patch must start with a complete diff --git header.");
  if (!Array.isArray(allowedPaths) || !allowedPaths.length || new Set(allowedPaths).size !== allowedPaths.length) {
    throw new Error("A non-empty, duplicate-free PM allowlist is required.");
  }
  const allowed = new Set(allowedPaths);
  const headers = [...patch.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)];
  if (!headers.length) throw new Error("Patch has no standard diff file headers.");
  const paths = headers.map((match) => {
    const oldPath = match[1];
    const newPath = match[2];
    if (oldPath !== newPath) throw new Error("Renames and cross-path patches are prohibited.");
    if (newPath.startsWith("/") || newPath.split("/").includes("..") || PROTECTED.test(newPath) ||
        newPath.startsWith(".github/workflows/") || !allowed.has(newPath)) {
      throw new Error("Patch path is protected or outside the exact PM allowlist: " + newPath);
    }
    return newPath;
  });
  if (new Set(paths).size !== paths.length) throw new Error("Patch contains duplicate file headers.");
  const lines = patch.split(/\r?\n/);
  for (const file of paths) {
    const start = lines.findIndex((line) => line === "diff --git a/" + file + " b/" + file);
    const end = lines.findIndex((line, index) => index > start && line.startsWith("diff --git "));
    const section = lines.slice(start, end < 0 ? lines.length : end);
    if (!section.includes("--- a/" + file) || !section.includes("+++ b/" + file) ||
        !section.some((line) => /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line))) {
      throw new Error("Patch is missing complete file headers or numbered hunk metadata: " + file);
    }
  }
  return { patch, paths: paths.sort() };
}

export function validateAppliedPaths({ changedPaths, patchPaths, allowedPaths }) {
  const changed = [...new Set(changedPaths)].sort();
  const patched = [...new Set(patchPaths)].sort();
  const allowed = new Set(allowedPaths);
  if (!changed.length || changed.length !== patched.length ||
      changed.some((file, index) => file !== patched[index] || !allowed.has(file))) {
    throw new Error("Applied working-tree paths do not exactly match the validated patch paths. Expected: " +
      patched.join(", ") + "; actual: " + changed.join(", "));
  }
  return changed;
}

export function assertSourceRevisionUnchanged({ expectedHead, actualHead, expectedRemoteHead, actualRemoteHead }) {
  if (!expectedHead || expectedHead !== actualHead) throw new Error("Local source HEAD changed during patch recovery; refusing stale patch.");
  if (expectedRemoteHead && expectedRemoteHead !== actualRemoteHead) {
    throw new Error("origin/main changed during patch recovery; refusing stale patch.");
  }
  return true;
}
