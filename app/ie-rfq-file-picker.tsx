'use client';

import {Download,Paperclip} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {deskFileAreas,type DeskFileEntry,type useDeskFiles} from './ie-desk-files';
import {IeSrmTable} from './ie-srm-table';
import './styles/ie-rfq-files.css';

type Props={
 files:ReturnType<typeof useDeskFiles>;targets:{id:string;name:string}[];disabled:boolean;
 checked:Map<string,Set<string>>;toggle:(file:DeskFileEntry,ids:string[],include:boolean)=>void;
 mode:'srm'|'zip';reset?:()=>void;
};

export function RfqFilePicker({files,targets,disabled,checked,toggle,mode,reset}:Props){
 const online=mode==='srm',multi=targets.length>1;
 if(files.error)return <div role="alert" className="desk-note warning wrap">本单附件读取失败，请核对权限。
  <Button type="button" className="small" disabled={disabled} onClick={()=>{reset?.();files.retry();}}>重新读取附件</Button>
 </div>;
 if(!files.items)return <p role="status" className="hint">正在读取本单附件…</p>;
 if(!files.items.length)return <p className="hint">当前报价单暂无已上传的附件。</p>;
 if(targets.length>64)return <p className="hint">单次最多支持 64 家，请分批选择。</p>;
 const ids=targets.map(t=>t.id);
 const counts=targets.map(({id,name})=>({id,name,count:files.items!.filter(f=>checked.get(f.id)?.has(id)).length}));
 const action=online?'授权':'打包';
 return <section className="desk-rfq-files">
  <div className="wrap">
   <strong><Paperclip size={16}/>本单附件 <span className="muted">（可选）</span></strong>
   <small>{online?'按企业勾选可见的文件，发布后供应商可查看原件。':'勾选后将原件放入 ZIP，请核对客户信息和报价凭证。'}</small>
  </div>
  <IeSrmTable label="本单附件" records={files.items}
   headings={['文件名','类别',...(multi?['全部供应商',...targets.map(t=>t.name)]:[online?targets[0].name:'随单打包'])]}
   actions={Array.from({length:multi?targets.length+1:1},(_,i)=>i+2)}
   row={file=>{
    const selected=checked.get(file.id),n=ids.filter(id=>selected?.has(id)).length;
    const cad=file.contentType==='application/octet-stream';
    return {key:file.id,values:[file.filename,deskFileAreas[file.area]],cells:[
     <Button type="button" className="link small" disabled={disabled} title={file.note}
      onClick={event=>files.open(file,event.currentTarget)}>{file.filename}{cad&&<Download size={14}/>}</Button>,
     deskFileAreas[file.area],
     ...(multi?[<input type="checkbox" disabled={disabled} aria-label={'全部供应商 '+file.filename}
      checked={n===targets.length} ref={node=>{if(node)node.indeterminate=n>0&&n<targets.length;}}
      onChange={e=>toggle(file,ids,e.target.checked)}/>]:[]),
     ...targets.map(({id,name})=><input type="checkbox" disabled={disabled} aria-label={name+' '+action+' '+file.filename}
      key={id} checked={!!selected?.has(id)} onChange={e=>toggle(file,[id],e.target.checked)}/>)
    ]};
   }}/>
  {counts.some(p=>p.count>0)&&<small role="status">{counts.map(p=>p.name+' · '+p.count+' 份附件').join('　')}</small>}
 </section>;
}
