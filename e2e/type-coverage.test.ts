import { resolve } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

test("the lint project includes every e2e source and checks its types", () => {
  const root = process.cwd();
  const { config } = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
  const project = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const included = new Set(project.fileNames.map(file => resolve(file)));
  const sources = ts.sys.readDirectory(resolve(root, "e2e"), [".ts"]);
  expect(sources.length).toBeGreaterThan(0);
  for (const source of sources) expect(included.has(resolve(source)), source).toBe(true);

  // Substitute a single in-memory fixture so this never edits the browser tests.
  const file = project.fileNames.find(path => resolve(path) === resolve(root, "e2e/app.pw.ts"))!;
  const options = { ...project.options, noLib: true, types: [] };
  const host = ts.createCompilerHost(options);
  host.getSourceFile = name => name === file
    ? ts.createSourceFile(name, 'const head: number = "wrong";', ts.ScriptTarget.Latest)
    : undefined;
  const program = ts.createProgram([file], options, host);
  expect(program.getSemanticDiagnostics().some(d => d.code === 2322)).toBe(true);
});
