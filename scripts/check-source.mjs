#!/usr/bin/env node
import { readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';

const roots = ['api', 'backend', 'frontend', 'services', 'shared', 'scripts'];
const allowed = /\.(?:js|mjs|cjs)$/i;
const skip = new Set(['node_modules', '.git', 'dist', 'coverage']);
const files = [];

async function visit(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const entry of entries) {
    if (skip.has(entry.name)) continue;
    const target = join(path, entry.name);
    if (entry.isDirectory()) await visit(target);
    else if (entry.isFile() && allowed.test(entry.name)) files.push(target);
  }
}

for (const root of roots) await visit(root);
let failed = false;
for (const file of files.sort()) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write(`\n[ERRO] ${relative(process.cwd(), file)}\n${result.stderr || result.stdout}`);
  }
}
if (failed) process.exit(1);
process.stdout.write(`Sintaxe Node.js validada em ${files.length} arquivos.\n`);
