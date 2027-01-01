import {compute,type Job} from './dataLab';
self.onmessage=({data}:MessageEvent<Job>)=>{
  try{self.postMessage({result:compute(data)});}
  catch(error){self.postMessage({error:String(error)});}
};
