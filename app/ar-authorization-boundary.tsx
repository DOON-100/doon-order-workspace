'use client';
import {useEffect,useState,type ReactNode} from 'react';
import {useQueryClient,type QueryClient} from '@tanstack/react-query';
import {LockKeyhole} from 'lucide-react';
import type {ArModuleAccess} from '@/lib/ar-module-access';
import {Card,CardHeader,CardDescription} from '@/components/ui/card';

const preparedScopes=new WeakMap<QueryClient,string>();
const financialCache=(key:readonly unknown[])=>/^(ar-|payment-|receipt-|collection|project-finance|customer-project|handoff-business|framework-finance|service-)/.test(String(key[0]||''));
export function ArAuthorizationBoundary({access,children,enabled=true}:{access?:ArModuleAccess;children:ReactNode;enabled?:boolean}){
 const client=useQueryClient(),scopeKey=access?.scopeKey||'pending';
 const [prepared,setPrepared]=useState('');
 // Keep the shared refresh/mutation client, but hide children until old financial
 // caches and in-flight reads are removed on identity/roster changes.
 useEffect(()=>{
  if(!enabled)return;
  if(preparedScopes.get(client)!==scopeKey){
   void client.cancelQueries({predicate:q=>financialCache(q.queryKey)});
   client.removeQueries({predicate:q=>financialCache(q.queryKey)});
   preparedScopes.set(client,scopeKey);
  }
  setPrepared(scopeKey);
 },[client,scopeKey,enabled]);
 if(!enabled)return <>{children}</>;
 if(!access?.allowed)return <section aria-label="应收权限待授权"><Card><CardHeader><LockKeyhole/><h2>待授权</h2><CardDescription>请联系管理员开通</CardDescription></CardHeader></Card></section>;
 if(prepared!==scopeKey||preparedScopes.get(client)!==scopeKey)return <p role="status">正在核对应收访问范围…</p>;
 return <>{children}</>;
}
