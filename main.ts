// Fastest Top-10 Word Frequency Sprint in Node.
//
// Strategy:
// - Words of at most 11 letters are packed into one exact integer key:
//   11 base-27 digits (a=1 .. z=26), left-aligned with zero padding.
//   27^11 < 2^53, so every key is exact, and numeric order of keys is
//   exactly lexicographic byte order (a word that prefixes another has
//   zeros where the longer word has a letter, so it sorts first).
// - Those keys are counted in a custom open-addressing hash table over
//   typed arrays. A slot only counts as a hit when the full packed key
//   matches, so hash collisions can never merge two different words.
// - Longer words (up to 3000 letters) are counted in a Map keyed by the
//   full word string, which is likewise collision-safe and keeps the
//   word "constructor" ordinary.
// - If a sample shows very long average words, the whole text is instead
//   split with a native regex and counted in a Map: for long words the
//   native scan beats a byte-at-a-time loop.
// - The top 10 are selected in one pass over the distinct words,
//   ordered by count descending, then word ascending. Counts live in an
//   Int32Array, far above the largest count in the tests.

const fs = require('fs');

const POW27 = [1];
for (let i = 1; i <= 11; i++) POW27[i] = POW27[i - 1] * 27;

// Turn a packed key back into its word. Only the final ten (and rare
// tie comparisons against long words) ever need decoding.
function decodeKey(key) {
  const digits = new Array(11);
  let k = key;
  for (let i = 10; i >= 0; i--) {
    const d = k % 27;
    digits[i] = d;
    k = (k - d) / 27;
  }
  let word = '';
  for (let i = 0; i < 11 && digits[i] !== 0; i++) {
    word += String.fromCharCode(96 + digits[i]);
  }
  return word;
}

// Long-word path: native regex split, count full strings in a Map,
// keep the best ten (count desc, word asc).
function topTenFromWords(words) {
  const counts = new Map();
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    counts.set(w, (counts.get(w) | 0) + 1);
  }
  const best = []; // entries [count, word], best first
  for (const [word, count] of counts) {
    if (best.length === 10) {
      const worst = best[9];
      if (count < worst[0] || (count === worst[0] && word > worst[1])) continue;
    }
    let i = best.length < 10 ? best.length : 9;
    while (i > 0 && (best[i - 1][0] < count ||
           (best[i - 1][0] === count && best[i - 1][1] > word))) {
      best[i] = best[i - 1];
      i--;
    }
    best[i] = [count, word];
  }
  let out = '';
  for (const entry of best) out += entry[1] + ' ' + entry[0] + '\n';
  return out;
}

function solve(buf) {
  const n = buf.length;

  // Sample the start of the text: if words average over 20 bytes, this
  // is a long-word text and the native regex path is faster. The sample
  // only picks a strategy; both paths give identical answers.
  const sample = Math.min(n, 8192);
  let sampleWords = 0;
  let inWord = false;
  for (let i = 0; i < sample; i++) {
    if (buf[i] >= 97) {
      if (!inWord) { sampleWords++; inWord = true; }
    } else {
      inWord = false;
    }
  }
  if (sampleWords > 0 && sample / sampleWords > 20) {
    return topTenFromWords(buf.toString('latin1').match(/[a-z]+/g) || []);
  }

  // Hash table sized from the input length, grown if it fills past 3/4.
  // Cold-process benchmarks favoured a smaller table for large inputs
  // (less zeroing) but a larger one for small inputs, where tens of
  // thousands of distinct words must not force a rehash.
  let cap = 16384;
  const target = Math.min(262144,
    Math.max(16384, n < 1048576 ? n >> 3 : n >> 4));
  while (cap < target) cap *= 2;
  let mask = cap - 1;
  let keys = new Float64Array(cap);   // packed word keys, 0 = empty slot
  let counts = new Int32Array(cap);   // count per slot
  let occupied = new Int32Array(cap); // slot indexes in insertion order
  let used = 0;
  const longCounts = new Map();

  function grow() {
    const oldKeys = keys, oldCounts = counts, oldOccupied = occupied;
    cap *= 2;
    mask = cap - 1;
    keys = new Float64Array(cap);
    counts = new Int32Array(cap);
    occupied = new Int32Array(cap);
    for (let j = 0; j < used; j++) {
      const oldSlot = oldOccupied[j];
      const key = oldKeys[oldSlot];
      let h = (Math.imul((key | 0) ^ ((key * 2.3283064365386963e-10) | 0),
                         2654435761) >>> 0) & mask;
      while (keys[h] !== 0) h = (h + 1) & mask;
      keys[h] = key;
      counts[h] = oldCounts[oldSlot];
      occupied[j] = h;
    }
  }

  // Scan: skip whitespace (any byte below 'a'), then read one word.
  let i = 0;
  while (i < n) {
    while (i < n && buf[i] < 97) i++;
    if (i >= n) break;
    const start = i;
    let key = 0;
    let len = 0;
    while (i < n) {
      const c = buf[i];
      if (c < 97) break;
      if (len < 11) key = key * 27 + (c - 96);
      len++;
      i++;
    }
    if (len <= 11) {
      key *= POW27[11 - len]; // left-align: numeric order = word order
      let h = (Math.imul((key | 0) ^ ((key * 2.3283064365386963e-10) | 0),
                         2654435761) >>> 0) & mask;
      for (;;) {
        const slotKey = keys[h];
        if (slotKey === key) { counts[h]++; break; }
        if (slotKey === 0) {
          keys[h] = key;
          counts[h] = 1;
          occupied[used++] = h;
          if (used * 4 > cap * 3) grow();
          break;
        }
        h = (h + 1) & mask;
      }
    } else {
      const word = buf.toString('latin1', start, i);
      longCounts.set(word, (longCounts.get(word) | 0) + 1);
    }
  }

  // Select the best ten distinct words in one pass. Entries are
  // [count, packedKey, wordOrNull]; short words compare by packed key,
  // which is word order, so they are decoded only when printed or when
  // a tie must be decided against a long word.
  const best = [];
  for (let j = 0; j < used; j++) {
    const slot = occupied[j];
    const count = counts[slot];
    const key = keys[slot];
    if (best.length === 10) {
      const worst = best[9];
      if (count < worst[0]) continue;
      if (count === worst[0]) {
        if (worst[2] === null) { if (key > worst[1]) continue; }
        else if (decodeKey(key) > worst[2]) continue;
      }
    }
    let pos = best.length < 10 ? best.length : 9;
    while (pos > 0) {
      const entry = best[pos - 1];
      if (entry[0] > count) break;
      if (entry[0] === count) {
        if (entry[2] === null) { if (entry[1] < key) break; }
        else if (entry[2] < decodeKey(key)) break;
      }
      best[pos] = entry;
      pos--;
    }
    best[pos] = [count, key, null];
  }
  for (const [word, count] of longCounts) {
    if (best.length === 10) {
      const worst = best[9];
      if (count < worst[0]) continue;
      if (count === worst[0]) {
        const worstWord = worst[2] === null ? decodeKey(worst[1]) : worst[2];
        if (word > worstWord) continue;
      }
    }
    let pos = best.length < 10 ? best.length : 9;
    while (pos > 0) {
      const entry = best[pos - 1];
      if (entry[0] > count) break;
      if (entry[0] === count) {
        const entryWord = entry[2] === null ? decodeKey(entry[1]) : entry[2];
        if (entryWord < word) break;
      }
      best[pos] = entry;
      pos--;
    }
    best[pos] = [count, 0, word];
  }

  let out = '';
  for (const entry of best) {
    out += (entry[2] === null ? decodeKey(entry[1]) : entry[2]) +
           ' ' + entry[0] + '\n';
  }
  return out;
}

const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = fs.readdirSync(inputDir);
let inputName = names[0];
for (const name of names) {
  if (name.endsWith('.in')) { inputName = name; break; }
}
const answer = solve(fs.readFileSync(inputDir + '/' + inputName));
const outputPath = outputDir + '/' + inputName.replace(/\.in$/, '') + '.out';
try {
  fs.writeFileSync(outputPath, answer);
} catch (err) {
  if (err.code !== 'ENOENT') throw err;
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, answer);
}
