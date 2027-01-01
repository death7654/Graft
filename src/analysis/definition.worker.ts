import {DefinitionCatalog,type IndexMessage} from './definitionCatalog';

const catalog=new DefinitionCatalog();
self.onmessage=({data}:MessageEvent<IndexMessage>)=>self.postMessage(catalog.handle(data));
