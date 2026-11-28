import { readFile, writeFile } from "node:fs/promises";

const configPath = ".output/server/wrangler.json";
const config = JSON.parse(await readFile(configPath, "utf8"));

if (!config || typeof config !== "object" || Array.isArray(config)) {
  throw new Error(`Invalid Wrangler configuration at ${configPath}`);
}

config.previews ??= {};
await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

const verified = JSON.parse(await readFile(configPath, "utf8"));
if (!verified.previews || typeof verified.previews !== "object") {
  throw new Error("Failed to add the required Wrangler previews configuration.");
}

console.log("Verified Wrangler Preview configuration in .output/server/wrangler.json");
