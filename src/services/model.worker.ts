import {experiment,type Recipe} from './learningModels';
import type {Table} from './dataLab';
self.onmessage=({data}:MessageEvent<{table:Table;recipe:Recipe}>)=>{
  try{self.postMessage({result:experiment(data.table,data.recipe)});}
  catch(e){self.postMessage({error:String(e)});}
};
