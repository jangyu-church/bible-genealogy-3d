import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  PEOPLE,
  PERSON_MAP,
  EDGES,
  ERAS,
  HOUSES,
  getAncestors,
  getDescendants,
  getDisplayName,
  isInCanon,
} from '../data/index.js';

export class GenealogyScene {
  constructor(canvasContainer, labelLayer, regionLayer, callbacks = {}) {
    this.container = canvasContainer;
    this.labelLayer = labelLayer;
    this.regionLayer = regionLayer;
    this.onSelectPerson = callbacks.onSelectPerson || (() => {});

    this.layoutMode = 'terrain'; // 'terrain' | 'radial' | 'timeline'
    this.viewMode = '3d'; // '3d' | '2d'
    this.elevScale = 1.0; // 0.45 (낮게) | 1.0 (보통) | 1.75 (높게)
    this.showOriginal = false;
    this.showRegions = true;
    this.translation = 'krv'; // 'krv' | 'catholic'
    this.canonMode = '66'; // '66' | '73'
    this.pathHighlight = null; // Set<string> | null
    this.pathPairs = null; // Set<string> | null

    this.activeLineage = null;
    this.activeLineageSet = new Set(PEOPLE.map((p) => p.id));
    this.selectedId = null;
    this.relatedSet = new Set();
    this.accentColor = new THREE.Color('#e5b96f');

    this.tourOrbPos = null;
    this.camAnim = null;
    this.clock = new THREE.Clock();

    this.nodePos = new Map();
    this.targetPos = new Map();
    this.nodeMeshes = new Map();
    this.pillarLines = new Map();
    this.labelEls = new Map();
    this.regionEls = [];
    this.edgeObjects = [];

    this._initThree();
    this._buildAtmosphere();
    this._buildFloorGuides();
    this._buildNodes();
    this._buildEdges();
    this._buildBeacon();
    this._buildTourOrb();
    this._buildLabels();
    this._buildRegionLabels();
    this._bindEvents();

    this.setLayout('terrain', true);
    this._animate();
  }

  _initThree() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#0d1a18', 0.0042);

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 650);
    this.camera.position.set(0, 74, 118);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 260;
    this.controls.screenSpacePanning = false;
    this.controls.target.set(0, 2, 0);

    // Warm museum lighting
    const hemi = new THREE.HemisphereLight('#f6ecd5', '#102421', 0.95);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight('#fff2d6', 1.35);
    dir.position.set(45, 95, 60);
    this.scene.add(dir);

    const rim = new THREE.DirectionalLight('#4fb5a6', 0.55);
    rim.position.set(-60, 40, -70);
    this.scene.add(rim);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  }

  _buildAtmosphere() {
    // Subtle floating golden dust motes
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 230;
      positions[i * 3 + 1] = Math.random() * 48 + 1;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 220;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e5c98a',
      size: 0.65,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  _buildFloorGuides() {
    this.guideGroup = new THREE.Group();
    this.scene.add(this.guideGroup);

    // Cartographic subtle relief base plate
    const plateGeo = new THREE.PlaneGeometry(180, 190, 48, 48);
    plateGeo.rotateX(-Math.PI / 2);
    // Gentle topographic undulation along the Messianic ridge (x ≈ 0)
    const posAttr = plateGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const ridge = Math.exp(-(x * x) / 360) * 1.15;
      const wave = Math.sin(x * 0.09) * Math.cos(z * 0.08) * 0.35;
      posAttr.setY(i, ridge + wave - 0.6);
    }
    plateGeo.computeVertexNormals();

    const plateMat = new THREE.MeshStandardMaterial({
      color: '#132623',
      roughness: 0.88,
      metalness: 0.12,
      transparent: true,
      opacity: 0.86,
      flatShading: true,
    });
    this.basePlate = new THREE.Mesh(plateGeo, plateMat);
    this.guideGroup.add(this.basePlate);

    // Subtle cartographic grid lines
    const grid = new THREE.GridHelper(176, 22, '#2d4c47', '#1b312e');
    grid.position.y = -0.35;
    grid.material.transparent = true;
    grid.material.opacity = 0.42;
    this.guideGroup.add(grid);

    // Mode-specific guide groups
    this.terrainGuides = new THREE.Group();
    this.radialGuides = new THREE.Group();
    this.timelineGuides = new THREE.Group();
    this.guideGroup.add(this.terrainGuides, this.radialGuides, this.timelineGuides);

    // 1. Terrain mode: Era strata lines & Messianic golden spine runway
    ERAS.forEach((era) => {
      const pts = [
        new THREE.Vector3(-82, 0.05, era.z),
        new THREE.Vector3(82, 0.05, era.z),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: era.color,
        transparent: true,
        opacity: 0.28,
      });
      this.terrainGuides.add(new THREE.Line(geo, mat));
    });

    // Subtle Messianic golden ridge carpet along x=0
    const spineGeo = new THREE.PlaneGeometry(11, 152);
    spineGeo.rotateX(-Math.PI / 2);
    const spineMat = new THREE.MeshBasicMaterial({
      color: '#e5b96f',
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    });
    const spine = new THREE.Mesh(spineGeo, spineMat);
    spine.position.set(0, 0.12, 2);
    this.terrainGuides.add(spine);

    // 2. Radial mode: Concentric golden astrolabe rings
    ERAS.forEach((era, idx) => {
      const r = 10 + idx * 10.5;
      const ringGeo = new THREE.RingGeometry(r - 0.12, r + 0.12, 96);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: era.color,
        transparent: true,
        opacity: 0.3,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.08;
      this.radialGuides.add(ring);
    });

    // 3. Timeline mode: Chronological vertical ticks
    [-76, -58, -40, -24, -6, 22, 36, 54, 76].forEach((x) => {
      const pts = [new THREE.Vector3(x, 0.08, -55), new THREE.Vector3(x, 0.08, 55)];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: '#e5b96f',
        transparent: true,
        opacity: 0.22,
      });
      this.timelineGuides.add(new THREE.Line(geo, mat));
    });
  }

  _buildNodes() {
    this.nodesGroup = new THREE.Group();
    this.pillarsGroup = new THREE.Group();
    this.scene.add(this.pillarsGroup, this.nodesGroup);

    const geoT1 = new THREE.OctahedronGeometry(1.15, 2);
    const geoT2 = new THREE.SphereGeometry(0.78, 18, 14);
    const geoT3 = new THREE.SphereGeometry(0.52, 14, 12);
    const ringGeo = new THREE.TorusGeometry(1.55, 0.06, 8, 32);
    ringGeo.rotateX(Math.PI / 2);

    PEOPLE.forEach((p) => {
      const houseColor = HOUSES[p.house]?.color || '#e5b96f';
      const isJesus = p.id === 'jesus';
      const geo = p.tier === 1 ? geoT1 : p.tier === 2 ? geoT2 : geoT3;

      const mat = new THREE.MeshStandardMaterial({
        color: isJesus ? '#fff3d1' : houseColor,
        emissive: isJesus ? '#f6c86e' : houseColor,
        emissiveIntensity: isJesus ? 0.95 : p.tier === 1 ? 0.42 : 0.22,
        roughness: 0.32,
        metalness: 0.45,
        transparent: true,
        opacity: 1,
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData = { personId: p.id };
      if (isJesus) mesh.scale.setScalar(1.38);

      // Orbital crown ring for Tier 1 figures
      if (p.tier === 1) {
        const rMat = new THREE.MeshBasicMaterial({
          color: isJesus ? '#ffe7a8' : houseColor,
          transparent: true,
          opacity: isJesus ? 0.85 : 0.45,
        });
        const ring = new THREE.Mesh(ringGeo, rMat);
        mesh.add(ring);
        mesh.userData.ring = ring;
      }

      const initPos = new THREE.Vector3(p.posTerrain.x, p.posTerrain.y, p.posTerrain.z);
      mesh.position.copy(initPos);
      this.nodePos.set(p.id, initPos.clone());
      this.targetPos.set(p.id, initPos.clone());
      this.nodeMeshes.set(p.id, mesh);
      this.nodesGroup.add(mesh);

      // Subtle vertical architectural pedestal stem down to floor
      const pGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(initPos.x, 0, initPos.z),
        initPos.clone(),
      ]);
      const pMat = new THREE.LineBasicMaterial({
        color: houseColor,
        transparent: true,
        opacity: p.tier === 1 ? 0.32 : 0.16,
      });
      const pillar = new THREE.Line(pGeo, pMat);
      this.pillarLines.set(p.id, pillar);
      this.pillarsGroup.add(pillar);
    });
  }

  _buildEdges() {
    this.edgesGroup = new THREE.Group();
    this.scene.add(this.edgesGroup);

    EDGES.forEach((edge) => {
      const segments = 18;
      const positions = new Float32Array((segments + 1) * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      let color = '#9fb2ad';
      if (edge.type === 'blood') {
        color = edge.isMessiah
          ? '#f0b85c'
          : HOUSES[PERSON_MAP.get(edge.to)?.house]?.color || '#8cb8ad';
      } else if (edge.type === 'legal') {
        color = '#ffe09e';
      } else if (edge.type === 'spouse') {
        color = '#e08ba3';
      } else {
        color = '#6ec7b8';
      }

      let mat;
      if (edge.type === 'blood') {
        mat = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: edge.isMessiah ? 0.72 : 0.38,
        });
      } else if (edge.type === 'legal') {
        mat = new THREE.LineDashedMaterial({
          color,
          dashSize: 1.25,
          gapSize: 0.55,
          transparent: true,
          opacity: 0.68,
        });
      } else {
        mat = new THREE.LineDashedMaterial({
          color,
          dashSize: 0.9,
          gapSize: 0.65,
          transparent: true,
          opacity: 0.35,
        });
      }

      const line = new THREE.Line(geo, mat);
      this.edgesGroup.add(line);
      this.edgeObjects.push({
        edge,
        line,
        baseColor: new THREE.Color(color),
        segments,
      });
    });

    this._updateEdgeGeometries();
  }

  _updateEdgeGeometries() {
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const tmp = new THREE.Vector3();

    this.edgeObjects.forEach(({ edge, line, segments }) => {
      const a = this.nodePos.get(edge.from);
      const b = this.nodePos.get(edge.to);
      if (!a || !b) return;

      pA.copy(a);
      pB.copy(b);
      mid.addVectors(pA, pB).multiplyScalar(0.5);
      const dist = pA.distanceTo(pB);
      const lift =
        edge.type === 'spouse'
          ? Math.min(2.2, dist * 0.14)
          : Math.min(7.5, 0.8 + dist * 0.12);
      mid.y += lift;

      const attr = line.geometry.attributes.position;
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const u = 1 - t;
        tmp.set(
          u * u * pA.x + 2 * u * t * mid.x + t * t * pB.x,
          u * u * pA.y + 2 * u * t * mid.y + t * t * pB.y,
          u * u * pA.z + 2 * u * t * mid.z + t * t * pB.z
        );
        attr.setXYZ(i, tmp.x, tmp.y, tmp.z);
      }
      attr.needsUpdate = true;
      if (edge.type !== 'blood') {
        line.computeLineDistances();
      }
    });
  }

  _buildBeacon() {
    this.beaconGroup = new THREE.Group();
    this.beaconGroup.visible = false;
    this.scene.add(this.beaconGroup);

    // Vertical luminous light pillar
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.9, 18, 16, 1, true);
    beamGeo.translate(0, 9, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: '#e5b96f',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.beaconBeam = new THREE.Mesh(beamGeo, this.beamMat);
    this.beaconGroup.add(this.beaconBeam);

    // Two pulsing concentric ground rings (matching reference site's active pin halo)
    const r1Geo = new THREE.RingGeometry(1.6, 2.05, 48);
    r1Geo.rotateX(-Math.PI / 2);
    this.haloMat1 = new THREE.MeshBasicMaterial({
      color: '#e5b96f',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloRing1 = new THREE.Mesh(r1Geo, this.haloMat1);
    this.beaconGroup.add(this.haloRing1);

    const r2Geo = new THREE.RingGeometry(2.8, 3.15, 48);
    r2Geo.rotateX(-Math.PI / 2);
    this.haloMat2 = new THREE.MeshBasicMaterial({
      color: '#e5b96f',
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloRing2 = new THREE.Mesh(r2Geo, this.haloMat2);
    this.beaconGroup.add(this.haloRing2);
  }

  _buildTourOrb() {
    const geo = new THREE.SphereGeometry(0.65, 16, 16);
    this.tourOrbMat = new THREE.MeshBasicMaterial({
      color: '#fff5d6',
      transparent: true,
      opacity: 0.95,
    });
    this.tourOrb = new THREE.Mesh(geo, this.tourOrbMat);
    this.tourOrb.visible = false;

    const glowGeo = new THREE.RingGeometry(0.9, 1.35, 32);
    glowGeo.rotateX(-Math.PI / 2);
    const glowMat = new THREE.MeshBasicMaterial({
      color: '#f0b85c',
      transparent: true,
      opacity: 0.7,
      side: THREE.DoubleSide,
    });
    this.tourOrb.add(new THREE.Mesh(glowGeo, glowMat));
    this.scene.add(this.tourOrb);
  }

  _buildLabels() {
    this.labelLayer.innerHTML = '';
    PEOPLE.forEach((p) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `lb tier-${p.tier}`;
      el.dataset.id = p.id;
      el.innerHTML = `
        <span class="lb-dot" style="--hc:${HOUSES[p.house]?.color || '#e5b96f'}"></span>
        <span class="lb-txt">
          <span class="lb-name">${p.name}</span>
          <span class="lb-orig">${p.orig} · ${p.en}</span>
        </span>
      `;
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        this.onSelectPerson(p.id);
      });
      this.labelLayer.appendChild(el);
      this.labelEls.set(p.id, el);
    });
  }

  _buildRegionLabels() {
    this.regionLayer.innerHTML = '';
    this.regionEls = [];

    // Era headers (left side in terrain mode)
    ERAS.forEach((era) => {
      const el = document.createElement('div');
      el.className = 'reg-lb era-lb';
      el.innerHTML = `<em>${era.en}</em><span>${era.label}</span>`;
      this.regionLayer.appendChild(el);
      this.regionEls.push({
        el,
        mode: 'terrain',
        pos: new THREE.Vector3(-68, 0.6, era.z),
      });
    });

    // House headers (front/top in terrain mode)
    Object.entries(HOUSES).forEach(([key, h]) => {
      const el = document.createElement('div');
      el.className = 'reg-lb house-lb';
      el.style.setProperty('--hc', h.color);
      el.textContent = h.label;
      this.regionLayer.appendChild(el);
      const zPos =
        key === 'cain' || key === 'nations'
          ? -58
          : key === 'herod' || key === 'apostles'
            ? 82
            : key === 'judah_kings' || key === 'israel_kings' || key === 'saul'
              ? 36
              : -12;
      this.regionEls.push({
        el,
        mode: 'terrain',
        pos: new THREE.Vector3(h.x, 0.8, zPos),
      });
    });

    // Timeline axis headers
    const timeMarks = [
      { label: '창조 · BC 4000', x: -76 },
      { label: '노아 · BC 2944', x: -58 },
      { label: '아브라함 · BC 2000', x: -40 },
      { label: '출애굽 · BC 1446', x: -24 },
      { label: '다윗 왕국 · BC 1010', x: -6 },
      { label: '북왕국 멸망 · BC 722', x: 22 },
      { label: '바벨론 포로 · BC 586', x: 36 },
      { label: '신약 · 예수 그리스도', x: 64 },
    ];
    timeMarks.forEach((tm) => {
      const el = document.createElement('div');
      el.className = 'reg-lb era-lb';
      el.innerHTML = `<span>${tm.label}</span>`;
      this.regionLayer.appendChild(el);
      this.regionEls.push({
        el,
        mode: 'timeline',
        pos: new THREE.Vector3(tm.x, 0.8, -54),
      });
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    let downX = 0;
    let downY = 0;
    this.renderer.domElement.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
      this.camAnim = null; // user manually grabs camera
    });

    this.renderer.domElement.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 6) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const hits = this.raycaster.intersectObjects(this.nodesGroup.children, false);
      if (hits.length > 0) {
        const pid = hits[0].object.userData?.personId;
        if (pid) this.onSelectPerson(pid);
      }
    });
  }

  resize() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  setLayout(mode, instant = false) {
    this.layoutMode = mode;
    this.terrainGuides.visible = mode === 'terrain';
    this.radialGuides.visible = mode === 'radial';
    this.timelineGuides.visible = mode === 'timeline';

    PEOPLE.forEach((p) => {
      const src =
        mode === 'radial'
          ? p.posRadial
          : mode === 'timeline'
            ? p.posTimeline
            : p.posTerrain;
      const t = new THREE.Vector3(src.x, src.y * this.elevScale, src.z);
      this.targetPos.set(p.id, t);
      if (instant) {
        this.nodePos.set(p.id, t.clone());
        const mesh = this.nodeMeshes.get(p.id);
        if (mesh) mesh.position.copy(t);
      }
    });
    if (instant) this._updateEdgeGeometries();
  }

  setElevationScale(scale) {
    this.elevScale = scale;
    this.setLayout(this.layoutMode, false);
  }

  setViewMode(mode) {
    this.viewMode = mode;
    const tgt = this.controls.target.clone();
    const dist = Math.max(36, this.camera.position.distanceTo(tgt));
    if (mode === '2d') {
      this._animateCamera(
        new THREE.Vector3(tgt.x, dist * 1.15, tgt.z + 0.8),
        tgt,
        650
      );
    } else {
      this._animateCamera(
        new THREE.Vector3(tgt.x, dist * 0.56, tgt.z + dist * 0.78),
        tgt,
        650
      );
    }
  }

  setShowOriginal(flag) {
    this.showOriginal = flag;
    this.labelLayer.classList.toggle('show-orig', flag);
  }

  setShowRegions(flag) {
    this.showRegions = flag;
    this.regionLayer.style.display = flag ? 'block' : 'none';
  }

  setTranslation(mode) {
    this.translation = mode;
    PEOPLE.forEach((p) => {
      const el = this.labelEls.get(p.id);
      const nameEl = el?.querySelector('.lb-name');
      if (nameEl) nameEl.textContent = getDisplayName(p, mode);
    });
  }

  setCanonMode(mode) {
    this.canonMode = mode;
    if (this.activeLineage) {
      this.activeLineageSet = new Set(
        PEOPLE.filter(
          (p) =>
            isInCanon(p, this.canonMode) &&
            (this.activeLineage.id === 'all' || p.lineages.includes(this.activeLineage.id))
        ).map((p) => p.id)
      );
      this._refreshVisualStates();
    }
  }

  highlightPath(pathIds) {
    if (!pathIds || pathIds.length < 2) {
      this.pathHighlight = null;
      this.pathPairs = null;
      this._refreshVisualStates();
      return;
    }
    this.pathHighlight = new Set(pathIds);
    this.pathPairs = new Set();
    for (let i = 0; i < pathIds.length - 1; i++) {
      this.pathPairs.add([pathIds[i], pathIds[i + 1]].sort().join('--'));
    }
    this._refreshVisualStates();

    // Frame the highlighted path in 3D
    const box = new THREE.Box3();
    pathIds.forEach((id) => {
      const p = this.targetPos.get(id);
      if (p) box.expandByPoint(p);
    });
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.z, 34);
    const dist = Math.min(200, Math.max(46, maxDim * 1.18));
    this._animateCamera(
      new THREE.Vector3(center.x + dist * 0.06, dist * 0.56, center.z + dist * 0.8),
      center,
      820
    );
  }

  setLineage(lineage) {
    this.activeLineage = lineage;
    this.pathHighlight = null;
    this.pathPairs = null;
    this.accentColor = new THREE.Color(lineage.color || '#e5b96f');
    this.beamMat.color.copy(this.accentColor);
    this.haloMat1.color.copy(this.accentColor);
    this.haloMat2.color.copy(this.accentColor);

    this.activeLineageSet = new Set(
      PEOPLE.filter(
        (p) =>
          isInCanon(p, this.canonMode) &&
          (lineage.id === 'all' || p.lineages.includes(lineage.id))
      ).map((p) => p.id)
    );
    this._refreshVisualStates();
    this.fitLineage();
  }

  selectPerson(id, shouldFly = true) {
    this.selectedId = id;
    this.relatedSet = new Set();
    if (id && PERSON_MAP.has(id)) {
      this.relatedSet.add(id);
      const anc = getAncestors(id, 40);
      const desc = getDescendants(id, 40);
      anc.forEach((x) => this.relatedSet.add(x));
      desc.forEach((x) => this.relatedSet.add(x));
      const p = PERSON_MAP.get(id);
      p.spouses.forEach((x) => this.relatedSet.add(x));
      p.kin.forEach((x) => this.relatedSet.add(x));
    }

    this.beaconGroup.visible = Boolean(id && PERSON_MAP.has(id));
    this._refreshVisualStates();
    if (shouldFly && id) {
      this.flyToPerson(id);
    }
  }

  setTourOrbBetween(idA, idB, t) {
    if (!idA || !idB) {
      this.tourOrb.visible = false;
      return;
    }
    const a = this.nodePos.get(idA);
    const b = this.nodePos.get(idB);
    if (!a || !b) {
      this.tourOrb.visible = false;
      return;
    }
    this.tourOrb.visible = true;
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    mid.y += Math.min(6, 1.5 + a.distanceTo(b) * 0.14);
    const u = 1 - t;
    this.tourOrb.position.set(
      u * u * a.x + 2 * u * t * mid.x + t * t * b.x,
      u * u * a.y + 2 * u * t * mid.y + t * t * b.y,
      u * u * a.z + 2 * u * t * mid.z + t * t * b.z
    );
  }

  hideTourOrb() {
    this.tourOrb.visible = false;
  }

  flyToPerson(id) {
    const target = this.targetPos.get(id);
    if (!target) return;
    const offset =
      this.viewMode === '2d'
        ? new THREE.Vector3(0, 38, 0.5)
        : new THREE.Vector3(0, 18, 28);
    this._animateCamera(target.clone().add(offset), target.clone(), 780);
  }

  fitLineage() {
    const ids = [...this.activeLineageSet];
    if (!ids.length) return;
    const box = new THREE.Box3();
    ids.forEach((id) => {
      const p = this.targetPos.get(id);
      if (p) box.expandByPoint(p);
    });
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.z, 40);
    const mult = this.layoutMode === 'radial' ? 1.32 : 1.15;
    const dist = Math.min(220, Math.max(54, maxDim * mult));

    const camPos =
      this.viewMode === '2d'
        ? new THREE.Vector3(center.x, dist * 1.18, center.z + 0.8)
        : new THREE.Vector3(center.x + dist * 0.06, dist * 0.58, center.z + dist * 0.82);

    this._animateCamera(camPos, center, 820);
  }

  _animateCamera(toPos, toTarget, duration = 750) {
    this.camAnim = {
      fromPos: this.camera.position.clone(),
      toPos,
      fromTarget: this.controls.target.clone(),
      toTarget,
      start: performance.now(),
      duration,
    };
  }

  _refreshVisualStates() {
    const hasSel = Boolean(this.selectedId);
    const hasPath = Boolean(this.pathHighlight);

    PEOPLE.forEach((p) => {
      const allowedCanon = isInCanon(p, this.canonMode);
      const inLin = allowedCanon && this.activeLineageSet.has(p.id);
      const isSel = p.id === this.selectedId;
      const inPath = hasPath && this.pathHighlight.has(p.id);
      const isRel = hasPath ? inPath : this.relatedSet.has(p.id);
      const mesh = this.nodeMeshes.get(p.id);
      const pillar = this.pillarLines.get(p.id);
      const lb = this.labelEls.get(p.id);

      let opacity = 0.0;
      let emissive = 0.08;
      let scale = p.id === 'jesus' ? 1.38 : 1.0;

      if (!allowedCanon) {
        opacity = 0.0;
      } else if (hasPath) {
        if (inPath) {
          opacity = 1.0;
          emissive = 1.05;
          scale *= 1.25;
        } else {
          opacity = inLin ? 0.14 : 0.0;
          emissive = 0.05;
        }
      } else if (inLin) {
        if (!hasSel) {
          opacity = 1.0;
          emissive = p.tier === 1 ? 0.5 : 0.25;
        } else if (isSel) {
          opacity = 1.0;
          emissive = 1.15;
          scale *= 1.38;
        } else if (isRel) {
          opacity = 0.95;
          emissive = 0.55;
          scale *= 1.08;
        } else {
          opacity = 0.28;
          emissive = 0.1;
        }
      } else if (isRel) {
        opacity = 0.65;
        emissive = 0.35;
      }

      if (mesh) {
        mesh.material.opacity = opacity;
        mesh.material.emissiveIntensity = emissive;
        mesh.scale.setScalar(scale);
        mesh.visible = opacity > 0.06;
      }
      if (pillar) {
        pillar.material.opacity = opacity * (p.tier === 1 ? 0.35 : 0.18);
        pillar.visible = opacity > 0.06;
      }
      if (lb) {
        lb.classList.toggle('cur', isSel || inPath);
        lb.classList.toggle('rel', !hasPath && hasSel && isRel && !isSel);
        lb.classList.toggle('dim', !allowedCanon || (!inLin && !isRel));
        lb.classList.toggle('muted', (hasPath && !inPath) || (!hasPath && hasSel && inLin && !isRel));
      }
    });

    this.edgeObjects.forEach(({ edge, line, baseColor }) => {
      const pFrom = PERSON_MAP.get(edge.from);
      const pTo = PERSON_MAP.get(edge.to);
      if (!isInCanon(pFrom, this.canonMode) || !isInCanon(pTo, this.canonMode)) {
        line.visible = false;
        return;
      }
      const inLin =
        this.activeLineageSet.has(edge.from) && this.activeLineageSet.has(edge.to);
      const pairKey = [edge.from, edge.to].sort().join('--');
      const isPathEdge = hasPath && this.pathPairs.has(pairKey);
      const isRel =
        !hasPath && hasSel && this.relatedSet.has(edge.from) && this.relatedSet.has(edge.to);

      if (isPathEdge) {
        line.visible = true;
        line.material.color.set('#ffe08a');
        line.material.opacity = 1.0;
      } else if (hasPath) {
        line.visible = inLin;
        line.material.color.copy(baseColor);
        line.material.opacity = 0.08;
      } else if (isRel) {
        line.visible = true;
        line.material.color.copy(
          edge.type === 'blood' ? this.accentColor : baseColor
        );
        line.material.opacity = 0.92;
      } else if (inLin) {
        line.visible = true;
        line.material.color.copy(baseColor);
        line.material.opacity = hasSel ? 0.12 : edge.isMessiah ? 0.72 : 0.36;
      } else {
        line.visible = false;
      }
    });
  }

  _updateLabelsProjection() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const camPos = this.camera.position;
    const v = new THREE.Vector3();
    const hasSel = Boolean(this.selectedId);

    // Collect candidate labels with priority so colliding lower-priority labels are hidden cleanly
    const candidates = [];
    PEOPLE.forEach((p) => {
      const el = this.labelEls.get(p.id);
      if (!el) return;
      if (!isInCanon(p, this.canonMode)) {
        el.style.display = 'none';
        return;
      }
      const inLin = this.activeLineageSet.has(p.id);
      const isSel = p.id === this.selectedId || (this.pathHighlight && this.pathHighlight.has(p.id));
      const isRel = this.relatedSet.has(p.id);

      if (!inLin && !isRel) {
        el.style.display = 'none';
        return;
      }

      const pos = this.nodePos.get(p.id);
      const dist = camPos.distanceTo(pos);

      let show = isSel;
      if (!show) {
        if (p.tier === 1) show = dist < 210;
        else if (p.tier === 2) show = dist < 115 || (hasSel && isRel && dist < 155);
        else show = dist < 64 || (hasSel && isRel && dist < 98);
      }

      if (!show) {
        el.style.display = 'none';
        return;
      }

      v.copy(pos);
      v.y += p.tier === 1 ? 1.55 : 1.05;
      v.project(this.camera);

      if (v.z > 1 || v.x < -1.05 || v.x > 1.05 || v.y < -1.05 || v.y > 1.05) {
        el.style.display = 'none';
        return;
      }

      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;

      // Priority: selected > related tier1 > tier1 > related tier2 > tier2 > tier3
      const prio = isSel
        ? 1000
        : (isRel ? 200 : 0) + (4 - p.tier) * 50 - dist * 0.15;

      candidates.push({ p, el, sx, sy, prio, isSel, isRel });
    });

    candidates.sort((a, b) => b.prio - a.prio);

    // Reserve HUD zones so labels don't clutter under top-left title or bottom player
    const placed = [
      { x1: 0, y1: 0, x2: Math.min(355, w * 0.44), y2: 170 }, // hero title + legend
      { x1: 0, y1: h - 185, x2: 195, y2: h }, // bottom-left tools
      { x1: w * 0.24, y1: h - 92, x2: w * 0.88, y2: h }, // bottom player
    ];

    const boxH = this.showOriginal ? 36 : 24;

    candidates.forEach(({ p, el, sx, sy, isSel, isRel }) => {
      const estW = Math.max(66, p.name.length * 13 + (this.showOriginal ? 42 : 24));
      const x1 = sx - estW / 2;
      const x2 = sx + estW / 2;
      const y1 = sy - boxH;
      const y2 = sy + 2;

      let collides = false;
      if (!isSel) {
        for (let i = 0; i < placed.length; i++) {
          const r = placed[i];
          if (x1 < r.x2 && x2 > r.x1 && y1 < r.y2 && y2 > r.y1) {
            collides = true;
            break;
          }
        }
      }

      if (collides) {
        el.style.display = 'none';
        return;
      }

      placed.push({ x1: x1 - 4, y1: y1 - 3, x2: x2 + 4, y2: y2 + 3 });
      el.style.display = 'flex';
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.zIndex = isSel ? '40' : isRel ? '25' : String(15 - p.tier * 3);
    });

    if (this.showRegions) {
      this.regionEls.forEach(({ el, mode, pos }) => {
        if (mode !== this.layoutMode) {
          el.style.display = 'none';
          return;
        }
        v.copy(pos).project(this.camera);
        if (v.z > 1 || v.x < -1.04 || v.x > 1.04 || v.y < -1.04 || v.y > 1.04) {
          el.style.display = 'none';
          return;
        }
        const sx = (v.x * 0.5 + 0.5) * w;
        const sy = (-v.y * 0.5 + 0.5) * h;
        // Avoid top-left hero overlap
        if (sx < 340 && sy < 165) {
          el.style.display = 'none';
          return;
        }
        el.style.display = 'block';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      });
    }
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const t = this.clock.getElapsedTime();

    // Smooth camera fly-to animation
    if (this.camAnim) {
      const elapsed = performance.now() - this.camAnim.start;
      const raw = Math.min(1, elapsed / this.camAnim.duration);
      // Cubic ease-in-out
      const k = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      this.camera.position.lerpVectors(this.camAnim.fromPos, this.camAnim.toPos, k);
      this.controls.target.lerpVectors(this.camAnim.fromTarget, this.camAnim.toTarget, k);
      if (raw >= 1) this.camAnim = null;
    }

    // Smooth node layout interpolation
    let moved = false;
    PEOPLE.forEach((p) => {
      const cur = this.nodePos.get(p.id);
      const tgt = this.targetPos.get(p.id);
      if (cur.distanceToSquared(tgt) > 0.0005) {
        cur.lerp(tgt, 0.11);
        moved = true;
        const mesh = this.nodeMeshes.get(p.id);
        if (mesh) mesh.position.copy(cur);
        const pillar = this.pillarLines.get(p.id);
        if (pillar) {
          const attr = pillar.geometry.attributes.position;
          attr.setXYZ(0, cur.x, 0, cur.z);
          attr.setXYZ(1, cur.x, cur.y, cur.z);
          attr.needsUpdate = true;
        }
      }
      // Subtle spin on Tier 1 orbital rings
      const mesh = this.nodeMeshes.get(p.id);
      if (mesh?.userData?.ring) {
        mesh.userData.ring.rotation.z = t * 0.45;
      }
    });
    if (moved) this._updateEdgeGeometries();

    // Update active beacon pulse
    if (this.beaconGroup.visible && this.selectedId) {
      const p = this.nodePos.get(this.selectedId);
      if (p) {
        this.beaconGroup.position.set(p.x, p.y, p.z);
        const s1 = 1 + Math.sin(t * 2.8) * 0.12;
        const s2 = 1 + Math.sin(t * 2.8 - 0.9) * 0.18;
        this.haloRing1.scale.setScalar(s1);
        this.haloRing2.scale.setScalar(s2);
        this.haloMat2.opacity = 0.25 + Math.sin(t * 2.8) * 0.15;
      }
    }

    // Gentle drift of golden dust motes
    if (this.particles) {
      this.particles.rotation.y = t * 0.012;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._updateLabelsProjection();
  }
}
