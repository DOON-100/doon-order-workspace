import type {Member,State} from './domain';
import {ieProcessSettings,saveIeProcessSettings} from './ie-source-process-api';
import {ieSupplierDirectory} from './ie-supplier-directory';
import {manageIeDesk,exportIeDesk} from './ie-desk-management-api';
import {readDeskFiles,saveDeskFiles} from './ie-desk-files-api';
import {checkDeskOutput,readFlow,saveFlow} from './ie-desk-flow-api';
import {readPlans,savePlans} from './ie-desk-catalog-api';

type Action=(req:Request,s:State,m:Member)=>Promise<Response>;
export const deskReads=new Map<string,Action>([
 ['ie-process-settings',ieProcessSettings],['ie-supplier-directory',ieSupplierDirectory],
 ['ie-desk-package',exportIeDesk],['ie-desk-files',readDeskFiles],['ie-desk-flow',readFlow],['ie-desk-catalog',readPlans]
]);
export const deskWrites=new Map<string,Action>([
 ['ie-process-settings-save',saveIeProcessSettings],['ie-desk-manage',manageIeDesk],
 ['ie-desk-files',saveDeskFiles],['ie-desk-flow',saveFlow],['ie-desk-output',checkDeskOutput],['ie-desk-catalog',savePlans]
]);
export function deskKinds(action:string,directory:readonly string[],write=false){
 const shared=[...directory,'ie_quote_source_profile','ie_quote_source_draft'];
 switch(action){
  case 'ie-desk-manage':case 'ie-desk-package':
   return [...shared,'ie_desk_color_order','ie_quote_source','ie_quote_source_artwork','ie_quote_source_processes','ie_quote_catalog','ie_quote_catalog_revision','ie_production_bom','ie_desk_file',...(write?['supplier']:[])];
  case 'ie-supplier-directory':return [...shared,'supplier','kingdee_supplier_catalog','kingdee_supplier_catalog_issue'];
  case 'ie-desk-files':return [...shared,'ie_desk_file'];
  case 'ie-desk-output':case 'ie-desk-flow':
   return [...shared,'ie_desk_flow','ie_quote_source_artwork','ie_desk_file',
    ...(write&&action==='ie-desk-flow'?['ie_quote_catalog','ie_quote_catalog_revision','supplier']:[])];
  case 'ie-desk-catalog':return [...shared,'ie_desk_catalog'];
  case 'ie-process-settings':return [...shared,'ie_legacy_workbook'];
  default:return shared;
 }
}
