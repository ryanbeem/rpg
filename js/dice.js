// Dice: parse and roll expressions like "d20", "2d6+3", "4d6kh3", "1d8+1d6-1".
//   NdS ...... roll N dice with S sides (N defaults to 1)
//   khK / klK  keep the highest / lowest K of them (2d20kh1 = advantage)
//   +/- n ..... add or subtract a number

function randInt(sides) {
  // unbiased random 1..sides using the browser's crypto source
  const max = Math.floor(0x100000000 / sides) * sides;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= max);
  return (buf[0] % sides) + 1;
}

export function parseDice(text) {
  const src = text.replace(/\s+/g, '').toLowerCase();
  if (!src) throw new Error('Type something to roll, like 2d6+3');
  const terms = [];
  const re = /([+-])?(?:(\d*)d(\d+)(?:(kh|kl)(\d+))?|(\d+))/gy;
  let m;
  let pos = 0;
  while (pos < src.length) {
    re.lastIndex = pos;
    m = re.exec(src);
    if (!m || m[0] === '') throw new Error(`Can't read "${text}". Try something like 2d6+3 or d20.`);
    const sign = m[1] === '-' ? -1 : 1;
    if (terms.length && !m[1]) throw new Error(`Can't read "${text}". Put + or - between parts.`);
    if (m[3]) {
      const count = m[2] === '' ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (count < 1 || count > 100) throw new Error('Roll between 1 and 100 dice at a time');
      if (sides < 2 || sides > 1000) throw new Error('Dice need between 2 and 1000 sides');
      const keep = m[4] ? { mode: m[4], n: Math.max(1, Math.min(count, Number(m[5]))) } : null;
      terms.push({ type: 'dice', sign, count, sides, keep });
    } else {
      terms.push({ type: 'num', sign, value: Number(m[6]) });
    }
    pos = re.lastIndex;
  }
  return terms;
}

export function roll(text) {
  const terms = parseDice(text);
  let total = 0;
  const parts = [];
  for (const t of terms) {
    if (t.type === 'num') {
      total += t.sign * t.value;
      parts.push({ sign: t.sign, value: t.value });
      continue;
    }
    const rolls = Array.from({ length: t.count }, () => randInt(t.sides));
    let kept = rolls.map((_, i) => i);
    if (t.keep) {
      kept = [...kept].sort((a, b) => (t.keep.mode === 'kh' ? rolls[b] - rolls[a] : rolls[a] - rolls[b])).slice(0, t.keep.n);
    }
    const keptSet = new Set(kept);
    const sum = rolls.reduce((s, v, i) => s + (keptSet.has(i) ? v : 0), 0);
    total += t.sign * sum;
    parts.push({ sign: t.sign, sides: t.sides, rolls, kept: keptSet });
  }
  return { text, total, parts };
}

// "2d6+3" result as HTML, with dropped dice struck through and natural
// highs and lows on d20s marked.
export function describe(result, esc) {
  return result.parts.map((p, i) => {
    const sign = i === 0 ? (p.sign < 0 ? '−' : '') : (p.sign < 0 ? ' − ' : ' + ');
    if (p.value !== undefined) return `${sign}${p.value}`;
    const dice = p.rolls.map((v, j) => {
      const cls = [!p.kept.has(j) && 'dropped', p.sides === 20 && v === 20 && 'crit', p.sides === 20 && v === 1 && 'fumble'].filter(Boolean).join(' ');
      return `<span class="die ${cls}">${esc(String(v))}</span>`;
    }).join('');
    return `${sign}<span class="dice-group" title="d${p.sides}">${dice}</span>`;
  }).join('');
}
