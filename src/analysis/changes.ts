import type { Stmt } from '../types';
import {explain} from './explain';

// Match equal statement headers in source order with an increasing subsequence.
// This bounds memory even when two large files have no lines in common.
function rows(program:Stmt[]) {
  return explain(program).items.map(item=>({...item,key:item.depth+'\0'+item.text}));
}
export function compareBlocks(before:Stmt[],after:Stmt[]) {
  const left=rows(before), right=rows(after);
  const positions=new Map<string,{values:number[];cursor:number}>();
  left.forEach((row,i)=>{
    if(!positions.has(row.key)) positions.set(row.key,{values:[],cursor:0});
    positions.get(row.key)!.values.push(i);
  });
  const tails:number[]=[];
  const pairs:{i:number;j:number;prev:number}[]=[];
  right.forEach((row,j)=>{
    const group=positions.get(row.key);
    if(!group||group.cursor>=group.values.length) return;
    const i=group.values[group.cursor++];
    let lo=0,hi=tails.length;
    while(lo<hi) {
      const mid=(lo+hi)>>>1;
      if(pairs[tails[mid]].i<i)lo=mid+1;else hi=mid;
    }
    pairs.push({i,j,prev:lo?tails[lo-1]:-1});
    tails[lo]=pairs.length-1;
  });
  const matches:{i:number;j:number}[]=[];
  for(let t=tails.length?tails[tails.length-1]:-1;t>=0;t=pairs[t].prev) matches.push(pairs[t]);
  matches.reverse().push({i:left.length,j:right.length});
  const changes:{side:'removed'|'added';id:string;text:string;depth:number}[]=[];
  let a=0,b=0;
  for(const {i,j} of matches) {
    while(a<i) {const {id,text,depth}=left[a++];changes.push({side:'removed',id,text,depth});}
    while(b<j) {const {id,text,depth}=right[b++];changes.push({side:'added',id,text,depth});}
    a=i+1;b=j+1;
  }
  return changes;
}
