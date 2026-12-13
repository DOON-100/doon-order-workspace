import type {QueryClient} from '@tanstack/react-query';
export const workspaceQueryPolicy={
 retry:false,
 staleTime:Infinity,
 refetchInterval:false as const,
 refetchOnWindowFocus:false,
 refetchOnReconnect:false,
};

export async function refreshWorkspaceQueries(client:QueryClient,afterSharedRead:()=>Promise<void>){
 await client.invalidateQueries({refetchType:'none'});
 await client.refetchQueries({queryKey:['workspace'],type:'active'},{cancelRefetch:false,throwOnError:true});
 await afterSharedRead();
 await client.refetchQueries({type:'active',stale:true,predicate:query=>query.queryKey[0]!=='workspace'},{cancelRefetch:false});
}
