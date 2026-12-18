import {businessTeamFetch} from './business-team-client';

export async function request(action:string,body?:unknown,options?:{signal?:AbortSignal;background?:boolean}):Promise<any>{
 let response:Response;
 try{response=await businessTeamFetch('/api/workspace/'+action,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?undefined:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body),signal:options?.signal},options);}catch(error){if(options?.signal?.aborted||(error as Error).name==='AbortError')throw new DOMException('请求已取消。','AbortError');throw new Error('连接公司主机失败，请检查内网连接后重试。');}
 let result:any;try{result=await response.json();}catch{if(options?.signal?.aborted)throw new DOMException('请求已取消。','AbortError');throw new Error(response.status===413?'文件不能超过 10 MB。':'服务器没有返回完整结果，请刷新页面后重试。');}
 if(!response.ok)throw Object.assign(new Error(result.error||(response.status===401?'登录已失效，请重新登录。':response.status===403?'权限受限，请联系管理员分配对应权限。':'操作未完成，请重试。')),{status:response.status});return result;
}
