import {createElement,use,type ComponentType} from 'react';
import {mesAdminPages} from '@/lib/mes-admin-pages';

const byView=new Map<string,Array<()=>Promise<void>>>();

export function workspacePanel<P extends object>(load:()=>Promise<ComponentType<P>>,...views:string[]){
 let panel:ComponentType<P>|undefined,pending:Promise<ComponentType<P>>|undefined;
 const prepare=()=>pending??=load().then(component=>panel=component);
 const Panel=(props:P)=>createElement(panel??use(prepare()),props);
 const preload=async()=>{try{await prepare();}catch{pending=undefined;}};
 for(const view of views)byView.set(view,[...byView.get(view)??[],preload]);
 return Panel;
}

export const panels={
 Dashboard:workspacePanel(()=>import('./ledger-panels').then(m=>m.Dashboard),'dashboard'),
 ArchivePanel:workspacePanel(()=>import('./ledger-panels').then(m=>m.ArchivePanel),'completed'),
 DepartmentPanel:workspacePanel(()=>import('./ledger-panels').then(m=>m.DepartmentPanel),'department'),
 ImportsPanel:workspacePanel(()=>import('./import-panel').then(m=>m.ImportsPanel),'imports'),
 LossPanel:workspacePanel(()=>import('./loss-panel').then(m=>m.LossPanel),'losses'),
 PmcPanel:workspacePanel(()=>import('./pmc-panel').then(m=>m.PmcPanel),'pmc'),
 PmcAccessoriesPanel:workspacePanel(()=>import('./pmc-accessories-panel').then(m=>m.PmcAccessoriesPanel),'pmc-accessories'),
 PmcDashboardPanel:workspacePanel(()=>import('./pmc-dashboard-panel').then(m=>m.PmcDashboardPanel),'pmc-dashboard'),
 CustomerDirectoryPanel:workspacePanel(()=>import('./customer-directory-panel').then(m=>m.CustomerDirectoryPanel),'customers'),
 CustomerFollowupQueue:workspacePanel(()=>import('./customer-followup-queue').then(m=>m.CustomerFollowupQueue),'customer-followup-queue'),
 CustomerProjectPanel:workspacePanel(()=>import('./customer-project-panel').then(m=>m.CustomerProjectPanel),'customer-projects'),
 ArRedesignPreviewPanel:workspacePanel(()=>import('./ar-redesign-preview-panel').then(m=>m.ArRedesignPreviewPanel),'ar-workspace'),
 PaymentTermsPanel:workspacePanel(()=>import('./payment-terms-panel').then(m=>m.PaymentTermsPanel),'payment-terms'),
 PersonalTasksPanel:workspacePanel(()=>import('./project-collaboration-panel').then(m=>m.PersonalTasksPanel),'personal-tasks'),
 CustomerProjectPersonalPanel:workspacePanel(()=>import('./customer-project-personal-panel').then(m=>m.CustomerProjectPersonalPanel),'personal-tasks'),
 KingdeePendingDashboardPanel:workspacePanel(()=>import('./kingdee-pending-dashboard-panel').then(m=>m.KingdeePendingDashboardPanel),'supplier-pending-dashboard'),
 SalesOrderEntryPanel:workspacePanel(()=>import('./sales-order-entry-panel').then(m=>m.SalesOrderEntryPanel),'sales-order-entry'),
 CustomerPriceArchivePanel:workspacePanel(()=>import('./customer-price-archive-panel').then(m=>m.CustomerPriceArchivePanel),'customer-price-archive'),
 MesPanel:workspacePanel(()=>import('./support-panels').then(m=>m.MesPanel),'mes'),
 MesDashboardPanel:workspacePanel(()=>import('./mes-dashboard-panel').then(m=>m.MesDashboardPanel),'mes-dashboard',...Object.keys(mesAdminPages)),
 MembersPanel:workspacePanel(()=>import('./support-panels').then(m=>m.MembersPanel)),
 ReportsPanel:workspacePanel(()=>import('./support-panels').then(m=>m.ReportsPanel),'reports'),
 MetricCards:workspacePanel(()=>import('./metric-details').then(m=>m.MetricCards),'reports','orders','mine'),
 MetricDetails:workspacePanel(()=>import('./metric-details').then(m=>m.MetricDetails)),
 // 原生入口的预加载早于权限读取，报价工作台只在授权后挂载时加载。
 IeQuotePanel:workspacePanel(()=>import('./ie-quote-panel').then(m=>m.IeQuotePanel)),
 UnifiedCommunicationPanel:workspacePanel(()=>import('./unified-communication-panel').then(m=>m.UnifiedCommunicationPanel),'communications'),
 HandoffSettingsPanel:workspacePanel(()=>import('./handoff-framework-panel').then(m=>m.HandoffSettingsPanel),'settings','maintenance'),
};

export function prepareWorkspaceView(view:string){
 return Promise.all(byView.get(view)?.map(preload=>preload())??[]);
}
