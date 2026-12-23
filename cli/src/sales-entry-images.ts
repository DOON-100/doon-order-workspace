import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, open, realpath} from 'node:fs/promises';
import path from 'node:path';
import {failResponse, type Row} from './business.js';
import {CliError} from './errors.js';

const maxBytes = 2 * 1024 * 1024;
const hash = /^[0-9a-f]{64}$/;
const noteSlot = /^images\.[1-4]$/;
const imageKey = /^(?:note\.images\.[1-4]|lines\.[^.]+\.image)$/;
const windowsDevice = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i;

export function imageOperation(op: Row) {
  return op.sheet === 'lines' && op.field === 'image' || op.sheet === 'note' && noteSlot.test(op.field);
}

export function validateImageOperation(op: Row, reject: (message: string) => never) {
  if (op.channel !== undefined || op.value !== undefined) reject('图片格不能提供 channel 或 value。');
  if (op.expected !== undefined && (typeof op.expected !== 'string' || !hash.test(op.expected) || op.rowId?.startsWith('new:')))
    reject('已有图片须用原图的 64 位小写 SHA-256 作为 expected。');
  if (op.op === 'clear' ? op.expected === undefined || op.file !== undefined : !op.file?.trim())
    reject('上传图片须提供 file，清空只提供原图摘要 expected。');
}

function invalidImage(): never {
  throw new Error('Invalid image');
}

// Check format and dimensions before transmitting bytes. Never decode or recompress the pixels.
function png(bytes: Buffer) {
  if (bytes.length < 45 || !bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ||
      bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1',12,16) !== 'IHDR' ||
      !bytes.readUInt32BE(16) || !bytes.readUInt32BE(20)) return false;
  let data = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset), type = bytes.toString('latin1',offset+4,offset+8);
    offset += length + 12;
    if (type === 'IDAT' && length) data = true;
    if (type === 'IEND') return data && !length && offset === bytes.length;
  }
  return false;
}

function jpeg(bytes: Buffer) {
  if (bytes.length < 16 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length-2) !== 0xffd9) return false;
  let frame = false;
  for (let i = 2; i+4 <= bytes.length && bytes[i] === 255;) {
    while (bytes[i] === 255) i++;
    const marker = bytes[i++];
    if (i+2 > bytes.length) return false;
    const length = bytes.readUInt16BE(i);
    if (length < 2 || i+length > bytes.length-2) return false;
    if (marker === 0xda) return frame && i+length < bytes.length-2;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker))
      frame = length >= 8 && !!bytes.readUInt16BE(i+3) && !!bytes.readUInt16BE(i+5);
    i += length;
  }
  return false;
}

async function imageBytes(root: string, relative: string) {
  const pieces = relative.split(/[\\/]/);
  if (pieces.some(piece => !piece || piece === '..' || piece !== '.' && /[. ]$/.test(piece) ||
      /[<>:"|?*\u0000-\u001f\u007f]/.test(piece) || windowsDevice.test(piece))) invalidImage();
  let file = root;
  for (const dir of pieces.slice(0,-1)) {
    file = path.join(file, dir);
    if (!(await lstat(file)).isDirectory()) invalidImage();
  }
  file = path.join(file,pieces.at(-1)!);
  const before = await lstat(file,{bigint:true});
  if (!before.isFile() || before.nlink !== 1n || before.size < 1n || before.size > maxBytes ||
      path.relative(file,await realpath(file))) invalidImage();
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const sameFile = async () => {
      const info = await handle.stat({bigint:true});
      if (!info.isFile() || info.nlink !== 1n || info.dev !== before.dev || info.ino !== before.ino ||
          info.size !== before.size || info.mtimeNs !== before.mtimeNs) invalidImage();
    };
    await sameFile();
    const bytes = Buffer.alloc(Number(before.size));
    for (let offset=0; offset<bytes.length;) {
      const {bytesRead} = await handle.read(bytes,offset,bytes.length-offset,null);
      if (!bytesRead) invalidImage();
      offset += bytesRead;
    }
    await sameFile();
    return bytes;
  } finally { await handle.close(); }
}

type Image = {rowId?: string; field: string; expected?: string; sha256?: string; bytes?: number};

export async function prepareImages(input: string, operations: Row[]) {
  const images = new Map<number, Image>();
  let root: string | undefined, encodedBytes = 0;
  for (const [index,op] of operations.entries()) {
    if (!imageOperation(op)) continue;
    const image: Image = {rowId:op.rowId, field:op.field, expected:op.expected};
    images.set(index,image);
    if (op.op === 'clear') continue;
    try {
      if (!root) {
        const source = await lstat(input);
        if (!source.isFile() || source.nlink !== 1) invalidImage();
        root = await realpath(path.dirname(path.resolve(input)));
      }
      const format = /\.png$/i.test(op.file) ? 'png' : /\.jpe?g$/i.test(op.file) ? 'jpeg' : invalidImage();
      const bytes = await imageBytes(root,op.file);
      if (!(format === 'png' ? png(bytes) : jpeg(bytes))) invalidImage();
      image.bytes = bytes.length;
      image.sha256 = createHash('sha256').update(bytes).digest('hex');
      op.value = 'data:image/' + format + ';base64,' + bytes.toString('base64');
      delete op.file;
      encodedBytes += op.value.length;
    } catch {
      throw new CliError('INVALID_INPUT', '第 '+(index+1)+' 项图片无效。请使用输入文件目录内不超过 2 MiB 的 PNG 或 JPEG 原图，禁止链接和上级目录。', 2);
    }
    if (encodedBytes > 32*1024*1024) throw new CliError('INVALID_INPUT','含图请求不能超过 32 MiB，请分批操作。',2);
  }
  return images;
}

export function verifyImages(data: Row, images: Map<number, Image>, uuid: RegExp) {
  const receipts = new Map<string,string | undefined>();
  const seen = new Set<number>();
  for (const group of [data.changes,data.protected]) {
    for (const row of group) {
      const image = images.get(row.index);
      if (!image) {
        if (imageKey.test(row.key)) failResponse();
        continue;
      }
      if (seen.has(row.index) || !imageKey.test(row.key) || receipts.has(row.key)) failResponse();
      seen.add(row.index);
      const parts = row.key.split('.');
      if (image.rowId ? parts[0] !== 'lines' || !uuid.test(parts[1]) ||
          !image.rowId.startsWith('new:') && parts[1] !== image.rowId : row.key !== 'note.'+image.field) failResponse();
      const skipped = group === data.protected;
      if (skipped) {
        if (image.expected || image.rowId?.startsWith('new:') || Object.keys(row).some(key=>!['index','key'].includes(key))) failResponse();
        continue;
      }
      if (row.before !== (image.expected ? '[image]' : '') || row.beforeSha256 !== image.expected ||
          row.after !== (image.sha256 ? '[image]' : '') || row.sha256 !== image.sha256 || row.bytes !== image.bytes ||
          Object.keys(row).some(key=>!['index','key','before','after','beforeSha256','sha256','bytes'].includes(key))) failResponse();
      receipts.set(row.key,image.sha256);
    }
  }
  for (const [index,image] of images) {
    if (seen.has(index)) continue;
    if (!image.sha256 || image.sha256 !== image.expected) failResponse();
    receipts.set(image.rowId ? 'lines.'+image.rowId+'.image' : 'note.'+image.field,image.sha256);
  }
  return receipts;
}
