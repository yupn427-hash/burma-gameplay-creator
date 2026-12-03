import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const DEFAULT_MAX_FILES = 5;
const ALLOWED_PREFIXES = ["src/", ".github/agents/"];
const BLOCKED_PATHS = [
  "src/routeTree.gen.ts",
  "src/generated",
  "src/worker-configuration.d.ts",
  ".github/agents/agent-error.json",
];

export function isBlockedPatchPath(file) {
  return BLOCKED_PATHS.some((item) => file === item || file.startsWith(item + "/"));
}

/** Reject generated build outputs and the internal failure checkpoint. */
export function isAllowedPatchPath(file) {
  if (typeof file !== "string" || !file || file.includes("\0") || file.includes("\\")) return false;
  if (file.startsWith("/") || file.split("/").includes("..")) return false;
  if (isBlockedPatchPath(file)) return false;
  return ALLOWED_PREFIXES.some((prefix) => file.startsWith(prefix));
}

/** Files the build may regenerate without entering the published patch. */
export function isIgnoredBuildOutput(file) {
  return isBlockedPatchPath(file);
}

function manifestMap(manifest) {
  if (!manifest || !Array.isArray(manifest.files)) throw new Error("A patch manifest must contain a files array.");
  const map = new Map();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== "string") throw new Error("Each manifest entry requires a path.");
    if (map.has(entry.path)) throw new Error("Duplicate manifest path: " + entry.path);
    map.set(entry.path, entry);
  }
  return map;
}

/**
 * Compare the applied patch with the post-build worktree.
 * The build must not modify, remove, or add to the validated patch except for
 * known generated build outputs, which are ignored and never published.
 */
export function validatePatchIntegrity({ pre, post, maxFiles = DEFAULT_MAX_FILES } = {}) {
  let preMap;
  let postMap;
  try {
    preMap = manifestMap(pre);
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
  try {
    postMap = manifestMap(post);
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }

  const errors = [];
  if (preMap.size < 1 || preMap.size > maxFiles) {
    errors.push("Validated patch must change 1 to " + maxFiles + " files; found " + preMap.size + ".");
  }
  for (const file of preMap.keys()) {
    if (!isAllowedPatchPath(file)) errors.push("Disallowed patch path: " + file);
  }
  for (const [file, preEntry] of preMap) {
    const postEntry = postMap.get(file);
    if (!postEntry) {
      errors.push("Build removed a validated file: " + file);
      continue;
    }
    if (Boolean(preEntry.deleted) !== Boolean(postEntry.deleted)) {
      errors.push("Build changed the deletion state of a validated file: " + file);
      continue;
    }
    if (!preEntry.deleted && preEntry.sha256 !== postEntry.sha256) {
      errors.push("Build modified a validated file: " + file);
    }
  }
  for (const file of postMap.keys()) {
    if (preMap.has(file) || isIgnoredBuildOutput(file)) continue;
    errors.push("Build introduced an unvalidated file: " + file);
  }
  return { ok: errors.length === 0, errors };
}

/** Record SHA-256 for each changed file, or mark it deleted when absent. */
export function createManifest(rootDir, paths) {
  if (typeof rootDir !== "string" || !rootDir) throw new Error("A root directory is required.");
  if (!Array.isArray(paths)) throw new Error("Paths must be an array.");
  const root = path.resolve(rootDir);
  const realRoot = fs.realpathSync(root);
  const unique = [...new Set(paths.filter((item) => typeof item === "string" && item.trim()))].sort();
  const files = unique.map((file) => {
    if (typeof file !== "string" || !file || file.includes("\0") || file.includes("\\") || file.startsWith("/") || file.split("/").includes("..")) {
      throw new Error("Unsafe patch path: " + file);
    }
    const absolute = path.resolve(root, file);
    if (!absolute.startsWith(root + path.sep)) throw new Error("Path traversal blocked: " + file);

    // Inspect every path component with lstat: realpath alone would follow a
    // symlink before the containment check and could hash a file outside root.
    let current = root;
    const segments = file.split("/");
    for (let index = 0; index < segments.length; index += 1) {
      current = path.join(current, segments[index]);
      let stats;
      try {
        stats = fs.lstatSync(current);
      } catch (error) {
        if (error.code === "ENOENT") return { path: file, deleted: true };
        throw error;
      }
      if (stats.isSymbolicLink()) throw new Error("Symbolic-link patch paths are not allowed: " + file);
      if (index < segments.length - 1 && !stats.isDirectory()) {
        throw new Error("Non-directory path component: " + file);
      }
      if (index === segments.length - 1 && !stats.isFile()) {
        throw new Error("Patch path is not a regular file: " + file);
      }
    }

    const realPath = fs.realpathSync(current);
    if (!realPath.startsWith(realRoot + path.sep)) throw new Error("Resolved path escapes repository root: " + file);
    const data = fs.readFileSync(realPath);
    return { path: file, sha256: crypto.createHash("sha256").update(data).digest("hex") };
  });
  return { files };
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error("Missing value for --" + key);
    args[key] = value;
    index += 1;
  }
  return args;
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (command === "snapshot") {
    if (!args.paths || !args.out) throw new Error("snapshot requires --paths and --out.");
    const paths = fs.readFileSync(args.paths, "utf8").split(/\r?\n/).filter((line) => line.trim());
    const manifest = createManifest(process.cwd(), paths);
    fs.writeFileSync(args.out, JSON.stringify(manifest, null, 2) + "\n");
    console.log("Patch manifest written: " + manifest.files.length + " file(s).");
    return;
  }
  if (command === "verify") {
    if (!args.pre || !args.post) throw new Error("verify requires --pre and --post.");
    const pre = JSON.parse(fs.readFileSync(args.pre, "utf8"));
    const post = JSON.parse(fs.readFileSync(args.post, "utf8"));
    const result = validatePatchIntegrity({ pre, post, maxFiles: Number(args["max-files"] || DEFAULT_MAX_FILES) });
    if (!result.ok) {
      console.error(result.errors.join("\n"));
      process.exitCode = 1;
      return;
    }
    console.log("Patch integrity verified: the build did not alter the validated file set.");
    return;
  }
  throw new Error("Usage: agent-patch-guard.mjs <snapshot|verify> [--paths|--pre|--post|--out|--max-files value]");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
