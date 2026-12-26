import type {ClipboardEvent} from 'react';
import {clientId} from '@/lib/client-id';
import {parseFixedPrice,type DeskStandard} from '@/lib/ie-desk-catalog';
import type {DeskBom} from '@/lib/ie-desk-materials';
import {editInquiryLine,type InquiryFields,type InquiryMode} from '@/lib/ie-desk-inquiry-edit';
import type {IeSourceInput} from '@/lib/ie-quote-source';
import {parseExcelClipboard,parseExcelTable} from './excel-clipboard';
import type {DeskEditorProps} from './ie-desk-types';

export const inquiryFields=['name','materialCode','abbr','unit','usage','specification','basePrice'] as const;
type PasteStart={id:string;field:string;order:string[];fresh:boolean;fields:InquiryFields;filtered:boolean};

export function pasteInquiryCells(event:ClipboardEvent<HTMLElement>,start:PasteStart,editor:DeskEditorProps,
 bom:DeskBom,standards:DeskStandard[],mode:InquiryMode):Partial<IeSourceInput>|undefined{
 const text=event.clipboardData.getData('text/plain'),html=event.clipboardData.getData('text/html');
 if(!/[\t\n\r]/.test(text)&&!/<table[\s>]/i.test(html))return;
 event.preventDefault();
 const cells=parseExcelTable(html,1000)??parseExcelClipboard(text,1000);
 if(!cells.length)return;
 const col=inquiryFields.findIndex(key=>key===start.field);
 const row=start.fresh?start.order.length:start.order.indexOf(start.id);
 if(col<0||row<0||cells[0].length+col>inquiryFields.length)throw Error('只可从物料名称到未税单价粘贴，请检查起始列和列数。');
 if(start.filtered&&!start.fresh&&row+cells.length>start.order.length)throw Error('粘贴超出筛选结果。请取消筛选或从新增行开始。');
 const patch:Partial<IeSourceInput>={};
 for(const [offset,values] of cells.entries()){
  const fields:InquiryFields=offset===0?{...start.fields}:{};
  const id=offset===0?start.id:start.order[row+offset]??'part-'+clientId();
  try{
   values.forEach((raw,i)=>{
    const key=inquiryFields[col+i],value=raw.trim();
    if(key==='usage'){
     if(value&&!/^(?:\d+\.?\d*|\.\d+)$/.test(value))throw Error('用量应为非负数。');
     fields.usage=value?Number(value):null;
    }else if(key==='basePrice')fields.basePrice=parseFixedPrice(value);
    else fields[key]=value;
   });
   Object.assign(patch,editInquiryLine({...editor.input,...patch},patch.bom??bom,id,fields,standards,mode));
  }catch(e){throw Error('粘贴第 '+(offset+1)+' 行未通过，整批未写入。'+(e instanceof Error?e.message:''));}
 }
 return patch;
}
