import {request} from './workspace-request';

export function workflowRequest(action:string,body?:unknown,signal?:AbortSignal){
 return request(action,body,{signal});
}
export function unconfirmedWrite(error:unknown){
 const status=error instanceof Error&&'status' in error?error.status:undefined;
 return typeof status!=='number'||status<400||status>=500;
}
