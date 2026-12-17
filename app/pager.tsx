'use client';
import {Button} from '@/components/ui/button';

type Props={count:number;page:number;setPage:(v:number)=>void;size?:number};

export function Pager({count,page,setPage,size=20}:Props){
 return <div className="table-footer">
  <span>{count} 条 · 第 {page+1} / {Math.max(1,Math.ceil(count/size))} 页</span>
  <div className="flex gap-2">
   <Button size="sm" variant="outline" disabled={page===0} onClick={()=>setPage(page-1)}>上一页</Button>
   <Button size="sm" variant="outline" disabled={(page+1)*size>=count} onClick={()=>setPage(page+1)}>下一页</Button>
  </div>
 </div>;
}
