import type {serialization} from 'blockly';

export type BlockChoice={
  id:string;title:string;category:string;description:string;keywords:string;
  state:serialization.blocks.State;separate:boolean;
};
export type Shelf={favorites:string[];recent:string[]};
export type Filter='All'|'Favorites'|'Recent';
const storage=(language:string)=>'graft.block-search.v1.'+language;

export function readShelf(language:string):Shelf{
  try{
    const data=JSON.parse(localStorage.getItem(storage(language))??'{}');
    const ids=(values:unknown,limit:number):string[]=>Array.isArray(values)?
      [...new Set(values.filter((id):id is string=>typeof id==='string'))].slice(0,limit):[];
    return {favorites:ids(data.favorites,100),recent:ids(data.recent,12)};
  }catch{return {favorites:[],recent:[]};}
}
export function writeShelf(language:string,shelf:Shelf){
  try{localStorage.setItem(storage(language),JSON.stringify(shelf));return true;}catch{return false;}
}
export function updateShelf(shelf:Shelf,id:string,action:'favorite'|'insert'):Shelf{
  if(action==='insert')return {...shelf,recent:[id,...shelf.recent.filter(v=>v!==id)].slice(0,12)};
  const favorites=shelf.favorites.includes(id)?shelf.favorites.filter(v=>v!==id):[id,...shelf.favorites];
  return {...shelf,favorites:favorites.slice(0,100)};
}

export function searchBlocks(items:BlockChoice[],query:string,filter:Filter,shelf:Shelf,selected?:string){
  const q=query.trim().toLowerCase();
  const words=q.split(/\s+/);
  const favorites=new Set(shelf.favorites);
  const recent=new Map(shelf.recent.map((id,i)=>[id,i]));
  const next:Record<string,string[]>={
    set_var:['print','change_var','flow_repeat'],change_var:['print','flow_if'],
    flow_repeat:['print','change_var'],flow_if:['print','set_var'],print:['print','set_var'],
    program_entry:['set_var','print'],function_def:['set_var','function_return']
  };
  const suggestions=selected?next[selected]??[]:['print','set_var','flow_repeat'];
  const ranked:{item:BlockChoice;score:number}[]=[];
  for(const item of items){
    if(filter==='Favorites'&&!favorites.has(item.id)||filter==='Recent'&&!recent.has(item.id))continue;
    if(q&&!words.every(word=>item.keywords.includes(word)))continue;
    const title=item.title.toLowerCase();
    const rank=suggestions.indexOf(item.state.type);
    const score=filter==='Recent'?-(recent.get(item.id)??0):
      (q&&title===q?100:q&&title.startsWith(q)?70:0)+(favorites.has(item.id)?25:0)+
      (rank>=0?20-rank:0)+(12-(recent.get(item.id)??12));
    ranked.push({item,score});
  }
  return ranked.sort((a,b)=>b.score-a.score).map(r=>r.item);
}
