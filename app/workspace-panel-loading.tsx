'use client';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';

export function WorkspacePageLoading(){
 return <div className="workspace-loading-state" role="status" aria-label="正在加载当前页面"><span className="workspace-spinner"/><span>正在加载当前页面…</span></div>;
}

export function WorkspaceDialogLoading({title,onClose,description='正在读取页面组件，请稍候。',error,onRetry}:{title:string;onClose:()=>void;description?:string;error?:string;onRetry?:()=>void}){
 return <Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription>{error?<><p role="alert">{error}</p>{onRetry&&<button type="button" className="text-link" onClick={onRetry}>重试读取</button>}</>:<WorkspacePageLoading/>}</DialogContent></Dialog>;
}
