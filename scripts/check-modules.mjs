// Part of `npm run typecheck`: the imports in src/ against modules.mjs (ADR 0012), the rules of the database module
// (ADR 0011), those of the client, and that api.ts names all routes. It is also red for whatever would let it read less
// than there is.
import fs from 'node:fs';
import { cruise } from 'dependency-cruiser';
import { levels } from '../modules.mjs';

const S = 'src/server/';
const ROUTES = '/(routes|[^/]*Routes)\\.ts$';
const pattern = (f) => f.replaceAll('.', '\\.').replaceAll('*', '[^/]*') + (f.endsWith('/') ? '' : '$');
const path = (files) => `^${S}(${files.map(pattern).join('|')})`;
const modules = levels.flat();
/** The entry points of a module, from src/server/. */
const entriesOf = (m) => (m.entries ?? []).map((e) => (m.files.length === 1 && m.files[0].endsWith('/') ? m.files[0] + e : e));

const forbidden = [];
/** A rule's comment is what its message says: what is allowed, and a way out that this rule accepts. */
const rule = (name, comment, from, to) => forbidden.push({ name, severity: 'error', comment, from, to });

levels.forEach((level, i) => {
  const below = levels.slice(0, i).flat();
  for (const m of level) {
    rule(`order-${m.name}`, `The module ${m.name} may import only itself and: ${below.map((b) => b.name).join(', ') || 'nothing of the server'}. Move what both need below, or hand it in as an argument.`,
      { path: path(m.files) }, { path: `^${S}`, pathNot: [m, ...below].map((b) => path(b.files)) });
    rule(`routes-${m.name}`, `The routes of ${m.name} are for src/server/api.ts alone, which puts all routes together. Move what both need out of the file of routes, or hand it in as an argument.`,
      { path: `^${S}`, pathNot: [path(m.files), `^${S}api\\.ts$`] }, { path: `(?=.*${ROUTES})${path(m.files)}` });
    if (m.entries) {
      // Routes are left to the rule above.
      rule(`entry-${m.name}`, `Of ${m.name}, other modules may import only: ${entriesOf(m).join(', ') || 'nothing'}. Use an entry point, move what both need below, hand it in as an argument, or add the file to modules.mjs.`,
        { path: `^${S}`, pathNot: path(m.files) }, { path: path(m.files), pathNot: [...(m.entries.length ? [path(entriesOf(m))] : []), ROUTES] });
    }
  }
});

const database = (comment, files, allowed) => rule(files.name, `${comment} (ADR 0011). Move what both need into src/shared/, or hand it in as an argument.`,
  { path: path(files.of) }, { pathNot: ['^src/shared/', ...allowed], dependencyTypesNot: ['core'] });
database('The database module imports only its own files, sqlite.ts, the snapshot schemas, src/shared/ and Node, no package',
  { name: 'database-module', of: ['db/', 'db.ts'] }, [path(['db/', 'db.ts', 'sqlite.ts', 'snapshot*.ts'])]);
database('sqlite.ts imports only config.ts, db/open.ts, db/refusal.ts, src/shared/ and Node',
  { name: 'database-sqlite', of: ['sqlite.ts'] }, [path(['config.ts', 'db/open.ts', 'db/refusal.ts'])]);
for (const [name, file] of [['database-snapshot', 'snapshot*.ts'], ['database-config', 'config.ts']]) {
  database(`${file} imports only files of its own kind, src/shared/, Node, zod and yaml`, { name, of: [file] }, [path([file]), '^node_modules/(zod|yaml)/']);
}

rule('client-app', 'Only src/client/main.tsx imports App.tsx: take the state from appState.ts and the addresses from navigation/route.ts.',
  { path: '^src/client/', pathNot: '^src/client/main\\.tsx$' }, { path: '^src/client/App\\.tsx$' });
rule('client-pages', 'Nothing outside src/client/pages/ but App.tsx imports from it. Move what both need out of the page.',
  { path: '^src/client/', pathNot: '^src/client/(pages/|App\\.tsx$)' }, { path: '^src/client/pages/' });
rule('server-from-outside', 'src/shared/ and the client import nothing of the server but snapshot.ts, for the types of the stored snapshots. Move what both need into src/shared/.',
  { path: '^src/(shared|client)/' }, { path: `^${S}`, pathNot: `^${S}snapshot\\.ts$` });
rule('snapshot-types', 'src/shared/ and the client take only types from snapshot.ts. Write `import type`, or move what both need into src/shared/.',
  { path: '^src/(shared|client)/' }, { path: `^${S}snapshot\\.ts$`, dependencyTypesNot: ['type-only'] });

const wrong = [];
const files = fs.readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.[cm]?[jt]sx?$/.test(f)).map((f) => `src/${f}`);

for (const file of files) {
  if (file.startsWith(S)) {
    const owners = modules.filter((m) => new RegExp(path(m.files)).test(file));
    if (owners.length !== 1) wrong.push(`one-module: ${file} belongs to ${owners.map((m) => m.name).join(' and ') || 'no module'}. Name it in exactly one module of modules.mjs.`);
  }
  // The parser misses a type written in place, so nobody may write one. App.tsx loads its pages this way.
  if (file !== 'src/client/App.tsx' && /\bimport\s*\(/.test(fs.readFileSync(file, 'utf8'))) {
    wrong.push(`no-import-call: ${file} holds import(…). Write an import line, which this check can read.`);
  }
}
for (const m of modules) {
  const own = files.filter((file) => new RegExp(path(m.files)).test(file));
  for (const name of m.files) if (!own.some((file) => new RegExp(path([name])).test(file))) wrong.push(`name-without-file: modules.mjs names ${name} of ${m.name}, and there is no such file. Correct the name, or take it out.`);
  for (const entry of entriesOf(m)) if (!own.includes(S + entry)) wrong.push(`name-without-file: modules.mjs names the entry point ${entry} of ${m.name}, and the module has no such file. Correct the name, or take it out.`);
}

// The tests name the routes they ask, so none of them misses one that the server's app lacks.
const textOf = (file) => fs.readFileSync(file, 'utf8');
const routeFiles = files.filter((file) => file.startsWith(`${S}api/`) || (file.startsWith(S) && new RegExp(ROUTES).test(file)));
for (const file of routeFiles) {
  const names = [...textOf(file).matchAll(/^export (?:function|const) (register\w+)/gm)].map(([, name]) => name);
  if (!names.length) wrong.push(`route-not-named: ${file} exports no register… function. Export one, and name it in src/server/api.ts.`);
  // One file of routes may register another.
  const callers = [textOf(`${S}api.ts`).split('appWith(').pop(), ...routeFiles.filter((other) => other !== file).map(textOf)];
  for (const name of names) {
    if (!callers.some((text) => new RegExp(`\\b${name}\\b`).test(text))) wrong.push(`route-not-named: the server's app lacks the routes of ${name} in ${file}. Name it in buildApp() in src/server/api.ts.`);
  }
}

const { output } = await cruise(['src'], {
  parser: 'swc',
  doNotFollow: { path: 'node_modules' },
  ruleSet: { forbidden },
  validate: true,
  enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['types', 'import', 'node', 'default'] },
});

// Without its parser dependency-cruiser reads nothing and finds nothing wrong.
const read = new Set(output.modules.map((m) => m.source));
const unread = files.filter((file) => !read.has(file));
if (unread.length) wrong.push(`unread: ${unread.length} of ${files.length} files weren't read, such as ${unread[0]}. Is @swc/core installed?`);
if (!output.modules.some((m) => m.dependencies.length)) wrong.push('unread: not one import was read. Is @swc/core installed?');
for (const m of output.modules) {
  for (const d of m.dependencies) if (d.couldNotResolve) wrong.push(`unresolved: ${m.source} imports ${d.module}, which wasn't found. Correct the import line.`);
}
for (const v of output.summary.violations) wrong.push(`${v.rule.name}: ${v.from} → ${v.to}\n    ${forbidden.find((r) => r.name === v.rule.name).comment}`);

// Not process.exit(), which can cut off what a pipe hasn't taken yet.
if (wrong.length) {
  console.error(wrong.map((w) => `✗ ${w}`).join('\n'));
  process.exitCode = 1;
} else {
  console.log(`check-modules: ${files.length} files of src/, ${files.filter((f) => f.startsWith(S)).length} of the server in ${modules.length} modules: every import is allowed.`);
}
