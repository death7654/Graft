import {field,type FeatureModule} from '../../features';
export default {
  features:{
    module_import:n=>!n.childForFieldName('receiver')&&['require','require_relative','load'].includes(field(n,'method')??''),
    mixin:n=>!n.childForFieldName('receiver')&&['include','extend','prepend'].includes(field(n,'method')??''),
    inheritance:n=>n.text
  }
} satisfies FeatureModule;
