import { ERAS, HOUSES, LINEAGES, CATHOLIC_NAMES } from './lineages.js';
import { PEOPLE_OT_EARLY } from './people_ot_early.js';
import { PEOPLE_OT_KINGS } from './people_ot_kings.js';
import { PEOPLE_NT } from './people_nt.js';
import { PEOPLE_EXTRA } from './people_extra.js';

export { ERAS, HOUSES, LINEAGES, CATHOLIC_NAMES };

export const PEOPLE = [
  ...PEOPLE_OT_EARLY,
  ...PEOPLE_OT_KINGS,
  ...PEOPLE_NT,
  ...PEOPLE_EXTRA,
];

export const PERSON_MAP = new Map();
PEOPLE.forEach((p) => {
  p.children = [];
  p.legalChildren = [];
  p.parents = p.parents ? [...p.parents] : [];
  p.legalParents = p.legalParents ? [...p.legalParents] : [];
  p.spouses = p.spouses ? [...p.spouses] : [];
  p.kin = p.kin ? [...p.kin] : [];
  p.aliases = p.aliases ? [...p.aliases] : [];
  p.canon = p.canon || 'protestant66';
  p.catholicName = CATHOLIC_NAMES[p.id] || p.name;
  PERSON_MAP.set(p.id, p);
});

// Bidirectional links
PEOPLE.forEach((p) => {
  p.parents.forEach((pid) => {
    const parent = PERSON_MAP.get(pid);
    if (parent && !parent.children.includes(p.id)) parent.children.push(p.id);
  });
  p.legalParents.forEach((pid) => {
    const parent = PERSON_MAP.get(pid);
    if (parent && !parent.legalChildren.includes(p.id)) parent.legalChildren.push(p.id);
  });
  p.spouses.forEach((sid) => {
    const sp = PERSON_MAP.get(sid);
    if (sp && !sp.spouses.includes(p.id)) sp.spouses.push(p.id);
  });
  p.kin.forEach((kid) => {
    const k = PERSON_MAP.get(kid);
    if (k && !k.kin.includes(p.id)) k.kin.push(p.id);
  });
});

// Deduplicated typed edge list: blood | legal | spouse | kin
export const EDGES = [];
const seenSpouse = new Set();
const seenKin = new Set();

PEOPLE.forEach((p) => {
  p.parents.forEach((pid) => {
    if (PERSON_MAP.has(pid)) {
      EDGES.push({
        from: pid,
        to: p.id,
        type: 'blood',
        isMessiah:
          p.lineages.includes('messiah') &&
          PERSON_MAP.get(pid).lineages.includes('messiah'),
      });
    }
  });
  p.legalParents.forEach((pid) => {
    if (PERSON_MAP.has(pid)) {
      EDGES.push({
        from: pid,
        to: p.id,
        type: 'legal',
        isMessiah:
          p.lineages.includes('messiah') &&
          PERSON_MAP.get(pid).lineages.includes('messiah'),
      });
    }
  });
  p.spouses.forEach((sid) => {
    if (!PERSON_MAP.has(sid)) return;
    const key = [p.id, sid].sort().join('--');
    if (!seenSpouse.has(key)) {
      seenSpouse.add(key);
      EDGES.push({ from: p.id, to: sid, type: 'spouse', isMessiah: false });
    }
  });
  p.kin.forEach((kid) => {
    if (!PERSON_MAP.has(kid)) return;
    const key = [p.id, kid].sort().join('--');
    if (!seenKin.has(key)) {
      seenKin.add(key);
      EDGES.push({ from: p.id, to: kid, type: 'kin', isMessiah: false });
    }
  });
});

// Role category icon & badge helper for 3D Museum Plaques
export function getRoleBadge(p) {
  if (p.id === 'jesus') return { icon: '✝', label: '메시아' };
  const r = p.role || '';
  if (r.includes('왕') || r.includes('여왕') || r.includes('분봉왕') || r.includes('왕비') || r.includes('왕후')) {
    return { icon: '♛', label: '왕가' };
  }
  if (r.includes('대제사장') || r.includes('제사장')) return { icon: '✦', label: '제사장' };
  if (r.includes('선지자')) return { icon: '◈', label: '선지자' };
  if (r.includes('사도') || r.includes('12제자')) return { icon: '★', label: '사도' };
  if (r.includes('사사')) return { icon: '⚔', label: '사사' };
  if (r.includes('지파')) return { icon: '❖', label: '지파' };
  if (r.includes('족장') || r.includes('시조')) return { icon: '🌿', label: '족장' };
  return { icon: '•', label: HOUSES[p.house]?.label?.split(' ')[0] || '인물' };
}

/**
 * Computes ZERO-OVERLAP 3D plaque coordinates for any active subset of people & layout mode!
 * Card footprint is ~7.4w × 3.8h, so we enforce >= 9.4 X-spacing and >= 9.6 Z-spacing everywhere.
 */
const ERA_INDEX = new Map(ERAS.map((e, i) => [e.id, i]));
const HOUSE_ORDER = [
  'cain', 'saul', 'levi', 'judah_kings', 'messiah',
  'tribes', 'israel_kings', 'hasmonean', 'nations', 'herod', 'apostles',
];
const HOUSE_RANK = new Map(HOUSE_ORDER.map((h, i) => [h, i]));

export function computeLayoutPositions(activeIds, layoutMode = 'tree', elevScale = 1.0) {
  const activePeople = [...activeIds]
    .map((id) => PERSON_MAP.get(id))
    .filter(Boolean);

  const positions = new Map();
  const terraceMeta = []; // For rendering sculpted era steps in the 3D scene

  if (layoutMode === 'radial') {
    // Clean non-overlapping concentric rings grouped by era (radius) and house (sector)
    const byEra = new Map();
    activePeople.forEach((p) => {
      const ei = ERA_INDEX.get(p.era) ?? 0;
      if (!byEra.has(ei)) byEra.set(ei, []);
      byEra.get(ei).push(p);
    });

    let curRadius = 14;
    const sortedEras = [...byEra.keys()].sort((a, b) => a - b);
    sortedEras.forEach((ei) => {
      const list = byEra.get(ei).sort(
        (a, b) =>
          (HOUSE_RANK.get(a.house) ?? 5) - (HOUSE_RANK.get(b.house) ?? 5) ||
          a.year - b.year
      );
      // Ensure circumference has enough room for 10.5 units per plaque!
      const minR = (list.length * 10.6) / (Math.PI * 2);
      const r = Math.max(curRadius, minR);
      const y = (sortedEras.length - sortedEras.indexOf(ei)) * 1.4 * elevScale;

      terraceMeta.push({ era: ERAS[ei], radius: r, y });

      list.forEach((p, idx) => {
        const angle = (idx / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
        const boost = p.house === 'messiah' ? 1.2 * elevScale : 0;
        positions.set(p.id, {
          x: Math.cos(angle) * r,
          y: y + boost,
          z: Math.sin(angle) * r,
        });
      });
      curRadius = r + 15.5;
    });
    return { positions, terraceMeta };
  }

  if (layoutMode === 'timeline') {
    // Chronological columns (X = Era/Time band) × House Lanes (Z), zero overlap guaranteed!
    const byHouse = new Map();
    activePeople.forEach((p) => {
      if (!byHouse.has(p.house)) byHouse.set(p.house, []);
      byHouse.get(p.house).push(p);
    });
    const activeHouses = [...byHouse.keys()].sort(
      (a, b) => (HOUSE_RANK.get(a) ?? 5) - (HOUSE_RANK.get(b) ?? 5)
    );

    // Assign each person a non-overlapping X slot sorted by year within their house lane
    activeHouses.forEach((hKey, hIdx) => {
      const list = byHouse.get(hKey).sort((a, b) => a.year - b.year);
      const zLane = (hIdx - (activeHouses.length - 1) / 2) * 12.0;
      const baseY = (hKey === 'messiah' ? 2.2 : 0.8) * elevScale;

      terraceMeta.push({
        label: HOUSES[hKey]?.label || hKey,
        color: HOUSES[hKey]?.color || '#e5b96f',
        z: zLane,
        y: baseY,
      });

      // Map year to base X, then push apart to guarantee >= 10.2 units spacing
      const rawXs = list.map((p) => {
        const ei = ERA_INDEX.get(p.era) ?? 0;
        return (ei - 3) * 32 + ((p.year % 200) / 200) * 6;
      });
      for (let i = 1; i < rawXs.length; i++) {
        if (rawXs[i] < rawXs[i - 1] + 10.2) {
          rawXs[i] = rawXs[i - 1] + 10.2;
        }
      }
      // Center each lane gently around its median
      const mid = rawXs.length ? (rawXs[0] + rawXs[rawXs.length - 1]) / 2 : 0;
      list.forEach((p, i) => {
        const boost = p.tier === 1 ? 0.9 * elevScale : 0;
        positions.set(p.id, {
          x: rawXs[i] - mid * 0.35,
          y: baseY + boost,
          z: zLane,
        });
      });
    });
    return { positions, terraceMeta };
  }

  // DEFAULT: 'tree' — Stepped Museum Genealogy Terraces (Z = Generational Rows per Era, X = Clean Non-Overlapping Family Columns)
  const byEra = new Map();
  activePeople.forEach((p) => {
    const ei = ERA_INDEX.get(p.era) ?? 0;
    if (!byEra.has(ei)) byEra.set(ei, []);
    byEra.get(ei).push(p);
  });

  const sortedEras = [...byEra.keys()].sort((a, b) => a - b);
  let curZ = 0;

  // Compute topological generation depth within the active set so parents ALWAYS sit above children
  const depthMap = new Map();
  const getDepth = (id, stack = new Set()) => {
    if (depthMap.has(id)) return depthMap.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    const p = PERSON_MAP.get(id);
    if (!p) return 0;
    const activeParents = [...p.parents, ...p.legalParents].filter((pid) => activeIds.has(pid));
    let d = 0;
    activeParents.forEach((pid) => {
      const pp = PERSON_MAP.get(pid);
      if (pp && pp.era === p.era) {
        d = Math.max(d, getDepth(pid, stack) + 1);
      }
    });
    depthMap.set(id, d);
    return d;
  };
  activePeople.forEach((p) => getDepth(p.id));

  const ROW_Z_STEP = 10.6;
  const ERA_GAP = 8.5;
  const COL_X_STEP = 9.8;
  const MAX_PER_ROW = 9;

  const rawRecords = [];

  sortedEras.forEach((ei, eraOrderIdx) => {
    const eraStartZ = curZ;
    const list = byEra.get(ei);
    // Group by local generation depth within this era
    const byGen = new Map();
    list.forEach((p) => {
      const g = depthMap.get(p.id) ?? 0;
      if (!byGen.has(g)) byGen.set(g, []);
      byGen.get(g).push(p);
    });

    const genKeys = [...byGen.keys()].sort((a, b) => a - b);
    const terraceY = (sortedEras.length - 1 - eraOrderIdx) * 1.55 * elevScale;

    genKeys.forEach((g) => {
      // Sort within generation row by House column order, then year, keeping spouses adjacent!
      const rowPeople = byGen.get(g).sort(
        (a, b) =>
          (HOUSE_RANK.get(a.house) ?? 5) - (HOUSE_RANK.get(b.house) ?? 5) ||
          a.year - b.year
      );

      // Wrap wide rows cleanly into sub-rows of MAX_PER_ROW so the tree stays compact & readable
      for (let start = 0; start < rowPeople.length; start += MAX_PER_ROW) {
        const chunk = rowPeople.slice(start, start + MAX_PER_ROW);
        const totalW = (chunk.length - 1) * COL_X_STEP;
        chunk.forEach((p, idx) => {
          const x = -totalW / 2 + idx * COL_X_STEP;
          const messiahLift = p.house === 'messiah' ? 1.15 * elevScale : 0;
          const jesusLift = p.id === 'jesus' ? 1.2 * elevScale : 0;
          rawRecords.push({
            id: p.id,
            x,
            y: terraceY + messiahLift + jesusLift,
            z: curZ,
          });
        });
        curZ += ROW_Z_STEP;
      }
    });

    const eraEndZ = curZ - ROW_Z_STEP;
    terraceMeta.push({
      era: ERAS[ei],
      zStart: eraStartZ - 4.6,
      zEnd: eraEndZ + 4.6,
      zCenter: (eraStartZ + eraEndZ) / 2,
      y: terraceY,
    });
    curZ += ERA_GAP;
  });

  // Center entire tree around Z = 0
  const zOffset = rawRecords.length ? (rawRecords[0].z + rawRecords[rawRecords.length - 1].z) / 2 : 0;
  rawRecords.forEach((r) => {
    positions.set(r.id, { x: r.x, y: r.y, z: r.z - zOffset });
  });
  terraceMeta.forEach((t) => {
    t.zStart -= zOffset;
    t.zEnd -= zOffset;
    t.zCenter -= zOffset;
  });

  return { positions, terraceMeta };
}

export function getDisplayName(person, translation = 'krv') {
  if (!person) return '';
  return translation === 'catholic' ? person.catholicName || person.name : person.name;
}

export function isInCanon(person, canonMode = '66') {
  if (!person) return false;
  if (canonMode === '73') return true;
  return person.canon !== 'catholic73';
}

export function getAncestors(id, maxDepth = 50) {
  const result = new Set();
  const queue = [{ id, depth: 0 }];
  while (queue.length) {
    const { id: cur, depth } = queue.shift();
    if (depth >= maxDepth) continue;
    const p = PERSON_MAP.get(cur);
    if (!p) continue;
    [...p.parents, ...p.legalParents].forEach((pid) => {
      if (!result.has(pid)) {
        result.add(pid);
        queue.push({ id: pid, depth: depth + 1 });
      }
    });
  }
  return result;
}

export function getDescendants(id, maxDepth = 50) {
  const result = new Set();
  const queue = [{ id, depth: 0 }];
  while (queue.length) {
    const { id: cur, depth } = queue.shift();
    if (depth >= maxDepth) continue;
    const p = PERSON_MAP.get(cur);
    if (!p) continue;
    [...p.children, ...p.legalChildren].forEach((cid) => {
      if (!result.has(cid)) {
        result.add(cid);
        queue.push({ id: cid, depth: depth + 1 });
      }
    });
  }
  return result;
}

export function findShortestPath(startId, endId, canonMode = '73') {
  if (!PERSON_MAP.has(startId) || !PERSON_MAP.has(endId)) return null;
  if (startId === endId) return [startId];

  const visited = new Set([startId]);
  const parentTrace = new Map();
  const queue = [startId];

  while (queue.length) {
    const cur = queue.shift();
    const p = PERSON_MAP.get(cur);
    if (!p) continue;
    const neighbors = [
      ...p.parents,
      ...p.legalParents,
      ...p.children,
      ...p.legalChildren,
      ...p.spouses,
      ...p.kin,
    ];
    for (const nxt of neighbors) {
      if (visited.has(nxt)) continue;
      const np = PERSON_MAP.get(nxt);
      if (!np || !isInCanon(np, canonMode)) continue;
      visited.add(nxt);
      parentTrace.set(nxt, cur);
      if (nxt === endId) {
        const path = [endId];
        let step = endId;
        while (parentTrace.has(step)) {
          step = parentTrace.get(step);
          path.unshift(step);
        }
        return path;
      }
      queue.push(nxt);
    }
  }
  return null;
}

export function formatYear(year) {
  if (year < 0) return `약 BC ${Math.abs(year)}년`;
  if (year === 0) return 'AD 1년경';
  return `약 AD ${year}년`;
}

export function formatYearShort(year) {
  if (year < 0) return `BC ${Math.abs(year)}`;
  if (year === 0) return 'AD 1';
  return `AD ${year}`;
}

export function bskoreaUrl(person) {
  if (!person?.bskorea) return 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=gen&chap=1';
  const { book, chap } = person.bskorea;
  return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=${book}&chap=${chap}`;
}
