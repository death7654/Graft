export const lessons={
  'Insertion sort':'Worst case O(n²). Each new value can move past every earlier value. Sorted input takes only n − 1 comparisons.',
  'Binary search':'O(log n) comparisons. Each miss discards half the remaining sorted values. Sorting the example first is separate work.',
  'Factorial':'O(n) calls and O(n) stack space. Each call waits for the next smaller factorial until 0! returns 1.',
  'Tree traversal':'O(n) visits. In-order traversal reads the left subtree, the node, then the right subtree. The input fills the tree level by level.',
  'Graph search':'O(V + E) with adjacency lists. Breadth-first search queues each reachable node once and examines both ends of each undirected edge.'
};
export type Lesson=keyof typeof lessons;
export type Frame={values:number[];active:number[];done:number[];note:string;counts:Record<string,number>;detail:string};
export function algorithmTrace(mode:Lesson,input:number[],target:number){
  if(!input.length||input.length>15||!input.every(Number.isSafeInteger))throw Error('Choose 1 to 15 whole numbers.');
  const frames:Frame[]=[],edges:[number,number][]=[];
  const values=input.slice(),done:number[]=[],counts:Record<string,number>={};
  const step=(note:string,active:number[]=[],detail='')=>{
    frames.push({values:[...values],active,done:[...done],note,counts:{...counts},detail});
  };
  const count=(key:string)=>{counts[key]=(counts[key]??0)+1;};
  const n=values.length;
  if(mode==='Insertion sort'){
    done.push(0);
    step('The first value is already in order.');
    for(let i=1;i<n;i++){
      for(let j=i;j>0;j--){
        count('Comparisons');
        const ordered=values[j-1]<=values[j];
        step(ordered?'This pair is in order. Stop here.':'The smaller value needs to move left.',[j-1,j]);
        if(ordered)break;
        [values[j-1],values[j]]=[values[j],values[j-1]];
        count('Swaps');step('Swap the neighbors.',[j-1,j]);
      }
      done.push(i);step('The first '+(i+1)+' values are sorted.');
    }
  }else if(mode==='Binary search'){
    values.sort((a,b)=>a-b);
    step('Start with sorted values. Find '+target+'.');
    let lo=0,hi=n-1;
    while(lo<=hi){
      const mid=Math.floor((lo+hi)/2);
      count('Comparisons');
      if(values[mid]===target){step('Found '+target+' at index '+mid+'.',[mid]);break;}
      const smaller=target<values[mid];
      if(smaller)hi=mid-1;else lo=mid+1;
      for(let i=0;i<n;i++)if((i<lo||i>hi)&&!done.includes(i))done.push(i);
      step(target+(smaller?' < ':' > ')+values[mid]+'. Discard the shaded positions.',[mid]);
    }
    if(lo>hi)step('No positions remain. '+target+' is absent.');
  }else if(mode==='Factorial'){
    const k=input[0];
    if(k<0||k>12)throw Error('Choose a factorial from 0 to 12.');
    values.length=0;
    step('Compute '+k+'! by building a stack of calls.');
    function factorial(x:number):number{
      values.push(x);count('Calls');
      step('Call factorial('+x+').',[values.length-1]);
      const result=x===0?1:x*factorial(x-1);
      count('Returns');step(x+'! = '+result,[values.length-1]);
      values.pop();return result;
    }
    const result=factorial(k);
    step('The stack is empty. '+k+'! = '+result+'.');
  }else{
    const tree=mode==='Tree traversal';
    for(let i=1;i<n;i++)edges.push([Math.floor((i-1)/2),i]);
    if(!tree&&n>2)edges.push([1,2]);
    if(!tree&&n>4)edges.push([0,n-1]);
    const order=()=> 'Visit order  '+done.map(i=>values[i]).join(' → ');
    step(tree?'Start at the root and descend left.':'Start at the highlighted node.',tree?[0]:[target]);
    if(tree){
      function walk(i:number){
        if(i>=n)return;
        walk(2*i+1);
        count('Visits');done.push(i);step('Visit '+values[i]+', then look right.',[i],order());
        walk(2*i+2);
      }
      walk(0);
    }else{
      if(!Number.isInteger(target)||target<0||target>=n)throw Error('Select a starting node.');
      const adj=values.map(()=>[] as number[]);
      for(const [a,b] of edges){adj[a].push(b);adj[b].push(a);}
      const queue=[target],seen=new Set(queue);
      for(let head=0;head<queue.length;head++){
        const i=queue[head];
        done.push(i);count('Visits');
        for(const j of adj[i]){
          count('Neighbors checked');
          const fresh=!seen.has(j);
          if(fresh){seen.add(j);queue.push(j);}
          step((fresh?'Enqueue ':'Already discovered ')+values[j]+'.',[i,j],
            'Queue  '+(queue.slice(head+1).map(k=>values[k]).join(' → ')||'empty'));
        }
      }
    }
    step('Every node was visited once.',[],order());
  }
  return {frames,edges};
}
