import * as ts from 'typescript';
import type {Signature} from './sdk';

type Callable=ts.FunctionDeclaration|ts.FunctionExpression|ts.ArrowFunction|ts.MethodDeclaration;
const callable=(node:ts.Node):node is Callable=>ts.isFunctionDeclaration(node)||
  ts.isFunctionExpression(node)||ts.isArrowFunction(node)||ts.isMethodDeclaration(node);
const scalar=/^(number|string|boolean)$/;

// The compiler host serves exactly one file. No import resolution, disk reads,
// evaluation of package initializers, or execution of a package's scripts.
export function scriptSignatures(filename:string,source:string):Signature[]{
  const typed=filename.endsWith('.ts');
  const tree=ts.createSourceFile(filename,source,ts.ScriptTarget.Latest,true,typed?ts.ScriptKind.TS:ts.ScriptKind.JS);
  const host:ts.CompilerHost={
    getSourceFile:path=>path===filename?tree:undefined,
    getDefaultLibFileName:()=>'',writeFile:()=>{},getCurrentDirectory:()=>'',getDirectories:()=>[],
    fileExists:path=>path===filename,readFile:path=>path===filename?source:undefined,
    getCanonicalFileName:path=>path,useCaseSensitiveFileNames:()=>true,getNewLine:()=>'\n',
  };
  const program=ts.createProgram([filename],{noResolve:true,noLib:true,allowJs:true,noEmit:true},host);
  if(program.getSyntacticDiagnostics(tree).length)throw Error('Fix syntax errors before discovering functions.');
  const locals=new Map<string,Callable[]>();
  const exported=new Map<string,Callable[]>();
  function save(map:Map<string,Callable[]>,name:string,fn:Callable){
    const list=map.get(name);
    if(list)list.push(fn);
    else map.set(name,[fn]);
  }
  for(const stmt of tree.statements){
    const modifiers=ts.canHaveModifiers(stmt)?ts.getModifiers(stmt):undefined;
    const visible=modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)&&
      !modifiers.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword);
    function record(name:string,fn:Callable){
      save(locals,name,fn);
      if(visible)save(exported,name,fn);
    }
    if(ts.isFunctionDeclaration(stmt)&&stmt.name)record(stmt.name.text,stmt);
    if(ts.isVariableStatement(stmt))for(const decl of stmt.declarationList.declarations){
      if(ts.isIdentifier(decl.name)&&decl.initializer&&callable(decl.initializer))record(decl.name.text,decl.initializer);
    }
  }
  function expose(name:string,value:ts.Node){
    if(callable(value))save(exported,name,value);
    else if(ts.isIdentifier(value))for(const fn of locals.get(value.text)??[])save(exported,name,fn);
  }
  let detached=false;
  for(const stmt of tree.statements){
    if(ts.isExportDeclaration(stmt)&&!stmt.moduleSpecifier&&!stmt.isTypeOnly&&stmt.exportClause&&ts.isNamedExports(stmt.exportClause)){
      for(const spec of stmt.exportClause.elements)if(!spec.isTypeOnly)expose(spec.name.text,spec.propertyName??spec.name);
    }
    if(typed||!ts.isExpressionStatement(stmt)||!ts.isBinaryExpression(stmt.expression))continue;
    const {left,right,operatorToken}=stmt.expression;
    if(operatorToken.kind!==ts.SyntaxKind.EqualsToken)continue;
    const target=left.getText(tree);
    if(target==='exports'){detached=true;continue;}
    if(target==='module.exports'){
      exported.clear();
      detached=true;
      if(ts.isObjectLiteralExpression(right))for(const prop of right.properties){
        if(!prop.name||!ts.isIdentifier(prop.name))continue;
        if(ts.isShorthandPropertyAssignment(prop))expose(prop.name.text,prop.name);
        if(ts.isPropertyAssignment(prop))expose(prop.name.text,prop.initializer);
        if(ts.isMethodDeclaration(prop))expose(prop.name.text,prop);
      }
      continue;
    }
    const match=/^(module\.exports|exports)\.([A-Za-z_]\w*)$/.exec(target);
    if(match&&(!detached||match[1]!=='exports'))expose(match[2],right);
  }
  const signatures:Signature[]=[];
  for(const [name,defs] of exported){
    if(defs.length!==1||name==='default')continue;
    const fn=defs[0];
    if(fn.asteriskToken||ts.getModifiers(fn)?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))continue;
    const output=fn.type?.getText(tree)??(typed?'':'number');
    if(output!=='void'&&!scalar.test(output))continue;
    if(fn.parameters.some(p=>!ts.isIdentifier(p.name)||p.questionToken||p.dotDotDotToken||p.initializer||
      typed&&!scalar.test(p.type?.getText(tree)??'')))continue;
    const params=fn.parameters.map(p=>p.name.getText(tree));
    signatures.push({name,params,output,signature:name+'('+fn.parameters.map(p=>p.getText(tree)).join(', ')+')'});
  }
  return signatures;
}
