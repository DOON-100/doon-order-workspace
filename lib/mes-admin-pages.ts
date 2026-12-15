import {personnelTypeOf,type Member} from './domain';

export const mesAdminPages={
 'mes-equipment':'设备信息',
 'mes-lights':'三色灯监控',
 'mes-piecework':'生产计件',
 'mes-quality':'物料与质量',
 'mes-organization':'组织与配置',
} as const;
export type MesAdminPage=keyof typeof mesAdminPages;
export function isMesAdminPage(view:string):view is MesAdminPage{
 return Object.hasOwn(mesAdminPages,view);
}
export function canViewMesAdminPages(member?:Member,teamId=''){
 return !teamId&&member?.active===true&&member.role==='admin'&&personnelTypeOf(member)==='internal';
}
