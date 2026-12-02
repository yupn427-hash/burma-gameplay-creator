const MARKDOWN_EXTENSIONS = new Set([".md", ".markdown"]);

/** Remove trailing horizontal whitespace from generated code while preserving Markdown hard breaks. */
export function normalizeGeneratedFileContent(filePath, content) {
  if (typeof filePath !== "string" || typeof content !== "string") {
    throw new TypeError("A file path and string content are required.");
  }
  const extension = filePath.toLowerCase().slice(filePath.lastIndexOf("."));
  if (MARKDOWN_EXTENSIONS.has(extension)) return content;
  return content.replace(/\\r\\n?/g, "\\n").replace(/[\\t ]+$/gm, "");
}
