import fs from 'node:fs/promises';
import {dirname} from 'node:path';

export const field=schema=>{
  const required=!schema.isOptional(),nullable=schema.isNullable();let current=schema;
  while(['ZodEffects','ZodOptional','ZodNullable','ZodDefault','ZodBranded'].includes(current._def.typeName))current=current._def.schema||current._def.innerType||current._def.type;
  const def=current._def,name=def.typeName;let result;
  if(name==='ZodString')result={type:'string'};
  else if(name==='ZodNumber')result={type:'number'};
  else if(name==='ZodBoolean')result={type:'boolean'};
  else if(name==='ZodRecord')result={type:'json'};
  else if(name==='ZodObject')result={type:'object',properties:Object.fromEntries(Object.entries(current.shape).map(([key,value])=>[key,field(value)]))};
  else if(name==='ZodArray')result={type:'array',items:field(def.type),...(def.minLength?{min:def.minLength.value}:{}),...(def.maxLength?{max:def.maxLength.value}:{})};
  else if(name==='ZodEnum')result={type:'string',enum:current.options};
  else if(name==='ZodLiteral')result={type:typeof def.value,enum:[def.value]};
  else if(name==='ZodUnknown'||name==='ZodAny')result={type:'json'};
  else if(name==='ZodUnion'){
   const options=def.options.map(field);if(!options.every(value=>value.type==='string'))return {type:'json',...(required?{required:true}:{})};
   result={type:'string'};
   if(options.every(value=>value.enum))result.enum=[...new Set(options.flatMap(value=>value.enum))];
  }else throw Error('Unsupported schema type: '+name);
  for(const check of def.checks||[])if(check.kind==='min')result.min=check.value;else if(check.kind==='max')result.max=check.value;else if(check.kind==='int')result.integer=true;
  return {...result,...(required?{required:true}:{}),...(nullable?{nullable:true}:{})};
 };

export function schemaSource(groups, lists = {}) {
  const factories = new Map();
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.type === 'string' && !value.items && !value.properties && !value.enum) {
      const key = JSON.stringify(value);
      if (!factories.has(key)) factories.set(key, {value, count: 0});
      factories.get(key).count++;
    } else Object.values(value).forEach(visit);
  };
  visit(groups);

  const declarations = [], names = new Set();
  for (const entry of factories.values()) {
    if (entry.count < 2) continue;
    const {type, required, nullable, integer, min, max} = entry.value;
    const parts = [required && 'required', nullable && 'nullable', integer ? 'integer' : type === 'string' ? 'text' : type,
      min !== undefined && 'min' + min, max !== undefined && 'max' + max].filter(Boolean);
    const name = parts.map((part, i) => i ? part[0].toUpperCase() + part.slice(1) : part).join('');
    if (!/^[a-z]\w*$/.test(name) || names.has(name)) continue;
    entry.name = name;
    names.add(name);
    const fields = Object.entries(entry.value).map(([k, v]) => k + ': ' + JSON.stringify(v));
    declarations.push('const ' + name + ' = () => ({' + fields.join(', ') + '} satisfies WriteField);');
  }

  function render(value, indent = '') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return JSON.stringify(value);
    const factory = factories.get(JSON.stringify(value))?.name;
    if (factory) return factory + '()';
    const inner = indent + '  ';
    const fields = Object.entries(value).map(([k, v]) => inner + JSON.stringify(k) + ': ' + render(v, inner));
    return fields.length ? '{\n' + fields.join(',\n') + '\n' + indent + '}' : '{}';
  }
  const lines = ["import type {WriteField, WriteSchema} from './write-input.js';", '', ...declarations, ''];
  for (const [key, fields] of Object.entries(groups)) {
    const shape = key === 'processFields' ? 'WriteSchema' : 'Record<string, WriteSchema>';
    lines.push('export const ' + key + ' = ' + render(fields) + ' satisfies ' + shape + ';');
  }
  for (const [key, items] of Object.entries(lists)) lines.push('export const ' + key + ' = ' + JSON.stringify(items) + ' as const;');
  return lines.join('\n') + '\n';
}

export async function writeSchemas(output, groups, lists) {
  const text = schemaSource(groups, lists);
  if (process.argv.includes('--check')) {
    if ((await fs.readFile(output, 'utf8')).replaceAll('\r\n', '\n') !== text) throw Error('CLI field metadata is stale: ' + output);
  } else {
    await fs.mkdir(dirname(output), {recursive: true});
    await fs.writeFile(output, text);
  }
}
