import cpp from '../packs/cpp.json';

// Static entry classes share the same control-flow templates and method model.
export function managed(java:boolean) {
  const str=java?'String':'string';
  const list=java?'ArrayList<Integer>':'List<int>';
  const name=java?'Java':'C#';
  return {
    collections:{assignment:'share'},
    id:java?'java':'csharp',syntax:{grammar:java?'java':'csharp',templateReader:true},name,version:'1.0',fileExtension:java?'java':'cs',indent:'    ',
    description:name+' console programs with static methods and integer lists.',
    highlight:{lineComment:'//',keywords:['if','else','for','while','return','new','static','void','int','double',str,'class','public','private','break','continue']},
    prelude:[...(java?['import java.util.*;']:['using System;','using System.Collections.Generic;']),
      '{imports}','class MainProgram {',
      java?'    static int graftBool(boolean value) { return value ? 1 : 0; }':'    static int graftBool(bool value) { return value ? 1 : 0; }',
      '{functions}',java?'    public static void main(String[] args) {':'    public static void Main(string[] args) {'],
    bodyIndent:2,postlude:['    }','}'],
    binary:cpp.binary,ops:cpp.ops,not:cpp.not,boolToInt:'graftBool({a})',
    len:java?'{a}.size()':'{a}.Count',idx:java?'{a}.get({b})':'{a}[{b}]',
    categories:cpp.categories.filter(c=>['flow','math','vars','io'].includes(c.id)).map(c=>({...c,blocks:c.blocks.filter(b=>!b.startsWith('cpp_'))})),
    typing:{strict:true,strConcat:true,lenStr:java?'{a}.length()':'{a}.Length',
      ...(java?{strEq:'java.util.Objects.equals({a}, {b})',strNe:'!java.util.Objects.equals({a}, {b})'}:{}),
      decl:{int:'int {name} = {value};',float:'double {name} = {value};',str:str+' {name} = {value};'},
      hoist:{int:'int {name} = (0);',float:'double {name} = (0.0);',str:str+' {name} = ("");',list:list+' {name} = new '+list+'();'}},
    templates:{...cpp.templates,
      print:{open:java?'System.out.println({value});':'Console.WriteLine({value});'},
      push:{open:java?'{name}.add({value});':'{name}.Add({value});'}},
    functions:{...cpp.functions,def:{open:'static {type} {name}({params}) {',close:'}'},types:{...cpp.functions.types,str}},
  };
}
