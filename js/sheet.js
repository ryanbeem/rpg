// Character sheets, laid out like the 5th edition character sheet: kept on a
// piece (piece.sheet), edited by the player on their device and by the GM.
// Modifiers, saves, skills, proficiency bonus, initiative and passive
// perception are worked out from the scores, level and proficiency ticks.

export const CONDITIONS = [
  'Blinded', 'Charmed', 'Concentrating', 'Deafened', 'Exhausted', 'Frightened', 'Grappled',
  'Incapacitated', 'Invisible', 'Paralyzed', 'Petrified', 'Poisoned', 'Prone', 'Restrained',
  'Stunned', 'Unconscious',
];

export const ABILITIES = [['str', 'Strength'], ['dex', 'Dexterity'], ['con', 'Constitution'], ['int', 'Intelligence'], ['wis', 'Wisdom'], ['cha', 'Charisma']];

export const SKILLS = [
  ['acrobatics', 'Acrobatics', 'dex'], ['animal', 'Animal Handling', 'wis'], ['arcana', 'Arcana', 'int'],
  ['athletics', 'Athletics', 'str'], ['deception', 'Deception', 'cha'], ['history', 'History', 'int'],
  ['insight', 'Insight', 'wis'], ['intimidation', 'Intimidation', 'cha'], ['investigation', 'Investigation', 'int'],
  ['medicine', 'Medicine', 'wis'], ['nature', 'Nature', 'int'], ['perception', 'Perception', 'wis'],
  ['performance', 'Performance', 'cha'], ['persuasion', 'Persuasion', 'cha'], ['religion', 'Religion', 'int'],
  ['sleight', 'Sleight of Hand', 'dex'], ['stealth', 'Stealth', 'dex'], ['survival', 'Survival', 'wis'],
];

const SPELL_LEVELS = ['Cantrips', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];

export function blankSheet() {
  return {
    cls: '', level: 1, background: '', race: '', alignment: '', xp: 0, playerName: '',
    inspiration: false,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: {}, // ability -> true when proficient
    skills: {}, // skill -> 1 proficient, 2 expertise
    ac: 10, initBonus: 0, speed: 30,
    hp: 10, maxHp: 10, tempHp: 0, hitDice: '1d8', hitDiceLeft: 1,
    deathSaves: { ok: 0, fail: 0 },
    attacks: [{ name: '', bonus: '', damage: '' }, { name: '', bonus: '', damage: '' }, { name: '', bonus: '', damage: '' }],
    attackNotes: '',
    money: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    equipment: '', proficiencies: '', features: '',
    personality: '', ideals: '', bonds: '', flaws: '',
    details: { age: '', height: '', weight: '', eyes: '', skin: '', hair: '', allies: '', faction: '', backstory: '', moreFeatures: '', treasure: '' },
    spells: { cls: '', ability: '', levels: SPELL_LEVELS.map(() => ({ slots: 0, used: 0, list: '' })) },
    conditions: [],
    notes: '',
  };
}

export function withDefaults(sheet) {
  const b = blankSheet();
  const s = sheet || {};
  const out = { ...b, ...s };
  for (const k of ['abilities', 'saves', 'skills', 'deathSaves', 'money', 'details']) out[k] = { ...b[k], ...(s[k] || {}) };
  out.attacks = b.attacks.map((a, i) => ({ ...a, ...(s.attacks?.[i] || {}) }));
  out.spells = { ...b.spells, ...(s.spells || {}), levels: b.spells.levels.map((l, i) => ({ ...l, ...(s.spells?.levels?.[i] || {}) })) };
  out.conditions = [...(s.conditions || [])];
  return out;
}

const modOf = (score) => Math.floor((Number(score) - 10) / 2);
const signed = (n) => (n >= 0 ? `+${n}` : String(n));
export const profBonus = (level) => 2 + Math.floor((Math.max(1, Number(level) || 1) - 1) / 4);

// Numbers worked out from the sheet.
export function derived(s) {
  const pb = profBonus(s.level);
  const mods = Object.fromEntries(ABILITIES.map(([k]) => [k, modOf(s.abilities[k])]));
  const saves = Object.fromEntries(ABILITIES.map(([k]) => [k, mods[k] + (s.saves[k] ? pb : 0)]));
  const skills = Object.fromEntries(SKILLS.map(([k, , ab]) => [k, mods[ab] + pb * (Number(s.skills[k]) || 0)]));
  const spellAb = s.spells.ability;
  return {
    pb, mods, saves, skills,
    init: mods.dex + (Number(s.initBonus) || 0),
    passive: 10 + skills.perception,
    spellDc: spellAb ? 8 + pb + mods[spellAb] : null,
    spellAtk: spellAb ? pb + mods[spellAb] : null,
  };
}

const getPath = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o);
function setPath(o, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  const target = keys.reduce((v, k) => v[k], o);
  target[last] = value;
}

// field helpers for the template
const txt = (path, label, cls = '') => `<label class="${cls}">${label}<input data-p="${path}" type="text"></label>`;
const num = (path, label, cls = 'num') => `<label class="${cls}">${label}<input data-p="${path}" type="number"></label>`;
const area = (path, label, rows = 3) => `<label class="wide">${label}<textarea data-p="${path}" rows="${rows}"></textarea></label>`;

function quickHtml() {
  return `
    <div class="sheet-hp">
      <button type="button" data-hp="-1" title="Lose 1 hit point">−</button>
      ${num('hp', 'HP')}<span class="of">/</span>${num('maxHp', 'Max')}
      <button type="button" data-hp="1" title="Gain 1 hit point">+</button>
      ${num('tempHp', 'Temp')}
      ${num('ac', 'AC')}
    </div>
    <div class="hp-bar"><span></span></div>
    <div class="conditions">
      ${CONDITIONS.map((c) => `<button type="button" class="cond" data-cond="${c}">${c}</button>`).join('')}
    </div>`;
}

function fullHtml() {
  return `
    <div class="sheet-tabs seg" role="tablist">
      <button type="button" data-stab="main" class="on">Main</button>
      <button type="button" data-stab="details">Details</button>
      <button type="button" data-stab="spells">Spells</button>
    </div>

    <section data-spage="main">
      <div class="sheet-grid">
        ${txt('cls', 'Class', 'span2')}${num('level', 'Level')}
        ${txt('race', 'Race', 'span2')}${txt('background', 'Background', 'span2')}
        ${txt('alignment', 'Alignment', 'span2')}${num('xp', 'XP')}
        ${txt('playerName', 'Player', 'span2')}
      </div>
      <div class="sheet-strip">
        <div class="stat"><span>Prof. bonus</span><b data-calc="pb"></b></div>
        <div class="stat"><span>Initiative</span><b data-calc="init"></b></div>
        <div class="stat"><span>Passive Perception</span><b data-calc="passive"></b></div>
        <label class="stat check"><input data-p="inspiration" type="checkbox"> Inspiration</label>
      </div>

      ${quickHtml()}
      <div class="sheet-grid">
        ${num('speed', 'Speed')}${num('initBonus', 'Init. bonus')}
        ${txt('hitDice', 'Hit dice', 'span2')}${num('hitDiceLeft', 'Left')}
        <div class="death"><span>Death saves</span>
          <span>✓ ${[1, 2, 3].map((n) => `<input type="checkbox" data-death="ok" data-n="${n}" aria-label="Success ${n}">`).join('')}</span>
          <span>✗ ${[1, 2, 3].map((n) => `<input type="checkbox" data-death="fail" data-n="${n}" aria-label="Failure ${n}">`).join('')}</span>
        </div>
      </div>

      <div class="abilities">
        ${ABILITIES.map(([k, n]) => `<label title="${n}">${k.toUpperCase()}<input data-p="abilities.${k}" type="number" min="1" max="30"><span class="mod" data-calc="mod.${k}"></span></label>`).join('')}
      </div>

      <div class="sheet-cols">
        <div>
          <h4>Saving throws</h4>
          ${ABILITIES.map(([k, n]) => `<label class="prof"><input type="checkbox" data-p="saves.${k}"><b data-calc="save.${k}"></b> ${n}</label>`).join('')}
        </div>
        <div>
          <h4>Skills</h4>
          ${SKILLS.map(([k, n, ab]) => `<div class="prof"><button type="button" class="pip" data-skill="${k}" title="Not proficient / proficient / expertise"></button><b data-calc="skill.${k}"></b> ${n} <span class="muted">(${ab.slice(0, 3)})</span></div>`).join('')}
        </div>
      </div>

      <h4>Attacks &amp; spellcasting</h4>
      <div class="attacks">
        <span class="muted">Name</span><span class="muted">Atk bonus</span><span class="muted">Damage/type</span>
        ${[0, 1, 2].map((i) => `<input data-p="attacks.${i}.name" type="text"><input data-p="attacks.${i}.bonus" type="text"><input data-p="attacks.${i}.damage" type="text">`).join('')}
      </div>
      ${area('attackNotes', 'More attacks and spellcasting', 2)}

      <h4>Money</h4>
      <div class="money">${['cp', 'sp', 'ep', 'gp', 'pp'].map((c) => num(`money.${c}`, c.toUpperCase())).join('')}</div>
      ${area('equipment', 'Equipment', 4)}
      ${area('proficiencies', 'Other proficiencies &amp; languages', 3)}
      ${area('features', 'Features &amp; traits', 4)}
      ${area('personality', 'Personality traits', 2)}
      ${area('ideals', 'Ideals', 2)}
      ${area('bonds', 'Bonds', 2)}
      ${area('flaws', 'Flaws', 2)}
    </section>

    <section data-spage="details" hidden>
      <div class="sheet-grid">
        ${txt('details.age', 'Age', 'span2')}${txt('details.height', 'Height', 'span2')}${txt('details.weight', 'Weight', 'span2')}
        ${txt('details.eyes', 'Eyes', 'span2')}${txt('details.skin', 'Skin', 'span2')}${txt('details.hair', 'Hair', 'span2')}
      </div>
      ${txt('details.faction', 'Faction / organisation', 'wide')}
      ${area('details.allies', 'Allies &amp; organisations', 3)}
      ${area('details.backstory', 'Character backstory', 6)}
      ${area('details.moreFeatures', 'Additional features &amp; traits', 4)}
      ${area('details.treasure', 'Treasure', 3)}
    </section>

    <section data-spage="spells" hidden>
      <div class="sheet-grid">
        ${txt('spells.cls', 'Spellcasting class', 'span3')}
        <label class="span3">Spellcasting ability
          <select data-p="spells.ability">
            <option value="">—</option>
            ${ABILITIES.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="sheet-strip">
        <div class="stat"><span>Spell save DC</span><b data-calc="spellDc"></b></div>
        <div class="stat"><span>Spell attack bonus</span><b data-calc="spellAtk"></b></div>
      </div>
      ${SPELL_LEVELS.map((name, i) => `
        <div class="spell-level">
          <div class="spell-head"><b>${name}</b>
            ${i ? `<label class="num">Slots<input data-p="spells.levels.${i}.slots" type="number" min="0"></label>
                   <label class="num">Used<input data-p="spells.levels.${i}.used" type="number" min="0"></label>` : ''}
          </div>
          <textarea data-p="spells.levels.${i}.list" rows="${i ? 3 : 2}" placeholder="One spell per line"></textarea>
        </div>`).join('')}
    </section>

    ${area('notes', 'Notes', 3)}`;
}

// Build a sheet form inside `el`. onChange(newSheet) is called on every edit.
// compact: just hit points, AC and conditions. Returns { set(sheet) }.
export function sheetForm(el, onChange, { compact = false } = {}) {
  el.classList.add('sheet');
  el.classList.toggle('compact', compact);
  el.innerHTML = compact ? quickHtml() : fullHtml();

  let sheet = blankSheet();
  const emit = () => { paint(); onChange(structuredClone(sheet)); };

  el.addEventListener('input', (e) => {
    const input = e.target.closest('[data-p]');
    if (!input) return;
    let v = input.value;
    if (input.type === 'checkbox') v = input.checked;
    else if (input.type === 'number') v = Number(v) || 0;
    setPath(sheet, input.dataset.p, v);
    emit();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button, input[data-death]');
    if (!b) return;
    if (b.dataset.hp) {
      sheet.hp = Math.min(sheet.maxHp || Infinity, sheet.hp + Number(b.dataset.hp));
      emit();
    } else if (b.dataset.cond) {
      const c = b.dataset.cond;
      sheet.conditions = sheet.conditions.includes(c) ? sheet.conditions.filter((x) => x !== c) : [...sheet.conditions, c];
      emit();
    } else if (b.dataset.skill) {
      const k = b.dataset.skill;
      sheet.skills[k] = ((Number(sheet.skills[k]) || 0) + 1) % 3;
      emit();
    } else if (b.dataset.death) {
      const n = Number(b.dataset.n);
      const cur = sheet.deathSaves[b.dataset.death];
      sheet.deathSaves[b.dataset.death] = cur >= n ? n - 1 : n;
      emit();
    } else if (b.dataset.stab) {
      for (const t of el.querySelectorAll('[data-stab]')) t.classList.toggle('on', t === b);
      for (const p of el.querySelectorAll('[data-spage]')) p.hidden = p.dataset.spage !== b.dataset.stab;
    }
  });

  function paint() {
    const active = document.activeElement;
    for (const input of el.querySelectorAll('[data-p]')) {
      if (input === active) continue;
      const v = getPath(sheet, input.dataset.p);
      if (input.type === 'checkbox') input.checked = !!v;
      else input.value = v ?? '';
    }
    const d = derived(sheet);
    const calc = {
      pb: signed(d.pb), init: signed(d.init), passive: d.passive,
      spellDc: d.spellDc ?? '—', spellAtk: d.spellAtk == null ? '—' : signed(d.spellAtk),
    };
    for (const [k] of ABILITIES) { calc[`mod.${k}`] = signed(d.mods[k]); calc[`save.${k}`] = signed(d.saves[k]); }
    for (const [k] of SKILLS) calc[`skill.${k}`] = signed(d.skills[k]);
    for (const out of el.querySelectorAll('[data-calc]')) out.textContent = calc[out.dataset.calc] ?? '';
    for (const b of el.querySelectorAll('[data-skill]')) b.dataset.level = Number(sheet.skills[b.dataset.skill]) || 0;
    for (const b of el.querySelectorAll('[data-cond]')) b.classList.toggle('on', sheet.conditions.includes(b.dataset.cond));
    for (const box of el.querySelectorAll('[data-death]')) box.checked = sheet.deathSaves[box.dataset.death] >= Number(box.dataset.n);
    const pct = sheet.maxHp > 0 ? Math.max(0, Math.min(1, sheet.hp / sheet.maxHp)) : 0;
    const bar = el.querySelector('.hp-bar span');
    bar.style.width = `${pct * 100}%`;
    bar.className = pct <= 0.25 ? 'low' : pct <= 0.5 ? 'mid' : '';
  }

  return {
    set(s) {
      sheet = withDefaults(s);
      paint();
    },
  };
}

// One line for lists: "HP 7/12 · AC 15 · Prone, Poisoned"
export function sheetSummary(sheet) {
  if (!sheet) return '';
  const parts = [`HP ${sheet.hp}/${sheet.maxHp}`, `AC ${sheet.ac}`];
  if (sheet.conditions?.length) parts.push(sheet.conditions.join(', '));
  return parts.join(' · ');
}
