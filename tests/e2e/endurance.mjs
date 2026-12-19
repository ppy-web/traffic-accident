import { mkdir, writeFile } from 'node:fs/promises';
import { runnerImport } from 'vite';

const { module } = await runnerImport('./tests/e2e/endurance.ts');
const seeds = process.argv.includes('--seeds');
const result = seeds ? await module.mixedTraffic() : await module.endurance();
await mkdir('output/qa', { recursive:true });
await writeFile('output/qa/' + (seeds ? 'seeds' : 'endurance') + '.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
