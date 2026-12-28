import { idiom } from '../blocks';

export default [
  idiom('derived_class','class {name} : public {base} {','Extend a base class with public inheritance.','};',true),
  idiom('default_constructor','{name}() {','Initialise an instance when it is created.','}'),
  idiom('destructor','~{name}() {','Release resources when an instance is destroyed.','}'),
  idiom('alias_type','using {alias} = {type};','Give a type a local alias.'),
  idiom("namespace", "namespace {space} {", "Group related declarations under a shared name.", "}", true),
  idiom("range_for", "for (const auto& {item} : {items}) {", "Read each element by reference without copying it.", "}"),
];
