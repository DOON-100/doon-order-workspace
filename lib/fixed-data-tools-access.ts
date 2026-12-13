import type {Member} from './domain';

export function canUseFixedDataTools(member?:Pick<Member,'active'|'role'>):boolean{
 return member?.active===true&&member.role==='admin';
}
