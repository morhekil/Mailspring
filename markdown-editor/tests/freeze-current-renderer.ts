import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { differentFromCurrent, sameAsCurrent } from './corpus.ts';

const directory = 'app/src/components/composer-editor';
const file = fileURLToPath(new URL(`../../${directory}/markdown-body.ts`, import.meta.url));
// The app's module mixes `require` with ES exports, so Node cannot import it directly.
const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const current: { renderMarkdown?: (source: string) => string } = {};
new Function('require', 'exports', outputText)(createRequire(file), current);

const commit = execFileSync('git', ['log', '-1', '--format=%h', '--', file], {
  cwd: import.meta.dirname,
});
const sources = [
  ...Object.values(sameAsCurrent),
  ...Object.values(differentFromCurrent).map(({ source }) => source),
];
const html = Object.fromEntries(sources.map((source) => [source, current.renderMarkdown!(source)]));
writeFileSync(
  new URL('fixtures/current-renderer.json', import.meta.url),
  JSON.stringify({ commit: commit.toString().trim(), html }, null, 2) + '\n'
);
