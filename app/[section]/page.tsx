import Workspace from '../workspace';
import {getChatGPTUser,chatGPTSignInPath} from '../chatgpt-auth';
import {notFound} from 'next/navigation';
import {isSupplierWorkspaceView} from '@/lib/supplier-workspace';
import {isMesAdminPage} from '@/lib/mes-admin-pages';
import {ieDeskHref,resolveWorkspaceView} from '@/lib/handoff-navigation';
export const dynamic='force-dynamic';
type PageProps={params:Promise<{section:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>};
export default async function Section({params,searchParams}:PageProps){
 const {section}=await params;
 if(!isMesAdminPage(resolveWorkspaceView(section))&&!isSupplierWorkspaceView(section)&&!['acetate-materials','business-process','process-workspace','business-tools','planning-control','ar-workspace','payment-terms','production-planning','personal-tasks','project-finance','service-workspace','service-followups','service-receivables','shipment-followups','orders','settings','order-confirmations','engineering-materials','production-orders','production-shipments','logistics-waybills','finance-documents','workbench','communications','documents','mail','whatsapp','business-rules','finished-outsourcing','losses','maintenance','engineering-drawings','customer-projects','sales','customer-quotes','sales-order-entry','ie-quotes','customer-price-archive','service','factory-orders','customers','accounts','customer-followup-queue','pmc-handoff','pmc','dashboard','department','receiving','completed','mine','imports','mes','mes-dashboard','reports','members'].includes(section))notFound();
 const user=await getChatGPTUser();
 let returnTo='/'+section;
 if(section==='ie-quotes'&&!user){
  const search=await searchParams;
  const first=(key:string)=>Array.isArray(search[key])?search[key][0]:search[key];
  returnTo=ieDeskHref({recordId:first('recordId'),sourceId:first('sourceId'),customerId:first('customerId')});
 }
 return <Workspace initialView={section} identity={user?{id:user.userId,name:user.displayName,email:user.email}:null} signInUrl={chatGPTSignInPath(returnTo)}/>;
}
