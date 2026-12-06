type NewObject={key:string;bytes:ArrayBuffer|string};
type ObjectStore={
 put(key:string,bytes:NewObject['bytes']):Promise<unknown>;
 delete?(key:string):Promise<unknown>;
};

const revisionRollbacks=new WeakSet<Error>();

export function markRevisionRollback(error:Error){
 revisionRollbacks.add(error);
 return error;
}

// Use only freshly allocated object keys owned by this write. An unknown commit
// result may already reference the new objects, so retain them for reconciliation.
export async function publishWithNewObjects<T>(storage:ObjectStore,objects:readonly NewObject[],publish:()=>Promise<T>):Promise<T>{
 const attemptedKeys:string[]=[];
 let publishStarted=false;
 try{
  for(const {key,bytes} of objects){
   attemptedKeys.push(key);
   await storage.put(key,bytes);
  }
  publishStarted=true;
  return await publish();
 }catch(error){
  if(!publishStarted||error instanceof Error&&revisionRollbacks.has(error)){
   for(const key of attemptedKeys){
    try{await storage.delete?.(key);}catch{console.error('Could not remove an unpublished workspace object');}
   }
  }
  throw error;
 }
}
