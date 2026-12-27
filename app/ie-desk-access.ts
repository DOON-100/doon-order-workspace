import {personnelTypeOf,type Member} from '@/lib/domain';
import type {Data} from './workspace';

export function showIeDeskEntry(member?:Member){
 return !!member?.active&&personnelTypeOf(member)==='internal';
}

export function canOpenIeDesk(data?:Pick<Data,'me'|'ieDeskAccess'>){
 if(!data||!showIeDeskEntry(data.me))return false;
 return data.ieDeskAccess===true||data.ieDeskAccess===undefined&&data.me.role==='admin';
}
