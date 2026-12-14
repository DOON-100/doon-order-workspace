'use client'

import {useState} from 'react'
import {Button} from '@/components/ui/button'
import {OriginalFilePreviewDialog, type OriginalFilePreview} from './original-file-preview-dialog'

export function saveFile(content:Blob|string,filename:string) {
  const link = document.createElement('a')
  link.href = typeof content==='string' ? content : URL.createObjectURL(content)
  link.download = filename
  link.click()
  if(typeof content!=='string') setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

export async function salesEntryImage(file:File) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('请选择 PNG、JPEG 或 WebP 图片。')
  if (file.size > 20 * 1024 * 1024) throw new Error('请使用 20 MB 以内的图片。')
  const image = await createImageBitmap(file).catch(()=>{throw new Error('无法读取图片，请确认图片完整。')})
  try {
    const scale = Math.min(1, 960 / image.width, 720 / image.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1,Math.round(image.width * scale))
    canvas.height = Math.max(1,Math.round(image.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('当前浏览器无法处理图片。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(image,0,0,canvas.width,canvas.height)
    return canvas.toDataURL('image/jpeg',0.88)
  } finally {
    image.close()
  }
}

export function SalesEntryImage({src,row,note=false}:{src:string;row:number;note?:boolean}) {
  const [dialog,setDialog] = useState<{preview:OriginalFilePreview;trigger:HTMLButtonElement}|null>(null)
  const title = note ? '整单备注图 ' + (row + 1) : '第 ' + (row + 1) + ' 行产品图'
  const contentType = src.startsWith('data:image/png;') ? 'image/png' : 'image/jpeg'
  const filename = title + (contentType === 'image/png' ? '.png' : '.jpg')
  function update(error:string,mediaLoading = false) {
    setDialog(current => current && {...current,preview:{...current.preview,error,mediaLoading}})
  }
  return <>
    <Button variant="ghost" className="soe-product-image h-auto cursor-zoom-in p-0" type="button" aria-label={'查看' + title} title="点击放大" onClick={event => setDialog({
      trigger:event.currentTarget,preview:{filename,contentType,url:src,loading:false,mediaLoading:true,error:''}
    })}><img className="h-8.5 w-12.5 rounded-sm bg-card object-contain" src={src} alt={title}/></Button>
    {dialog && dialog.preview.url === src && <OriginalFilePreviewDialog title={title} preview={dialog.preview}
      details={[{label:'图片格式',value:contentType},{label:'来源',value:note?'销售订单备注':'销售订单明细'}]}
      onClose={() => setDialog(null)} returnFocus={() => dialog.trigger.focus()}
      onMediaLoaded={() => update('')} onMediaError={() => update('图片加载失败。')} onRetry={() => update('',true)}
      onDownload={() => saveFile(src,filename)}/>
    }
  </>
}
