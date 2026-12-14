export function imageRatio(bytes:Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  let width = 0, height = 0
  if (bytes.length>=33 && view.getUint32(0)===0x89504e47 && view.getUint32(4)===0x0d0a1a0a &&
      view.getUint32(8)===13 && view.getUint32(12)===0x49484452) {
    width=view.getUint32(16)
    height=view.getUint32(20)
  } else if (bytes[0]===255 && bytes[1]===216) {
    for (let n=2;n+4<=bytes.length && bytes[n]===255;) {
      while (bytes[n]===255) n++
      const marker=bytes[n++]
      if (marker===0xda || marker===0xd9 || n+2>bytes.length) break
      const length=view.getUint16(n)
      if (length<2 || n+length>bytes.length) break
      if (length>=8 && marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
        width=view.getUint16(n+5)
        height=view.getUint16(n+3)
        break
      }
      n+=length
    }
  }
  if (!width || !height) throw new Error('无法读取图片尺寸，请重新选择 PNG 或 JPEG 图片')
  return width/height
}
export function decodeOrderImage(url:string) {
  const match = /^data:image\/(png|jpeg);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(url)
  const data = match && match[2].length%4===0 ? atob(match[2]) : ''
  const signature = match?.[1]==='png' ? '\x89PNG\r\n\x1a\n' : '\xff\xd8\xff'
  if (!match || !data.startsWith(signature) || data.length>2*1024*1024)
    throw new Error('图片格式无效，仅接受 2 MiB 以内的 PNG、JPEG 图片。')
  return {format:match[1],bytes:Uint8Array.from(data,c=>c.charCodeAt(0))}
}
