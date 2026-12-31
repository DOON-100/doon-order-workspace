import type {Catalog} from './ie-quote-panel';
import type {SyncTable} from '@/lib/ie-desk-management';
import type {IeQuoteLibraryRow} from '@/lib/ie-quote-library';
import type {IeRfqTarget,IeSourceDetail,IeSourceInput,IeSourceSummary,IeSourceTrial} from '@/lib/ie-quote-source';

export const deskTabs={
 home:'核价总览',art:'图纸与资料',inquiry:'按款询价',mat:'BOM 材料',plate:'电镀',
 labor:'直接人工',out:'外发工序',fix:'固定成本',sales:'业务报价',
} as const;
export type DeskTab=keyof typeof deskTabs;
export type DeskEditorProps={
 originalSource:IeSourceDetail['source'];refreshSource:(id:string)=>void;
 syncTable:(table:SyncTable,rowIds:string[])=>void;
 dirty:boolean;saving:boolean;auxDirty:boolean;setAuxDirty:(value:boolean)=>void;setBomSaving:(value:boolean)=>void;
 catalog:Catalog[];openProcessCatalog:()=>void;saveRfq:(next:IeSourceInput,file?:File,targets?:IeRfqTarget[])=>Promise<boolean>;
 detail:IeSourceDetail;input:IeSourceInput;trial:IeSourceTrial|undefined;
 patch:(fields:Partial<IeSourceInput>)=>void;tab:DeskTab;go:(tab:DeskTab)=>void;
 siblings:IeSourceSummary[];select:(id:string)=>void;library:IeQuoteLibraryRow[];
 newColor:()=>void;copyModel:()=>void;artwork?:string;artworkBox?:number[];description?:string;
 editing:IeSourceInput['units'][number]|null;edit:(value:IeSourceInput['units'][number]|null)=>void;
 preview:()=>void;factory:()=>void;openReview:()=>void;openCatalog:()=>void;
 currency:'CNY'|'USD';setCurrency:(currency:'CNY'|'USD')=>void;
};
