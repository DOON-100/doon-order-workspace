'use client'

import type {ReactNode} from 'react'
import {Search} from 'lucide-react'
import {Badge} from '@/components/ui/badge'
import {Card} from '@/components/ui/card'
import {Input} from '@/components/ui/input'
import './styles/sales-order-entry.css'

export function WorkspaceHistoryCard({title,countLabel,description,actions,searchLabel,placeholder,query,onQuery,filters,regionLabel,children,footer}:{
  title:string;countLabel:string;description:string;actions?:ReactNode
  searchLabel:string;placeholder:string;query:string;onQuery:(value:string)=>void;filters?:ReactNode
  regionLabel:string;children:ReactNode;footer:ReactNode
}){
  return <Card className="soe-section gap-0 border-border py-0">
    <header>
      <h3>{title} <Badge variant="secondary">{countLabel}</Badge></h3>
      <span>{description}</span>
      {actions&&<div className="row-actions min-w-0">{actions}</div>}
    </header>
    <div className="row-actions min-w-0 bg-muted px-4.5 py-3">
      <div className="search w-105 max-w-full">
        <Search size={15}/>
        <Input className="flex-1" aria-label={searchLabel} value={query} placeholder={placeholder} onChange={e=>onQuery(e.target.value)}/>
      </div>
      {filters}
    </div>
    <div className="soe-table-scroll soe-preview-scroll" tabIndex={0} role="region" aria-label={regionLabel}>
      {children}
    </div>
    {footer}
  </Card>
}
