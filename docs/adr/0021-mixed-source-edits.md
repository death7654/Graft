# Mixed source edits

The review planner first attempts a token-only patch. If that fails, it aligns statements inside each lexical body. Unchanged headers can anchor changes to child bodies. Within a changed interval, equal-length statement lists are paired in order. A single changed statement alongside inserted or removed siblings must have a unique matching kind.

The planner computes all offsets against the original document. Header changes reuse the token planner. A change to expression structure can replace the value of an assignment, print or return statement. The replacement requires a unique generated block ID, an unambiguous generated statement on that line and a mapped expression matching the edited value. The generated module is parsed lazily once per plan.

Whole multiline functions and control-flow statements can be inserted or deleted when the grammar records the complete block. Deletions require mapped children within the removed range and must leave comments intact. Insertions inherit indentation and line endings from a nearby physical statement. Custom statement subtrees, partial header ranges, ambiguous siblings and overlapping changes cause the planner to decline the edit.

The complete candidate must reparse to the requested neutral program before it can be offered for export. If any step fails, the preview offers a separate generated copy. A successful reparse establishes agreement with the block parser only. It cannot establish compiler equivalence or external library behavior.

## Reordering siblings

A swap of statements with the same shape can also parse successfully as two literal replacements. Detect inversions of common sibling headers before using positional token editing. Where a container header repeats, compare complete subtrees to distinguish them. Source review treats a unique permutation of unchanged statements within one body as a move. The UI shows the source and destination line numbers because a swap of values and a swap of statements can produce the same neutral program.

Move complete physical ranges including inline comments, leaving blank space and the destination line ending in place. Decline ambiguous duplicates, interleaved standalone comments, differing indentation, hidden native regions and mixed changes within a moved group. Reparse the complete proposed copy as for other structural edits. Identical statements differing only in comments cannot be distinguished in the neutral program.

## Moving statements across control-flow bodies

Collect insertion and deletion gaps before rendering either side. Pair unchanged single-line leaves only when the statement is unique on both sides and belongs to the same matched function or file thread. Reuse the original line with destination indentation. Track both original line numbers and end-of-file destinations in review. Preserve the final newline convention when removing the last line.

Decline ambiguous transfers, moves across functions, context-dependent loop jumps and moves that would separate a leading comment from its statement. Existing overlap and reparse safeguards still apply.

## Edits inside reordered containers

A uniquely matched container may change internally during a sibling permutation. Plan nested edits in original coordinates and fold them into its text before substituting the destination newline. Reject overlapping edits, mismatched original slices and edits outside the source region. Pure insertions may render locally. Removed leaves can represent transfers outside the region, so decline those plans. A stationary sibling between moved rows retains its own independent edits. The complete output must still reparse to the edited program.

## Transferring whole control-flow groups

Match unique headers across removed and inserted regions and require equal complete subtrees. Restrict transfers to the same paired function or file thread. Reject groups containing function definitions, native regions or loop jumps. Keep equal-indent source text intact. For Python indentation changes, replace only the common leading prefix on known statement and grammar comment lines. Unrecognized lines require generated output.
