// PROTOTYPE: inlines the TypeScript modules into one self-contained HTML file you can double-click.
// Usage: node prototype/reflow/build.prototype.ts   ->   prototype/reflow/reflow-demo.prototype.html

import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const dir = import.meta.dirname;
const modules = ['reflow.prototype.ts', 'sample-team.prototype.ts', 'scenarios.prototype.ts']
  .map((f) =>
    stripTypeScriptTypes(readFileSync(`${dir}/${f}`, 'utf8'))
      .replace(/^import .*;$/gm, '')
      .replace(/^export /gm, ''),
  )
  .join('\n');

const html = readFileSync(`${dir}/page.prototype.html`, 'utf8').replace('/*__MODULES__*/', () => modules);
writeFileSync(`${dir}/reflow-demo.prototype.html`, html);
console.log('Wrote prototype/reflow/reflow-demo.prototype.html');
