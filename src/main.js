import {
  PEOPLE,
  PERSON_MAP,
  LINEAGES,
  HOUSES,
  ERAS,
  formatYear,
  bskoreaUrl,
  getAncestors,
  getDescendants,
  getDisplayName,
  isInCanon,
  findShortestPath,
} from './data/index.js';
import { GenealogyScene } from './scene/GenealogyScene.js';

const eraMap = new Map(ERAS.map((e) => [e.id, e]));

const state = {
  lineageId: 'all',
  selectedId: 'jesus',
  houseFilter: 'all',
  translation: 'krv', // 'krv' | 'catholic'
  canonMode: '66', // '66' | '73'
  playing: false,
  speed: 1,
  tourIdx: 0,
  tourTimer: null,
  tourOrbFrame: null,
};

const els = {
  tabs: document.getElementById('tabs'),
  canvasHost: document.getElementById('canvasHost'),
  regionLayer: document.getElementById('regionLayer'),
  labelLayer: document.getElementById('labelLayer'),
  heroEyebrow: document.getElementById('heroEyebrow'),
  heroTitle: document.getElementById('heroTitle'),
  heroMeta: document.getElementById('heroMeta'),
  lineageHead: document.getElementById('lineageHead'),
  personDetail: document.getElementById('personDetail'),
  houseChips: document.getElementById('houseChips'),
  listCount: document.getElementById('listCount'),
  personList: document.getElementById('personList'),
  scrubber: document.getElementById('scrubber'),
  tourCounter: document.getElementById('tourCounter'),
  btnFit: document.getElementById('btnFit'),
  btnViewMode: document.getElementById('btnViewMode'),
  btnOrig: document.getElementById('btnOrig'),
  btnRegions: document.getElementById('btnRegions'),
  btnPrev: document.getElementById('btnPrev'),
  btnPlay: document.getElementById('btnPlay'),
  btnNext: document.getElementById('btnNext'),
  btnSpeed: document.getElementById('btnSpeed'),
  searchInput: document.getElementById('searchInput'),
  btnClearSearch: document.getElementById('btnClearSearch'),
  searchResults: document.getElementById('searchResults'),
  btnPathToggle: document.getElementById('btnPathToggle'),
  pathFinder: document.getElementById('pathFinder'),
  pfFrom: document.getElementById('pfFrom'),
  pfTo: document.getElementById('pfTo'),
  pfResult: document.getElementById('pfResult'),
  btnPathClear: document.getElementById('btnPathClear'),
  btnInstall: document.getElementById('btnInstall'),
  btnSources: document.getElementById('btnSources'),
  btnHelp: document.getElementById('btnHelp'),
  dlgInstall: document.getElementById('dlgInstall'),
  dlgSources: document.getElementById('dlgSources'),
  dlgHelp: document.getElementById('dlgHelp'),
  btnNativeInstall: document.getElementById('btnNativeInstall'),
  btnDownloadShortcut: document.getElementById('btnDownloadShortcut'),
  btnCopyLink: document.getElementById('btnCopyLink'),
  installStatus: document.getElementById('installStatus'),
};

const scene = new GenealogyScene(
  els.canvasHost,
  els.labelLayer,
  els.regionLayer,
  {
    onSelectPerson: (id) => {
      stopTour();
      clearPathHighlight();
      selectPerson(id, true);
    },
  }
);

function pName(p) {
  return getDisplayName(p, state.translation);
}

function getLineage(id = state.lineageId) {
  return LINEAGES.find((l) => l.id === id) || LINEAGES[0];
}

function getLineagePeople(lineage) {
  const list = PEOPLE.filter(
    (p) =>
      isInCanon(p, state.canonMode) &&
      (lineage.id === 'all' || p.lineages.includes(lineage.id))
  );
  return list.sort((a, b) => a.year - b.year);
}

// ===== RENDER TOP TABS =====
function renderTabs() {
  els.tabs.innerHTML = '';
  LINEAGES.forEach((lin) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tab-btn${lin.id === state.lineageId ? ' active' : ''}`;
    btn.style.setProperty('--c', lin.color);
    btn.innerHTML = `
      <span class="tab-dot"></span>
      <span>${lin.short}</span>
      <span class="tab-sub">${lin.sub}</span>
    `;
    btn.addEventListener('click', () => setLineage(lin.id));
    els.tabs.appendChild(btn);
  });
}

// ===== SET ACTIVE LINEAGE =====
function setLineage(id, keepSelected = false) {
  stopTour();
  clearPathHighlight(false);
  state.lineageId = id;
  state.houseFilter = 'all';
  const lin = getLineage(id);
  document.documentElement.style.setProperty('--j', lin.color);

  els.heroEyebrow.textContent = lin.eyebrow;
  els.heroTitle.textContent = lin.title;
  els.heroMeta.textContent = lin.scripture;

  renderTabs();
  renderLineageHead(lin);
  renderHouseChips(lin);
  renderPersonList(lin);
  renderScrubber(lin);

  scene.setLineage(lin);

  const curP = PERSON_MAP.get(state.selectedId);
  if (
    !keepSelected ||
    !curP ||
    !isInCanon(curP, state.canonMode) ||
    (id !== 'all' && !curP.lineages.includes(id))
  ) {
    const defaultId =
      id === 'all'
        ? 'jesus'
        : lin.tourIds.find((tid) => isInCanon(PERSON_MAP.get(tid), state.canonMode)) ||
          getLineagePeople(lin)[0]?.id ||
          'adam';
    selectPerson(defaultId, false);
  } else {
    selectPerson(state.selectedId, false);
  }
}

function renderLineageHead(lin) {
  const people = getLineagePeople(lin);
  const houseSet = new Set(people.map((p) => p.house));
  const eraSet = new Set(people.map((p) => p.era));

  els.lineageHead.innerHTML = `
    <div class="lh-eyebrow">${lin.eyebrow}</div>
    <h2 class="lh-title">${lin.title}</h2>
    <p class="lh-summary">${lin.summary}</p>
    <div class="kpi-grid">
      <div class="kpi">
        <span class="kpi-val">${people.length}명</span>
        <span class="kpi-lbl">수록 인물 (${state.canonMode}권)</span>
      </div>
      <div class="kpi">
        <span class="kpi-val">${houseSet.size}가문</span>
        <span class="kpi-lbl">분류 가문·지파</span>
      </div>
      <div class="kpi">
        <span class="kpi-val">${eraSet.size}시대</span>
        <span class="kpi-lbl">구속사 구간</span>
      </div>
    </div>
    <div class="word-card">
      <div class="wc-top">
        <span class="wc-tag">원어 한 단어</span>
      </div>
      <div>
        <span class="wc-orig">${lin.word.orig}</span>
        <span class="wc-pron">${lin.word.pron}</span>
      </div>
      <span class="wc-mean">${lin.word.meaning}</span>
      <p class="wc-note">${lin.word.note}</p>
    </div>
  `;
}

function renderHouseChips(lin) {
  const people = getLineagePeople(lin);
  const counts = new Map();
  people.forEach((p) => counts.set(p.house, (counts.get(p.house) || 0) + 1));

  els.houseChips.innerHTML = '';
  const allBtn = document.createElement('button');
  allBtn.type = 'button';
  allBtn.className = `h-chip${state.houseFilter === 'all' ? ' active' : ''}`;
  allBtn.innerHTML = `전체 (${people.length})`;
  allBtn.addEventListener('click', () => {
    state.houseFilter = 'all';
    renderHouseChips(lin);
    renderPersonList(lin);
  });
  els.houseChips.appendChild(allBtn);

  Object.entries(HOUSES).forEach(([key, h]) => {
    const cnt = counts.get(key);
    if (!cnt) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `h-chip${state.houseFilter === key ? ' active' : ''}`;
    btn.style.setProperty('--hc', h.color);
    btn.innerHTML = `<i></i>${h.label} (${cnt})`;
    btn.addEventListener('click', () => {
      state.houseFilter = key;
      renderHouseChips(lin);
      renderPersonList(lin);
    });
    els.houseChips.appendChild(btn);
  });
}

function renderPersonList(lin) {
  let people = getLineagePeople(lin);
  if (state.houseFilter !== 'all') {
    people = people.filter((p) => p.house === state.houseFilter);
  }
  els.listCount.textContent = `${people.length}명`;
  els.personList.innerHTML = '';

  people.forEach((p, idx) => {
    const li = document.createElement('li');
    li.className = 'pl-item';
    const hc = HOUSES[p.house]?.color || lin.color;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pl-btn${p.id === state.selectedId ? ' active' : ''}`;
    btn.dataset.id = p.id;
    btn.style.setProperty('--hc', hc);
    btn.innerHTML = `
      <span class="pl-num">${idx + 1}</span>
      <div class="pl-info">
        <div class="pl-name">${pName(p)} <span class="pl-year">${formatYear(p.year)}</span></div>
        <div class="pl-sub">${p.role} · ${p.ref}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      stopTour();
      clearPathHighlight();
      selectPerson(p.id, true);
    });
    li.appendChild(btn);
    els.personList.appendChild(li);
  });
}

// ===== SELECT PERSON & DETAIL CARD =====
function selectPerson(id, shouldFly = true) {
  const p = PERSON_MAP.get(id);
  if (!p) return;
  state.selectedId = id;

  const lin = getLineage();
  const validTour = lin.tourIds.filter((tid) => isInCanon(PERSON_MAP.get(tid), state.canonMode));
  const idx = validTour.indexOf(id);
  if (idx >= 0) state.tourIdx = idx;

  scene.selectPerson(id, shouldFly);
  renderPersonDetail(p);
  updateListHighlight();
  updateScrubberHighlight();
}

function renderPersonDetail(p) {
  const house = HOUSES[p.house];
  const era = eraMap.get(p.era);
  const ancCount = getAncestors(p.id).size;
  const descCount = getDescendants(p.id).size;

  const chipGroup = (label, ids) => {
    const valid = ids
      .map((i) => PERSON_MAP.get(i))
      .filter((x) => x && isInCanon(x, state.canonMode));
    if (!valid.length) return '';
    return `
      <div class="rel-block">
        <div class="rel-lbl">${label}</div>
        <div class="rel-chips">
          ${valid
            .map(
              (x) =>
                `<button type="button" class="rel-chip" data-jump="${x.id}">${pName(x)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;
  };

  const otherLineages = LINEAGES.filter(
    (l) => l.id !== 'all' && l.id !== state.lineageId && p.lineages.includes(l.id)
  );

  const altNameNote =
    p.catholicName && p.catholicName !== p.name
      ? state.translation === 'krv'
        ? `가톨릭: ${p.catholicName}`
        : `개역개정: ${p.name}`
      : '';

  const aliasLine = [
    ...(p.aliases || []),
    altNameNote,
  ].filter(Boolean);

  els.personDetail.innerHTML = `
    <div class="pd-badges">
      <span class="pd-pill accent">${house?.label || '성경 인물'}</span>
      <span class="pd-pill">${era?.label || ''}</span>
      <span class="pd-pill">${formatYear(p.year)}</span>
      <span class="pd-pill">선조 ${ancCount} · 후손 ${descCount}</span>
      ${p.camp ? `<span class="pd-pill">${p.camp}</span>` : ''}
      ${p.canon === 'catholic73' ? `<span class="pd-pill accent">제2경전·중간사</span>` : ''}
    </div>
    <div class="pd-name-row">
      <h3 class="pd-name">${pName(p)}</h3>
      <span class="pd-orig">${p.orig} (${p.en})</span>
    </div>
    <div class="pd-role">
      ${p.role}${p.origMean ? ` · 이름 뜻: “${p.origMean}”` : ''}
      ${aliasLine.length ? `<br/><span style="color:var(--muted);font-weight:400;font-size:12px;">별칭·역본 표기: ${aliasLine.join(' · ')}</span>` : ''}
    </div>
    <p class="pd-desc">${p.desc}</p>
    ${
      p.reconcileNote
        ? `<div class="reconcile-box"><strong>⚖️ 마태 1장 vs 누가 3장 계보 해석 노트</strong>${p.reconcileNote}</div>`
        : ''
    }
    <a class="pd-bible-link" href="${bskoreaUrl(p)}" target="_blank" rel="noopener noreferrer">
      📖 ${p.ref} 읽기 (개역개정) ↗
    </a>
    ${chipGroup('생물학적 부모', p.parents)}
    ${chipGroup('법적 · 입양 부모 (수혼·왕통)', p.legalParents)}
    ${chipGroup('배우자', p.spouses)}
    ${chipGroup('자녀 · 직계 후손', p.children)}
    ${chipGroup('법적 · 입양 자녀', p.legalChildren)}
    ${chipGroup('친족 · 사역 동역자', p.kin)}
    ${
      otherLineages.length
        ? `
      <div class="rel-block">
        <div class="rel-lbl">다른 계보에서 이 인물 보기</div>
        <div class="rel-chips">
          ${otherLineages
            .map(
              (l) =>
                `<button type="button" class="rel-chip lineage-jump" data-lin="${l.id}">${l.short} ↗</button>`
            )
            .join('')}
        </div>
      </div>`
        : ''
    }
  `;

  els.personDetail.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopTour();
      clearPathHighlight();
      const targetId = btn.dataset.jump;
      const target = PERSON_MAP.get(targetId);
      if (target && state.lineageId !== 'all' && !target.lineages.includes(state.lineageId)) {
        state.selectedId = targetId;
        setLineage('all', true);
        scene.flyToPerson(targetId);
      } else {
        selectPerson(targetId, true);
      }
    });
  });

  els.personDetail.querySelectorAll('[data-lin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedId = p.id;
      setLineage(btn.dataset.lin, true);
      scene.flyToPerson(p.id);
    });
  });
}

function updateListHighlight() {
  els.personList.querySelectorAll('.pl-btn').forEach((btn) => {
    const active = btn.dataset.id === state.selectedId;
    btn.classList.toggle('active', active);
  });
}

// ===== SHORTEST PATH FINDER (find_connection) =====
function populatePathSelects() {
  const prevA = els.pfFrom.value || 'moses';
  const prevB = els.pfTo.value || 'david';
  const available = PEOPLE.filter((p) => isInCanon(p, state.canonMode)).sort((a, b) =>
    pName(a).localeCompare(pName(b), 'ko')
  );
  const opts = available
    .map((p) => `<option value="${p.id}">${pName(p)} (${formatYear(p.year)})</option>`)
    .join('');
  els.pfFrom.innerHTML = opts;
  els.pfTo.innerHTML = opts;
  if (available.some((p) => p.id === prevA)) els.pfFrom.value = prevA;
  if (available.some((p) => p.id === prevB)) els.pfTo.value = prevB;
}

function runPathFinder(idA, idB) {
  stopTour();
  if (state.lineageId !== 'all') {
    setLineage('all', true);
  }
  const path = findShortestPath(idA, idB, state.canonMode);
  if (!path) {
    els.pfResult.textContent = '선택한 두 인물 사이에 직접 연결된 계보 경로를 찾지 못했습니다.';
    scene.highlightPath(null);
    return;
  }
  scene.highlightPath(path);
  els.pfResult.innerHTML = `
    <div style="color:var(--gold);font-weight:600;margin-bottom:4px;">최단 연결 경로 (${path.length - 1}단계):</div>
    ${path
      .map((pid) => {
        const p = PERSON_MAP.get(pid);
        return `<button type="button" class="pf-step" data-pid="${pid}">${pName(p)}</button>`;
      })
      .join(' → ')}
  `;
  els.pfResult.querySelectorAll('[data-pid]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = PERSON_MAP.get(btn.dataset.pid);
      if (p) {
        renderPersonDetail(p);
        scene.flyToPerson(p.id);
      }
    });
  });
}

function clearPathHighlight(rerender = true) {
  if (els.pfResult) els.pfResult.innerHTML = '';
  if (rerender) scene.highlightPath(null);
}

// ===== TOUR PLAYBACK & SCRUBBER =====
function renderScrubber(lin) {
  els.scrubber.innerHTML = '';
  const validTour = lin.tourIds.filter((tid) => isInCanon(PERSON_MAP.get(tid), state.canonMode));
  validTour.forEach((pid, idx) => {
    const p = PERSON_MAP.get(pid);
    if (!p) return;
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = `scrub-dot${p.tier === 1 ? ' major' : ''}`;
    dot.title = `${idx + 1}. ${pName(p)}`;
    dot.setAttribute('aria-label', `${idx + 1}번째 인물 ${pName(p)}`);
    dot.dataset.idx = String(idx);
    dot.addEventListener('click', () => {
      stopTour();
      clearPathHighlight();
      state.tourIdx = idx;
      selectPerson(pid, true);
    });
    els.scrubber.appendChild(dot);
  });
  updateScrubberHighlight();
}

function updateScrubberHighlight() {
  const dots = els.scrubber.querySelectorAll('.scrub-dot');
  dots.forEach((d, idx) => {
    d.classList.toggle('active', idx === state.tourIdx);
    d.classList.toggle('passed', idx < state.tourIdx);
  });
  if (els.tourCounter) {
    els.tourCounter.textContent = `${Math.min(state.tourIdx + 1, dots.length)} / ${dots.length}`;
  }
}

function stepTour(delta) {
  stopTour();
  clearPathHighlight();
  const lin = getLineage();
  const validTour = lin.tourIds.filter((tid) => isInCanon(PERSON_MAP.get(tid), state.canonMode));
  if (!validTour.length) return;
  state.tourIdx = (state.tourIdx + delta + validTour.length) % validTour.length;
  selectPerson(validTour[state.tourIdx], true);
}

function startTour() {
  clearPathHighlight();
  const lin = getLineage();
  const validTour = lin.tourIds.filter((tid) => isInCanon(PERSON_MAP.get(tid), state.canonMode));
  if (!validTour.length) return;
  state.playing = true;
  els.btnPlay.textContent = '⏸ 멈추기';

  const advance = () => {
    if (!state.playing) return;
    const prevId = validTour[state.tourIdx];
    const nextIdx = (state.tourIdx + 1) % validTour.length;
    const nextId = validTour[nextIdx];

    const stepMs = state.speed === 2 ? 1550 : 2800;
    const start = performance.now();

    const animOrb = (now) => {
      if (!state.playing) return;
      const t = Math.min(1, (now - start) / (stepMs * 0.45));
      scene.setTourOrbBetween(prevId, nextId, t);
      if (t < 1) {
        state.tourOrbFrame = requestAnimationFrame(animOrb);
      } else {
        state.tourIdx = nextIdx;
        selectPerson(nextId, true);
        state.tourTimer = setTimeout(advance, stepMs * 0.55);
      }
    };
    state.tourOrbFrame = requestAnimationFrame(animOrb);
  };

  selectPerson(validTour[state.tourIdx], true);
  state.tourTimer = setTimeout(advance, state.speed === 2 ? 900 : 1400);
}

function stopTour() {
  state.playing = false;
  els.btnPlay.textContent = '▶ 따라가기';
  clearTimeout(state.tourTimer);
  cancelAnimationFrame(state.tourOrbFrame);
  scene.hideTourOrb();
}

// ===== MULTI-TRANSLATION & ALIAS SEARCH =====
function updateSearch(query) {
  const q = query.trim().toLowerCase();
  els.btnClearSearch.hidden = !q;
  if (!q) {
    els.searchResults.hidden = true;
    els.searchResults.innerHTML = '';
    return;
  }

  const score = (p) => {
    const n = p.name.toLowerCase();
    const cn = (p.catholicName || '').toLowerCase();
    const en = p.en.toLowerCase();
    const al = (p.aliases || []).map((a) => a.toLowerCase());
    if (n === q || cn === q || en === q || al.includes(q)) return 100;
    if (n.startsWith(q) || cn.startsWith(q) || en.startsWith(q) || al.some((a) => a.startsWith(q))) return 80;
    if (n.includes(q) || cn.includes(q) || en.includes(q) || al.some((a) => a.includes(q))) return 60;
    const houseName = (HOUSES[p.house]?.label || '').toLowerCase();
    if (houseName.includes(q)) return 40;
    if (p.role.toLowerCase().includes(q) || p.ref.toLowerCase().includes(q)) return 20;
    return 0;
  };

  const hits = PEOPLE.filter((p) => isInCanon(p, state.canonMode))
    .map((p) => ({ p, s: score(p) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.p.tier - b.p.tier)
    .slice(0, 12)
    .map((x) => x.p);

  if (!hits.length) {
    els.searchResults.innerHTML = `<div class="sr-item"><span class="sr-meta">일치하는 성경 인물이 없습니다. (73권 인물은 상단 ‘73권·중간사’를 켜세요)</span></div>`;
    els.searchResults.hidden = false;
    return;
  }

  els.searchResults.innerHTML = hits
    .map(
      (p) => `
      <button type="button" class="sr-item" data-id="${p.id}">
        <span class="sr-name">${pName(p)}</span>
        <span class="sr-meta">${HOUSES[p.house]?.label || ''} · ${formatYear(p.year)}</span>
      </button>
    `
    )
    .join('');
  els.searchResults.hidden = false;

  els.searchResults.querySelectorAll('[data-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const target = PERSON_MAP.get(id);
      els.searchInput.value = '';
      updateSearch('');
      stopTour();
      clearPathHighlight();
      if (state.lineageId !== 'all' && !target.lineages.includes(state.lineageId)) {
        state.selectedId = id;
        setLineage('all', true);
        scene.flyToPerson(id);
      } else {
        selectPerson(id, true);
      }
    });
  });
}

// ===== WIRE UP CONTROLS =====
els.btnFit.addEventListener('click', () => scene.fitLineage());

els.btnViewMode.addEventListener('click', () => {
  const next = scene.viewMode === '3d' ? '2d' : '3d';
  scene.setViewMode(next);
  els.btnViewMode.textContent = next.toUpperCase();
  els.btnViewMode.classList.toggle('active', next === '3d');
  els.btnViewMode.setAttribute('aria-pressed', String(next === '3d'));
});

document.querySelectorAll('[data-layout]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-layout]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    scene.setLayout(btn.dataset.layout, false);
    setTimeout(() => scene.fitLineage(), 120);
  });
});

document.querySelectorAll('[data-elev]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-elev]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    scene.setElevationScale(Number(btn.dataset.elev));
  });
});

els.btnOrig.addEventListener('click', () => {
  const next = !scene.showOriginal;
  scene.setShowOriginal(next);
  els.btnOrig.classList.toggle('active', next);
  els.btnOrig.setAttribute('aria-pressed', String(next));
});

els.btnRegions.addEventListener('click', () => {
  const next = !scene.showRegions;
  scene.setShowRegions(next);
  els.btnRegions.classList.toggle('active', next);
  els.btnRegions.setAttribute('aria-pressed', String(next));
});

// Dual Korean Translation toggle (개역개정 ↔ 가톨릭)
document.querySelectorAll('[data-trans]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-trans]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.translation = btn.dataset.trans;
    scene.setTranslation(state.translation);
    const lin = getLineage();
    renderPersonList(lin);
    renderScrubber(lin);
    populatePathSelects();
    const cur = PERSON_MAP.get(state.selectedId);
    if (cur) renderPersonDetail(cur);
  });
});

// Canon Scope toggle (66권 ↔ 73권·중간사)
document.querySelectorAll('[data-canon]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-canon]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    state.canonMode = btn.dataset.canon;
    scene.setCanonMode(state.canonMode);
    populatePathSelects();
    setLineage(state.lineageId, true);
  });
});

// Shortest Path Finder toggle & events
els.btnPathToggle.addEventListener('click', () => {
  const willOpen = els.pathFinder.hidden;
  els.pathFinder.hidden = !willOpen;
  els.btnPathToggle.classList.toggle('active', willOpen);
  els.btnPathToggle.setAttribute('aria-expanded', String(willOpen));
  if (willOpen) {
    populatePathSelects();
    runPathFinder(els.pfFrom.value, els.pfTo.value);
  } else {
    clearPathHighlight();
  }
});

els.pfFrom.addEventListener('change', () => runPathFinder(els.pfFrom.value, els.pfTo.value));
els.pfTo.addEventListener('change', () => runPathFinder(els.pfFrom.value, els.pfTo.value));
els.btnPathClear.addEventListener('click', () => {
  clearPathHighlight();
  els.pathFinder.hidden = true;
  els.btnPathToggle.classList.remove('active');
  els.btnPathToggle.setAttribute('aria-expanded', 'false');
});
document.querySelectorAll('.pf-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const [a, b] = btn.dataset.pair.split(',');
    els.pfFrom.value = a;
    els.pfTo.value = b;
    runPathFinder(a, b);
  });
});

els.btnPlay.addEventListener('click', () => {
  if (state.playing) stopTour();
  else startTour();
});
els.btnPrev.addEventListener('click', () => stepTour(-1));
els.btnNext.addEventListener('click', () => stepTour(1));
els.btnSpeed.addEventListener('click', () => {
  state.speed = state.speed === 1 ? 2 : 1;
  els.btnSpeed.textContent = `${state.speed}×`;
});

els.searchInput.addEventListener('input', (e) => updateSearch(e.target.value));
els.btnClearSearch.addEventListener('click', () => {
  els.searchInput.value = '';
  updateSearch('');
  els.searchInput.focus();
});

// Modals
els.btnInstall.addEventListener('click', () => els.dlgInstall.showModal());
els.btnSources.addEventListener('click', () => els.dlgSources.showModal());
els.btnHelp.addEventListener('click', () => els.dlgHelp.showModal());
document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => btn.closest('dialog')?.close());
});
[els.dlgInstall, els.dlgSources, els.dlgHelp].forEach((dlg) => {
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
});

// ===== PWA INSTALL, SHORTCUT DOWNLOAD & SERVICE WORKER =====
const LIVE_URL = 'https://jangyu-church.github.io/bible-genealogy-3d/';
let deferredPrompt = null;

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
  els.btnInstall.textContent = '✓ 앱 실행 중';
  els.btnInstall.classList.add('installed');
  els.installStatus.textContent = '현재 설치된 독립 앱 모드로 실행 중입니다. 다른 기기에도 QR코드나 주소 복사로 공유할 수 있습니다.';
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  els.btnNativeInstall.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  els.btnNativeInstall.hidden = true;
  els.btnInstall.textContent = '✓ 앱 설치됨';
  els.btnInstall.classList.add('installed');
  els.installStatus.textContent = '앱 설치가 완료되었습니다! 바탕화면 또는 홈 화면의 아이콘으로 바로 실행할 수 있습니다.';
});

els.btnNativeInstall.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
});

els.btnDownloadShortcut.addEventListener('click', () => {
  const targetUrl = location.hostname === 'localhost' ? LIVE_URL : location.href;
  const content = `[InternetShortcut]\r\nURL=${targetUrl}\r\n`;
  const blob = new Blob([content], { type: 'application/internet-shortcut' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = '성경 인물 3D 계보도.url';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
});

els.btnCopyLink.addEventListener('click', async () => {
  const targetUrl = location.hostname === 'localhost' ? LIVE_URL : location.href;
  try {
    await navigator.clipboard.writeText(targetUrl);
    const orig = els.btnCopyLink.textContent;
    els.btnCopyLink.textContent = '✓ 주소가 복사되었습니다!';
    setTimeout(() => {
      els.btnCopyLink.textContent = orig;
    }, 2000);
  } catch {
    prompt('아래 주소를 복사해 주세요:', targetUrl);
  }
});

// Boot!
populatePathSelects();
setLineage('all');
