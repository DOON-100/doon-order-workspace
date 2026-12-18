import type {ProfileField} from './customer-workflow';

export const customerDirectoryGrades=['待核查','AAA','AA','A','B','C'] as const;
export const customerContactFields:ProfileField[]=[{key:'contactPerson',label:'联系人'},{key:'whatsapp',label:'WhatsApp'},{key:'wechat',label:'WeChat'},{key:'email',label:'Email',type:'email'},{key:'website',label:'Website'},{key:'phone',label:'电话 / 其他即时通讯'},{key:'contacts',label:'其他联系方式 / 原表记录',type:'textarea'}];

export function customerDirectorySourceCode(notes?:string){return notes?.match(/\[\d{8}交接核查:([A-Za-z0-9_-]{1,40})\]/)?.[1]||'';}
