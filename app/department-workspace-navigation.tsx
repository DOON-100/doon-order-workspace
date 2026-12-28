'use client';

import {useEffect,useId,useRef,useState,type MouseEvent as ReactMouseEvent} from 'react';
import {Bot,ChevronDown,Copy,ExternalLink,FolderOpen,type LucideIcon} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Input} from '@/components/ui/input';
import {Popover,PopoverContent,PopoverTrigger} from '@/components/ui/popover';
import {SidebarMenu,SidebarMenuButton,SidebarMenuItem} from '@/components/ui/sidebar';
import type {Member} from '@/lib/domain';
import {ieDeskHref,type WorkspaceNavigate,type WorkspaceNavigationContext} from '@/lib/handoff-navigation';
import type {PlanningNavigationItem} from '@/lib/production-planning';
import {departmentWorkspaceNavigation,departmentWorkspaceNavigationContext,matchDepartmentWorkspaceNavigation} from '@/lib/department-workspace-navigation';
import './styles/department-workspace-navigation.css';

type Props={items:readonly PlanningNavigationItem[];member?:Member;ieDeskAccess?:boolean;view:string;activeView:string;icons:Record<string,LucideIcon>;onNavigate:WorkspaceNavigate;context?:WorkspaceNavigationContext;collapsed?:boolean;agentStudioUrl?:string};

const HOVER_OPEN_DELAY=120,HOVER_CLOSE_DELAY=360;
const quoteDeskLink={href:ieDeskHref(),target:'_blank',rel:'noopener noreferrer',title:'报价工作台（新标签页）'};

export function QuoteDeskLinkDialog({href=quoteDeskLink.href,close}:{href?:string;close:()=>void}){
 const address=new URL(href,window.location.origin).href;
 const field=useRef<HTMLInputElement>(null);
 const [message,setMessage]=useState('');
 const copy=async()=>{
  try{
   await navigator.clipboard.writeText(address);
   setMessage('网址已复制');
  }catch{
   field.current?.select();
   setMessage('已选中网址，请手动复制。');
  }
 };
 return <Dialog open onOpenChange={open=>{if(!open)close();}}>
  <DialogContent>
   <DialogHeader>
    <DialogTitle>报价工作台</DialogTitle>
    <DialogDescription>工作台将在新标签页打开。如果没有自动打开，请点击下方按钮，或复制网址到浏览器。</DialogDescription>
   </DialogHeader>
   <Input aria-label="报价工作台网址" ref={field} readOnly value={address} onFocus={e=>e.target.select()}/>
   <div className="flex flex-wrap items-center gap-2">
    <Button asChild><a {...quoteDeskLink} href={href}><ExternalLink/>打开报价工作台</a></Button>
    <Button variant="outline" onClick={copy}><Copy/>复制网址</Button>
    <span className="muted" role="status">{message}</span>
   </div>
  </DialogContent>
 </Dialog>;
}

export function DepartmentWorkspaceNavigation({items,member,ieDeskAccess=false,view,activeView,icons,onNavigate,context={},collapsed=false,agentStudioUrl}:Props){
 const [showQuoteLink,setShowQuoteLink]=useState(false);
 const groups=departmentWorkspaceNavigation(items,member).filter(group=>group.id!=='management'||member?.role==='admin').map(group=>({...group,children:group.children.filter(item=>!['process-rfq','sales'].includes(item.id)).map(item=>item.id==='communications'?{...item,label:'微信'}:item)})).filter(group=>group.children.length>0);
 const active=matchDepartmentWorkspaceNavigation(groups,view,context,activeView),activeDepartment=active?.department.id,activeItem=active?.item.id;
 const [expanded,setExpanded]=useState<Record<string,boolean>>(()=>({overview:true,...(activeDepartment?{[activeDepartment]:true}:{})}));
 const [openDepartment,setOpenDepartment]=useState<string|null>(null);
 const domPrefix=useId(),navigationRef=useRef<HTMLElement>(null),hoverTimer=useRef<ReturnType<typeof setTimeout>|null>(null),closeTimer=useRef<ReturnType<typeof setTimeout>|null>(null),flyoutRefs=useRef<Record<string,HTMLDivElement|null>>({});
 useEffect(()=>{if(activeDepartment)setExpanded(current=>current[activeDepartment]?current:{...current,[activeDepartment]:true});},[activeDepartment,activeItem]);
 const prevActiveItem=useRef(activeItem);
 useEffect(()=>{
  if(prevActiveItem.current===activeItem)return;
  prevActiveItem.current=activeItem;
  const nav=navigationRef.current,selected=nav?.querySelector<HTMLElement>('[aria-current="page"]');
  if(!nav||!selected||selected.closest('[hidden]'))return;
  const navRect=nav.getBoundingClientRect(),itemRect=selected.getBoundingClientRect();
  if(itemRect.top<navRect.top||itemRect.bottom>navRect.bottom)selected.scrollIntoView?.({block:'nearest'});
 },[activeItem]);
 useEffect(()=>()=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);if(closeTimer.current)clearTimeout(closeTimer.current);},[]);
 useEffect(()=>{if(!collapsed)return;const onKeyDown=(event:KeyboardEvent)=>{if(event.key!=='Escape')return;if(hoverTimer.current){clearTimeout(hoverTimer.current);hoverTimer.current=null;}if(closeTimer.current){clearTimeout(closeTimer.current);closeTimer.current=null;}const focused=document.activeElement;const groupId=Object.keys(flyoutRefs.current).find(id=>focused&&flyoutRefs.current[id]?.contains(focused));if(groupId)navigationRef.current?.querySelector<HTMLElement>(`[data-department-id="${groupId}"] .department-navigation-toggle`)?.focus();setOpenDepartment(null);};document.addEventListener('keydown',onKeyDown);return()=>document.removeEventListener('keydown',onKeyDown);},[collapsed]);
 const cancelClose=()=>{if(closeTimer.current){clearTimeout(closeTimer.current);closeTimer.current=null;}};
 const scheduleHover=(groupId:string|null,delay:number)=>{if(hoverTimer.current)clearTimeout(hoverTimer.current);if(groupId)cancelClose();hoverTimer.current=setTimeout(()=>{hoverTimer.current=null;setOpenDepartment(groupId);},delay);};
 const scheduleClose=(delay:number,owner?:string)=>{if(closeTimer.current)clearTimeout(closeTimer.current);closeTimer.current=setTimeout(()=>{closeTimer.current=null;setOpenDepartment(current=>owner&&current!==owner?current:null);},delay);};
 const isInsidePanel=(target:EventTarget|null)=>{if(!(target instanceof Node))return false;return Object.values(flyoutRefs.current).some(element=>element?.contains(target));};
 const focusFirstItem=(groupId:string)=>{setOpenDepartment(groupId);setTimeout(()=>{flyoutRefs.current[groupId]?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();},0);};
 const leaveRail=(event:ReactMouseEvent)=>{if(isInsidePanel(event.relatedTarget))return;if(hoverTimer.current){clearTimeout(hoverTimer.current);hoverTimer.current=null;}scheduleClose(HOVER_CLOSE_DELAY);};
 return <><nav className="department-workspace-navigation" aria-label="部门与工序导航" ref={navigationRef}
  onMouseLeave={collapsed?leaveRail:undefined}
  onMouseEnter={collapsed?()=>cancelClose():undefined}>
  <div className="department-navigation-intro"><span>部门与工序</span><small>按业务流转顺序</small></div>

  {collapsed&&agentStudioUrl&&<a className="department-navigation-studio" href={agentStudioUrl} target="_blank" rel="noopener noreferrer" title="打开 Agent Studio" aria-label="打开 Agent Studio（新标签页）"><Bot aria-hidden="true"/></a>}
  <SidebarMenu className="department-navigation-groups">{groups.map((group,index)=>{
   if(group.id==='overview')return group.children.filter(item=>['business-process','personal-tasks'].includes(item.id)).map(item=>{const EntryIcon=icons[item.icon]||FolderOpen;return <SidebarMenuItem key={item.id} className="department-navigation-group"><SidebarMenuButton className={'nav-item '+(item.id===activeItem?'active':'')} aria-current={item.id===activeItem?'page':undefined} data-nav-id={item.id} title={item.label} onClick={()=>onNavigate(item.view,departmentWorkspaceNavigationContext(item,context))}><EntryIcon size={16} aria-hidden="true"/><span>{item.label}</span></SidebarMenuButton></SidebarMenuItem>;});
   const isExpanded=!!expanded[group.id],isActive=group.id===activeDepartment,contentId=domPrefix+'-'+group.id,Icon=icons[group.icon]||FolderOpen;
   const toggle=<button type="button" className="department-navigation-toggle" data-active={isActive} aria-expanded={collapsed?openDepartment===group.id:isExpanded} aria-haspopup={collapsed?true:undefined} aria-controls={collapsed?domPrefix+'-flyout-'+group.id:contentId} aria-label={collapsed?group.label:(isExpanded?'收起':'展开')+group.label} title={collapsed?group.label:group.phase}
    onClick={()=>{if(collapsed)return;setExpanded(current=>({...current,[group.id]:!current[group.id]}));}}
    onMouseEnter={collapsed?()=>scheduleHover(group.id,HOVER_OPEN_DELAY):undefined}
    onKeyDown={event=>{
     if(collapsed){if(event.key==='ArrowDown'||event.key==='Enter'||event.key===' '){event.preventDefault();focusFirstItem(group.id);}return;}
     if(event.key==='ArrowRight'||event.key==='ArrowLeft'){event.preventDefault();setExpanded(current=>({...current,[group.id]:event.key==='ArrowRight'}));}
    }}>
    <Icon size={16} aria-hidden="true"/><span>{group.label}</span><small aria-hidden="true">{String(index+1).padStart(2,'0')}</small><ChevronDown size={15} aria-hidden="true"/>
   </button>;
   const children=<div id={contentId} className="department-navigation-children" hidden={!isExpanded}>
    <SidebarMenu>{group.children.map(item=>{const ChildIcon=icons[item.icon]||FolderOpen,isCurrent=item.id===activeItem;return <SidebarMenuItem className="nav-child" key={item.id}>
     {item.view==='ie-quotes'&&ieDeskAccess?<SidebarMenuButton asChild className={'nav-item '+(isCurrent?'active':'')} aria-current={isCurrent?'page':undefined} data-nav-id={item.id} data-nav-view={item.view}>
      <a {...quoteDeskLink} onClick={()=>setShowQuoteLink(true)}>{isExpanded&&<ChildIcon size={15} aria-hidden="true"/>}<span>{item.label}</span></a>
     </SidebarMenuButton>:<SidebarMenuButton className={'nav-item '+(isCurrent?'active':'')} aria-current={isCurrent?'page':undefined} data-nav-id={item.id} data-nav-view={item.view} data-nav-tab={item.context?.tab} onClick={()=>onNavigate(item.view,departmentWorkspaceNavigationContext(item,context))}>
      {isExpanded&&<ChildIcon size={15} aria-hidden="true"/>}<span>{item.label}</span>
     </SidebarMenuButton>}
    </SidebarMenuItem>;})}</SidebarMenu>
   </div>;
   if(!collapsed)return <SidebarMenuItem key={group.id} className="department-navigation-group" data-department-id={group.id}>{toggle}{children}</SidebarMenuItem>;
   return <SidebarMenuItem key={group.id} className="department-navigation-group" data-department-id={group.id}>
    <Popover open={openDepartment===group.id} onOpenChange={open=>{if(open)setOpenDepartment(group.id);else scheduleClose(HOVER_CLOSE_DELAY,group.id);}}>
     <PopoverTrigger asChild>{toggle}</PopoverTrigger>
     <PopoverContent id={domPrefix+'-flyout-'+group.id} role="menu" aria-label={group.label+'页面'} align="start" side="right" sideOffset={8} className="department-navigation-flyout"
      ref={element=>{flyoutRefs.current[group.id]=element;}}
      onOpenAutoFocus={event=>event.preventDefault()}
      onCloseAutoFocus={event=>event.preventDefault()}
      onMouseEnter={()=>{cancelClose();if(hoverTimer.current){clearTimeout(hoverTimer.current);hoverTimer.current=null;}}}
      onMouseLeave={(event:ReactMouseEvent)=>{if(isInsidePanel(event.relatedTarget))return;if(navigationRef.current?.contains(event.relatedTarget as Node))return;scheduleClose(HOVER_CLOSE_DELAY,group.id);}}>
      <div className="department-navigation-flyout-head">{group.label}</div>
      {group.children.map(item=>{const ChildIcon=icons[item.icon]||FolderOpen,isCurrent=item.id===activeItem;
       if(item.view==='ie-quotes'&&ieDeskAccess)return <a key={item.id} {...quoteDeskLink} role="menuitem" className="department-navigation-flyout-item" aria-current={isCurrent?'page':undefined} data-nav-id={item.id} data-nav-view={item.view} onClick={()=>{setOpenDepartment(null);setShowQuoteLink(true);}}>
        <ChildIcon size={15} aria-hidden="true"/><span>{item.label}</span>
       </a>;
       return <button key={item.id} type="button" role="menuitem" className="department-navigation-flyout-item" aria-current={isCurrent?'page':undefined} data-nav-id={item.id} data-nav-view={item.view} data-nav-tab={item.context?.tab}
        onClick={()=>{setOpenDepartment(null);onNavigate(item.view,departmentWorkspaceNavigationContext(item,context));}}>
       <ChildIcon size={15} aria-hidden="true"/><span>{item.label}</span>
      </button>;})}
     </PopoverContent>
    </Popover>
   </SidebarMenuItem>;
  })}</SidebarMenu>
 </nav>
 {ieDeskAccess&&showQuoteLink&&items.some(item=>item.id==='ie-quotes')&&<QuoteDeskLinkDialog close={()=>setShowQuoteLink(false)}/>}
 </>;
}
