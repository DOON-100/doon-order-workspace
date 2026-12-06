// Read-only readiness check. Never imports runtime/database or logs credentials.
import {mesConfigurationReadiness} from './mes-configuration.mjs';
const readiness=mesConfigurationReadiness(process.env);
let network={checked:false};
if(process.argv.includes('--network')){
 try{
  const url=new URL(process.env.DOON_MES_BASE_URL||'');
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname.replace(/\/$/,'')!=='/lightmesapi')throw Error('invalid target');
  const response=await fetch(url.toString().replace(/\/$/,'')+'/doc.html',{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000)});
  await response.body?.cancel();network={checked:true,reachable:response.ok,status:response.status};
 }catch{network={checked:true,reachable:false};}
}
console.log(JSON.stringify({...readiness,network},null,2));
process.exitCode=readiness.configured&&(!readiness.automaticRequested||readiness.intervalValid)&&(!network.checked||network.reachable)?0:2;
