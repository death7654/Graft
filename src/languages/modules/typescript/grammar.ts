import type {GrammarProvider} from '../../syntax';

export default {
  kind:'compiler',
  async load(){
    const ts=await import('typescript');
    return source=>{
      const file=ts.createSourceFile('main.cts',source,ts.ScriptTarget.Latest,false,ts.ScriptKind.TS);
      const errors=(file as typeof file & {parseDiagnostics:readonly import('typescript').Diagnostic[]}).parseDiagnostics;
      return {statementLines:file.statements.map(s=>file.getLineAndCharacterOfPosition(s.getStart(file)).line+1),diagnostics:errors.slice(0,20).map(d=>{
        const p=file.getLineAndCharacterOfPosition(d.start??0);
        return {line:p.line+1,col:p.character+1,message:ts.flattenDiagnosticMessageText(d.messageText,' ')};
      })};
    };
  }
} satisfies GrammarProvider;
