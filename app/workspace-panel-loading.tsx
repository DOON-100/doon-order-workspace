'use client';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';

export function WorkspacePageLoading(){
 return <div className="workspace-loading-state" role="status" aria-label="正在加载当前页面"><span className="workspace-spinner"/><span>正在加载当前页面…</span></div>;
}

export function WorkspaceDialogLoading({title,onClose}:{title:string;onClose:()=>void}){
 return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent><DialogTitle>{title}</DialogTitle><DialogDescription>正在读取页面组件，请稍候。</DialogDescription><WorkspacePageLoading/></DialogContent></Dialog>;
}
