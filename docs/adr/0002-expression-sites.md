# 0002. Expression sites, extension data and editor replacement

Expression IDs append the ordered operand path to an owning statement ID. Concrete leaves must agree in multiplicity with statement atoms. Ignore comments and quoted interiors. Child sites identify their enclosing concrete node through parent links. An ambiguous or implicit expression may have no site. Only use a site for a token edit after the full edited program passes semantic reparse verification.

Built-in modules can declare a SemanticPayloads entry and export a version 1 SemanticExtension from modules/<language>/semantic.ts. It receives the source string and read-only concrete nodes. Facts attach discriminated metadata to exact ranges. The initial Rust implementation recognizes visibility modifiers. This is a compile-time API for trusted modules.

Each editor owns a ProgramCommands instance. Code Apply stages Blockly deserialization and compares typed statements before touching live blocks. A live decoding failure restores serialized blocks. Draft clearing and React metadata updates occur after successful dispatch. The boundary excludes filesystem saves, undo history, project switches and arbitrary plugin side effects.

## Pack-specific expression mapping

Use source coordinates for numeric index operands while keeping block indices zero-based. The pack indexBase applies to a literal in the index socket only. The offset does not change literals in surrounding arithmetic. Expressions synthesized while lowering a nonliteral index may have no corresponding token.

Wrapper expressions must enclose their operands. Match length wrappers against pack templates and locate value-block calls through their declared heads. Preserve ordinary boolean spelling for zero/one toggles in Python, JavaScript and TypeScript. A grammar-backed expression edit with no unique token is ineligible for lexical guessing. The full reparse comparison still applies.

Editor analysis produces up to 80 actionable source mapping notes per draft. Both editor execution paths use the same serializer. An incomplete range is informational and does not disable application of a supported block. A note may navigate to its containing statement when the expression itself has no reliable range.
