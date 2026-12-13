import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureCustomerPriceSourceHashes, writeCustomerPriceBuildEvidence} from '../scripts/customer-price-build-evidence.mjs';

export const direct = url => process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url);

export async function buildNative(target, build) {
  const root = await fs.realpath(process.cwd());
  const [, , flag, value, ...rest] = process.argv;
  const client = target === 'client';
  if (flag && (flag !== '--out-dir' || !value || rest.length)) throw Error('使用 --out-dir 指定构建目录。');
  const requested = value || process.env.DOON_BUILD_DIR || (target === 'all' ? 'lan-dist' : '');
  if (!requested) throw Error('请将 DOON_BUILD_DIR 设置为 test-output 下的独立构建目录。');
  const output = path.resolve(root, requested);
  const out = client && value ? path.dirname(output) : output;
  if (client && value && path.basename(output) !== 'client') throw Error('前端 --out-dir 应为 test-output/<新目录>/client。');
  if (target !== 'all' || flag) {
    const sandbox = path.join(root, 'test-output');
    if (!out.startsWith(sandbox + path.sep)) throw Error('独立构建目录必须位于 test-output 内。');
    await fs.mkdir(sandbox, {recursive:true});
    if (path.relative(sandbox, await fs.realpath(sandbox))) throw Error('test-output 不能重定向。');
    const parent = await fs.realpath(path.dirname(out));
    if (path.relative(parent, path.dirname(out))) throw Error('构建目录不能重定向。');
    await fs.mkdir(out);
  } else {
    await fs.mkdir(out, {recursive:true});
  }
  const sources = await captureCustomerPriceSourceHashes();
  await build({root, out});
  await writeCustomerPriceBuildEvidence(out, sources);
  console.log(({all:'内网版', client:'前端', server:'后端'})[target] + '构建完成 ' + out);
}
