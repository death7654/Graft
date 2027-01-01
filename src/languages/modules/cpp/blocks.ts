import { executable, memberRead } from '../blocks';

export default [
  {...executable('generic_function','generic_function',
    'template <typename {type}> {type} {name}({type} {argument}) {',
    'Use the same type parameter for the argument and return type. The simulator supports scalar calls with inferred types.','}',true),
    message:'template {type} function {name} of {argument} {body}',
    args:[{kind:'name' as const,name:'type',default:'T'},
      {kind:'name' as const,name:'name',default:'identity'},
      {kind:'name' as const,name:'argument',default:'x'},{kind:'body' as const,name:'body'}]},
  executable('member_write','member_write','{object}.{field} = {value};','Write a scalar field.'),
  memberRead('.'),
  {...memberRead('::'),id:'namespace_read',message:'read {space}::{field}',code:{open:'{space}::{field}'},
    args:[{name:'space',kind:'name' as const},{name:'field',kind:'name' as const}]},
  executable('increment','increment','{name}++;','Increase an integer by one.'),
  executable('decrement','decrement','{name}--;','Decrease an integer by one.'),
  executable('class','derived_class','class {name} : public {base} {','Extend a base class with public inheritance.','};',true),
  executable('lifecycle','default_constructor','{name}() {','Initialise an instance when it is created.','}'),
  executable('lifecycle','destructor','~{name}() {','Release resources when an instance is destroyed.','}'),
  executable('alias','alias_type','using {alias} = {type};','Give a type a local alias.'),
  executable('namespace',"namespace", "namespace {space} {", "Group related declarations under a shared name.", "}", true),
  executable('list_each',"range_for", "for (const auto& {item} : {items}) {", "Read each element by reference without copying it.", "}"),
];
