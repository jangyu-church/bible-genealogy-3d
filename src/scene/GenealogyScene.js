import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  PEOPLE,
  PERSON_MAP,
  EDGES,
  HOUSES,
  getAncestors,
  getDescendants,
  getDisplayName,
  isInCanon,
  getRoleBadge,
  formatYearShort,
  computeLayoutPositions,
} from '../data/index.js';

export class GenealogyScene {
  constructor(canvasContainer, labelLayer, regionLayer, callbacks = {}) {
    this.container = canvasContainer;
    this.labelLayer = labelLayer;
    this.regionLayer = regionLayer;
    this.onSelectPerson = callbacks.onSelectPerson || (() => {});

    this.layoutMode = 'tree'; // 'tree' | 'radial' | 'timeline'
    this.viewMode = '3d'; // '3d' | '2d'
    this.elevScale = 1.0; // 0.45 | 1.0 | 1.75
    this.showOriginal = false;
    this.showRegions = true;
    this.translation = 'krv';
    this.canonMode = '66';

    this.activeLineage = null;
    this.activeLineageSet = new Set();
    this.selectedId = null;
    this.hoveredId = null;
    this.relatedSet = new Set();
    this.pathHighlight = null;
    this.pathPairs = null;
    this.accentColor = new THREE.Color('#e5b96f');

    this.camAnim = null;
    this.clock = new THREE.Clock();

    this.nodePos = new Map();
    this.plaqueGroups = new Map();
    this.plaqueHitMeshes = [];
    this.plaqueFaceMats = new Map();
    this.plaqueFrameMats = new Map();
    this.edgeMeshes = [];
    this.regionEls = [];

    // Clear old 2D person label layer — typography is now engraved directly on 3D plaques!
    if (this.labelLayer) this.labelLayer.innerHTML = '';

    this._initThree();
    this._buildAtmosphere();
    this._buildPlaques();
    this._buildSelectionHalo();
    this._buildTourOrb();
    this._bindEvents();
    this._animate();
  }

  _initThree() {
    const w = this.container.clientWidth || 800;
    const h = this.container.clientHeight || 600;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#101e1c', 0.0022);

    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.5, 950);
    this.camera.position.set(0, 68, 96);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 16;
    this.controls.maxDistance = 360;
    this.controls.screenSpacePanning = true;
    this.controls.target.set(0, 2, 0);

    // Warm museum gallery lighting
    const hemi = new THREE.HemisphereLight('#fff4de', '#132824', 1.15);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#fff2d4', 1.25);
    key.position.set(45, 110, 75);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight('#5aa89a', 0.45);
    fill.position.set(-70, 50, -60);
    this.scene.add(fill);

    this.terraceGroup = new THREE.Group();
    this.edgesGroup = new THREE.Group();
    this.plaquesGroup = new THREE.Group();
    this.scene.add(this.terraceGroup, this.edgesGroup, this.plaquesGroup);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  }

  _buildAtmosphere() {
    // Subtle warm golden museum dust motes
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 280;
      positions[i * 3 + 1] = Math.random() * 45 + 2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 360;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#e5c98a',
      size: 0.55,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.particles = new THREE.Points(geo, mat);
    this.scene.add(this.particles);
  }

  /**
   * Renders a crisp Retina 512x256 Museum Plaque texture directly onto a Canvas
   */
  _renderPlaqueCanvas(p) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    const isJesus = p.id === 'jesus';
    const isMessiah = p.house === 'messiah';
    const house = HOUSES[p.house] || HOUSES.messiah;
    const accent = isJesus ? '#f6d27a' : house.color;
    const badge = getRoleBadge(p);
    const displayName = getDisplayName(p, this.translation);

    // Card background gradient (warm museum obsidian-emerald or gilded bronze for Messianic)
    const bg = ctx.createLinearGradient(0, 0, 0, 256);
    if (isJesus) {
      bg.addColorStop(0, '#362b14');
      bg.addColorStop(0.5, '#251e10');
      bg.addColorStop(1, '#19140a');
    } else if (isMessiah) {
      bg.addColorStop(0, '#262116');
      bg.addColorStop(1, '#16140e');
    } else {
      bg.addColorStop(0, '#1a2e2b');
      bg.addColorStop(1, '#101d1b');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle parchment corner filigree border
    ctx.strokeStyle = isJesus ? '#f6d27a' : isMessiah ? '#cfa15a' : '#324d48';
    ctx.lineWidth = isJesus ? 8 : 5;
    ctx.strokeRect(10, 10, 492, 236);

    // Top house accent ribbon
    ctx.fillStyle = accent;
    ctx.fillRect(10, 10, 492, 18);

    // Role emblem badge (top-left)
    ctx.fillStyle = 'rgba(11, 21, 19, 0.78)';
    ctx.fillRect(28, 42, 152, 38);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(28, 42, 152, 38);

    ctx.fillStyle = accent;
    ctx.font = '700 22px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${badge.icon} ${badge.label}`, 40, 62);

    // Year stamp (top-right)
    ctx.fillStyle = '#b9c8c2';
    ctx.font = '600 21px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(formatYearShort(p.year), 482, 62);

    // Main Korean Name (bold editorial serif, auto-sized for long names)
    ctx.fillStyle = isJesus ? '#fff7df' : '#f7f3e8';
    const nameLen = displayName.length;
    const fontSize = isJesus ? 54 : nameLen > 10 ? 36 : nameLen > 7 ? 42 : 50;
    ctx.font = `700 ${fontSize}px "Noto Serif KR", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(displayName, 256, 138, 456);

    // Divider hairline
    ctx.strokeStyle = 'rgba(229, 185, 111, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(46, 182);
    ctx.lineTo(466, 182);
    ctx.stroke();

    // Bottom line: Original Hebrew/Greek + English OR concise house/role
    ctx.textAlign = 'center';
    if (this.showOriginal) {
      ctx.fillStyle = '#e5cf9a';
      ctx.font = '500 24px "Gowun Batang", "Noto Serif KR", serif';
      ctx.fillText(`${p.orig}  ·  ${p.en}`, 256, 214, 452);
    } else {
      ctx.fillStyle = '#aebfb9';
      ctx.font = '500 22px "Noto Sans KR", sans-serif';
      const shortRole = (p.role || house.label).split('·')[0].trim();
      ctx.fillText(shortRole, 256, 214, 452);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  _buildPlaques() {
    const stdW = 7.6;
    const stdH = 3.8;
    const stdD = 0.36;
    const boxGeo = new THREE.BoxGeometry(stdW, stdH, stdD);
    const jesusGeo = new THREE.BoxGeometry(9.2, 4.6, 0.46);
    const plinthGeo = new THREE.BoxGeometry(4.4, 0.35, 1.8);

    const plinthMat = new THREE.MeshStandardMaterial({
      color: '#1b2b28',
      roughness: 0.7,
      metalness: 0.35,
    });

    PEOPLE.forEach((p) => {
      const isJesus = p.id === 'jesus';
      const isMessiah = p.house === 'messiah';
      const houseColor = HOUSES[p.house]?.color || '#e5b96f';

      const group = new THREE.Group();
      group.visible = false;

      // Architectural bronze/gold side frame material
      const frameMat = new THREE.MeshStandardMaterial({
        color: isJesus ? '#f3cb6c' : isMessiah ? '#b8924e' : '#2d4642',
        emissive: isJesus ? '#c4902b' : houseColor,
        emissiveIntensity: isJesus ? 0.35 : 0.08,
        roughness: 0.38,
        metalness: 0.55,
        transparent: true,
        opacity: 1,
      });

      // Front face material (texture created on-demand when visible in lineage)
      const faceMat = new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.48,
        metalness: 0.08,
        transparent: true,
        opacity: 1,
      });

      const materials = [
        frameMat, // right
        frameMat, // left
        frameMat, // top
        frameMat, // bottom
        faceMat, // front (+Z)
        frameMat, // back (-Z)
      ];

      const cardMesh = new THREE.Mesh(isJesus ? jesusGeo : boxGeo, materials);
      cardMesh.position.y = isJesus ? 2.5 : 2.1;
      cardMesh.rotation.x = -0.48; // Ergonomic museum gallery tilt!
      cardMesh.userData = { personId: p.id };
      group.add(cardMesh);

      // Subtle architectural plinth base sitting on the terrace floor
      const plinth = new THREE.Mesh(plinthGeo, plinthMat);
      plinth.position.y = 0.18;
      group.add(plinth);

      group.userData = { personId: p.id, cardMesh, plinth, isJesus };
      this.plaquesGroup.add(group);
      this.plaqueGroups.set(p.id, group);
      this.plaqueFaceMats.set(p.id, faceMat);
      this.plaqueFrameMats.set(p.id, frameMat);
      this.plaqueHitMeshes.push(cardMesh);
    });
  }

  _ensurePlaqueTexture(p) {
    const mat = this.plaqueFaceMats.get(p.id);
    if (!mat) return;
    if (mat.map) mat.map.dispose();
    mat.map = this._renderPlaqueCanvas(p);
    mat.needsUpdate = true;
  }

  _buildSelectionHalo() {
    this.haloGroup = new THREE.Group();
    this.haloGroup.visible = false;
    this.scene.add(this.haloGroup);

    // Glowing architectural floor frame beneath selected plaque
    const ringGeo = new THREE.RingGeometry(4.4, 4.95, 48);
    ringGeo.rotateX(-Math.PI / 2);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: '#f0b85c',
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.haloRing = new THREE.Mesh(ringGeo, this.haloMat);
    this.haloRing.position.y = 0.08;
    this.haloGroup.add(this.haloRing);

    // Subtle soft spotlight beam from above (refined, not overpowering)
    const beamGeo = new THREE.CylinderGeometry(1.4, 4.2, 16, 24, 1, true);
    beamGeo.translate(0, 8, 0);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: '#f0b85c',
      transparent: true,
      opacity: 0.12,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.haloGroup.add(new THREE.Mesh(beamGeo, this.beamMat));
  }

  _buildTourOrb() {
    const geo = new THREE.SphereGeometry(0.55, 16, 16);
    this.tourOrb = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#fff4cf' })
    );
    this.tourOrb.visible = false;
    this.scene.add(this.tourOrb);
  }

  _rebuildSceneLayout() {
    // 1. Compute zero-overlap positions for active lineage + canon
    const { positions, terraceMeta } = computeLayoutPositions(
      this.activeLineageSet,
      this.layoutMode,
      this.elevScale
    );
    this.nodePos = positions;

    // 2. Position active 3D plaques & ensure Retina textures
    const tilt = this.viewMode === '2d' ? -Math.PI / 2 : -0.48;
    PEOPLE.forEach((p) => {
      const grp = this.plaqueGroups.get(p.id);
      if (!grp) return;
      const pos = positions.get(p.id);
      if (!pos) {
        grp.visible = false;
        return;
      }
      grp.visible = true;
      grp.position.set(pos.x, pos.y, pos.z);
      grp.userData.cardMesh.rotation.x = tilt;
      grp.userData.plinth.visible = this.viewMode === '3d';
      if (!this.plaqueFaceMats.get(p.id)?.map) {
        this._ensurePlaqueTexture(p);
      }
    });

    // 3. Rebuild sculpted 3D Era Terraces & Region labels
    this._rebuildTerraces(terraceMeta);

    // 4. Rebuild sculpted 3D Golden Ribbons & Family Branches for active edges
    this._rebuildEdges();

    // 5. Refresh highlight states
    this._refreshVisualStates();
  }

  _rebuildTerraces(terraceMeta) {
    // Dispose previous terrace meshes
    while (this.terraceGroup.children.length) {
      const obj = this.terraceGroup.children.pop();
      obj.geometry?.dispose();
      obj.material?.dispose();
    }
    this.regionLayer.innerHTML = '';
    this.regionEls = [];

    if (this.layoutMode === 'tree') {
      // Determine total width of active plaques
      let maxAbsX = 42;
      this.nodePos.forEach((pos) => {
        maxAbsX = Math.max(maxAbsX, Math.abs(pos.x) + 12);
      });
      const width = maxAbsX * 2;

      terraceMeta.forEach((t, idx) => {
        const depth = Math.max(10, t.zEnd - t.zStart);
        const slabGeo = new THREE.BoxGeometry(width, 0.55, depth);
        const slabMat = new THREE.MeshStandardMaterial({
          color: idx % 2 === 0 ? '#162825' : '#12221f',
          roughness: 0.9,
          metalness: 0.08,
        });
        const slab = new THREE.Mesh(slabGeo, slabMat);
        slab.position.set(0, t.y - 0.3, t.zCenter);
        this.terraceGroup.add(slab);

        // Antique brass inlaid front trim strip
        const trimGeo = new THREE.BoxGeometry(width, 0.14, 0.22);
        const trimMat = new THREE.MeshStandardMaterial({
          color: t.era.color,
          emissive: t.era.color,
          emissiveIntensity: 0.22,
          roughness: 0.4,
          metalness: 0.65,
        });
        const trim = new THREE.Mesh(trimGeo, trimMat);
        trim.position.set(0, t.y + 0.02, t.zEnd);
        this.terraceGroup.add(trim);

        // Projected Era banner on left flank of each terrace
        const el = document.createElement('div');
        el.className = 'reg-lb era-lb';
        el.innerHTML = `<em>${t.era.en}</em><span>${t.era.label}</span>`;
        this.regionLayer.appendChild(el);
        this.regionEls.push({
          el,
          pos: new THREE.Vector3(-width / 2 + 5, t.y + 1.2, t.zCenter),
        });
      });
    } else if (this.layoutMode === 'geo') {
      // Sculpted 3D Ancient Near East & Holy Land Relief Atlas (inspired by jangyu-church.github.io/paul)
      const mapW = 196;
      const mapH = 132;
      const segX = 110;
      const segZ = 76;
      const geo = new THREE.PlaneGeometry(mapW, mapH, segX, segZ);
      geo.rotateX(-Math.PI / 2);

      const isSea = (x, z) => {
        const coastX = -24 + Math.sin(z * 0.08) * 3.5 - (z > 14 ? (z - 14) * 1.4 : 0);
        const inMed = x < coastX && z > -26 + (x < -45 ? -10 : 0) && z < 26;
        const inCyprus = Math.hypot((x + 42) * 0.85, (z + 14) * 1.6) < 7.2;
        const inRedSea = (x < -28 && x > -44 && z > 42) || (Math.abs(x + 22 - (z - 36) * 0.25) < 3.2 && z > 34);
        const inGulf = x > 58 && z > 28 && Math.hypot(x - 74, z - 44) < 22;
        return (inMed && !inCyprus) || inRedSea || inGulf;
      };

      const getElev = (x, z) => {
        if (isSea(x, z)) return -0.65;
        const ararat = 4.6 * Math.exp(-((x - 36) ** 2 / 480 + (z + 36) ** 2 / 260));
        const lebanon = 3.2 * Math.exp(-((x + 14) ** 2 / 140 + (z + 20) ** 2 / 180));
        const judea = 2.4 * Math.exp(-((x + 16) ** 2 / 120 + (z - 14) ** 2 / 240));
        const sinai = 2.6 * Math.exp(-((x + 34) ** 2 / 140 + (z - 40) ** 2 / 130));
        const zagros = 4.4 * Math.exp(-((x - 76) ** 2 / 360 + (z - 6) ** 2 / 780));
        const anatolia = 3.4 * Math.exp(-((x + 52) ** 2 / 520 + (z + 44) ** 2 / 180));
        const rift = -1.2 * Math.exp(-((x + 8) ** 2 / 16 + (z - 8) ** 2 / 360));
        const noise =
          Math.sin(x * 0.13) * Math.cos(z * 0.15) * 0.45 +
          Math.sin(x * 0.27 + z * 0.21) * 0.22;
        return Math.max(0.15, (0.65 + ararat + lebanon + judea + sinai + zagros + anatolia + rift + noise) * this.elevScale);
      };

      const posAttr = geo.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const z = posAttr.getZ(i);
        posAttr.setY(i, getElev(x, z));
      }
      geo.computeVertexNormals();

      const texW = 1024;
      const texH = 688;
      const c = document.createElement('canvas');
      c.width = texW;
      c.height = texH;
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(texW, texH);
      const data = img.data;

      for (let py = 0; py < texH; py++) {
        const z = (py / texH - 0.5) * mapH;
        for (let px = 0; px < texW; px++) {
          const x = (px / texW - 0.5) * mapW;
          const idx = (py * texW + px) * 4;
          if (isSea(x, z)) {
            const shoreDist = Math.min(1, Math.abs(x + 24) / 48);
            data[idx] = Math.round(32 - shoreDist * 14);
            data[idx + 1] = Math.round(112 - shoreDist * 38);
            data[idx + 2] = Math.round(130 - shoreDist * 26);
            data[idx + 3] = 255;
          } else {
            const h = getElev(x, z) / Math.max(0.5, this.elevScale);
            const t = Math.min(1, h / 5.2);
            const fertile =
              Math.exp(-((x + 50) ** 2 / 42 + (z - 36) ** 2 / 260)) +
              Math.exp(-((x - 42 + z * 0.3) ** 2 / 70 + (z - 4) ** 2 / 900));
            const f = Math.min(1, fertile * 0.75);
            const r = 136 + t * 52 - f * 48;
            const g = 116 + t * 28 + f * 18;
            const b = 74 + t * 10 - f * 16;
            const dx = getElev(x + 1.2, z) - getElev(x - 1.2, z);
            const dz = getElev(x, z + 1.2) - getElev(x, z - 1.2);
            const shade = Math.max(0.72, Math.min(1.24, 1.0 - dx * 0.14 - dz * 0.1));
            data[idx] = Math.min(255, Math.max(0, Math.round(r * shade)));
            data[idx + 1] = Math.min(255, Math.max(0, Math.round(g * shade)));
            data[idx + 2] = Math.min(255, Math.max(0, Math.round(b * shade)));
            data[idx + 3] = 255;
          }
        }
      }
      ctx.putImageData(img, 0, 0);

      const toPx = (x, z) => [(x / mapW + 0.5) * texW, (z / mapH + 0.5) * texH];
      ctx.strokeStyle = 'rgba(72, 168, 184, 0.85)';
      ctx.lineCap = 'round';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(...toPx(20, -40));
      ctx.quadraticCurveTo(...toPx(28, -10), ...toPx(52, 14));
      ctx.lineTo(...toPx(64, 30));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(...toPx(36, -38));
      ctx.quadraticCurveTo(...toPx(52, -12), ...toPx(60, 14));
      ctx.lineTo(...toPx(66, 30));
      ctx.stroke();
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(...toPx(-52, 26));
      ctx.quadraticCurveTo(...toPx(-50, 44), ...toPx(-54, 62));
      ctx.stroke();
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(...toPx(-9, -12));
      ctx.lineTo(...toPx(-9, 18));
      ctx.stroke();
      ctx.fillStyle = '#338fa3';
      ctx.beginPath();
      ctx.ellipse(...toPx(-9, 19), 5, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(...toPx(-9, -11), 4, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      const mapTex = new THREE.CanvasTexture(c);
      mapTex.colorSpace = THREE.SRGBColorSpace;
      mapTex.anisotropy = 8;

      const mat = new THREE.MeshStandardMaterial({
        map: mapTex,
        roughness: 0.86,
        metalness: 0.05,
      });
      const terrainMesh = new THREE.Mesh(geo, mat);
      terrainMesh.position.y = -0.35;
      this.terraceGroup.add(terrainMesh);

      const frameGeo = new THREE.BoxGeometry(mapW + 2.4, 1.4, mapH + 2.4);
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#203330',
        roughness: 0.7,
        metalness: 0.3,
      });
      const frameMesh = new THREE.Mesh(frameGeo, frameMat);
      frameMesh.position.y = -1.25;
      this.terraceGroup.add(frameMesh);

      terraceMeta.forEach(({ region }) => {
        if (!region) return;
        const el = document.createElement('div');
        el.className = 'reg-lb house-lb';
        el.style.setProperty('--hc', region.color);
        el.textContent = region.label;
        this.regionLayer.appendChild(el);
        this.regionEls.push({
          el,
          pos: new THREE.Vector3(region.x, 1.0, region.z - 6.8),
        });
      });

      const seaEl = document.createElement('div');
      seaEl.className = 'reg-lb era-lb';
      seaEl.innerHTML = `<em>MEDITERRANEAN SEA</em><span>지 중 해</span>`;
      this.regionLayer.appendChild(seaEl);
      this.regionEls.push({
        el: seaEl,
        pos: new THREE.Vector3(-56, 0.5, 4),
      });
    } else if (this.layoutMode === 'radial') {
      terraceMeta.forEach((t) => {
        const ringGeo = new THREE.RingGeometry(t.radius - 0.18, t.radius + 0.18, 96);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
          color: t.era.color,
          transparent: true,
          opacity: 0.32,
          side: THREE.DoubleSide,
        });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.y = t.y - 0.05;
        this.terraceGroup.add(ring);
      });
    } else if (this.layoutMode === 'timeline') {
      terraceMeta.forEach((t) => {
        const laneGeo = new THREE.PlaneGeometry(240, 8.8);
        laneGeo.rotateX(-Math.PI / 2);
        const laneMat = new THREE.MeshStandardMaterial({
          color: '#142623',
          roughness: 0.9,
          transparent: true,
          opacity: 0.72,
        });
        const lane = new THREE.Mesh(laneGeo, laneMat);
        lane.position.set(0, t.y - 0.08, t.z);
        this.terraceGroup.add(lane);

        const el = document.createElement('div');
        el.className = 'reg-lb house-lb';
        el.style.setProperty('--hc', t.color);
        el.textContent = t.label;
        this.regionLayer.appendChild(el);
        this.regionEls.push({
          el,
          pos: new THREE.Vector3(-82, t.y + 1.2, t.z),
        });
      });
    }
  }

  _rebuildEdges() {
    while (this.edgesGroup.children.length) {
      const obj = this.edgesGroup.children.pop();
      obj.geometry?.dispose();
      obj.material?.dispose();
    }
    this.edgeMeshes = [];

    EDGES.forEach((edge) => {
      const a = this.nodePos.get(edge.from);
      const b = this.nodePos.get(edge.to);
      if (!a || !b) return;

      // Connect gracefully along terrace floor level so ribbons flow cleanly behind/under plaques!
      const pA = new THREE.Vector3(a.x, a.y + 0.45, a.z + (this.layoutMode === 'tree' ? 1.8 : 0));
      const pB = new THREE.Vector3(b.x, b.y + 0.45, b.z - (this.layoutMode === 'tree' ? 1.8 : 0));

      let curve;
      if (edge.type === 'spouse') {
        const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
        mid.y += 1.6;
        curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(a.x, a.y + 0.7, a.z),
          mid,
          new THREE.Vector3(b.x, b.y + 0.7, b.z)
        );
      } else if (this.layoutMode === 'tree') {
        // Architectural S-curve (vertical genealogy connector!)
        const midZ = (pA.z + pB.z) * 0.5;
        const c1 = new THREE.Vector3(pA.x, pA.y + 0.25, midZ);
        const c2 = new THREE.Vector3(pB.x, pB.y + 0.25, midZ);
        curve = new THREE.CubicBezierCurve3(pA, c1, c2, pB);
      } else if (this.layoutMode === 'geo') {
        const dist = pA.distanceTo(pB);
        const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
        mid.y += Math.min(18, 2.2 + dist * 0.18);
        curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(a.x, a.y + 0.8, a.z),
          mid,
          new THREE.Vector3(b.x, b.y + 0.8, b.z)
        );
      } else {
        const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
        mid.y += Math.min(5, 1.2 + pA.distanceTo(pB) * 0.08);
        curve = new THREE.QuadraticBezierCurve3(pA, mid, pB);
      }

      let baseColor = '#5fa8d3';
      let radius = 0.11;
      if (edge.type === 'blood') {
        if (edge.isMessiah) {
          baseColor = '#f0b85c';
          radius = 0.21;
        } else {
          baseColor = HOUSES[PERSON_MAP.get(edge.to)?.house]?.color || '#6faea3';
          radius = 0.11;
        }
      } else if (edge.type === 'legal') {
        baseColor = '#ffe09e';
        radius = 0.12;
      } else if (edge.type === 'spouse') {
        baseColor = '#e08ba3';
        radius = 0.085;
      } else {
        baseColor = '#6ec7b8';
        radius = 0.075;
      }

      let mesh;
      if (edge.type === 'blood') {
        const tubeGeo = new THREE.TubeGeometry(curve, 20, radius, 6, false);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: baseColor,
          emissive: baseColor,
          emissiveIntensity: edge.isMessiah ? 0.55 : 0.25,
          roughness: 0.35,
          metalness: 0.45,
          transparent: true,
          opacity: edge.isMessiah ? 0.92 : 0.62,
        });
        mesh = new THREE.Mesh(tubeGeo, tubeMat);
      } else {
        // Dashed architectural arc for legal / spouse / kin
        const pts = curve.getPoints(22);
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineDashedMaterial({
          color: baseColor,
          dashSize: edge.type === 'legal' ? 1.3 : 0.85,
          gapSize: 0.55,
          transparent: true,
          opacity: edge.type === 'legal' ? 0.8 : 0.55,
        });
        mesh = new THREE.Line(geo, mat);
        mesh.computeLineDistances();
      }

      this.edgesGroup.add(mesh);
      this.edgeMeshes.push({
        edge,
        mesh,
        baseColor: new THREE.Color(baseColor),
      });
    });
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.resize());

    let downX = 0;
    let downY = 0;
    const dom = this.renderer.domElement;

    dom.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
      this.camAnim = null;
    });

    dom.addEventListener('pointermove', (e) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const visibleHits = this.plaqueHitMeshes.filter((m) => m.parent?.visible);
      const hits = this.raycaster.intersectObjects(visibleHits, false);
      const pid = hits.length > 0 ? hits[0].object.userData?.personId : null;
      if (pid !== this.hoveredId) {
        this.hoveredId = pid;
        dom.style.cursor = pid ? 'pointer' : 'grab';
      }
    });

    dom.addEventListener('pointerup', (e) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 6) return;
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);
      const visibleHits = this.plaqueHitMeshes.filter((m) => m.parent?.visible);
      const hits = this.raycaster.intersectObjects(visibleHits, false);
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

  setLayout(mode) {
    this.layoutMode = mode === 'terrain' ? 'tree' : mode;
    this._rebuildSceneLayout();
    this.fitLineage();
  }

  setElevationScale(scale) {
    this.elevScale = scale;
    this._rebuildSceneLayout();
  }

  setViewMode(mode) {
    this.viewMode = mode;
    const tilt = mode === '2d' ? -Math.PI / 2 : -0.48;
    this.plaqueGroups.forEach((grp) => {
      grp.userData.cardMesh.rotation.x = tilt;
      grp.userData.plinth.visible = mode === '3d';
    });
    const tgt = this.controls.target.clone();
    const dist = Math.max(40, this.camera.position.distanceTo(tgt));
    if (mode === '2d') {
      this._animateCamera(new THREE.Vector3(tgt.x, dist * 1.12, tgt.z + 0.6), tgt, 600);
    } else {
      this._animateCamera(new THREE.Vector3(tgt.x, dist * 0.56, tgt.z + dist * 0.74), tgt, 600);
    }
  }

  setShowOriginal(flag) {
    this.showOriginal = flag;
    this.activeLineageSet.forEach((id) => {
      const p = PERSON_MAP.get(id);
      if (p) this._ensurePlaqueTexture(p);
    });
  }

  setShowRegions(flag) {
    this.showRegions = flag;
    this.regionLayer.style.display = flag ? 'block' : 'none';
  }

  setTranslation(mode) {
    this.translation = mode;
    this.activeLineageSet.forEach((id) => {
      const p = PERSON_MAP.get(id);
      if (p) this._ensurePlaqueTexture(p);
    });
  }

  setCanonMode(mode) {
    this.canonMode = mode;
    if (this.activeLineage) {
      this.setLineage(this.activeLineage);
    }
  }

  setLineage(lineage) {
    this.activeLineage = lineage;
    this.pathHighlight = null;
    this.pathPairs = null;
    this.accentColor = new THREE.Color(lineage.color || '#e5b96f');
    this.haloMat.color.copy(this.accentColor);
    this.beamMat.color.copy(this.accentColor);

    this.activeLineageSet = new Set(
      PEOPLE.filter(
        (p) =>
          isInCanon(p, this.canonMode) &&
          (lineage.id === 'all' || p.lineages.includes(lineage.id))
      ).map((p) => p.id)
    );

    this._rebuildSceneLayout();
    this.fitLineage();
  }

  selectPerson(id, shouldFly = true) {
    this.selectedId = id;
    this.relatedSet = new Set();
    if (id && PERSON_MAP.has(id)) {
      this.relatedSet.add(id);
      getAncestors(id, 50).forEach((x) => this.relatedSet.add(x));
      getDescendants(id, 50).forEach((x) => this.relatedSet.add(x));
      const p = PERSON_MAP.get(id);
      p.spouses.forEach((x) => this.relatedSet.add(x));
      p.kin.forEach((x) => this.relatedSet.add(x));
    }

    this.haloGroup.visible = Boolean(id && this.nodePos.has(id));
    this._refreshVisualStates();
    if (shouldFly && id) {
      this.flyToPerson(id);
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

    const box = new THREE.Box3();
    pathIds.forEach((id) => {
      const p = this.nodePos.get(id);
      if (p) box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z));
    });
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.z, 40);
    const dist = Math.min(240, Math.max(48, maxDim * 1.1));
    this._animateCamera(
      new THREE.Vector3(center.x, center.y + dist * 0.56, center.z + dist * 0.72),
      center,
      780
    );
  }

  setTourOrbBetween(idA, idB, t) {
    const a = this.nodePos.get(idA);
    const b = this.nodePos.get(idB);
    if (!a || !b) {
      this.tourOrb.visible = false;
      return;
    }
    this.tourOrb.visible = true;
    const pA = new THREE.Vector3(a.x, a.y + 3.2, a.z);
    const pB = new THREE.Vector3(b.x, b.y + 3.2, b.z);
    const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
    mid.y += 4.0;
    const u = 1 - t;
    this.tourOrb.position.set(
      u * u * pA.x + 2 * u * t * mid.x + t * t * pB.x,
      u * u * pA.y + 2 * u * t * mid.y + t * t * pB.y,
      u * u * pA.z + 2 * u * t * mid.z + t * t * pB.z
    );
  }

  hideTourOrb() {
    this.tourOrb.visible = false;
  }

  flyToPerson(id) {
    const p = this.nodePos.get(id);
    if (!p) return;
    const target = new THREE.Vector3(p.x, p.y + 1.8, p.z);
    const offset =
      this.viewMode === '2d'
        ? new THREE.Vector3(0, 42, 0.5)
        : new THREE.Vector3(0, 26, 38);
    this._animateCamera(target.clone().add(offset), target, 720);
  }

  fitLineage() {
    if (this.layoutMode === 'geo') {
      // Grand overview of the sculpted Ancient Near East & Holy Land 3D relief map
      const focus = new THREE.Vector3(2, 1.5, 4);
      const camPos =
        this.viewMode === '2d'
          ? new THREE.Vector3(2, 185, 4.5)
          : new THREE.Vector3(2, 108, 128);
      this._animateCamera(camPos, focus, 820);
      return;
    }
    if (!this.nodePos.size) return;
    const box = new THREE.Box3();
    this.nodePos.forEach((p) => box.expandByPoint(new THREE.Vector3(p.x, p.y, p.z)));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const isHuge = this.activeLineage?.id === 'all';
    const maxDim = isHuge ? 54 : Math.max(size.x, size.z, 46);
    const dist = Math.min(220, Math.max(52, maxDim * 1.05));

    const focus = isHuge && this.nodePos.has('jesus')
      ? new THREE.Vector3(this.nodePos.get('jesus').x, this.nodePos.get('jesus').y + 1.5, this.nodePos.get('jesus').z - 6)
      : center;

    const camPos =
      this.viewMode === '2d'
        ? new THREE.Vector3(focus.x, focus.y + dist * 1.12, focus.z + 0.6)
        : new THREE.Vector3(focus.x, focus.y + dist * 0.54, focus.z + dist * 0.74);

    this._animateCamera(camPos, focus, 800);
  }

  _animateCamera(toPos, toTarget, duration = 720) {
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

    this.activeLineageSet.forEach((id) => {
      const grp = this.plaqueGroups.get(id);
      const faceMat = this.plaqueFaceMats.get(id);
      const frameMat = this.plaqueFrameMats.get(id);
      if (!grp || !faceMat || !frameMat) return;

      const isSel = id === this.selectedId;
      const inPath = hasPath && this.pathHighlight.has(id);
      const isRel = hasPath ? inPath : this.relatedSet.has(id);

      let opacity = 1.0;
      let scale = 1.0;
      let frameEmissive = 0.1;

      if (hasPath) {
        if (inPath) {
          opacity = 1.0;
          scale = 1.12;
          frameEmissive = 0.9;
        } else {
          opacity = 0.22;
        }
      } else if (hasSel) {
        if (isSel) {
          opacity = 1.0;
          scale = 1.16;
          frameEmissive = 0.95;
        } else if (isRel) {
          opacity = 0.98;
          scale = 1.03;
          frameEmissive = 0.32;
        } else {
          opacity = 0.34;
        }
      }

      faceMat.opacity = opacity;
      frameMat.opacity = opacity;
      frameMat.emissiveIntensity = frameEmissive;
      grp.scale.setScalar(scale);
    });

    this.edgeMeshes.forEach(({ edge, mesh, baseColor }) => {
      const pairKey = [edge.from, edge.to].sort().join('--');
      const isPathEdge = hasPath && this.pathPairs.has(pairKey);
      const isRel =
        !hasPath && hasSel && this.relatedSet.has(edge.from) && this.relatedSet.has(edge.to);

      if (isPathEdge) {
        mesh.material.color.set('#ffe08a');
        if (mesh.material.emissive) {
          mesh.material.emissive.set('#ffe08a');
          mesh.material.emissiveIntensity = 1.1;
        }
        mesh.material.opacity = 1.0;
      } else if (hasPath) {
        mesh.material.color.copy(baseColor);
        if (mesh.material.emissive) mesh.material.emissiveIntensity = 0.05;
        mesh.material.opacity = 0.08;
      } else if (isRel) {
        mesh.material.color.copy(edge.type === 'blood' ? this.accentColor : baseColor);
        if (mesh.material.emissive) {
          mesh.material.emissive.copy(this.accentColor);
          mesh.material.emissiveIntensity = 0.85;
        }
        mesh.material.opacity = 0.96;
      } else {
        mesh.material.color.copy(baseColor);
        if (mesh.material.emissive) {
          mesh.material.emissive.copy(baseColor);
          mesh.material.emissiveIntensity = hasSel ? 0.08 : edge.isMessiah ? 0.5 : 0.2;
        }
        mesh.material.opacity = hasSel ? 0.14 : edge.isMessiah ? 0.9 : 0.58;
      }
    });
  }

  _updateRegionLabels() {
    if (!this.showRegions) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const v = new THREE.Vector3();

    this.regionEls.forEach(({ el, pos }) => {
      v.copy(pos).project(this.camera);
      if (v.z > 1 || v.x < -1.06 || v.x > 1.06 || v.y < -1.06 || v.y > 1.06) {
        el.style.display = 'none';
        return;
      }
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      if (sx < 340 && sy < 170) {
        el.style.display = 'none';
        return;
      }
      el.style.display = 'flex';
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    });
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const t = this.clock.getElapsedTime();

    if (this.camAnim) {
      const elapsed = performance.now() - this.camAnim.start;
      const raw = Math.min(1, elapsed / this.camAnim.duration);
      const k = raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2;
      this.camera.position.lerpVectors(this.camAnim.fromPos, this.camAnim.toPos, k);
      this.controls.target.lerpVectors(this.camAnim.fromTarget, this.camAnim.toTarget, k);
      if (raw >= 1) this.camAnim = null;
    }

    if (this.haloGroup.visible && this.selectedId) {
      const p = this.nodePos.get(this.selectedId);
      if (p) {
        this.haloGroup.position.set(p.x, p.y, p.z);
        const pulse = 1 + Math.sin(t * 2.6) * 0.06;
        this.haloRing.scale.setScalar(pulse);
      }
    }

    if (this.particles) {
      this.particles.rotation.y = t * 0.008;
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this._updateRegionLabels();
  }
}
