import { Generator, getConfig } from "@tanstack/router-generator";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const config = getConfig(
  {
    target: "react",
    routesDirectory: "./src/routes",
    generatedRouteTree: "./src/routeTree.gen.ts",
    routeFileIgnorePrefix: "-",
    routeFileIgnorePattern: "\\.(test|spec)\\.",
    quoteStyle: "single",
    semicolons: false,
    routeTreeFileHeader: [
      "/* eslint-disable */",
      "// @ts-nocheck",
      "// noinspection JSUnusedGlobalSymbols",
    ],
    routeTreeFileFooter: [
      "import type { getRouter } from './router.tsx'",
      "import type { startInstance } from './start.ts'",
      "declare module '@tanstack/react-start' {",
      "  interface Register {",
      "    ssr: true",
      "    router: Awaited<ReturnType<typeof getRouter>>",
      "    config: Awaited<ReturnType<typeof startInstance.getOptions>>",
      "  }",
      "}",
    ],
  },
  root,
);

const generator = new Generator({ config, root });
await generator.run();

const generatedTree = readFileSync(config.generatedRouteTree, "utf8");
const routeImports = [...generatedTree.matchAll(/from\\s+["'](\\.\\/routes\\/[^"']+)["']/g)];

if (routeImports.length === 0) {
  throw new Error("TanStack Router generated an empty route tree.");
}

for (const [, specifier] of routeImports) {
  const sourcePath = path.resolve(root, "src", specifier);
  const sourceExists = [".tsx", ".ts", ".jsx", ".js"].some((extension) =>
    existsSync(sourcePath + extension),
  );

  if (!sourceExists) {
    throw new Error(`Generated route import has no source file: ${specifier}`);
  }
}

console.log(`Verified ${routeImports.length} generated route imports against src/routes.`);
