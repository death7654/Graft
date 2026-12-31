import type {Stmt} from '../types';

export function portableAssignment(s:Stmt,target:string){
  if(s.kind==='custom'&&s.block==='r.right_assign'&&target!=='r'&&s.fields.name&&s.inputs.value)
    return {id:s.id,kind:'set' as const,name:s.fields.name,value:s.inputs.value,sourceScope:s.sourceScope};
}

// Preserve statement identities for source selection and keep the editor tree intact.
export function lowerAssignments(program:Stmt[],target:string):Stmt[]{
  if(target==='r')return program;
  function lower(s:Stmt):Stmt{
    const assignment=portableAssignment(s,target);
    if(assignment)return assignment;
    if(s.kind==='custom'){
      const bodies=Object.entries(s.bodies).map(([key,value])=>[key,visit(value)] as const);
      if(bodies.some(([key,value])=>s.bodies[key]!==value))return {...s,bodies:Object.fromEntries(bodies)};
    }else if('body' in s){
      const body=visit(s.body);
      if(s.kind==='if'&&s.orelse){
        const orelse=visit(s.orelse);
        if(orelse!==s.orelse)return {...s,body,orelse};
      }
      if(s.body!==body)return {...s,body};
    }
    return s;
  }
  function visit(ss:Stmt[]){
    let result:Stmt[]|undefined;
    ss.forEach((s,i)=>{
      const next=lower(s);
      if(next!==s)(result??=ss.slice())[i]=next;
    });
    return result??ss;
  }
  return visit(program);
}
