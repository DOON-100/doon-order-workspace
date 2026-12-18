type FrozenColumn={header:HTMLTableCellElement;cells:HTMLTableCellElement[]};

// 只测量会影响右侧冻结位置的列，先读完宽度，再统一更新表头与数据行。
export function positionFrozenColumns(frozen:Map<number,FrozenColumn>){
 const columns=Array.from(frozen.values());
 const widths=columns.slice(0,-1).map(({header})=>header.getBoundingClientRect().width||header.offsetWidth);
 const position=()=>{
  let offset=0;
  columns.forEach(({cells},i)=>{
   const left=Math.round(offset)+'px';
   for(const cell of cells)if(cell.style.left!==left)cell.style.left=left;
   offset+=widths[i]??0;
  });
 };
 position();
 if(!widths.length||typeof ResizeObserver==='undefined')return;
 const observer=new ResizeObserver(entries=>{
  let changed=false;
  for(const entry of entries){
   const index=columns.findIndex(({header})=>header===entry.target);
   const width=entry.borderBoxSize[0]?.inlineSize??entry.target.getBoundingClientRect().width;
   if(index>=0&&width>0&&widths[index]!==width){widths[index]=width;changed=true;}
  }
  if(changed)position();
 });
 widths.forEach((_,i)=>observer.observe(columns[i].header,{box:'border-box'}));
 return ()=>observer.disconnect();
}

// 横向滚动容器会成为 sticky 的参照物。仅在外层滚动时补偿其被卷走的高度。
export function followOuterScroll(table:HTMLTableElement){
 if(typeof IntersectionObserver==='undefined')return;
 // 表格首次可见后再查找滚动容器，避免在表头工具挂载前强制整页计算样式。
 let viewport:HTMLElement|undefined,outer:HTMLElement[]=[],tools:Element|null=null;
 let frame=0;
 const update=()=>{
  frame=0;
  const head=table.tHead;
  if(!head||!viewport)return;
  const start=viewport.getBoundingClientRect().top+viewport.clientTop;
  let top=0;
  for(const parent of outer)top=Math.max(top,parent.getBoundingClientRect().top+parent.clientTop);
  if(tools)top=Math.max(top,tools.getBoundingClientRect().bottom);
  const offset=top>start?Math.round(top-start)+'px':'';
  if(head.style.top!==offset)head.style.top=offset;
 };
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
 const targets:(Window|HTMLElement)[]=[window];
 const stop=()=>{
  for(const target of targets)target.removeEventListener('scroll',schedule);
  window.removeEventListener('resize',schedule);
  cancelAnimationFrame(frame);frame=0;
 };
 const observer=new IntersectionObserver(entries=>{
  if(!entries[entries.length-1].isIntersecting){stop();return;}
  if(!viewport){
   const parents:HTMLElement[]=[];
   for(let node=table.parentElement;node&&node!==document.body;node=node.parentElement){
    if(/^(auto|scroll|hidden|overlay)$/.test(getComputedStyle(node).overflowY))parents.push(node);
   }
   [viewport,...outer]=parents;
   if(!viewport)return;
   tools=viewport.previousElementSibling?.matches('[data-excel-header-offset]')?viewport.previousElementSibling:null;
   targets.push(...outer);
  }
  for(const target of targets)target.addEventListener('scroll',schedule,{passive:true});
  window.addEventListener('resize',schedule);
  update();
 });
 observer.observe(table);
 return ()=>{observer.disconnect();stop();if(table.tHead)table.tHead.style.top='';};
}
