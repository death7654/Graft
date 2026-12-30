import {SymbolCatalog,type SymbolRequest} from './symbolCatalog';

const catalog=new SymbolCatalog();
self.onmessage=({data}:MessageEvent<SymbolRequest>)=>self.postMessage(catalog.handle(data));
