/**
 * GlbLab3D: Interactive GLB drop-in analyzer, surface/crease splitter,
 * glossy paint / random color studio, keybed calibration + 3" apron builder,
 * mirror-symmetry deduplication, and standardized piano3d-case-v1 GLB exporter.
 */
class GlbLab3D {
  static QUICK_TAGS = [
    { id: 'white_key', label: 'White Key', color: '#f8fafc', bg: '#334155' },
    { id: 'black_key', label: 'Black Key', color: '#cbd5e1', bg: '#1e293b' },
    { id: 'lowest_white_key', label: 'Lowest White', color: '#fef08a', bg: '#713f12' },
    { id: 'highest_white_key', label: 'Highest White', color: '#fde68a', bg: '#78350f' },
    { id: 'case_body', label: 'Case / Body', color: '#fdba74', bg: '#7c2d12' },
    { id: 'back_lid', label: 'Back / Lid', color: '#7dd3fc', bg: '#0c4a6e' },
    { id: 'keybed_apron', label: 'Keybed / Apron', color: '#a7f3d0', bg: '#065f46' },
    { id: 'stand_legs', label: 'Stand / Legs', color: '#c4b5fd', bg: '#4c1d95' },
    { id: 'chair_bench', label: 'Chair / Bench', color: '#f9a8d4', bg: '#831843' },
    { id: 'pedals', label: 'Pedals', color: '#86efac', bg: '#14532d' },
    { id: 'decal_logo', label: 'Logo / Decal', color: '#a5f3fc', bg: '#164e63' },
    { id: 'remove', label: '✕ Remove', color: '#fecaca', bg: '#7f1d1d' }
  ];

  static POP_PALETTE = ['#e11d48', '#0284c7', '#f59e0b', '#7c3aed', '#10b981', '#f97316', '#ec4899', '#06b6d4'];
  static WALNUT_PALETTE = ['#4a2c18', '#3b2110', '#d4a373', '#2b190d', '#f59e0b', '#5c3820'];

  constructor(pianoAsset, app = null, opts = {}) {
    this.piano = pianoAsset;
    this.app = app || pianoAsset?._app || null;
    this.THREE = this.app?.THREE || pianoAsset?.THREE || globalThis.THREE;
    this.opts = opts || {};

    this.labGroup = new this.THREE.Group();
    this.labGroup.name = 'GlbLabRoot';
    if (this.app?.scene) {
      this.app.scene.add(this.labGroup);
    }

    this.modelGroup = null;
    this.sceneRoot = null;
    this.proceduralCaseGroup = null;
    this.boxHelper = null;
    this.slotHelper = null;
    this.hitMarker = null;
    this.meshRecords = [];
    this.meshByUuid = new Map();
    this.materialRecords = [];
    this.materialByUuid = new Map();
    this.clickLog = [];
    this.selectedRecord = null;
    this.fileMeta = null;
    this.normMeta = null;
    this.rotationYDeg = 0;
    this.fitConfig = null;
    this.lastCleanedExport = null;

    this._activeTab = 'parts';
    this._proceduralWasVisible = true;
    this._proceduralHidden = false;
    this._raycaster = new this.THREE.Raycaster();
    this._pointerDown = null;
    this._pickEnabled = true;
    this._savedHighlight = null;

    this.dialog = null;
    this._ui = {};
    this._boundCanvasEvents = false;
    this._bindCanvasPicking();
  }

  _mk(tag, attrs = {}, ...children) {
    if (typeof globalThis.makeElement === 'function') {
      return globalThis.makeElement(tag, attrs, ...children);
    }
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'textContent' || k === 'innerHTML') el[k] = v;
      else if (typeof v === 'boolean') { if (v) el.setAttribute(k, ''); }
      else if (v != null) el.setAttribute(k === 'className' ? 'class' : k, String(v));
    }
    children.flat().forEach(c => {
      if (typeof c === 'string') el.appendChild(document.createTextNode(c));
      else if (c instanceof Node) el.appendChild(c);
    });
    return el;
  }

  _setStatus(msg, color = '#94a3b8') {
    if (this._ui.statusEl) {
      this._ui.statusEl.textContent = msg;
      this._ui.statusEl.style.color = color;
    }
  }

  setProceduralPianoVisible(visible) {
    const on = Boolean(visible);
    if (this.piano?.root) {
      this.piano.root.visible = on;
    }
    this._proceduralHidden = !on;
    if (this._ui.procToggle) {
      this._ui.procToggle.checked = on;
    }
  }

  _bindCanvasPicking() {
      if (this._boundCanvasEvents || !this.app?.renderer?.domElement) return;
      const dom = this.app.renderer.domElement;
      this._boundCanvasEvents = true;
      this._undoHideStack = [];

      this._onPointerDown = (e) => {
        if (e.button !== 0) return;
        this._pointerDown = { x: e.clientX, y: e.clientY, t: performance.now() };
      };

      this._onPointerUp = (e) => {
        if (e.button !== 0 || !this._pointerDown || !this._pickEnabled) return;
        const dx = e.clientX - this._pointerDown.x;
        const dy = e.clientY - this._pointerDown.y;
        const dt = performance.now() - this._pointerDown.t;
        this._pointerDown = null;
        if (Math.hypot(dx, dy) > 5 || dt > 450) return;
        if (!this.modelGroup) return;
        this._pickAtClientPoint(e.clientX, e.clientY);
      };

      this._onKeyDown = (e) => {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
        if (!this.modelGroup) return;

        if ((e.key === 'Delete' || e.key === 'Backspace' || e.key === 'h' || e.key === 'H') && this.selectedRecord) {
          e.preventDefault();
          const rec = this.selectedRecord;
          this._undoHideStack.push(rec.uuid);
          this.tagRecord(rec, 'remove');
          this.setRecordVisible(rec, false);
          this.selectedRecord = null;
          this._renderSelectedInspector();
          this._setStatus(`✕ Removed/hid "${rec.name}" (press Z to undo).`, '#fbbf24');
        } else if ((e.key === 'z' || e.key === 'Z') && this._undoHideStack.length > 0) {
          e.preventDefault();
          const uuid = this._undoHideStack.pop();
          const rec = this.meshByUuid.get(uuid);
          if (rec) {
            this.tagRecord(rec, '');
            this.setRecordVisible(rec, true);
            this.selectRecord(rec);
            this._setStatus(`↩ Restored "${rec.name}".`, '#38bdf8');
          }
        }
      };

      dom.addEventListener('pointerdown', this._onPointerDown);
      dom.addEventListener('pointerup', this._onPointerUp);
      window.addEventListener('keydown', this._onKeyDown);
    }
  _pickAtClientPoint(clientX, clientY) {
    const dom = this.app?.renderer?.domElement;
    if (!dom || !this.app?.camera || !this.modelGroup) return;

    const rect = dom.getBoundingClientRect();
    const ndc = new this.THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );

    this._raycaster.setFromCamera(ndc, this.app.camera);
    const visibleMeshes = this.meshRecords
      .filter(r => r.mesh && r.visible)
      .map(r => r.mesh);

    const hits = this._raycaster.intersectObjects(visibleMeshes, false);
    if (!hits.length) {
      this._setStatus('No visible GLB mesh hit at click.', '#64748b');
      return;
    }

    const hit = hits[0];
    const rec = this.meshByUuid.get(hit.object.uuid);
    if (!rec) return;

    const hitLocal = hit.point.clone();
    this.modelGroup.worldToLocal(hitLocal);

    let hitMatName = '';
    const matIdx = hit.face ? hit.face.materialIndex : 0;
    if (Array.isArray(hit.object.material)) {
      hitMatName = hit.object.material[matIdx]?.name || `slot_${matIdx}`;
    } else if (hit.object.material) {
      hitMatName = hit.object.material.name || '';
    }

    const pickInfo = {
      meshId: rec.id,
      meshName: rec.name,
      worldPoint: this._roundVec(hit.point, 4),
      localPoint: this._roundVec(hitLocal, 4),
      faceIndex: hit.faceIndex ?? null,
      materialIndex: matIdx ?? 0,
      materialName: hitMatName
    };

    rec.lastPick = pickInfo;
    this.selectRecord(rec, pickInfo);
  }

  _roundVec(v, dec = 4) {
    const f = Math.pow(10, dec);
    return [
      Math.round(v.x * f) / f,
      Math.round(v.y * f) / f,
      Math.round(v.z * f) / f
    ];
  }

  _clearHighlight() {
    if (this._savedHighlight) {
      const { mesh, entries } = this._savedHighlight;
      if (mesh && entries) {
        entries.forEach(({ mat, emissive, emissiveIntensity }) => {
          if (mat && mat.emissive && emissive !== undefined) {
            mat.emissive.setHex(emissive);
            if (emissiveIntensity !== undefined) mat.emissiveIntensity = emissiveIntensity;
          }
        });
      }
      this._savedHighlight = null;
    }
    if (this.boxHelper) {
      this.labGroup.remove(this.boxHelper);
      this.boxHelper.geometry?.dispose?.();
      this.boxHelper.material?.dispose?.();
      this.boxHelper = null;
    }
    if (this.hitMarker) {
      this.hitMarker.visible = false;
    }
  }

  _applyHighlight(rec, pickInfo = null) {
    this._clearHighlight();
    if (!rec || !rec.mesh) return;
    const THREE = this.THREE;
    const mesh = rec.mesh;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const entries = [];
    mats.forEach(m => {
      if (m && m.emissive) {
        entries.push({
          mat: m,
          emissive: m.emissive.getHex(),
          emissiveIntensity: m.emissiveIntensity
        });
        m.emissive.setHex(0x0ea5e9);
        if (typeof m.emissiveIntensity === 'number') {
          m.emissiveIntensity = Math.max(0.45, m.emissiveIntensity || 0);
        }
      }
    });
    this._savedHighlight = { mesh, entries };

    this.boxHelper = new THREE.BoxHelper(mesh, 0x38bdf8);
    this.boxHelper.name = 'GlbSelectionBox';
    this.labGroup.add(this.boxHelper);

    if (pickInfo && pickInfo.worldPoint) {
      if (!this.hitMarker) {
        this.hitMarker = new THREE.Mesh(
          new THREE.SphereGeometry(0.012, 16, 12),
          new THREE.MeshBasicMaterial({ color: 0xfacc15, depthTest: false })
        );
        this.hitMarker.renderOrder = 999;
        this.labGroup.add(this.hitMarker);
      }
      this.hitMarker.position.set(...pickInfo.worldPoint);
      this.hitMarker.visible = true;
    }
  }

  selectRecord(rec, pickInfo = null) {
    this.selectedRecord = rec || null;
    this._applyHighlight(rec, pickInfo);
    this._renderSelectedInspector();
    this._highlightListRow();
    if (rec) {
      const sz = rec.worldSize.map(n => n.toFixed(3)).join('×');
      this._setStatus(`Selected ${rec.id}: "${rec.name}" (${sz}, ${rec.tris} tris)`, '#38bdf8');
    }
  }

  async loadFile(file) {
      if (!file) return;
      if (!this.app?.loaders?.gltf) {
        this._setStatus('GLTFLoader is not initialized.', '#f87171');
        return;
      }

      this._setStatus(`⏳ Loading ${file.name} (${(file.size / 1024).toFixed(1)} KB)...`, '#38bdf8');

      try {
        if (typeof ThreeJSLoader !== 'undefined' && ThreeJSLoader.ensureDraco) {
          await ThreeJSLoader.ensureDraco(this.app.loaders.gltf, this.app);
        }

        const buffer = await file.arrayBuffer();
        const gltf = await new Promise((resolve, reject) => {
          this.app.loaders.gltf.parse(buffer, '', resolve, reject);
        });

        this.clearModel();

        if (this.piano?.root) {
          this._proceduralWasVisible = this.piano.root.visible;
          this.setProceduralPianoVisible(false);
        }

        const THREE = this.THREE;
        const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!root) throw new Error('GLB contained no scene.');

        root.updateMatrixWorld(true);
        const foundMeta = typeof GlbQueryTools !== 'undefined'
          ? GlbQueryTools.findPianoCaseMeta(root)
          : null;
        const embeddedMeta = foundMeta?.meta || null;

        let wrapper = new THREE.Group();
        wrapper.name = 'LoadedGlbWrapper';
        wrapper.add(root);

        const rawBox = new THREE.Box3().setFromObject(root);
        const rawSize = rawBox.getSize(new THREE.Vector3());
        const rawCenter = rawBox.getCenter(new THREE.Vector3());
        let scale = 1;

        if (embeddedMeta) {
          const added = GlbQueryTools.reassembleMirrors(THREE, root);
          wrapper.updateMatrixWorld(true);

          if (embeddedMeta.keybedSlot && this.piano) {
            this.fitConfig = { ...embeddedMeta.keybedSlot };
            this.piano.minMidi = this.fitConfig.minMidi || 24;
            this.piano.maxMidi = this.fitConfig.maxMidi || 119;
            this.piano.setGlbFit(this.fitConfig);
            this.setProceduralPianoVisible(true);
          }
          if (embeddedMeta.hologramMount && this.piano?.setupHologramProjector) {
            this._hologramStyle = embeddedMeta.hologramMount.style;
            this.piano.setupHologramProjector(embeddedMeta.hologramMount);
          }
          this._setStatus(
            `✓ Recognized Luno Piano Case "${embeddedMeta.label || embeddedMeta.id}" (${added} MirrorX restored, keys + hologram ready)!`,
            '#4ade80'
          );
        } else {
          const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z, 0.0001);
          scale = 1.4 / maxDim;
          wrapper.scale.setScalar(scale);
          wrapper.position.set(
            -rawCenter.x * scale,
            -rawBox.min.y * scale,
            -rawCenter.z * scale
          );
          wrapper.updateMatrixWorld(true);
        }

        this.labGroup.add(wrapper);
        this.modelGroup = wrapper;
        this.sceneRoot = root;
        this.rotationYDeg = 0;

        const worldBox = new THREE.Box3().setFromObject(wrapper);
        const worldSize = worldBox.getSize(new THREE.Vector3());
        const worldCenter = worldBox.getCenter(new THREE.Vector3());

        this.fileMeta = {
          fileName: file.name,
          fileSizeBytes: file.size,
          animationsCount: Array.isArray(gltf.animations) ? gltf.animations.length : 0
        };
        this.normMeta = {
          scaleFactor: Number(scale.toFixed(6)),
          rotationYDeg: 0,
          rawSize: this._roundVec(rawSize, 4),
          rawMin: this._roundVec(rawBox.min, 4),
          rawMax: this._roundVec(rawBox.max, 4),
          worldSize: this._roundVec(worldSize, 4),
          worldCenter: this._roundVec(worldCenter, 4)
        };

        this._indexModel(root, wrapper);

        if (!embeddedMeta) {
          this._setStatus(
            `✓ Loaded "${file.name}" — ${this.meshRecords.length} meshes, ${this.materialRecords.length} materials. Use Parts/Keys/Orient tabs to analyze & export.`,
            '#4ade80'
          );
        }

        this._frameCamera(new THREE.Box3().setFromObject(wrapper));
        this._renderPartsList();
        this._renderMaterialsList();
        this._renderSelectedInspector();
        this._renderFitPanel();
        this._renderExportPanel();
      } catch (err) {
        console.error('[GlbLab3D] Load failed:', err);
        this._setStatus(`Error loading GLB: ${err.message}`, '#f87171');
      }
    }
  rotateModelY(deltaDeg, frameAfter = true) {
    if (!this.modelGroup || !this.sceneRoot) return;
    const THREE = this.THREE;
    this.rotationYDeg = ((this.rotationYDeg + deltaDeg) % 360 + 360) % 360;
    if (this.rotationYDeg > 180) this.rotationYDeg -= 360;

    this._clearHighlight();
    this.modelGroup.rotation.set(0, (this.rotationYDeg * Math.PI) / 180, 0);
    this.modelGroup.position.set(0, 0, 0);
    this.modelGroup.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(this.modelGroup);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    this.modelGroup.position.set(-center.x, -box.min.y, -center.z);
    this.modelGroup.updateMatrixWorld(true);

    const worldBox = new THREE.Box3().setFromObject(this.modelGroup);
    if (this.normMeta) {
      this.normMeta.rotationYDeg = this.rotationYDeg;
      this.normMeta.worldSize = this._roundVec(size, 4);
      this.normMeta.worldCenter = this._roundVec(worldBox.getCenter(new THREE.Vector3()), 4);
    }

    this._refreshAllRecordBounds();
    if (frameAfter) this._frameCamera(worldBox);
    if (this.selectedRecord) this._applyHighlight(this.selectedRecord);
    this._renderSelectedInspector();
    this._renderPartsList();
    if (this._ui.rotLabel) this._ui.rotLabel.textContent = `Current Yaw: ${this.rotationYDeg}°`;
    this._setStatus(`Rotated GLB to ${this.rotationYDeg}° yaw (bounds updated).`, '#38bdf8');
  }

  autoFaceFrontZ() {
    if (!this.meshRecords.length || typeof GlbQueryTools === 'undefined') return 0;
    const recRot = GlbQueryTools.detectRecommendedRotationY(this.meshRecords, this.materialRecords);
    if (recRot !== 0) {
      this.rotateModelY(recRot, true);
    } else {
      this._setStatus('Keys already face +Z.', '#4ade80');
    }
    return recRot;
  }

  _refreshAllRecordBounds() {
    if (!this.modelGroup) return;
    const THREE = this.THREE;
    const invScale = 1 / (this.normMeta?.scaleFactor || 1);
    this.modelGroup.updateMatrixWorld(true);
    for (const r of this.meshRecords) {
      if (!r.mesh) continue;
      const box = new THREE.Box3().setFromObject(r.mesh);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      r.worldMin = this._roundVec(box.min, 4);
      r.worldMax = this._roundVec(box.max, 4);
      r.worldCenter = this._roundVec(center, 4);
      r.worldSize = this._roundVec(size, 4);
      r.rawSize = this._roundVec(size.clone().multiplyScalar(invScale), 4);
    }
  }

  splitSelectedByIslands(bundleSmallUnder = 24) {
      const rec = this.selectedRecord;
      if (!rec || !rec.mesh || typeof GlbQueryTools === 'undefined') return;
      const res = GlbQueryTools.splitByIslands(this.THREE, rec.mesh, { bundleSmallUnder });
      if (!res.split) {
        this._setStatus(res.reason || 'Could not split mesh.', '#fbbf24');
        return;
      }
      this._replaceMeshWithGroup(rec, res.meshes);
      this._setStatus(`✓ Split "${rec.name}" into ${res.count} parts (tiny rivets bundled)!`, '#4ade80');
    }
  splitSelectedBySurfaces() {
    const rec = this.selectedRecord;
    if (!rec || !rec.mesh || typeof GlbQueryTools === 'undefined') return;
    const res = GlbQueryTools.splitByCreaseAngle(this.THREE, rec.mesh, 32, 8);
    if (!res.split) {
      this._setStatus(res.reason || 'Could not split surfaces.', '#fbbf24');
      return;
    }
    this._replaceMeshWithGroup(rec, res.meshes);
    this._setStatus(`✓ Split "${rec.name}" into ${res.count} paintable surface panels!`, '#4ade80');
  }

  splitAllCabinetSurfaces() {
    if (!this.meshRecords.length || typeof GlbQueryTools === 'undefined') return;
    const targets = this.meshRecords.filter(r =>
      r.visible &&
      !['white_key', 'black_key', 'lowest_white_key', 'highest_white_key', 'pedals'].includes(r.tag) &&
      r.tris >= 40
    );
    let totalNew = 0;
    for (const r of targets) {
      const res = GlbQueryTools.splitByCreaseAngle(this.THREE, r.mesh, 32, 8);
      if (res.split) {
        const src = r.mesh;
        const parent = src.parent;
        if (!parent) continue;
        this._clearHighlight();
        const grp = new this.THREE.Group();
        grp.name = src.name || 'SurfacesGroup';
        grp.position.copy(src.position);
        grp.quaternion.copy(src.quaternion);
        grp.scale.copy(src.scale);
        res.meshes.forEach(m => grp.add(m));
        parent.add(grp);
        parent.remove(src);
        src.geometry?.dispose?.();
        totalNew += res.count;
      }
    }
    this._reindexPreservingTags();
    this._setStatus(
      totalNew > 0
        ? `✓ Split cabinet into ${this.meshRecords.filter(r => r.visible).length} paintable surfaces!`
        : 'Cabinet surfaces are already split.',
      '#4ade80'
    );
  }

  splitSelectedByMaterials() {
    const rec = this.selectedRecord;
    if (!rec || !rec.mesh || typeof GlbQueryTools === 'undefined') return;
    const res = GlbQueryTools.splitByMaterial(this.THREE, rec.mesh);
    if (!res.split) {
      this._setStatus(res.reason || 'Could not split by material.', '#fbbf24');
      return;
    }
    this._replaceMeshWithGroup(rec, res.meshes);
    this._setStatus(`✓ Split "${rec.name}" into ${res.count} material meshes!`, '#4ade80');
  }

  _replaceMeshWithGroup(rec, newMeshes) {
    const src = rec.mesh;
    const parent = src.parent;
    if (!parent) return;

    this._clearHighlight();
    const grp = new this.THREE.Group();
    grp.name = src.name || 'SplitGroup';
    grp.position.copy(src.position);
    grp.quaternion.copy(src.quaternion);
    grp.scale.copy(src.scale);
    newMeshes.forEach(m => grp.add(m));

    parent.add(grp);
    parent.remove(src);
    src.geometry?.dispose?.();

    this._reindexPreservingTags();
  }

  _reindexPreservingTags() {
    const prevTags = new Map();
    this.meshRecords.forEach(r => {
      if (r.tag || r.note) prevTags.set(r.uuid, { tag: r.tag, note: r.note });
    });
    this._indexModel(this.sceneRoot, this.modelGroup);
    this.meshRecords.forEach(r => {
      const saved = prevTags.get(r.uuid);
      if (saved) {
        r.tag = saved.tag;
        r.note = saved.note;
      } else if (r.mesh?.userData?.pianoRole) {
        r.tag = r.mesh.userData.pianoRole;
      }
    });
    this._renderPartsList();
    this._renderMaterialsList();
    this._renderSelectedInspector();
  }

  _makeGlossyPhysicalMaterial(colorHex, name = 'GlossPaint', opts = {}) {
      const THREE = this.THREE;
      return new THREE.MeshPhysicalMaterial({
        name,
        color: new THREE.Color(colorHex),
        roughness: opts.roughness !== undefined ? opts.roughness : 0.14,
        metalness: opts.metalness !== undefined ? opts.metalness : 0.06,
        clearcoat: opts.clearcoat !== undefined ? opts.clearcoat : 1.0,
        clearcoatRoughness: opts.clearcoatRoughness !== undefined ? opts.clearcoatRoughness : 0.06,
        reflectivity: 0.95,
        side: THREE.DoubleSide
      });
    }
  _randomBrightColorHex() {
    const THREE = this.THREE;
    const c = new THREE.Color();
    c.setHSL(Math.random(), 0.78 + Math.random() * 0.2, 0.48 + Math.random() * 0.14);
    return '#' + c.getHexString();
  }

  randomizeShinyPaint(opts = {}) {
    if (!this.meshRecords.length) return;
    if (opts.splitSurfaces !== false) {
      this.splitAllCabinetSurfaces();
    }
    this._clearHighlight();

    let painted = 0;
    for (const r of this.meshRecords) {
      if (!r.visible || !r.mesh) continue;
      const isBrassPedal = r.tag === 'pedals' || /paddle|pedal/i.test(`${r.name} ${r.path}`);
      if (isBrassPedal && !opts.includePedals) {
        r.mesh.material = this._makeGlossyPhysicalMaterial('#fbbf24', `${r.name}_brass`, {
          roughness: 0.2,
          metalness: 0.88,
          clearcoat: 0.6
        });
      } else {
        const hex = this._randomBrightColorHex();
        r.mesh.material = this._makeGlossyPhysicalMaterial(hex, `${r.name}_paint`);
      }
      painted++;
    }
    this._reindexPreservingTags();
    this._setStatus(`✨ Applied shiny random lacquer paint across ${painted} surfaces!`, '#4ade80');
  }

  applyGlossPianoBlack() {
    if (!this.meshRecords.length) return;
    this._clearHighlight();
    let count = 0;
    for (const r of this.meshRecords) {
      if (!r.visible || !r.mesh) continue;
      const isBrassPedal = r.tag === 'pedals' || /paddle|pedal/i.test(`${r.name} ${r.path}`);
      if (isBrassPedal) {
        r.mesh.material = this._makeGlossyPhysicalMaterial('#f5c55a', `${r.name}_brass`, {
          roughness: 0.2,
          metalness: 0.9,
          clearcoat: 0.5
        });
      } else {
        r.mesh.material = this._makeGlossyPhysicalMaterial('#0a0b0e', `${r.name}_ebony`, {
          roughness: 0.11,
          metalness: 0.08,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05
        });
      }
      count++;
    }
    this._reindexPreservingTags();
    this._setStatus(`🖤 Applied Glossy Ebony Piano Black finish across ${count} parts!`, '#4ade80');
  }

  makeUniqueMaterialsPerVisiblePart() {
    if (!this.meshRecords.length) return;
    this._clearHighlight();
    let cloned = 0;
    for (const r of this.meshRecords) {
      if (!r.visible || !r.mesh) continue;
      if (Array.isArray(r.mesh.material)) {
        r.mesh.material = r.mesh.material.map((m, idx) => {
          const c = m.clone();
          c.name = `${r.name}_mat${idx}`;
          return c;
        });
      } else if (r.mesh.material) {
        const c = r.mesh.material.clone();
        c.name = `${r.name}_mat`;
        r.mesh.material = c;
      }
      cloned++;
    }
    this._reindexPreservingTags();
    this._setStatus(`✓ Created independent colorable materials for ${cloned} visible parts!`, '#4ade80');
  }

  applyPaletteToVisibleParts(paletteColors) {
    if (!this.meshRecords.length) return;
    this.makeUniqueMaterialsPerVisiblePart();
    const visible = this.meshRecords.filter(r => r.visible && r.mesh);
    visible.forEach((r, i) => {
      const hex = paletteColors[i % paletteColors.length];
      r.mesh.material = this._makeGlossyPhysicalMaterial(hex, `${r.name}_gloss`);
    });
    this._reindexPreservingTags();
    this._setStatus(`🎨 Applied glossy palette across ${visible.length} visible parts!`, '#4ade80');
  }

  setRecordColor(rec, hexColor) {
    if (!rec || !rec.mesh) return;
    const owners = this.meshRecords.filter(other => other.matIndices.some(i => rec.matIndices.includes(i)));
    if (owners.length > 1) {
      rec.mesh.material = this._makeGlossyPhysicalMaterial(hexColor, `${rec.name}_paint`);
      this._reindexPreservingTags();
    } else {
      const mats = Array.isArray(rec.mesh.material) ? rec.mesh.material : [rec.mesh.material];
      mats.forEach(m => {
        if (m?.color) m.color.set(hexColor);
      });
      rec.matIndices.forEach(idx => {
        if (this.materialRecords[idx]) this.materialRecords[idx].color = hexColor;
      });
    }
    this._renderMaterialsList();
  }

  addTallApron3InToScene() {
    if (!this.fitConfig || !this.sceneRoot || typeof GlbQueryTools === 'undefined') {
      this._setStatus('Fit keys first (or load a GLB) before adding the 3" apron.', '#fbbf24');
      return;
    }
    const localSlot = {
      min: [...this.fitConfig.min],
      max: [...this.fitConfig.max]
    };
    const invScale = 1 / (this.normMeta?.scaleFactor || 1);
    const parent = this.modelGroup || this.labGroup;
    // Build in normalized world space inside labGroup so dimensions are true 3" (0.076m)
    GlbQueryTools.addKeybedApron3In(this.THREE, localSlot, this.labGroup, {
      apronHeight: 0.076,
      slipHeight: 0.015,
      color: 0x11141c
    });
    // Also attach inside sceneRoot if exporting cleanly? Attach directly to modelGroup with inverse transform or index in labGroup:
    const apronGrp = this.labGroup.getObjectByName('KeybedApronGroup');
    if (apronGrp && this.modelGroup) {
      this.modelGroup.attach(apronGrp);
    }
    void invScale;
    this._reindexPreservingTags();
    this._setStatus('✓ Added 3" upright keybed apron + front keyslip under keys!', '#4ade80');
  }

  autoFitProceduralKeys(opts = {}) {
      if (!this.meshRecords.length || !this.piano || typeof GlbQueryTools === 'undefined') {
        this._setStatus('Load a .glb model first.', '#fbbf24');
        return null;
      }

      if (opts.autoFaceZ !== false) {
        this.autoFaceFrontZ();
      }

      const mergedWhite = this.meshRecords.find(r =>
        (/key_white|white_key/i.test(`${r.name} ${r.path}`) || r.matIndices.some(i => /key_white/i.test(this.materialRecords[i]?.name || ''))) &&
        r.tris > 300
      );
      if (mergedWhite) {
        this.selectedRecord = mergedWhite;
        const res = GlbQueryTools.splitByIslands(this.THREE, mergedWhite.mesh);
        if (res.split) {
          this._replaceMeshWithGroup(mergedWhite, res.meshes);
        }
      }

      const slot = GlbQueryTools.detectKeybedSlot(this.meshRecords, this.materialRecords);
      if (!slot) {
        this._setStatus('Could not auto-detect key meshes. Tag or select a keybed mesh and click "Fit Keys".', '#fbbf24');
        return null;
      }

      const hideSet = new Set(slot.keyMeshIds);
      if (opts.hideChair !== false) slot.chairMeshIds.forEach(id => hideSet.add(id));
      if (opts.hideDecals !== false) slot.decalMeshIds.forEach(id => hideSet.add(id));

      this.meshRecords.forEach(r => {
        if (hideSet.has(r.id) || r.tag === 'remove') {
          r.visible = false;
          if (r.mesh) r.mesh.visible = false;
        }
        if (slot.keyMeshIds.includes(r.id) && !r.tag) {
          const isBlk = /black/i.test(`${r.name} ${r.path}`) || r.matIndices.some(i => /black/i.test(this.materialRecords[i]?.name || ''));
          r.tag = isBlk ? 'black_key' : 'white_key';
          if (r.mesh) r.mesh.userData.pianoRole = r.tag;
        }
        if (slot.chairMeshIds.includes(r.id) && !r.tag) {
          r.tag = 'chair_bench';
          if (r.mesh) r.mesh.userData.pianoRole = r.tag;
        }
        if (slot.decalMeshIds.includes(r.id) && !r.tag) {
          r.tag = 'decal_logo';
          if (r.mesh) r.mesh.userData.pianoRole = r.tag;
        }
      });

      this.fitConfig = {
        min: [...slot.min],
        max: [...slot.max],
        travelClearance: opts.travelClearance !== undefined ? opts.travelClearance : 0.024,
        whiteKeyHeight: opts.whiteKeyHeight !== undefined ? opts.whiteKeyHeight : 0.85,
        whiteKeyLengthExtension: opts.whiteKeyLengthExtension !== undefined ? opts.whiteKeyLengthExtension : 1.7,
        offsetX: opts.offsetX !== undefined ? opts.offsetX : 0,
        offsetY: opts.offsetY !== undefined ? opts.offsetY : 0,
        offsetZ: opts.offsetZ !== undefined ? opts.offsetZ : -0.004,
        scaleXMul: opts.scaleXMul !== undefined ? opts.scaleXMul : 1,
        scaleYMul: opts.scaleYMul !== undefined ? opts.scaleYMul : 1,
        scaleZMul: opts.scaleZMul !== undefined ? opts.scaleZMul : 0.92
      };

      const [minM, maxM] = opts.range || slot.suggestedRange;
      this.piano.minMidi = minM;
      this.piano.maxMidi = maxM;
      this.piano.setGlbFit(this.fitConfig);
      this.setProceduralPianoVisible(true);

      if (opts.addApron3In === true) {
        this.addTallApron3InToScene();
      }

      this._updateSlotHelper();
      this._clearHighlight();
      this._renderPartsList();
      this._renderMaterialsList();
      this._renderFitPanel();

      this._setStatus(
        `✓ Fitted ${maxM - minM + 1} interactive keys (${minM}–${maxM}) into GLB slot!`,
        '#4ade80'
      );
      return this.fitConfig;
    }
  fitFromSelectedRecord() {
    const rec = this.selectedRecord;
    if (!rec || !this.piano) {
      this._setStatus('Select a mesh first to use its bounding box as the keybed slot.', '#fbbf24');
      return;
    }
    this.fitConfig = {
      min: [...rec.worldMin],
      max: [...rec.worldMax],
      travelClearance: 0.022,
      whiteKeyHeight: 0.85,
      whiteKeyLengthExtension: 1.7,
      offsetX: 0,
      offsetY: 0,
      offsetZ: -0.004,
      scaleXMul: 1,
      scaleYMul: 1,
      scaleZMul: 0.92
    };
    this.piano.setGlbFit(this.fitConfig);
    this.setProceduralPianoVisible(true);
    this._updateSlotHelper();
    this._renderFitPanel();
    this._setStatus(`Fitted keys to "${rec.name}" bounds. Adjust sliders if needed.`, '#38bdf8');
  }

  updateFitParam(key, val) {
    if (!this.fitConfig || !this.piano) return;
    this.fitConfig[key] = Number(val);
    this.piano.setGlbFit(this.fitConfig);
    this._updateSlotHelper();
  }

  cleanAndDeduplicateForExport(opts = {}) {
      if (!this.meshRecords.length || typeof GlbQueryTools === 'undefined') {
        this._setStatus('Load a .glb model first.', '#fbbf24');
        return null;
      }

      this.autoDetectParts();

      const hasApron = this.meshRecords.some(r => r.visible && (r.tag === 'keybed_apron' || /keybedapron/i.test(r.name)));
      if (this.fitConfig && !hasApron && opts.addApron3In) {
        this.addTallApron3InToScene();
      }

      const candidatesToSplit = this.meshRecords.filter(r =>
        r.visible && !['white_key', 'black_key', 'keybed_apron'].includes(r.tag) && r.tris > 120 && r.worldSize[0] > 0.2
      );
      for (const c of candidatesToSplit) {
        if (/leg|paddle_side|pedal/i.test(`${c.name} ${c.path}`)) {
          const res = GlbQueryTools.splitByIslands(this.THREE, c.mesh);
          if (res.split) {
            this._replaceMeshWithGroup(c, res.meshes);
          }
        }
      }

      const slotMeta = this.fitConfig ? {
        ...this.fitConfig,
        minMidi: this.piano?.minMidi,
        maxMidi: this.piano?.maxMidi
      } : null;

      const normalizeMats = opts.normalizeMaterials !== undefined
        ? opts.normalizeMaterials
        : !this._keepTexturesOnExport;
      const baseName = (this.fileMeta?.fileName || 'PianoCase').replace(/\.(glb|gltf)$/i, '');
      const cleanRes = GlbQueryTools.buildCleanExportScene(this.THREE, this.meshRecords, {
        name: opts.caseId || this._activePreset?.caseId || baseName,
        caseId: opts.caseId || this._activePreset?.caseId || baseName,
        label: opts.label || this._activePreset?.label || baseName,
        hologramStyle: opts.hologramStyle || this._hologramStyle || 'upright-rail',
        deduplicateMirrors: true,
        consolidateParts: normalizeMats,
        normalizeMaterials: normalizeMats,
        keybedSlot: slotMeta
      });

      this.lastCleanedExport = cleanRes;
      this._renderExportPanel();
      this._setStatus(
        `✓ Clean organized piano3d-case-v1: ${cleanRes.exportedCount} named parts (${cleanRes.mirrorPairsCount} MirrorX pairs deduplicated)!`,
        '#4ade80'
      );
      return cleanRes;
    }
  async exportCleanedGlb() {
    if (!this.app?.loadGLTFExporter) {
      this._setStatus('ThreeJSLoader.loadGLTFExporter() unavailable.', '#f87171');
      return;
    }
    const clean = this.lastCleanedExport || this.cleanAndDeduplicateForExport();
    if (!clean) return;

    try {
      this._setStatus('⏳ Exporting standardized piano3d-case-v1 .glb...', '#38bdf8');
      const GLTFExporter = await this.app.loadGLTFExporter();
      const exporter = new GLTFExporter();
      const arrayBuffer = await new Promise((resolve, reject) => {
        exporter.parse(
          clean.group,
          (res) => resolve(res),
          (err) => reject(err),
          { binary: true }
        );
      });

      const blob = new Blob([arrayBuffer], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const base = (this.fileMeta?.fileName || 'piano-case').replace(/\.(glb|gltf)$/i, '');
      a.href = url;
      a.download = `${base}-standard-v1.glb`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      this._setStatus(
        `💾 Exported "${a.download}" (${(arrayBuffer.byteLength / 1024).toFixed(1)} KB, ${clean.exportedCount} parts, ${clean.mirrorPairsCount} MirrorX)!`,
        '#4ade80'
      );
    } catch (err) {
      console.error('[GlbLab3D] Export error:', err);
      this._setStatus('Export failed: ' + err.message, '#f87171');
    }
  }

  testReassembleFromCleanExport() {
    const clean = this.lastCleanedExport || this.cleanAndDeduplicateForExport();
    if (!clean) return;

    const THREE = this.THREE;
    const reassembled = clean.group.clone(true);
    const added = GlbQueryTools.reassembleMirrors(THREE, reassembled);

    this.clearModel();
    this.labGroup.add(reassembled);
    this.modelGroup = reassembled;
    this.sceneRoot = reassembled;
    this._indexModel(reassembled, reassembled);

    const meta = reassembled.userData?.pianoCaseMeta;
    if (meta?.keybedSlot && this.piano) {
      this.fitConfig = { ...meta.keybedSlot };
      this.piano.minMidi = this.fitConfig.minMidi || 24;
      this.piano.maxMidi = this.fitConfig.maxMidi || 119;
      this.piano.setGlbFit(this.fitConfig);
      this.setProceduralPianoVisible(true);
    }

    this._renderPartsList();
    this._renderMaterialsList();
    this._renderFitPanel();
    this._renderExportPanel();
    this._setStatus(`🔄 Re-assembled live from piano3d-case-v1 (${added} MirrorX twins rebuilt)!`, '#4ade80');
  }

  generateProceduralUprightCase() {
    if (!this.modelGroup && !this.fitConfig) {
      this._setStatus('Load a .glb first so we can match its upright bounds.', '#fbbf24');
      return;
    }

    const THREE = this.THREE;
    if (!this.fitConfig) this.autoFitProceduralKeys({ addApron3In: false });

    const fullBox = this.modelGroup
      ? new THREE.Box3().setFromObject(this.modelGroup)
      : new THREE.Box3(new THREE.Vector3(-0.7, 0, -0.55), new THREE.Vector3(0.7, 1.26, 0.06));

    const bounds = {
      min: [fullBox.min.x, fullBox.min.y, fullBox.min.z],
      max: [fullBox.max.x, fullBox.max.y, fullBox.max.z]
    };

    const procCase = GlbQueryTools.buildProceduralUprightCase(THREE, bounds, {
      keybedSlot: this.fitConfig
    });

    this.clearModel();
    this.labGroup.add(procCase);
    this.modelGroup = procCase;
    this.sceneRoot = procCase;
    this.proceduralCaseGroup = procCase;
    this._indexModel(procCase, procCase);

    this._renderPartsList();
    this._renderMaterialsList();
    this._renderExportPanel();
    this._setStatus('🔨 Generated 100% Procedural Upright Piano with 3" keybed apron, openable Back Panel & Hologram Projector!', '#4ade80');
  }

  setBackDoorAngle(deg) {
    const pivot = this.proceduralCaseGroup?.userData?.backDoorPivot || this.sceneRoot?.userData?.backDoorPivot;
    if (!pivot) return;
    pivot.rotation.y = (-Number(deg) * Math.PI) / 180;
  }

  resetToProceduralMode() {
    this.fitConfig = null;
    this._removeSlotHelper();
    if (this.piano) {
      this.piano.clearGlbFit();
      this.setProceduralPianoVisible(true);
    }
    if (this.modelGroup) this.modelGroup.visible = false;
    this._renderFitPanel();
    this._setStatus('Switched back to standalone procedural Wood Piano mode.', '#38bdf8');
  }

  _removeSlotHelper() {
    if (this.slotHelper) {
      this.labGroup.remove(this.slotHelper);
      this.slotHelper.geometry?.dispose?.();
      this.slotHelper.material?.dispose?.();
      this.slotHelper = null;
    }
  }

  _updateSlotHelper() {
    this._removeSlotHelper();
    if (!this.fitConfig || !this._ui.showSlotBox?.checked) return;
    const THREE = this.THREE;
    const b = new THREE.Box3(
      new THREE.Vector3(...this.fitConfig.min),
      new THREE.Vector3(...this.fitConfig.max)
    );
    this.slotHelper = new THREE.Box3Helper(b, 0x4ade80);
    this.labGroup.add(this.slotHelper);
  }

  _frameCamera(worldBox) {
    if (!this.app?.camera || !worldBox || worldBox.isEmpty()) return;
    const THREE = this.THREE;
    const center = worldBox.getCenter(new THREE.Vector3());
    const size = worldBox.getSize(new THREE.Vector3());
    const radius = Math.max(0.25, size.length() * 0.5);

    this.app.camera.near = 0.01;
    this.app.camera.far = Math.max(200, radius * 40);
    this.app.camera.updateProjectionMatrix();

    this.app.camera.position.set(
      center.x + radius * 0.95,
      center.y + radius * 0.78,
      center.z + radius * 1.55
    );
    if (this.app.controls) {
      this.app.controls.target.copy(center);
      this.app.controls.update();
    } else {
      this.app.camera.lookAt(center);
    }
  }

  _buildNodePath(node, stopAt) {
    const parts = [];
    let cur = node;
    while (cur && cur !== stopAt) {
      parts.unshift(cur.name || cur.type || 'Node');
      cur = cur.parent;
    }
    return parts.join('/');
  }

  _indexModel(sceneRoot, wrapper) {
      const THREE = this.THREE;
      this.meshRecords = [];
      this.meshByUuid.clear();
      this.materialRecords = [];
      this.materialByUuid.clear();
      this.selectedRecord = null;

      const registerMaterial = (mat) => {
        if (!mat) return -1;
        if (this.materialByUuid.has(mat.uuid)) {
          return this.materialByUuid.get(mat.uuid).idx;
        }
        const idx = this.materialRecords.length;
        const maps = [];
        ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'].forEach(k => {
          if (mat[k]) maps.push(k);
        });
        const rec = {
          idx,
          uuid: mat.uuid,
          material: mat,
          name: mat.name || `mat_${idx}`,
          type: mat.type || 'Material',
          color: mat.color ? '#' + mat.color.getHexString() : null,
          emissive: mat.emissive ? '#' + mat.emissive.getHexString() : null,
          roughness: typeof mat.roughness === 'number' ? Number(mat.roughness.toFixed(3)) : null,
          metalness: typeof mat.metalness === 'number' ? Number(mat.metalness.toFixed(3)) : null,
          opacity: typeof mat.opacity === 'number' ? Number(mat.opacity.toFixed(3)) : 1,
          transparent: Boolean(mat.transparent),
          doubleSided: mat.side === THREE.DoubleSide,
          maps,
          meshCount: 0
        };
        this.materialByUuid.set(mat.uuid, rec);
        this.materialRecords.push(rec);
        return idx;
      };

      wrapper.updateMatrixWorld(true);
      let mIdx = 0;
      const invScale = 1 / (this.normMeta?.scaleFactor || 1);

      sceneRoot.traverse((node) => {
        if (!node.isMesh) return;
        const id = `m${mIdx++}`;
        node.castShadow = true;
        node.receiveShadow = true;

        if (!node.userData._origMaterial) {
          node.userData._origMaterial = node.material;
        }

        const mats = Array.isArray(node.material) ? node.material : [node.material];
        const matIndices = mats.map(m => {
          const idx = registerMaterial(m);
          if (idx >= 0) this.materialRecords[idx].meshCount++;
          return idx;
        });

        const geom = node.geometry;
        const posAttr = geom?.attributes?.position;
        const verts = posAttr ? posAttr.count : 0;
        const tris = geom?.index ? Math.round(geom.index.count / 3) : Math.round(verts / 3);
        const geoGroups = Array.isArray(geom?.groups) && geom.groups.length > 1 ? geom.groups.length : 0;

        const box = new THREE.Box3().setFromObject(node);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());

        const rec = {
          id,
          uuid: node.uuid,
          mesh: node,
          name: node.name || id,
          path: this._buildNodePath(node, wrapper),
          visible: node.visible !== false,
          tag: node.userData?.pianoRole || '',
          note: '',
          matIndices,
          geoGroups,
          verts,
          tris,
          worldMin: this._roundVec(box.min, 4),
          worldMax: this._roundVec(box.max, 4),
          worldCenter: this._roundVec(center, 4),
          worldSize: this._roundVec(size, 4),
          rawSize: this._roundVec(size.clone().multiplyScalar(invScale), 4),
          lastPick: null
        };

        this.meshRecords.push(rec);
        this.meshByUuid.set(node.uuid, rec);
      });
    }
  getFilteredRecords() {
    const q = (this._ui.searchInput?.value || '').trim();
    const onlyTagged = Boolean(this._ui.taggedOnlyChk?.checked);
    let items = typeof GlbQueryTools !== 'undefined'
      ? GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, q)
      : this.meshRecords;
    if (onlyTagged) items = items.filter(r => Boolean(r.tag));
    return items;
  }

  applyBatchVisibility(records, visible) {
    for (const r of records) {
      r.visible = Boolean(visible);
      if (r.mesh) r.mesh.visible = r.visible;
      if (!r.visible && this.selectedRecord === r) this._clearHighlight();
    }
    this._renderPartsList();
    this._renderMaterialsList();
  }

  applyBatchTag(records, tagId) {
    for (const r of records) {
      r.tag = tagId || '';
      if (r.mesh) r.mesh.userData.pianoRole = r.tag;
    }
    this._renderSelectedInspector();
    this._renderPartsList();
    this._setStatus(`Tagged ${records.length} meshes as "${tagId || 'none'}".`, '#38bdf8');
  }

  autoDetectParts() {
    if (!this.meshRecords.length || typeof GlbQueryTools === 'undefined') return;
    const suggestions = GlbQueryTools.autoClassify(this.meshRecords, this.materialRecords);
    const byId = new Map(this.meshRecords.map(r => [r.id, r]));
    let count = 0;
    for (const s of suggestions) {
      const rec = byId.get(s.id);
      if (rec && !rec.tag) {
        rec.tag = s.tag;
        if (rec.mesh) rec.mesh.userData.pianoRole = s.tag;
        count++;
      }
    }
    this._renderSelectedInspector();
    this._renderPartsList();
    this._setStatus(`✓ Auto-tagged ${count} meshes (${suggestions.length} total recognized).`, '#4ade80');
  }

  runRecipe(recipeObj) {
      const recipe = typeof recipeObj === 'string' ? JSON.parse(recipeObj) : recipeObj;
      if (!recipe || typeof recipe !== 'object') return;
      const log = [];

      if (typeof recipe.rotateY === 'number' && recipe.rotateY !== this.rotationYDeg) {
        this.rotateModelY(recipe.rotateY - this.rotationYDeg, true);
        log.push(`rotateY=${this.rotationYDeg}°`);
      }
      if (recipe.autoFaceZ) {
        const r = this.autoFaceFrontZ();
        log.push(`autoFaceZ(${r}°)`);
      }
      if (Array.isArray(recipe.splitIslands)) {
        const targetUuids = [];
        for (const q of recipe.splitIslands) {
          const hits = GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, q);
          for (const h of hits) {
            if (!targetUuids.includes(h.uuid)) targetUuids.push(h.uuid);
          }
        }
        let splitCount = 0;
        for (const uuid of targetUuids) {
          const rec = this.meshByUuid.get(uuid);
          if (!rec) continue;
          this.selectedRecord = rec;
          const res = GlbQueryTools.splitByIslands(this.THREE, rec.mesh, {
            bundleSmallUnder: recipe.bundleSmallUnder !== undefined ? recipe.bundleSmallUnder : 24
          });
          if (res.split) {
            this._replaceMeshWithGroup(rec, res.meshes);
            splitCount++;
          }
        }
        log.push(`splitIslands(${splitCount}/${targetUuids.length})`);
      }
      if (recipe.splitSurfaces) {
        this.splitAllCabinetSurfaces();
        log.push('splitSurfaces');
      }
      if (recipe.tag && typeof recipe.tag === 'object') {
        for (const [tagId, query] of Object.entries(recipe.tag)) {
          const hits = GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, query);
          this.applyBatchTag(hits, tagId);
          log.push(`tag:${tagId}=${hits.length}`);
        }
      }
      if (Array.isArray(recipe.hide)) {
        for (const q of recipe.hide) {
          const hits = GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, q);
          this.applyBatchVisibility(hits, false);
          log.push(`hide(${q}:${hits.length})`);
        }
      }
      if (Array.isArray(recipe.show)) {
        for (const q of recipe.show) {
          const hits = GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, q);
          this.applyBatchVisibility(hits, true);
          log.push(`show(${q}:${hits.length})`);
        }
      }
      if (recipe.restoreMaterials) {
        this.restoreOriginalMaterials();
        log.push('restoreMaterials');
      }
      if (recipe.color && typeof recipe.color === 'object') {
        for (const [hex, query] of Object.entries(recipe.color)) {
          const hits = GlbQueryTools.filterRecords(this.meshRecords, this.materialRecords, query);
          hits.forEach(h => {
            if (h.mesh) h.mesh.material = this._makeGlossyPhysicalMaterial(hex, `${h.name}_col`);
          });
        }
        this._reindexPreservingTags();
        log.push('color');
      }
      if (recipe.colorCode) {
        this.colorCodeVisibleParts();
        log.push('colorCode');
      }
      if (recipe.recenter) {
        this.recenterAndGroundVisible();
        log.push('recenter');
      }
      if (recipe.fitKeys) {
        this.autoFitProceduralKeys(typeof recipe.fitKeys === 'object' ? recipe.fitKeys : {});
        log.push('fitKeys');
      }
      if (recipe.randomPaint) {
        this.randomizeShinyPaint();
        log.push('randomPaint');
      } else if (recipe.glossBlack) {
        this.applyGlossPianoBlack();
        log.push('glossBlack');
      }
      this._setStatus(`✓ Recipe applied: ${log.join(', ') || 'no-op'}`, '#4ade80');
    }
  setRecordVisible(rec, visible) {
    if (!rec || !rec.mesh) return;
    rec.visible = Boolean(visible);
    rec.mesh.visible = rec.visible;
    if (!rec.visible && this.selectedRecord === rec) {
      this._clearHighlight();
    }
    this._renderPartsList();
    this._renderMaterialsList();
  }

  isolateRecord(targetRec) {
    this.meshRecords.forEach(r => {
      const vis = r === targetRec;
      r.visible = vis;
      if (r.mesh) r.mesh.visible = vis;
    });
    if (targetRec) this.selectRecord(targetRec);
    this._renderPartsList();
    this._renderMaterialsList();
  }

  showAllParts() {
    this.meshRecords.forEach(r => {
      r.visible = true;
      if (r.mesh) r.mesh.visible = true;
    });
    this._renderPartsList();
    this._renderMaterialsList();
  }

  tagRecord(rec, tagId, note = '') {
    if (!rec) return;
    rec.tag = tagId || '';
    if (note) rec.note = note;
    if (rec.mesh) rec.mesh.userData.pianoRole = rec.tag;
    if (tagId) {
      this.clickLog.push({
        t: new Date().toISOString(),
        meshId: rec.id,
        meshName: rec.name,
        tag: tagId,
        lastPick: rec.lastPick || null
      });
      if (this.clickLog.length > 60) this.clickLog.shift();
    }
    this._renderSelectedInspector();
    this._renderPartsList();
  }

  buildCompactJson(opts = {}) {
    const visibleOnly = Boolean(opts.visibleOnly);
    const taggedOnly = Boolean(opts.taggedOnly);

    const filteredMeshes = this.meshRecords.filter(r => {
      if (visibleOnly && !r.visible) return false;
      if (taggedOnly && !r.tag) return false;
      return true;
    });

    const taggedSummary = this.meshRecords
      .filter(r => Boolean(r.tag))
      .map(r => ({
        id: r.id,
        name: r.name,
        path: r.path,
        tag: r.tag,
        note: r.note || undefined,
        vis: r.visible,
        mat: r.matIndices.length === 1 ? r.matIndices[0] : r.matIndices,
        center: r.worldCenter,
        size: r.worldSize,
        min: r.worldMin,
        max: r.worldMax,
        lastPick: r.lastPick || undefined
      }));

    const payload = {
      schema: 'piano3d-glb-report-v1',
      file: this.fileMeta || null,
      normalizedBounds: this.normMeta || null,
      glbFit: this.fitConfig ? {
        ...this.fitConfig,
        midiRange: [this.piano?.minMidi, this.piano?.maxMidi]
      } : null,
      counts: {
        totalMeshes: this.meshRecords.length,
        visibleMeshes: this.meshRecords.filter(r => r.visible).length,
        taggedMeshes: taggedSummary.length,
        materials: this.materialRecords.length,
        totalTris: this.meshRecords.reduce((s, r) => s + r.tris, 0)
      },
      selected: this.selectedRecord ? {
        id: this.selectedRecord.id,
        name: this.selectedRecord.name,
        path: this.selectedRecord.path,
        tag: this.selectedRecord.tag || undefined,
        mat: this.selectedRecord.matIndices,
        center: this.selectedRecord.worldCenter,
        size: this.selectedRecord.worldSize,
        lastPick: this.selectedRecord.lastPick || undefined
      } : null,
      taggedParts: taggedSummary,
      recentActions: this.clickLog.slice(-15),
      materials: this.materialRecords.map(m => ({
        i: m.idx,
        name: m.name,
        color: m.color,
        rough: m.roughness,
        metal: m.metalness,
        op: m.opacity !== 1 ? m.opacity : undefined,
        maps: m.maps.length ? m.maps : undefined,
        meshes: m.meshCount
      })),
      meshes: filteredMeshes.map(r => ({
        id: r.id,
        name: r.name,
        path: r.path !== r.name ? r.path : undefined,
        vis: r.visible,
        tag: r.tag || undefined,
        mat: r.matIndices.length === 1 ? r.matIndices[0] : r.matIndices,
        groups: r.geoGroups || undefined,
        tris: r.tris,
        c: r.worldCenter,
        sz: r.worldSize,
        min: r.worldMin,
        max: r.worldMax
      }))
    };

    return JSON.stringify(payload);
  }

  async copyCompactJson(opts = {}) {
    if (!this.meshRecords.length) {
      this._setStatus('Load a .glb first before copying JSON.', '#fbbf24');
      return '';
    }
    const text = this.buildCompactJson(opts);
    try {
      await navigator.clipboard.writeText(text);
      const kb = (text.length / 1024).toFixed(1);
      this._setStatus(`✓ Copied compact JSON (${kb} KB, ${text.length} chars). Paste it to Claude!`, '#4ade80');
    } catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      this._setStatus(`✓ Copied compact JSON (${text.length} chars) via fallback.`, '#4ade80');
    }
    return text;
  }

  clearModel() {
    this._clearHighlight();
    this._removeSlotHelper();
    this.fitConfig = null;
    this.lastCleanedExport = null;
    this.proceduralCaseGroup = null;
    if (this.modelGroup) {
      this.labGroup.remove(this.modelGroup);
      this.modelGroup.traverse(n => {
        if (n.geometry) n.geometry.dispose?.();
        if (n.material) {
          if (Array.isArray(n.material)) n.material.forEach(m => m.dispose?.());
          else n.material.dispose?.();
        }
      });
      this.modelGroup = null;
      this.sceneRoot = null;
    }
    this.meshRecords = [];
    this.meshByUuid.clear();
    this.materialRecords = [];
    this.materialByUuid.clear();
    this.clickLog = [];
    this.selectedRecord = null;
    this.fileMeta = null;
    this.normMeta = null;
    this.rotationYDeg = 0;
    this._renderPartsList();
    this._renderMaterialsList();
    this._renderSelectedInspector();
    this._renderFitPanel();
    this._renderExportPanel();
  }

  _highlightListRow() {
    if (!this._ui.partsList) return;
    const rows = this._ui.partsList.querySelectorAll('[data-mesh-id]');
    rows.forEach(row => {
      const isSel = this.selectedRecord && row.getAttribute('data-mesh-id') === this.selectedRecord.id;
      row.style.borderColor = isSel ? '#38bdf8' : '#1e293b';
      row.style.background = isSel ? '#0f2537' : '#0b1220';
    });
  }

  _renderSelectedInspector() {
    const box = this._ui.selBox;
    if (!box) return;
    box.innerHTML = '';

    const rec = this.selectedRecord;
    if (!rec) {
      box.appendChild(this._mk('div', { style: { color: '#64748b', fontSize: '11px' } }, 'Click any mesh in the 3D scene (or in the list below) to inspect, split, color, or tag it.'));
      return;
    }

    const matNames = rec.matIndices
      .map(i => this.materialRecords[i]?.name || `#${i}`)
      .join(', ');
    const curColor = (rec.matIndices.length && this.materialRecords[rec.matIndices[0]]?.color) || '#ffffff';

    box.appendChild(this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, [
      this._mk('div', { style: { fontWeight: 'bold', color: '#38bdf8', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${rec.id}: ${rec.name}`),
      this._mk('div', { style: { display: 'flex', gap: '3px', flexShrink: '0', alignItems: 'center', flexWrap: 'wrap' } }, [
        this._mk('input', {
          type: 'color',
          value: curColor,
          title: 'Color this part independently',
          style: { width: '22px', height: '18px', border: 'none', padding: '0', background: 'transparent', cursor: 'pointer' },
          oninput: (e) => this.setRecordColor(rec, e.target.value)
        }),
        this._mk('button', {
          style: { padding: '2px 5px', fontSize: '10px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' },
          onclick: () => this.setRecordVisible(rec, !rec.visible)
        }, rec.visible ? 'Hide' : 'Show'),
        this._mk('button', {
          style: { padding: '2px 5px', fontSize: '10px', background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' },
          onclick: () => this.isolateRecord(rec)
        }, 'Isolate'),
        this._mk('button', {
          style: { padding: '2px 5px', fontSize: '10px', background: '#312e81', color: '#c7d2fe', border: '1px solid #4338ca', borderRadius: '4px', cursor: 'pointer' },
          title: 'Split disconnected 3D shells',
          onclick: () => this.splitSelectedByIslands()
        }, 'Split Islands'),
        this._mk('button', {
          style: { padding: '2px 5px', fontSize: '10px', background: '#701a75', color: '#f5d0fe', border: '1px solid #a21caf', borderRadius: '4px', cursor: 'pointer' },
          title: 'Split mesh along sharp corner creases into paintable surface panels',
          onclick: () => this.splitSelectedBySurfaces()
        }, 'Split Surfaces'),
        rec.geoGroups > 1 ? this._mk('button', {
          style: { padding: '2px 5px', fontSize: '10px', background: '#164e63', color: '#a5f3fc', border: '1px solid #0e7490', borderRadius: '4px', cursor: 'pointer' },
          onclick: () => this.splitSelectedByMaterials()
        }, 'Split Mats') : null
      ])
    ]));

    box.appendChild(this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8', marginTop: '3px', lineHeight: '1.35' } },
      `Path: ${rec.path} | Tris: ${rec.tris}${rec.geoGroups ? ` (${rec.geoGroups} sub-groups)` : ''} | Mat: ${matNames || 'none'}`
    ));
    box.appendChild(this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8' } },
      `Size: [${rec.worldSize.map(v => v.toFixed(3)).join(', ')}] Center: [${rec.worldCenter.map(v => v.toFixed(3)).join(', ')}]`
    ));
    if (rec.lastPick) {
      box.appendChild(this._mk('div', { style: { fontSize: '10.5px', color: '#facc15' } },
        `Click Hit: [${rec.lastPick.worldPoint.join(', ')}] (matSlot ${rec.lastPick.materialIndex}: ${rec.lastPick.materialName || 'default'})`
      ));
    }

    const tagRow = this._mk('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '6px' } });
    GlbLab3D.QUICK_TAGS.forEach(t => {
      const active = rec.tag === t.id;
      tagRow.appendChild(this._mk('button', {
        style: {
          padding: '3px 6px', fontSize: '10px', fontFamily: 'monospace',
          borderRadius: '4px', cursor: 'pointer',
          border: active ? '1px solid #38bdf8' : '1px solid #334155',
          background: active ? '#0284c7' : t.bg,
          color: active ? '#ffffff' : t.color,
          fontWeight: active ? 'bold' : 'normal'
        },
        onclick: () => this.tagRecord(rec, active ? '' : t.id)
      }, t.label));
    });
    box.appendChild(tagRow);

    const customInput = this._mk('input', {
      type: 'text',
      value: rec.tag || '',
      placeholder: 'Custom tag/label (press Enter)...',
      style: {
        marginTop: '6px', width: '100%', padding: '4px 6px', fontSize: '11px',
        fontFamily: 'monospace', background: '#050912', color: '#e2e8f0',
        border: '1px solid #334155', borderRadius: '4px'
      },
      onkeydown: (e) => {
        if (e.key === 'Enter') this.tagRecord(rec, e.target.value.trim());
      }
    });
    box.appendChild(customInput);
  }

  _renderPartsList() {
      const list = this._ui.partsList;
      if (!list) return;
      list.innerHTML = '';

      const items = this.getFilteredRecords();

      if (this._ui.partsCount) {
        const visCount = this.meshRecords.filter(r => r.visible).length;
        const tagCount = this.meshRecords.filter(r => r.tag).length;
        this._ui.partsCount.textContent = `${items.length}/${this.meshRecords.length} matched (${visCount} vis, ${tagCount} tagged)`;
      }

      if (!items.length) {
        list.appendChild(this._mk('div', { style: { color: '#64748b', fontSize: '11px', padding: '8px', textAlign: 'center' } },
          this.meshRecords.length ? 'No meshes match query.' : 'Drop a .glb file anywhere on the window or click "Drop .glb" above.'
        ));
        return;
      }

      items.forEach(r => {
        const isSel = this.selectedRecord === r;
        const chk = this._mk('input', {
          type: 'checkbox',
          checked: r.visible,
          style: { cursor: 'pointer', flexShrink: '0' },
          onclick: (e) => e.stopPropagation(),
          onchange: (e) => this.setRecordVisible(r, e.target.checked)
        });

        const firstMatColor = r.matIndices.length ? this.materialRecords[r.matIndices[0]]?.color : null;
        const colorDot = firstMatColor
          ? this._mk('span', {
              style: {
                width: '10px', height: '10px', borderRadius: '2px',
                background: firstMatColor, border: '1px solid #475569', flexShrink: '0'
              },
              title: firstMatColor
            })
          : null;

        const tagBadge = r.tag
          ? this._mk('span', {
              style: {
                padding: '1px 5px', borderRadius: '3px', fontSize: '9.5px',
                background: r.tag === 'remove' ? '#7f1d1d' : '#0369a1',
                color: '#f8fafc', flexShrink: '0'
              }
            }, r.tag)
          : null;

        const row = this._mk('div', {
          'data-mesh-id': r.id,
          style: {
            display: 'flex', alignItems: 'center', gap: '5px', padding: '4px 6px',
            borderRadius: '4px', border: isSel ? '1px solid #38bdf8' : '1px solid #1e293b',
            background: isSel ? '#0f2537' : '#0b1220', cursor: 'pointer', fontSize: '11px',
            opacity: r.visible ? '1' : '0.52'
          },
          onclick: () => this.selectRecord(r)
        }, [
          chk,
          colorDot,
          this._mk('span', { style: { color: '#64748b', fontSize: '10px', flexShrink: '0' } }, r.id),
          this._mk('span', {
            style: { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#e2e8f0' },
            title: r.path
          }, r.name),
          tagBadge,
          this._mk('span', { style: { color: '#64748b', fontSize: '9.5px', flexShrink: '0' } }, `${r.tris}t`)
        ]);

        list.appendChild(row);
      });
    }

  _renderMaterialsList() {
      const list = this._ui.matsList;
      if (!list) return;
      list.innerHTML = '';

      list.appendChild(this._mk('div', { style: { display: 'flex', gap: '4px', marginBottom: '2px', flexWrap: 'wrap' } }, [
        this._mk('button', {
          style: { flex: 1, padding: '6px 4px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '10.5px', fontWeight: 'bold' },
          title: 'Splits cabinet along sharp edges and gives every surface a random shiny painted lacquer color!',
          onclick: () => this.randomizeShinyPaint({ splitSurfaces: true })
        }, '🎲 Random Shiny Paint'),
        this._mk('button', {
          style: { flex: 1, padding: '6px 4px', background: '#111827', color: '#f8fafc', border: '1px solid #475569', borderRadius: '4px', cursor: 'pointer', fontSize: '10.5px', fontWeight: 'bold' },
          onclick: () => this.applyGlossPianoBlack()
        }, '🖤 Gloss Piano Black')
      ]));

      list.appendChild(this._mk('div', { style: { display: 'flex', gap: '4px', marginBottom: '4px', flexWrap: 'wrap' } }, [
        this._mk('button', {
          style: { flex: 1, padding: '5px 4px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' },
          onclick: () => this.colorCodeVisibleParts()
        }, '🎯 Color-Code'),
        this._mk('button', {
          style: { flex: 1, padding: '5px 4px', background: '#451a03', color: '#fde68a', border: '1px solid #b45309', borderRadius: '4px', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' },
          onclick: () => this.applyWalnutWoodToVisibleParts()
        }, '🪵 3D Walnut'),
        this._mk('button', {
          style: { flex: 1, padding: '5px 4px', background: '#065f46', color: '#a7f3d0', border: '1px solid #10b981', borderRadius: '4px', cursor: 'pointer', fontSize: '10px', fontWeight: 'bold' },
          onclick: () => this.restoreOriginalMaterials()
        }, '♻️ Orig Textures'),
        this._mk('button', {
          style: { padding: '5px 6px', background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer', fontSize: '10px' },
          onclick: () => this.splitAllCabinetSurfaces()
        }, 'Split Surfaces')
      ]));

      if (!this.materialRecords.length) {
        list.appendChild(this._mk('div', { style: { color: '#64748b', fontSize: '11px', padding: '8px', textAlign: 'center' } }, 'No materials loaded yet.'));
        return;
      }

      this.materialRecords.forEach(matRec => {
        const owners = this.meshRecords.filter(r => r.matIndices.includes(matRec.idx));
        const anyVisible = owners.some(r => r.visible);
        const mObj = matRec.material;

        const swatch = this._mk('input', {
          type: 'color',
          value: matRec.color || '#ffffff',
          title: 'Live-tint material color',
          style: { width: '24px', height: '20px', border: 'none', padding: '0', background: 'transparent', cursor: 'pointer', flexShrink: '0' },
          oninput: (e) => {
            if (mObj?.color) {
              mObj.color.set(e.target.value);
              matRec.color = e.target.value;
            }
          }
        });

        const visChk = this._mk('input', {
          type: 'checkbox',
          checked: anyVisible,
          title: 'Toggle all meshes using this material',
          style: { cursor: 'pointer', flexShrink: '0' },
          onchange: (e) => this.applyBatchVisibility(owners, e.target.checked)
        });

        const selectMatBtn = this._mk('button', {
          style: {
            padding: '2px 6px', fontSize: '10px', background: '#1e293b', color: '#38bdf8',
            border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer'
          },
          onclick: () => {
            if (this._ui.searchInput) this._ui.searchInput.value = `mat:${matRec.name}`;
            this._switchTab('parts');
            this._renderPartsList();
            if (owners[0]) this.selectRecord(owners[0]);
          }
        }, `${owners.length}m`);

        const row = this._mk('div', {
          style: {
            display: 'flex', flexDirection: 'column', gap: '4px', padding: '6px',
            borderRadius: '5px', border: '1px solid #1e293b', background: '#0b1220'
          }
        }, [
          this._mk('div', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, [
            visChk,
            swatch,
            this._mk('span', { style: { flex: '1', fontWeight: 'bold', fontSize: '11px', color: '#e2e8f0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              `[${matRec.idx}] ${matRec.name}`
            ),
            selectMatBtn
          ]),
          this._mk('div', { style: { fontSize: '10px', color: '#94a3b8' } },
            `Rough: ${matRec.roughness ?? '-'} | Metal: ${matRec.metalness ?? '-'}${matRec.maps.length ? ` | Maps: ${matRec.maps.join(',')}` : ''}`
          )
        ]);

        list.appendChild(row);
      });
    }
  _renderFitPanel() {
    const host = this._ui.fitContainer;
    if (!host) return;
    host.innerHTML = '';

    const fitBtn = this._mk('button', {
      style: {
        width: '100%', padding: '8px', background: '#16a34a', color: '#fff',
        border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px'
      },
      onclick: () => this.autoFitProceduralKeys()
    }, '🎹 Auto-Fit Interactive Keys + 3" Apron');

    const selSlotBtn = this._mk('button', {
      style: {
        width: '100%', padding: '5px', background: '#1e293b', color: '#38bdf8',
        border: '1px solid #334155', borderRadius: '5px', cursor: 'pointer', fontSize: '11px'
      },
      onclick: () => this.fitFromSelectedRecord()
    }, '📐 Fit Keys to Currently Selected Mesh Bounds');

    host.appendChild(fitBtn);
    host.appendChild(selSlotBtn);

    if (!this.fitConfig) {
      host.appendChild(this._mk('div', { style: { color: '#94a3b8', fontSize: '11px', lineHeight: '1.4' } },
        'Auto-Fit orients the GLB to +Z, hides static keys, chair & logo text, adds a 3" upright keybed apron + keyslip, and mounts our deep-skirt keys with full press travel.'
      ));
      return;
    }

    const spanRow = this._mk('div', { style: { display: 'flex', gap: '4px' } }, [
      [36, 84, '49'],
      [36, 96, '61'],
      [28, 103, '76'],
      [21, 108, '88'],
      [24, 119, '96']
    ].map(([minM, maxM, lbl]) => {
      const active = this.piano && this.piano.minMidi === minM && this.piano.maxMidi === maxM;
      return this._mk('button', {
        style: {
          flex: '1', padding: '4px', fontSize: '10.5px', cursor: 'pointer', borderRadius: '4px',
          border: '1px solid #334155', background: active ? '#0284c7' : '#1e293b', color: '#fff'
        },
        onclick: () => {
          this.piano.setKeyRange(minM, maxM);
          this._renderFitPanel();
        }
      }, lbl);
    }));
    host.appendChild(this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8' } }, 'Key Span:'));
    host.appendChild(spanRow);

    const mkSlider = (label, key, min, max, step) => {
      const val = this.fitConfig[key] !== undefined ? this.fitConfig[key] : 0;
      const valSpan = this._mk('span', { style: { color: '#38bdf8' } }, Number(val).toFixed(3));
      const inp = this._mk('input', {
        type: 'range', min: String(min), max: String(max), step: String(step),
        value: String(val),
        style: { width: '100%' },
        oninput: (e) => {
          valSpan.textContent = Number(e.target.value).toFixed(3);
          this.updateFitParam(key, e.target.value);
        }
      });
      return this._mk('div', { style: { display: 'flex', flexDirection: 'column', gap: '1px' } }, [
        this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#cbd5e1' } }, [
          this._mk('span', {}, label), valSpan
        ]),
        inp
      ]);
    };

    host.appendChild(mkSlider('Key Height above Shelf (Travel)', 'travelClearance', 0.005, 0.050, 0.001));
    host.appendChild(mkSlider('Key Skirt Depth (Downward)', 'whiteKeyHeight', 0.25, 1.15, 0.02));
    host.appendChild(mkSlider('White Key Front Extension', 'whiteKeyLengthExtension', 0.8, 3.0, 0.05));
    host.appendChild(mkSlider('Offset Z (Front/Back)', 'offsetZ', -0.06, 0.06, 0.002));
    host.appendChild(mkSlider('Depth Scale Z', 'scaleZMul', 0.65, 1.25, 0.01));
    host.appendChild(mkSlider('Width Scale X', 'scaleXMul', 0.85, 1.15, 0.005));

    host.appendChild(this._mk('button', {
      style: { padding: '5px', background: '#1e293b', color: '#a7f3d0', border: '1px solid #065f46', borderRadius: '5px', cursor: 'pointer', fontSize: '10.5px' },
      onclick: () => this.addTallApron3InToScene()
    }, '📏 Rebuild / Add 3" Keybed Apron & Lip'));

    const showSlotChk = this._mk('input', {
      type: 'checkbox',
      checked: Boolean(this.slotHelper),
      onchange: () => this._updateSlotHelper()
    });
    this._ui.showSlotBox = showSlotChk;

    const rainbowChk = this._mk('input', {
      type: 'checkbox',
      checked: Boolean(this.piano?.rainbowKeys),
      onchange: (e) => this.piano?.setRainbowKeys(e.target.checked)
    });

    host.appendChild(this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } }, [
      this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', cursor: 'pointer' } }, [rainbowChk, '🌈 Rainbow Keys']),
      this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', cursor: 'pointer' } }, [showSlotChk, 'Show Slot Box'])
    ]));

    host.appendChild(this._mk('div', { style: { display: 'flex', gap: '5px' } }, [
      this._mk('button', {
        style: { flex: 1, padding: '6px', background: '#238636', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
        onclick: () => this.piano?.playDemo()
      }, '🎹 Demo'),
      this._mk('button', {
        style: { flex: 1.4, padding: '6px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
        onclick: () => this.piano?.openGlowTunesDialog(this.piano._env)
      }, '📺 Play-Along')
    ]));

    host.appendChild(this._mk('button', {
      style: { padding: '5px', background: '#334155', color: '#f8fafc', border: 'none', borderRadius: '5px', cursor: 'pointer', fontSize: '10.5px' },
      onclick: () => this.resetToProceduralMode()
    }, '↩ Exit GLB Fit & Restore Wood Case'));
  }

  _renderExportPanel() {
      const host = this._ui.exportContainer;
      if (!host) return;
      host.innerHTML = '';

      const cleanSummary = this.lastCleanedExport
        ? `Standard piano3d-case-v1 Ready: ${this.lastCleanedExport.exportedCount} parts (${this.lastCleanedExport.mirrorPairsCount} MirrorX pairs deduplicated, hologramMount embedded).`
        : 'Exports a standardized piano3d-case-v1 .glb with lunoAssetType="piano-case", keybedSlot, hologramMount, and MirrorX metadata.';

      host.appendChild(this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8', lineHeight: '1.35' } }, cleanSummary));

      const keepTexChk = this._mk('input', {
        type: 'checkbox',
        checked: Boolean(this._keepTexturesOnExport)
      });
      keepTexChk.onchange = (e) => { this._keepTexturesOnExport = e.target.checked; };

      host.appendChild(this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '10.5px', color: '#cbd5e1', cursor: 'pointer' } }, [
        keepTexChk,
        'Preserve Original Textures (e.g. riveted steel)'
      ]));

      host.appendChild(this._mk('div', { style: { display: 'flex', gap: '5px' } }, [
        this._mk('button', {
          style: { flex: 1, padding: '7px', background: '#0e7490', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
          onclick: () => this.piano?.toggleHologramProjector()
        }, '🔮 Toggle Hologram'),
        this._mk('button', {
          style: { flex: 1, padding: '7px', background: '#238636', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
          onclick: () => this.piano?.playDemo()
        }, '🎹 Demo')
      ]));

      host.appendChild(this._mk('button', {
        style: { padding: '7px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
        onclick: () => this.cleanAndDeduplicateForExport({ normalizeMaterials: !this._keepTexturesOnExport })
      }, '🧹 Re-Build Clean Export'));

      host.appendChild(this._mk('button', {
        style: { padding: '8px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
        onclick: () => this.exportCleanedGlb()
      }, '💾 Export Standard .glb (piano3d-case-v1)'));

      host.appendChild(this._mk('button', {
        style: { padding: '6px', background: '#1e293b', color: '#38bdf8', border: '1px solid #334155', borderRadius: '5px', cursor: 'pointer' },
        onclick: () => this.testReassembleFromCleanExport()
      }, '🔄 Test Re-Assemble MirrorX in Scene'));

      host.appendChild(this._mk('button', {
        style: { padding: '5px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '5px', cursor: 'pointer', fontSize: '10.5px' },
        onclick: () => this.recenterAndGroundVisible()
      }, '📐 Re-Center & Ground Visible Parts (Y=0)'));

      host.appendChild(this._mk('div', { style: { borderTop: '1px solid #1e293b', marginTop: '4px', paddingTop: '6px', fontSize: '10.5px', color: '#c4b5fd' } },
        'Or convert to a 100% Procedural Multi-Part Upright Piano:'
      ));

      host.appendChild(this._mk('button', {
        style: { padding: '7px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
        onclick: () => this.generateProceduralUprightCase()
      }, '🔨 Generate Procedural Upright Case'));

      const hasBackDoor = Boolean(this.proceduralCaseGroup?.userData?.backDoorPivot || this.sceneRoot?.userData?.backDoorPivot);
      if (hasBackDoor) {
        const angleLbl = this._mk('span', { style: { color: '#38bdf8' } }, '0°');
        const doorSlider = this._mk('input', {
          type: 'range', min: '0', max: '125', step: '1', value: '0',
          style: { width: '100%' },
          oninput: (e) => {
            angleLbl.textContent = `${e.target.value}°`;
            this.setBackDoorAngle(e.target.value);
          }
        });
        host.appendChild(this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: '#bae6fd' } }, [
          this._mk('span', {}, '🚪 Open Back Panel (Hologram View):'),
          angleLbl
        ]));
        host.appendChild(doorSlider);
      }
    }
  _switchTab(tabId) {
    this._activeTab = tabId;
    Object.entries(this._ui.tabPanels || {}).forEach(([id, el]) => {
      el.style.display = id === tabId ? 'flex' : 'none';
    });
    Object.entries(this._ui.tabBtns || {}).forEach(([id, btn]) => {
      const on = id === tabId;
      btn.style.background = on ? '#0284c7' : '#0f172a';
      btn.style.color = on ? '#ffffff' : '#94a3b8';
      btn.style.borderColor = on ? '#38bdf8' : '#1e293b';
    });
  }

  openDialog(env = null) {
        globalThis.activeGlbLab = this;
        if (this.dialog && this.dialog.element && this.dialog.element.isConnected) {
          this.dialog.bringToFront?.();
          return this.dialog;
        }

        const fileInput = this._mk('input', {
          type: 'file',
          accept: '.glb,.gltf',
          style: { display: 'none' },
          onchange: (e) => {
            const f = e.target.files && e.target.files[0];
            if (f) this.loadFile(f);
            e.target.value = '';
          }
        });

        const dropZone = this._mk('div', {
          style: {
            border: '2px dashed #38bdf8', borderRadius: '6px', padding: '8px',
            textAlign: 'center', background: '#091322', color: '#bae6fd',
            fontSize: '11.5px', cursor: 'pointer'
          },
          onclick: () => fileInput.click(),
          ondragover: (e) => { e.preventDefault(); dropZone.style.background = '#0c2340'; },
          ondragleave: () => { dropZone.style.background = '#091322'; },
          ondrop: (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.style.background = '#091322';
            const f = e.dataTransfer?.files?.[0];
            if (f) this.loadFile(f);
          }
        }, '📦 Drop .glb file here (or click to browse)');

        const procToggle = this._mk('input', {
          type: 'checkbox',
          checked: this.piano?.root ? this.piano.root.visible : true,
          onchange: (e) => this.setProceduralPianoVisible(e.target.checked)
        });
        this._ui.procToggle = procToggle;

        const pickToggle = this._mk('input', {
          type: 'checkbox',
          checked: this._pickEnabled,
          onchange: (e) => { this._pickEnabled = e.target.checked; }
        });

        const copyBtn = this._mk('button', {
          style: {
            flex: '1', padding: '7px 6px', background: '#16a34a', color: '#fff',
            border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold',
            fontFamily: 'monospace', fontSize: '11px'
          },
          onclick: () => this.copyCompactJson()
        }, '📋 Copy JSON');

        const copyVisBtn = this._mk('button', {
          style: {
            padding: '7px 7px', background: '#1e293b', color: '#38bdf8',
            border: '1px solid #334155', borderRadius: '5px', cursor: 'pointer',
            fontFamily: 'monospace', fontSize: '11px'
          },
          title: 'Copy only currently visible meshes + tags',
          onclick: () => this.copyCompactJson({ visibleOnly: true })
        }, 'Vis Only');

        const holoBtn = this._mk('button', {
          style: {
            padding: '7px 8px', background: '#0e7490', color: '#fff',
            border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold',
            fontFamily: 'monospace', fontSize: '11px'
          },
          title: 'Deploy / stow animated hologram projector behind keys',
          onclick: () => this.piano?.toggleHologramProjector()
        }, '🔮 Hologram');

        const selBox = this._mk('div', {
          style: { padding: '7px', background: '#070c16', border: '1px solid #1e293b', borderRadius: '6px' }
        });
        this._ui.selBox = selBox;

        const tabBtns = {};
        const mkTabBtn = (id, label) => {
          const b = this._mk('button', {
            style: {
              flex: '1', padding: '5px 2px', fontSize: '10px', fontFamily: 'monospace',
              borderRadius: '5px', border: '1px solid #1e293b', cursor: 'pointer', fontWeight: 'bold'
            },
            onclick: () => this._switchTab(id)
          }, label);
          tabBtns[id] = b;
          return b;
        };
        const tabBar = this._mk('div', { style: { display: 'flex', gap: '3px' } }, [
          mkTabBtn('parts', '🧩 Parts'),
          mkTabBtn('mats', '🎨 Color'),
          mkTabBtn('fit', '🎹 Keys'),
          mkTabBtn('orient', '🧭 Orient/JS'),
          mkTabBtn('export', '📦 Export')
        ]);
        this._ui.tabBtns = tabBtns;

        const searchInput = this._mk('input', {
          type: 'text',
          placeholder: 'Query: e.g. mat:KEY_BLACK or size.y < 0.03',
          style: {
            flex: '1', padding: '4px 6px', fontSize: '11px', fontFamily: 'monospace',
            background: '#050912', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px'
          },
          oninput: () => this._renderPartsList()
        });
        this._ui.searchInput = searchInput;

        const taggedOnlyChk = this._mk('input', {
          type: 'checkbox',
          onchange: () => this._renderPartsList()
        });
        this._ui.taggedOnlyChk = taggedOnlyChk;

        const partsCount = this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8' } }, '0 meshes');
        this._ui.partsCount = partsCount;

        const partsList = this._mk('div', {
          style: {
            display: 'flex', flexDirection: 'column', gap: '3px',
            maxHeight: '190px', overflowY: 'auto', padding: '4px',
            background: '#050912', border: '1px solid #1e293b', borderRadius: '6px'
          }
        });
        this._ui.partsList = partsList;

        const batchTagSel = this._mk('select', {
          style: {
            background: '#050912', color: '#e2e8f0', border: '1px solid #334155',
            borderRadius: '4px', fontSize: '10px', padding: '2px 4px', fontFamily: 'monospace'
          }
        }, [
          this._mk('option', { value: '' }, 'Tag matched...'),
          ...GlbLab3D.QUICK_TAGS.map(t => this._mk('option', { value: t.id }, t.label))
        ]);

        const partsPanel = this._mk('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, [
          selBox,
          this._mk('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, [
            searchInput,
            this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', cursor: 'pointer' } }, [taggedOnlyChk, 'Tagged'])
          ]),
          this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px', flexWrap: 'wrap' } }, [
            partsCount,
            this._mk('div', { style: { display: 'flex', gap: '3px', flexWrap: 'wrap' } }, [
              this._mk('button', {
                style: { padding: '3px 6px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer', fontSize: '10px' },
                onclick: () => this.applyBatchVisibility(this.getFilteredRecords(), true)
              }, 'Show'),
              this._mk('button', {
                style: { padding: '3px 6px', background: '#450a0a', color: '#fecaca', border: '1px solid #7f1d1d', borderRadius: '4px', cursor: 'pointer', fontSize: '10px' },
                onclick: () => this.applyBatchVisibility(this.getFilteredRecords(), false)
              }, 'Hide'),
              batchTagSel,
              this._mk('button', {
                style: { padding: '3px 6px', background: '#0c4a6e', color: '#e0f2fe', border: '1px solid #0284c7', borderRadius: '4px', cursor: 'pointer', fontSize: '10px' },
                onclick: () => { if (batchTagSel.value) this.applyBatchTag(this.getFilteredRecords(), batchTagSel.value); }
              }, 'Apply')
            ])
          ]),
          partsList,
          this._mk('div', { style: { display: 'flex', gap: '5px' } }, [
            this._mk('button', {
              style: { flex: 1, padding: '5px', background: '#1e293b', color: '#4ade80', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer', fontSize: '10.5px' },
              onclick: () => this.autoDetectParts()
            }, '✨ Auto-Tag Parts'),
            this._mk('button', {
              style: { padding: '5px 8px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer', fontSize: '10.5px' },
              onclick: () => this.showAllParts()
            }, 'Show All')
          ])
        ]);

        const matsList = this._mk('div', {
          style: {
            display: 'none', flexDirection: 'column', gap: '5px',
            maxHeight: '330px', overflowY: 'auto', padding: '4px',
            background: '#050912', border: '1px solid #1e293b', borderRadius: '6px'
          }
        });
        this._ui.matsList = matsList;

        const fitContainer = this._mk('div', {
          style: { display: 'none', flexDirection: 'column', gap: '7px' }
        });
        this._ui.fitContainer = fitContainer;

        const rotLabel = this._mk('div', { style: { fontSize: '11px', color: '#38bdf8' } }, `Current Yaw: ${this.rotationYDeg}°`);
        this._ui.rotLabel = rotLabel;

        const jsBox = this._mk('textarea', {
          rows: 5,
          placeholder: '// Run JS on (lab, scene, records, selected, THREE, GlbQueryTools)\nreturn records.map(r => ({ id: r.id, name: r.name, tris: r.tris }));',
          style: {
            width: '100%', padding: '6px', fontSize: '10.5px', fontFamily: 'monospace',
            background: '#050912', color: '#86efac', border: '1px solid #334155', borderRadius: '5px', resize: 'vertical'
          }
        });
        const jsOut = this._mk('pre', {
          style: {
            margin: '0', padding: '5px 6px', fontSize: '10px', fontFamily: 'monospace',
            background: '#03060c', color: '#bae6fd', border: '1px solid #1e293b',
            borderRadius: '4px', maxHeight: '95px', overflow: 'auto', whiteSpace: 'pre-wrap'
          }
        }, 'JS output appears here (also exposed at globalThis.activeGlbLab).');

        const recipeBox = this._mk('textarea', {
          rows: 3,
          placeholder: 'JSON recipe, e.g.:\n{"autoFaceZ":true,"fitKeys":true,"randomPaint":true}',
          style: {
            width: '100%', padding: '6px', fontSize: '10.5px', fontFamily: 'monospace',
            background: '#050912', color: '#a5f3fc', border: '1px solid #334155', borderRadius: '5px', resize: 'vertical'
          }
        });

        const orientPanel = this._mk('div', { style: { display: 'none', flexDirection: 'column', gap: '7px' } }, [
          rotLabel,
          this._mk('div', { style: { display: 'flex', gap: '5px' } }, [
            this._mk('button', { style: { flex: 1, padding: '6px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' }, onclick: () => this.rotateModelY(-90) }, '↺ -90° Y'),
            this._mk('button', { style: { flex: 1, padding: '6px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' }, onclick: () => this.rotateModelY(90) }, '↻ +90° Y'),
            this._mk('button', { style: { flex: 1, padding: '6px', background: '#1e293b', color: '#e2e8f0', border: '1px solid #334155', borderRadius: '4px', cursor: 'pointer' }, onclick: () => this.rotateModelY(180) }, '⇄ 180°'),
            this._mk('button', { style: { flex: 1.3, padding: '6px', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }, onclick: () => this.autoFaceFrontZ() }, 'Auto +Z')
          ]),
          this._mk('div', { style: { fontSize: '10.5px', color: '#86efac', fontWeight: 'bold' } }, 'Live JavaScript Sandbox (activeGlbLab):'),
          jsBox,
          this._mk('button', {
            style: { padding: '6px', background: '#15803d', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
            onclick: () => {
              try {
                const fn = new Function('lab', 'scene', 'records', 'selected', 'THREE', 'GlbQueryTools', jsBox.value);
                const res = fn(this, this.sceneRoot, this.meshRecords, this.selectedRecord, this.THREE, globalThis.GlbQueryTools);
                this.lastJsResult = res;
                this._refreshAllRecordBounds();
                this._renderPartsList();
                this._renderMaterialsList();
                jsOut.textContent = res === undefined ? '✓ Executed (undefined)' : (typeof res === 'string' ? res : JSON.stringify(res, null, 2));
                this._setStatus('✓ JS snippet executed cleanly.', '#4ade80');
              } catch (err) {
                jsOut.textContent = 'ERR: ' + err.message;
                this._setStatus('JS error: ' + err.message, '#f87171');
              }
            }
          }, '▶ Run JS on Model'),
          jsOut,
          this._mk('div', { style: { fontSize: '10.5px', color: '#94a3b8' } }, 'JSON Recipe Runner:'),
          recipeBox,
          this._mk('button', {
            style: { padding: '6px', background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' },
            onclick: () => {
              try {
                this.runRecipe(recipeBox.value);
              } catch (err) {
                this._setStatus('Invalid recipe JSON: ' + err.message, '#f87171');
              }
            }
          }, '⚡ Run JSON Recipe')
        ]);

        const exportContainer = this._mk('div', {
          style: { display: 'none', flexDirection: 'column', gap: '7px' }
        });
        this._ui.exportContainer = exportContainer;

        this._ui.tabPanels = { parts: partsPanel, mats: matsList, fit: fitContainer, orient: orientPanel, export: exportContainer };

        const statusEl = this._mk('div', {
          style: { fontSize: '11px', color: '#94a3b8', lineHeight: '1.35' }
        }, 'Ready — drop any .glb file onto the viewport.');
        this._ui.statusEl = statusEl;

        const wrap = this._mk('div', {
          style: { display: 'flex', flexDirection: 'column', gap: '8px', fontFamily: 'monospace', fontSize: '11.5px', color: '#e2e8f0' }
        }, [
          fileInput,
          dropZone,
          this.piano ? this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } }, [
            this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '11px' } }, [procToggle, 'Show Procedural Keys']),
            this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '11px' } }, [pickToggle, 'Click-to-Pick GLB'])
          ]) : this._mk('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } }, [
            this._mk('label', { style: { display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontSize: '11px' } }, [pickToggle, 'Click-to-Pick GLB'])
          ]),
          this._mk('div', { style: { display: 'flex', gap: '5px' } }, [copyBtn, copyVisBtn, this.piano ? holoBtn : null]),
          tabBar,
          partsPanel,
          matsList,
          fitContainer,
          orientPanel,
          exportContainer,
          statusEl
        ]);

        if (typeof UITools !== 'undefined' && UITools.makeDialog) {
          this.dialog = UITools.makeDialog({
            title: '🔬 GLB Piano Lab & Analyzer',
            width: '420px',
            contentElement: wrap,
            env
          });
        }

        this._switchTab(this._activeTab);
        this._renderSelectedInspector();
        this._renderPartsList();
        this._renderMaterialsList();
        this._renderFitPanel();
        this._renderExportPanel();
        return this.dialog;
      }
  dispose() {
      this.clearModel();
      if (this._boundCanvasEvents && this.app?.renderer?.domElement) {
        const dom = this.app.renderer.domElement;
        dom.removeEventListener('pointerdown', this._onPointerDown);
        dom.removeEventListener('pointerup', this._onPointerUp);
        window.removeEventListener('keydown', this._onKeyDown);
        this._boundCanvasEvents = false;
      }
      if (this.labGroup?.parent) {
        this.labGroup.parent.remove(this.labGroup);
      }
      if (this.dialog?.close) {
        try { this.dialog.close(); } catch (e) {}
      }
      this.dialog = null;
    }
  colorCodeVisibleParts() {
      if (!this.meshRecords.length) return;
      const palette = [
        '#ff2a55', '#00d2ff', '#ffd60a', '#a855f7', '#22c55e',
        '#f97316', '#ec4899', '#14b8a6', '#84cc16', '#3b82f6',
        '#f43f5e', '#06b6d4', '#eab308', '#8b5cf6', '#10b981'
      ];
      this._clearHighlight();
      const visible = this.meshRecords.filter(r => r.visible && r.mesh);
      visible.forEach((r, idx) => {
        const hex = palette[idx % palette.length];
        r.mesh.material = this._makeGlossyPhysicalMaterial(hex, `${r.name}_code_${r.id}`, {
          roughness: 0.25,
          metalness: 0.05,
          clearcoat: 0.5
        });
      });
      this._reindexPreservingTags();
      this._setStatus(`🎨 Color-coded ${visible.length} visible parts — check the swatch next to each ID in Parts & paste JSON + screenshot!`, '#4ade80');
    }

  recenterAndGroundVisible() {
      if (!this.modelGroup || !this.meshRecords.length) return;
      const THREE = this.THREE;
      const box = new THREE.Box3();
      for (const r of this.meshRecords) {
        if (r.visible && r.mesh) {
          box.expandByObject(r.mesh);
        }
      }
      if (box.isEmpty()) return;
      const center = box.getCenter(new THREE.Vector3());
      const dx = -center.x;
      const dy = -box.min.y;
      const dz = -center.z;

      this.modelGroup.position.x += dx;
      this.modelGroup.position.y += dy;
      this.modelGroup.position.z += dz;
      this.modelGroup.updateMatrixWorld(true);

      if (this.fitConfig) {
        this.fitConfig.min = [this.fitConfig.min[0] + dx, this.fitConfig.min[1] + dy, this.fitConfig.min[2] + dz];
        this.fitConfig.max = [this.fitConfig.max[0] + dx, this.fitConfig.max[1] + dy, this.fitConfig.max[2] + dz];
        this.piano?.setGlbFit(this.fitConfig);
        this._updateSlotHelper();
      }

      this._refreshAllRecordBounds();
      const newBox = new THREE.Box3().setFromObject(this.modelGroup);
      this._frameCamera(newBox);
      this._renderPartsList();
      this._setStatus('📐 Re-centered & grounded visible piano onto Y=0 floor!', '#4ade80');
    }

  restoreOriginalMaterials() {
      if (!this.meshRecords.length) return;
      this._clearHighlight();
      let count = 0;
      for (const r of this.meshRecords) {
        if (r.mesh && r.mesh.userData?._origMaterial) {
          r.mesh.material = r.mesh.userData._origMaterial;
          count++;
        }
      }
      this._reindexPreservingTags();
      this._setStatus(`♻️ Restored original PBR textures/materials on ${count} meshes!`, '#4ade80');
    }

  applyWalnutWoodToVisibleParts() {
      if (!this.meshRecords.length || typeof KeyboardCase3D?.makeProceduralWalnutMaterial !== 'function') return;
      this._clearHighlight();
      let woodCount = 0;
      let accentCount = 0;

      for (let i = 0; i < this.meshRecords.length; i++) {
        const r = this.meshRecords[i];
        if (!r.visible || !r.mesh) continue;

        const isPedal = r.tag === 'pedals' || /paddle|pedal/i.test(`${r.name} ${r.path}`);
        if (isPedal) {
          r.mesh.material = this._makeGlossyPhysicalMaterial('#f5c55a', `${r.name}_brass`, {
            roughness: 0.22,
            metalness: 0.88,
            clearcoat: 0.5
          });
          accentCount++;
          continue;
        }

        const [sx, sy, sz] = r.worldSize;
        const maxDim = Math.max(sx, sy, sz);
        // Small knobs, switches & buttons look great in brushed dark steel / brass accents against walnut
        if (maxDim < 0.085 && r.worldCenter[1] > 0.3) {
          r.mesh.material = this._makeGlossyPhysicalMaterial('#181b22', `${r.name}_knob`, {
            roughness: 0.26,
            metalness: 0.65,
            clearcoat: 0.6
          });
          accentCount++;
          continue;
        }

        // Pick board grain axis automatically from mesh proportions
        const grainAxis = (sy > sx * 1.35 && sy > sz * 1.35)
          ? 'y'
          : (sz > sx * 1.15 ? 'z' : 'x');
        const seed = [(i * 1.73) % 9.0, (i * 0.91) % 5.0, (i * 2.41) % 11.0];

        r.mesh.material = KeyboardCase3D.makeProceduralWalnutMaterial(
          this.THREE,
          grainAxis,
          0.14,
          seed,
          { doubleSide: true, name: `${r.name}_walnut3d` }
        );
        woodCount++;
      }

      this._reindexPreservingTags();
      this._setStatus(`🪵 Applied 3D Walnut Grain (+ end grain) to ${woodCount} wood parts & ${accentCount} brass/knob accents!`, '#4ade80');
    }
}

globalThis.GlbLab3D = GlbLab3D;
if (typeof module !== 'undefined' && module.exports) module.exports = GlbLab3D;