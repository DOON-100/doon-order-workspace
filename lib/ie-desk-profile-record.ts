import {z} from 'zod';
import {all,recordOfKind,type Entity,type State} from './domain';
import type {IeQuoteSource} from './ie-quote-source';
import type {AutoColor} from './ie-desk-colors';
import type {DeskFields,DeskProfileInfo} from './ie-desk-management';
import {AppError} from './store';

const field=z.string().trim().max(500).regex(/^[^\u0000-\u001f]*$/);
export const deskFieldsSchema=z.object({
 model:field.min(1),color:field,drawingNo:field,drawingVersion:field,rfq:field,title:field,maker:field,
 description:z.string().trim().max(4000),design:z.string().trim().max(4000)
}).strict();
export type Profile=Entity&{
 kind:'ie_quote_source_profile';version:number;sourceId:string;customerAccountId:string;
 sourceVersion:number;sourceSha256:string;fields:DeskFields;deleted:boolean;
 autoColor?:AutoColor;
};
export const profileId=(id:string)=>'ie_profile_'+id;
export const profilesOf=(s:State)=>new Map((all(s,'ie_quote_source_profile') as Profile[]).map(p=>[p.sourceId,p]));
export function profileFor(s:State,source:IeQuoteSource){
 return recordOfKind<Profile>(s,'ie_quote_source_profile',profileId(source.id));
}

// 资料修订独立存放。原件及已保存的核价、投产快照始终以原始来源核验。
const originals=new WeakMap<IeQuoteSource,IeQuoteSource>();
export const originalSource=(source:IeQuoteSource)=>originals.get(source)??source;
export function projectSource(source:IeQuoteSource,p?:Profile,includeDeleted=false){
 if(!p)return source;
 if(p.id!==profileId(source.id)||p.sourceId!==source.id||p.customerAccountId!==source.customerAccountId||
    p.sourceVersion!==source.version||p.sourceSha256!==source.sha256||!Number.isSafeInteger(p.version)||p.version<1||
    (p.autoColor!==undefined&&(!p.autoColor||!Number.isSafeInteger(p.autoColor.first)||p.autoColor.first<1||
     !Number.isInteger(p.autoColor.width)||p.autoColor.width<1||p.autoColor.width>16))||
    !deskFieldsSchema.safeParse(p.fields).success)throw new AppError('报价资料与来源不一致，请核对款色及版本。',409);
 if(p.deleted&&!includeDeleted)return null;
 const {model,color,drawingNo,drawingVersion}=p.fields;
 const next={...source,model,color,drawingNo,drawingVersion};
 originals.set(next,originalSource(source));
 return next;
}
export function profileInfo(s:State,source:IeQuoteSource,art?:{rfq:string;description:string}):DeskProfileInfo{
 const p=profileFor(s,source);
 if(p)return {...p.fields,version:p.version};
 const {model,color,drawingNo,drawingVersion}=source;
 return {model,color,drawingNo,drawingVersion,version:0,rfq:art?.rfq??'',title:'',maker:'',description:art?.description??'',design:''};
}
