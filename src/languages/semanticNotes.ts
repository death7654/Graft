import type {SemanticFact} from './semantic';

function explain(p:SemanticFact['payload']):string{
  switch(p.kind){
    case 'visibility':return p.scope==='pub'?'This item is public within its module path.':'Visibility is restricted to '+p.scope+'.';
    case 'decorator':return 'This decorator is applied to '+p.name+' when it is defined.';
    case 'access':return 'Following members have '+p.scope+' access until the next access label.';
    case 'include':return p.lookup==='system'?'Search the configured include paths for '+p.target+'.':'Resolve '+p.target+' using quoted header lookup rules.';
    case 'attributes':return 'These attributes attach metadata to the '+p.declaration.replace(/_/g,' ')+'.';
    case 'annotation':return '@'+p.name+' supplies metadata for tools or the runtime.';
    case 'privateMember':return p.name+' is a private '+p.member+' of this class.';
    case 'staticInitializer':return 'This runs once when the class is evaluated.';
    case 'bindingAttribute':return p.attribute==='close'?'Lua closes this resource when its scope ends.':'This local binding cannot be reassigned.';
    case 'method':return 'Calling '+p.name+' with a colon passes the receiver as self.';
    case 'assignment':return 'The target is on the '+p.direction+'.'+(p.superassignment?' R searches enclosing environments for the binding.':'');
    case 'pipeline':return 'Pass the result on the left into the next operation.';
    case 'inheritance':return 'This class inherits behavior from '+p.base+'.';
    case 'exceptionHandler':return p.clause==='ensure'?'This section runs even if an exception occurs.':'This section handles matching exceptions.';
    case 'typeDeclaration':return p.name+' defines a compile-time '+(p.form==='alias'?'type alias':'interface')+'.';
    case 'typeParameter':return p.name+' stands for a type supplied or inferred at the use site.';
    case 'satisfies':return 'Check compatibility with a type while retaining the inferred expression type.';
    default:return '';
  }
}

// Bound both the worker message and the rendered list.
export function semanticNotes(facts:SemanticFact[]){
  const notes=facts.slice(0,100).map(({span,payload})=>{
    const message=explain(payload);
    return {start:span.start,end:span.end,message:message.length<=180?message:message.slice(0,177)+'...'};
  }).filter(note=>note.message);
  return {notes,total:facts.length};
}
export type SemanticNotes=ReturnType<typeof semanticNotes>;
