/**
 * What a target language cannot accept, decided entirely by its language pack.
 * One data-driven adapter serves every language, so adding a language needs no code here.
 */
import type { LanguageConfigJSON } from '../../types';
import type { UdfDefinition } from '../../types/udf';
import { calledNames, udfToFunction, type FunctionStmt } from './convert';

export interface UdfLanguageAdapter {
  languageId: string;
  convertFunction(udf: UdfDefinition): FunctionStmt;
  validateFunction(udf: Pick<UdfDefinition, 'name' | 'params' | 'body'>): string[];
}

export function udfAdapter(l: LanguageConfigJSON): UdfLanguageAdapter {
  const reserved = new Set(l.functions?.reserved ?? l.highlight?.keywords ?? []);
  return {
    languageId: l.id,
    convertFunction: (udf) => udfToFunction(udf, () => true),
    validateFunction(udf) {
      if (!l.functions) return [`${l.name} has no function syntax in its language pack.`];
      const out: string[] = [];
      for (const n of [udf.name, ...udf.params]) if (reserved.has(n)) out.push(`'${n}' is a reserved word in ${l.name}.`);
      try {
        if (l.functions.recursion === false && calledNames(udf.body).includes(udf.name)) out.push(`${l.name} does not allow recursive functions.`);
        udfToFunction(udf, () => true);
      } catch (e) { out.push(e instanceof Error ? e.message : String(e)); }
      return [...new Set(out)];
    },
  };
}
