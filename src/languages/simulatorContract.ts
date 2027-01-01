import type {CustomBlockDef,VarType} from '../types';

type Operation=NonNullable<CustomBlockDef['sim']>;
type Rule={shape?:CustomBlockDef['shape'];fields?:string[];inputs?:string[]};
const statement=(fields:string[]=[],inputs:string[]=[]):Rule=>({shape:'statement',fields,inputs});
const container=(fields:string[],inputs:string[]=[]):Rule=>({shape:'container',fields,inputs});
const value=(fields:string[]=[],inputs:string[]=[]):Rule=>({shape:'value',fields,inputs});

// Fields are read from Stmt.fields, expressions from Stmt.inputs. A pipe
// separates alternative field names understood by the interpreter.
const rules:Record<Operation,Rule>={
  none:{},declaration:{},assign:statement(['name'],['value']),input:statement(),print:statement(),
  random_int:value(),falsey:value(),outer_assign:statement(['name'],['value']),
  unless:container([],['value']),times:container(['index'],['count']),
  set_new:statement(['items']),set_add:statement(['items'],['value']),
  enumerate:container(['index|key','items','item']),pairs:container(['key','item','items']),
  insert_at:statement(['items'],['position','value']),keys:container(['key','record']),
  if_some:container(['item'],['value']),enum_def:container(['Choice']),enum_member:statement(['option'],['value']),
  member_read:value(['object|space','field']),pipe:statement(['items','transform']),
  frame:statement(['table','column'],['value']),column_assign:statement(['table','column'],['value']),
  aggregate:value([],['items']),class:container(['Record|name']),member:statement(['field']),
  construct:statement(['type','name']),member_write:statement(['object','field'],['value']),
  vector_clone:statement(['name','source']),vector_take:statement(['name','source']),
  generic_function:container(['type','result','name','parameter','argument']),
  lifecycle:container(['name']),address:statement(['pointer','target']),deref:value(['pointer']),
  store:statement(['pointer'],['value']),with_file:container(['file'],['value']),
  factor:statement(['name'],['value']),summary:statement([],['value']),plot:statement([],['value']),
  alias:statement(['alias','type']),namespace:container(['space']),
  increment:statement(['name']),decrement:statement(['name']),
  list_nested:statement(['name','items']),list_repeat:statement(['name','value','count']),list_new:statement(['name']),
  list_set:statement(['name|items'],['index','value']),list_pop:statement(['name|items']),
  list_sort:statement(['name|items']),list_each:container(['item','name|items'])
};
const types=new Set<VarType>(['int','float','str','list']);

export function simulatorIssues(block:CustomBlockDef){
  const errors:string[]=[];
  if(block.valueType!==undefined&&!types.has(block.valueType))errors.push('unknown valueType');
  const definitions=new Set<string>();
  for(const d of block.defines??[]){
    if(!types.has(d.type))errors.push('invalid definition type for '+d.arg);
    if(definitions.has(d.arg))errors.push('duplicate definition for '+d.arg);
    definitions.add(d.arg);
  }
  const op=block.sim;
  if(op===undefined)return errors;
  if(typeof op!=='string'||!Object.prototype.hasOwnProperty.call(rules,op))
    return [...errors,'unknown simulator operation'];
  const rule=rules[op];
  if(rule.shape&&block.shape!==rule.shape)errors.push(op+' requires a '+rule.shape+' block');
  if(op!=='none'&&op!=='declaration'&&(block.nativeOnly||block.import||block.dynamic))
    errors.push(op+' conflicts with native, dynamic or import handling');
  const fields=new Set<string>(),inputs=new Set<string>();
  for(const arg of block.args??[]){
    if(!arg||arg.kind==='body')continue;
    (arg.kind==='input'?inputs:fields).add(arg.name);
  }
  for(const key of rule.fields??[])if(!key.split('|').some(name=>fields.has(name)))
    errors.push(op+' requires field '+key);
  for(const key of rule.inputs??[])if(!inputs.has(key))errors.push(op+' requires input '+key);
  if(op==='input'&&!definitions.size)errors.push('input requires a variable definition');
  if(op==='print'&&!inputs.size&&!block.args?.some(a=>a&&a.kind!=='name'&&a.kind!=='body'))
    errors.push('print requires a printable field or input');
  return errors;
}
