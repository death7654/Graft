import {maskComments} from '../../comments';
import type {GrammarProvider} from '../../syntax';
import {blockRegistry,byKind} from '../../contracts';
import type {BindingFacts,Match} from '../../presence';
import type {Node,NamedDeclaration} from 'typescript';

export default {
  kind:'compiler',
  async load(){
    const ts=await import('typescript');
    const manifest=blockRegistry.get('typescript')!;
    const features=byKind(manifest);
    const kinds=new Map<number,string>();
    const specs=[...manifest.required_blocks,...manifest.custom_block_specs,...manifest.feature_specs];
    for(const name of specs.flatMap(r=>r.node_kinds).concat(manifest.call_kinds)){
      const value=ts.SyntaxKind[name as keyof typeof ts.SyntaxKind];
      if(typeof value!=='number')throw Error('Unknown TypeScript syntax kind '+name);
      kinds.set(value,name);
    }
    const jsx=(n:Node)=>ts.isJsxElement(n)||ts.isJsxSelfClosingElement(n)||ts.isJsxFragment(n);
    function hasJsx(n:Node):boolean {
      return jsx(n)||(!ts.isFunctionLike(n)&&!!ts.forEachChild(n,hasJsx));
    }
    return (source,path='main.cts',capture)=>{
      const language=/\.tsx$/i.test(path)?ts.ScriptKind.TSX:ts.ScriptKind.TS;
      const file=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,false,language);
      const errors=(file as typeof file & {parseDiagnostics:readonly import('typescript').Diagnostic[]}).parseDiagnostics;
      const matches:Match[]=[];
      type Scope={outer?:Scope;names:Set<string>};
      const global:Scope={names:new Set()};
      const stars=new Set<string>();
      const dynamic=new Map<Scope,Map<string,BindingFacts['imports'][number]>>();
      function dynamicBinding(node:import('typescript').VariableDeclaration,scope:Scope){
        const init=node.initializer;
        if(!init||!ts.isAwaitExpression(init))return;
        const call=init.expression;
        if(!ts.isCallExpression(call)||call.expression.kind!==ts.SyntaxKind.ImportKeyword||
           !call.arguments.length||!ts.isStringLiteralLike(call.arguments[0]))return;
        const source=call.arguments[0].text;
        const add=(local:string,remote:string)=>{
          if(!dynamic.has(scope))dynamic.set(scope,new Map());
          dynamic.get(scope)!.set(local,{source,local,remote});
        };
        if(ts.isIdentifier(node.name))add(node.name.text,'*');
        else if(ts.isObjectBindingPattern(node.name))for(const item of node.name.elements){
          if(item.dotDotDotToken||item.initializer||!ts.isIdentifier(item.name)||
            item.propertyName&&!ts.isIdentifier(item.propertyName))continue;
          add(item.name.text,item.propertyName?.text??item.name.text);
        }
      }
      const calls:{name:string;scope:Scope}[]=[];
      const exports=new Set<string>();
      const imports:BindingFacts['imports']=[];
      function bind(name:import('typescript').BindingName,scope:Scope,visible=false){
        if(ts.isIdentifier(name)){
          scope.names.add(name.text);
          if(visible)exports.add(name.text);
        }else for(const part of name.elements)if(ts.isBindingElement(part))bind(part.name,scope,visible);
      }
      function visit(node:Node,parent?:Node,exported=false,parentIndex=-1,scope=global){
        const kind=kinds.get(node.kind);
        let index=-1;
        if(capture){
          const token=parent&&ts.isBinaryExpression(parent)&&parent.operatorToken===node
            ?ts.tokenToString(node.kind):undefined;
          const label=token??kind??(ts.isStringLiteral(node)?'StringLiteral':ts.SyntaxKind[node.kind]);
          index=capture(label,parentIndex,node===file?0:node.getStart(file),node.end);
        }
        const modifiers=ts.canHaveModifiers(node)?ts.getModifiers(node):undefined;
        const isExport=modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword);
        const visible=!!isExport&&parent===file;
        const isDefault=modifiers?.some(m=>m.kind===ts.SyntaxKind.DefaultKeyword);
        if(visible&&isDefault&&!ts.isInterfaceDeclaration(node))exports.add('default');
        if(parent===file&&ts.isExportAssignment(node)&&!node.isExportEquals)exports.add('default');
        if(parent===file&&ts.isExportDeclaration(node)&&!node.isTypeOnly&&node.moduleSpecifier&&ts.isStringLiteral(node.moduleSpecifier)){
          if(!node.exportClause)stars.add(node.moduleSpecifier.text);
          else if(ts.isNamespaceExport(node.exportClause))exports.add(node.exportClause.name.text);
        }
        if(parent===file&&ts.isExportDeclaration(node)&&!node.isTypeOnly&&node.exportClause&&ts.isNamedExports(node.exportClause)){
          for(const spec of node.exportClause.elements)if(!spec.isTypeOnly)exports.add(spec.name.text);
        }
        if(ts.isImportDeclaration(node)&&ts.isStringLiteral(node.moduleSpecifier)){
          const source=node.moduleSpecifier.text,clause=node.importClause;
          if(clause&&!clause.isTypeOnly){
            if(clause.name)imports.push({source,local:clause.name.text,remote:'default'});
            const list=clause.namedBindings;
            if(list&&ts.isNamespaceImport(list))imports.push({source,local:list.name.text,remote:'*'});
            else if(list)for(const spec of list.elements)if(!spec.isTypeOnly)
              imports.push({source,local:spec.name.text,remote:(spec.propertyName??spec.name).text});
          }
        }
        if((ts.isFunctionDeclaration(node)||ts.isClassDeclaration(node)||ts.isEnumDeclaration(node))&&node.name)
          bind(node.name,scope,visible&&!isDefault);
        if(ts.isFunctionLike(node)||ts.isBlock(node)||ts.isCatchClause(node)||ts.isForStatement(node)||
           ts.isForOfStatement(node)||ts.isForInStatement(node)||ts.isModuleBlock(node)){
          scope={outer:scope,names:new Set()};
        }
        if(ts.isFunctionExpression(node)&&node.name)bind(node.name,scope);
        if(ts.isVariableDeclaration(node))dynamicBinding(node,scope);
        if(ts.isVariableDeclaration(node)||ts.isParameter(node))bind(node.name,scope,exported&&scope===global);
        if(ts.isCallExpression(node))calls.push({scope,name:node.expression.getText(file)});
        if(kind){
          const name=ts.isCallExpression(node)?node.expression.getText(file):
            (node as NamedDeclaration).name?.getText(file)??
            (parent&&ts.isVariableDeclaration(parent)?parent.name.getText(file):undefined);
          const annotations=(features.get(kind)??[]).filter(id=>{
            switch(id){
              case 'component':return /^[A-Z]/.test(name??'')&&!!ts.forEachChild(node,hasJsx);
              case 'hook':return /^use[A-Z0-9]/.test(name??'');
              case 'module_export':return isExport||ts.isExportDeclaration(node)||ts.isExportAssignment(node);
              case 'asynchronous':return modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword);
              case 'jsx_root':return !parent||!jsx(parent);
              case 'overload':return (ts.isFunctionDeclaration(node)||ts.isMethodDeclaration(node))&&!node.body;
              default:return true;
            }
          }).map(id=>({id}));
          matches.push({kind,name,start:node.getStart(file),end:node.end,features:annotations,exported:exported||isExport});
        }
        const inherit=isExport||exported;
        ts.forEachChild(node,c=>visit(c,node,!!inherit&&(ts.isVariableStatement(node)||ts.isVariableDeclarationList(node)||ts.isVariableDeclaration(node)),index,scope));
      }
      if(file.statements.length)visit(file);
      else capture?.('SourceFile',-1,0,source.length);
      // Reports deduplicate calls by spelling. Only claim a local binding
      // when every occurrence has one in its enclosing lexical scopes.
      const local=new Set<string>(),unbound=new Set<string>();
      const used=new Set<BindingFacts['imports'][number]>();
      for(const call of calls){
        const base=call.name.split('.',1)[0];
        let owner:Scope|undefined=call.scope;
        while(owner&&!owner.names.has(base))owner=owner.outer;
        const imp=owner&&dynamic.get(owner)?.get(base);
        if(imp)used.add(imp);
        (owner&&!imp?local:unbound).add(call.name);
      }
      imports.push(...used.values());
      if(matches.length)matches[0].bindings={imports,exports:[...exports],star_exports:[...stars],
        local_calls:[...local].filter(name=>!unbound.has(name))};
      // Only examine compiler-identified token trivia. A bare scanner would
      // mistake parts of regular expressions, template strings and JSX for comments.
      const comments:{pos:number;end:number}[]=[];
      if(source.includes('//')||source.includes('/*')){
        const stack:Node[]=[file];
        while(stack.length){
          const node=stack.pop()!;
          if(ts.isToken(node)){
            const pos=node.getFullStart(),end=node.getStart(file);
            if(pos>=end)continue;
            const trivia=[...ts.getTrailingCommentRanges(source,pos)??[],...ts.getLeadingCommentRanges(source,pos)??[]];
            for(const range of trivia)if(range.end<=end)comments.push(range);
          }else if(!ts.isJSDoc(node)){
            const children=node.getChildren(file);
            for(let i=children.length-1;i>=0;i--)stack.push(children[i]);
          }
        }
      }
      return {source:maskComments(source,comments.sort((a,b)=>a.pos-b.pos)),matches,statementLines:file.statements.map(s=>file.getLineAndCharacterOfPosition(s.getStart(file)).line+1),diagnostics:errors.slice(0,20).map(d=>{
        const p=file.getLineAndCharacterOfPosition(d.start??0);
        return {line:p.line+1,col:p.character+1,message:ts.flattenDiagnosticMessageText(d.messageText,' ')};
      })};
    };
  }
} satisfies GrammarProvider;
