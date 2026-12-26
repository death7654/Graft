import runtime from 'web-tree-sitter/tree-sitter.wasm?url';
import python from 'tree-sitter-python/tree-sitter-python.wasm?url';
import javascript from 'tree-sitter-javascript/tree-sitter-javascript.wasm?url';
import c from 'tree-sitter-c/tree-sitter-c.wasm?url';
import cpp from 'tree-sitter-cpp/tree-sitter-cpp.wasm?url';
import rust from 'tree-sitter-rust/tree-sitter-rust.wasm?url';
import lua from '@tree-sitter-grammars/tree-sitter-lua/tree-sitter-lua.wasm?url';
import { initSyntax } from './syntax';

export const loadSyntax = () => initSyntax(runtime, { python, javascript, c, cpp, rust, lua });
