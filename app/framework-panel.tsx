'use client';
import type {Data} from './workspace';
import './styles/framework.css';
import {HandoffKnowledgePanel} from './handoff-framework-panel';
import {HandoffWorkbenchPanel} from './handoff-workbench-panel';

export type FrameworkPanelProps={data:Data;onNavigate:(view:string,context?:{recordId?:string;customerId?:string;projectId?:string;orderId?:string;tab?:string})=>void};
export function FrameworkWorkbench(props:FrameworkPanelProps){return <HandoffWorkbenchPanel {...props}/>;}
export function FrameworkRulesPanel(props:FrameworkPanelProps){return <HandoffKnowledgePanel {...props}/>;}
