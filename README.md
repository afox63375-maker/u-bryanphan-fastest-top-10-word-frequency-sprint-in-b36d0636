[![make.fun bounty](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![make.fun rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/afox63375-maker/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![make.fun reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/afox63375-maker/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

# Fastest Top-10 Word Frequency Sprint in Node

Entry for the make.fun bounty
[u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636):
read the single input file, count its lowercase words, and write the ten
most frequent as `<word> <count>` lines, count descending and ties in
lexicographic order. Among entries that pass every hidden test, the least
CPU time wins.

## How it works

- Words of at most 11 letters are packed into one exact integer key:
  11 base-27 digits (`a`=1 … `z`=26), left-aligned with zero padding.
  Since 27^11 < 2^53 every key is exact, and numeric key order is exactly
  lexicographic word order (a prefix word has zeros where the longer word
  has a letter, so it sorts first).
- Packed keys are counted in a custom open-addressing hash table over
  typed arrays (`Float64Array` keys, `Int32Array` counts). A slot only
  counts as a hit when the full packed key matches, so hash collisions
  can never merge two different words — including the crafted collision
  pairs in the hidden tests.
- Longer words (up to 3,000 letters) are counted in a `Map` keyed by the
  full word string, so `constructor` and friends are ordinary words.
- If a sample of the input shows very long average words, the text is
  instead split with a native regex and counted in a `Map`; for long
  words the native scan beats a byte-at-a-time loop. Both paths produce
  identical output.
- The top ten are selected in a single pass over the distinct words;
  short words compare by packed key and are decoded back to text only
  when printed.

## Run

```sh
node main.ts
```

The program reads the only file in `/input` (or `$MAKEFUN_INPUT_DIR`) and
writes the answer to the matching `.out` file in `/output` (or
`$MAKEFUN_OUTPUT_DIR`). Node.js 22 standard library only, no network.
