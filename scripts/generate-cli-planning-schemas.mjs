import fs from 'node:fs/promises';

const schema = new URL('../lib/planning-control-schemas.ts', import.meta.url);
const file = new URL('../cli/src/planning-schemas.ts', import.meta.url);
const read = async path => (await fs.readFile(path, 'utf8')).replaceAll('\r\n', '\n');
const source = await read(schema);
if (process.argv.includes('--check')) {
  if (await read(file) !== source) throw Error('Planning metadata is stale');
} else await fs.writeFile(file, source);
