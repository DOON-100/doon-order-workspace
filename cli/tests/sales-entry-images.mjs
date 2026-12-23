import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';

// Synthetic 9x3 PNG and 3x9 JPEG, also used in the sales workbook tests.
export const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAkAAAADCAIAAADOaLIhAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWMwDKnAhRjIlAMAWckasKaPxkoAAAAASUVORK5CYII=', 'base64');
export const jpeg = Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAJAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ4AbEP/2Q==','base64');
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');

export function paddedPng(size) {
  const text = Buffer.alloc(size-png.length,65);
  text.writeUInt32BE(text.length-12);
  text.write('tEXtTest\0',4);
  text.writeUInt32BE(crc32(text.subarray(4,-4)),text.length-4);
  return Buffer.concat([png.subarray(0,33),text,png.subarray(33)]);
}
