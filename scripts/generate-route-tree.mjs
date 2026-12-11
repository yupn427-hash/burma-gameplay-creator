import { Generator } from "@tanstack/router-generator";
import path from "node:path";

const root = process.cwd();
const config = {
  target: "react",
  routesDirectory: path.resolve(root, "src/routes"),
  generatedRouteTree: path.resolve(root, "src/routeTree.gen.ts"),
  routeFileIgnorePrefix: "-",
  quoteStyle: "single",
  semicolons: false,
  disableLogging: false,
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
  indexToken: "index",
  routeToken: "route",
  generatedRouteTree: path.resolve(root, "src/routeTree.gen.ts"),
  disableTypes: false,
  addExtensions: false,
  enableRouteTreeFormatting: true,
  tmpDir: path.resolve(root, ".tanstack/tmp"),
  importRoutesUsingAbsolutePaths: false,
};

const generator = new Generator({ config, root });
await generator.run();
