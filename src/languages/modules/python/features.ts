import {field,scopedChild,token,type FeatureModule} from '../../features';
const nested=new Set(['function_definition','lambda','class_definition']);
const yields=new Set(['yield']);
export default {
  features:{
    inheritance:n=>!!n.childForFieldName('superclasses'),
    asynchronous:n=>token(n,'async'),
    async_generator:n=>token(n,'async')&&scopedChild(n,yields,nested),
    pipeline:n=>/^@(?:\w+\.)*(?:pipeline|flow|dag)\b/.test(n.text),
    data_class:n=>/^@(?:dataclasses\.)?dataclass\b/.test(n.text),
    protocol:n=>/\bProtocol\b/.test(field(n,'superclasses')??'')
  }
} satisfies FeatureModule;
