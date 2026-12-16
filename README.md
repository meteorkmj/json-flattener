# Fastest Nested JSON Flattener to Dotted CSV

Entry for the make.fun bounty
`u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce`.

`main.ts` is a one-line shim importing `main.mjs` (the rules explicitly
allow this; it avoids Node's type-stripping cost on the whole program).
The program reads the single `/input/<id>.in` file (or
`$MAKEFUN_INPUT_DIR`), flattens the JSON array of objects into dotted
columns sorted in JavaScript's default string order, and writes
`/output/<id>.out` (or `$MAKEFUN_OUTPUT_DIR`) as LF-terminated CSV with
quotes only where a field holds a comma, quote, LF or CR. Arrays stay
whole as compact JSON, `null` and missing fields are empty cells, and
empty objects name no column.

How it stays fast:

- One `JSON.parse`, then a single walk. Top-level leaves look their key
  up directly in a null-prototype column map; nested paths go through a
  key trie, so each dotted column name is built and hashed once per
  distinct path instead of once per leaf per row. A dotted key and the
  same nested path resolve to the same column id.
- Each row is kept as a flat `[columnId, cell, ...]` array of finished
  CSV cell strings (escaping done during the walk).
- Wide sparse rows are emitted from their few cells joined by shared
  comma-run strings (entries insertion-sorted by final column rank);
  dense rows use an array with holes, which `join` renders as empty
  fields. The whole output is one `join` and one write.

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/meteorkmj/json-flattener/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/meteorkmj/json-flattener/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
