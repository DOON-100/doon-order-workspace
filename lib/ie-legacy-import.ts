export const ieLegacyMaxBytes=12*1024*1024;

export type IeLegacyImportRow={
 id:string;sheetIndex:number;sheet:string;customerCode:string;customerName:string;
 model:string;color:string;materials:number;unpriced:number;
 cost:number|null;cny:number|null;usd:number|null;artwork:boolean;
 status:'ready'|'existing'|'unmatched'|'conflict';warnings:string[];distinguishable?:true;
};

export type IeLegacyImportResult={
 preview:boolean;previewKey:string;sheetCount:number;rows:IeLegacyImportRow[];insertedIds:string[];
};
