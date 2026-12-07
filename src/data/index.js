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
  p.canon = p.canon || 'protestant66'; // 'protestant66' | 'catholic73'
  p.catholicName = CATHOLIC_NAMES[p.id] || p.name;
  PERSON_MAP.set(p.id, p);
});

// Populate bidirectional children, legalChildren, spouses, kin
PEOPLE.forEach((p) => {
  p.parents.forEach((pid) => {
    const parent = PERSON_MAP.get(pid);
    if (parent && !parent.children.includes(p.id)) {
      parent.children.push(p.id);
    }
  });
  p.legalParents.forEach((pid) => {
    const parent = PERSON_MAP.get(pid);
    if (parent && !parent.legalChildren.includes(p.id)) {
      parent.legalChildren.push(p.id);
    }
  });
  p.spouses.forEach((sid) => {
    const sp = PERSON_MAP.get(sid);
    if (sp && !sp.spouses.includes(p.id)) {
      sp.spouses.push(p.id);
    }
  });
  p.kin.forEach((kid) => {
    const k = PERSON_MAP.get(kid);
    if (k && !k.kin.includes(p.id)) {
      k.kin.push(p.id);
    }
  });
});

// Build deduplicated typed edge list: blood | legal | spouse | kin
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

// Helper: piecewise chronological mapping from historical year to [-76, +76]
function yearToTimelineX(year) {
  const anchors = [
    [-4000, -76],
    [-2944, -58],
    [-2000, -40],
    [-1500, -24],
    [-1050, -6],
    [-720, 20],
    [-586, 33],
    [-167, 45],
    [-50, 56],
    [65, 76],
  ];
  if (year <= anchors[0][0]) return anchors[0][1];
  if (year >= anchors[anchors.length - 1][0]) return anchors[anchors.length - 1][1];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [y0, x0] = anchors[i];
    const [y1, x1] = anchors[i + 1];
    if (year >= y0 && year <= y1) {
      const t = (year - y0) / (y1 - y0);
      return x0 + t * (x1 - x0);
    }
  }
  return 0;
}

// Compute 3D coordinates for all 3 layouts: terrain, radial, timeline
const eraIndexMap = new Map(ERAS.map((e, i) => [e.id, i]));
const houseOrder = Object.keys(HOUSES);
const houseIndexMap = new Map(houseOrder.map((h, i) => [h, i]));

const eraHouseBuckets = new Map();
PEOPLE.forEach((p) => {
  const key = `${p.era}::${p.house}`;
  if (!eraHouseBuckets.has(key)) eraHouseBuckets.set(key, []);
  eraHouseBuckets.get(key).push(p);
});

eraHouseBuckets.forEach((bucket) => {
  bucket.sort((a, b) => a.year - b.year);
  const count = bucket.length;
  const cols = count <= 3 ? count : Math.min(4, Math.ceil(Math.sqrt(count * 1.4)));
  const rows = Math.ceil(count / cols);

  bucket.forEach((p, idx) => {
    const era = ERAS[eraIndexMap.get(p.era) ?? 0];
    const house = HOUSES[p.house] || HOUSES.messiah;

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const dx = (col - (cols - 1) / 2) * 5.2;
    const dz = (row - (rows - 1) / 2) * 4.4;

    const baseY = p.house === 'messiah' ? 3.8 : p.tier === 1 ? 2.6 : p.tier === 2 ? 1.5 : 0.7;
    const tierBoost = p.id === 'jesus' ? 2.6 : p.id === 'adam' || p.id === 'abraham' || p.id === 'david' ? 1.4 : 0;

    p.posTerrain = {
      x: house.x + dx,
      y: baseY + tierBoost,
      z: era.z + dz,
    };

    const eIdx = eraIndexMap.get(p.era) ?? 0;
    const hIdx = houseIndexMap.get(p.house) ?? 0;
    const sectorAngle = (hIdx / houseOrder.length) * Math.PI * 2 - Math.PI / 2;
    const spreadAngle = (col - (cols - 1) / 2) * 0.13;
    const radius = 10 + eIdx * 10.5 + row * 2.8;
    const angle = sectorAngle + spreadAngle;
    p.posRadial = {
      x: Math.cos(angle) * radius,
      y: (6 - eIdx) * 1.1 + baseY * 0.7 + tierBoost,
      z: Math.sin(angle) * radius,
    };

    const laneZ = (hIdx - (houseOrder.length - 1) / 2) * 8.8;
    const jitterZ = ((idx % 3) - 1) * 2.1;
    p.posTimeline = {
      x: yearToTimelineX(p.year),
      y: baseY + tierBoost * 0.8,
      z: laneZ + jitterZ,
    };
  });
});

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

// Shortest genealogical connection path (BFS across all relationship edges)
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

export function bskoreaUrl(person) {
  if (!person?.bskorea) return 'https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=gen&chap=1';
  const { book, chap } = person.bskorea;
  return `https://www.bskorea.or.kr/bible/korbibReadpage.php?version=GAE&book=${book}&chap=${chap}`;
}
