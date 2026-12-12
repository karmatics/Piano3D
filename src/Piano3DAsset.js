/**
 * Piano3DAsset: Dual-mode 3D Electronic Keyboard / Wurlitzer asset.
 * Reuses AardvarkPlaylist/piano3d KeyGeometry + KeyVisuals (zero duplicate key code)
 * and wraps them in KeyboardCase3D for standalone inspection and WorkshopAssets mounting.
 */
class Piano3DAsset {
  static DEFAULT_DIMS(cased = true) {
    return {
      baseWidth: 0.66,
      baseLength: 4.0,
      height: 0.52,
      frontTaper: 0.34,
      sideTaper: 0.1,
      frontBaseRadius: 0.04,
      topSideRadius: 0.034,
      frontTopRadius: 0.07,
      topCornerRadius: 0.17,
      sideCornerRadius: 0.27,
      frontCornerRadius: 0.22,
      topBulgeInner: 0.464,
      topBulgeOuter: 0.81,
      sideBulgeInner: 0.29,
      sideBulgeOuter: 0.6,
      frontBulgeInner: 0.53,
      frontBulgeOuter: 0.59,
      triCenterBulge: 0.035,
      triShiftX: -0.007,
      triShiftY: -0.012,
      triShiftZ: -0.005,
      octaves: 5,
      whiteKeyWidth: 1.12,
      whiteKeyLengthExtension: 2.0,
      whiteKeyHeight: cased ? 0.68 : 0.14,
      keyGap: 0.04,
      whiteCornerRadius: 0.1,
      whiteBevelRadius: 0.055,
      blackKeyYOffset: 0.0,
      cluster2Spread: 0.112,
      cluster3Spread: 0.173,
      whitePivotBehindFactor: 0.5,
      blackPivotBehindFactor: 0.6667
    };
  }

  constructor(THREE = null, opts = {}) {
        const isThreeObj = Boolean(THREE && typeof THREE.Group === 'function');
        this.THREE = isThreeObj ? THREE : (globalThis.THREE || null);
        const cfg = isThreeObj ? (opts || {}) : ((THREE && typeof THREE === 'object' ? THREE : opts) || {});
        if (this.THREE && !globalThis.THREE) globalThis.THREE = this.THREE;

        this.caseStyle = cfg.caseStyle || 'wood';
        this.showLegs = Boolean(cfg.showLegs);
        this.rainbowKeys = Boolean(cfg.rainbowKeys);
        this.targetWidth = cfg.targetWidth || 0.88;
        this._unitScale = cfg.unitScale || null;
        this.minMidi = cfg.minMidi !== undefined ? cfg.minMidi : 36;
        this.maxMidi = cfg.maxMidi !== undefined ? cfg.maxMidi : 84;
        this.dimensions = Object.assign(
          Piano3DAsset.DEFAULT_DIMS(this.caseStyle !== 'none'),
          cfg.dimensions || {}
        );
        if (cfg.whiteKeyHeight !== undefined) {
          this.dimensions.whiteKeyHeight = cfg.whiteKeyHeight;
        }

        this.root = null;
        this.innerGroup = null;
        this.keybedGroup = null;
        this.caseGroup = null;
        this.geometry = null;
        this.visuals = null;
        this._demoState = null;
        this._app = null;
        this._glbFitConfig = null;

        if (this.THREE) {
          this._initSceneObjects();
        }
      }
  _initKeybed() {
    if (typeof KeyGeometry === 'undefined' || typeof KeyVisuals === 'undefined') {
      throw new Error('Piano3DAsset requires KeyGeometry and KeyVisuals to be loaded.');
    }
    this.geometry = new KeyGeometry(this.dimensions, this.dimensions);
    this.visuals = new KeyVisuals({ THREE: this.THREE, scene: this.keybedGroup });
    this.visuals.setKeyColor('#111318');
  }

  _disposeObject(obj) {
    if (!obj) return;
    obj.traverse((n) => {
      if (n.geometry) n.geometry.dispose();
      if (n.material) {
        if (Array.isArray(n.material)) n.material.forEach(m => m.dispose?.());
        else n.material.dispose?.();
      }
    });
  }

  _rebuild() {
        const THREE = this.THREE;
        const opts = {
          showOuterShape: false,
          showSurface: true,
          showTriangles: false,
          showBeziers: false,
          showTrueArcs: false,
          coloredSurfaces: false,
          glowMode: false,
          singleKeyMode: false,
          leftHanded: false,
          minMidi: this.minMidi,
          maxMidi: this.maxMidi
        };

        this.geometry.dim = this.dimensions;
        this.geometry.settings = this.dimensions;
        const geoData = this.geometry.calculate(opts);
        this.visuals.update(geoData, opts, this.dimensions);
        if (this.rainbowKeys && typeof this.visuals.setRainbowWhiteKeys === 'function') {
          this.visuals.setRainbowWhiteKeys(true);
        }

        if (this.caseGroup) {
          this.innerGroup.remove(this.caseGroup);
          this._disposeObject(this.caseGroup);
          this.caseGroup = null;
        }

        this.innerGroup.position.set(0, 0, 0);
        this.innerGroup.scale.set(1, 1, 1);

        // Compute keybedBox purely in innerGroup local space (immune to Workshop parent position/rotation/scale & fallingNotes!)
        const keybedBox = this._computeLocalBox([this.keybedGroup]);
        if (this.caseStyle !== 'none' && typeof KeyboardCase3D !== 'undefined' && !keybedBox.isEmpty()) {
          this.caseGroup = KeyboardCase3D.build(THREE, keybedBox, {
            style: this.caseStyle,
            showLegs: this.showLegs,
            rearClearance: this._rearClearance || 0
          });
          this.innerGroup.add(this.caseGroup);
        }

        this._normalizeBounds();
      }

  _normalizeBounds() {
          const THREE = this.THREE;
          if (this._glbFitConfig && this.keybedGroup) {
            const cfg = this._glbFitConfig;
            const kbBox = this._computeLocalBox([this.keybedGroup]);
            if (kbBox.isEmpty()) return;

            const kbSize = kbBox.getSize(new THREE.Vector3());
            const kbCenter = kbBox.getCenter(new THREE.Vector3());
            const slotW = Math.max(0.05, cfg.max[0] - cfg.min[0]);
            const slotD = Math.max(0.02, cfg.max[2] - cfg.min[2]);
            const slotCx = (cfg.min[0] + cfg.max[0]) * 0.5;

            const sx = (slotW / Math.max(0.001, kbSize.x)) * (cfg.scaleXMul || 1);
            const sy = sx * (cfg.scaleYMul || 1);
            const sz = (slotD / Math.max(0.001, kbSize.z)) * (cfg.scaleZMul || 1);

            const clearance = cfg.travelClearance !== undefined ? cfg.travelClearance : 0.022;
            const whiteTopTargetY = cfg.min[1] + clearance;

            this.innerGroup.scale.set(sx, sy, sz);
            this.innerGroup.position.set(
              slotCx - kbCenter.x * sx + (cfg.offsetX || 0),
              whiteTopTargetY + (cfg.offsetY || 0),
              cfg.max[2] - kbBox.max.z * sz + (cfg.offsetZ || 0)
            );
            this.innerGroup.updateMatrixWorld(true);
            this.fallingNotes?.refreshKeyCache?.();
            return;
          }

          // Compute bounds purely in innerGroup local space using ONLY keybed + case (excluding FallingNotes3D!)
          const fullBox = this._computeLocalBox([this.keybedGroup, this.caseGroup]);
          if (fullBox.isEmpty()) return;

          const size = fullBox.getSize(new THREE.Vector3());
          const center = fullBox.getCenter(new THREE.Vector3());

          // Lock unit scale on initial build so individual keys keep a constant physical size
          // when changing key span (37/49/61/88) or toggling case style.
          if (!this._unitScale || !Number.isFinite(this._unitScale) || this._unitScale <= 0) {
            this._unitScale = this.targetWidth / Math.max(0.001, size.x);
          }
          const scale = this._unitScale;

          this.innerGroup.scale.setScalar(scale);
          this.innerGroup.position.set(
            -center.x * scale,
            -fullBox.min.y * scale,
            -center.z * scale
          );
          this.innerGroup.updateMatrixWorld(true);
          this.fallingNotes?.refreshKeyCache?.();
        }
  toggleNoteDisplay(midiCode, turnOn) {
        if (this.visuals) this.visuals.toggleNoteDisplay(midiCode, turnOn);
        if (this.effects) this.effects.onNoteToggle(midiCode, turnOn);
      }

  turnOffAllNotes() {
        if (this.visuals) this.visuals.turnOffAllNotes();
        if (this.effects) this.effects.clear();
        this.stopAllAudio();
      }

  setCaseStyle(style) {
        const next = (style || 'wood').toLowerCase();

        // Built-in GLB piano cases (Steampunk Red Baron / Classic Upright)
        if (Piano3DAsset.BUILTIN_GLB_CASES && Piano3DAsset.BUILTIN_GLB_CASES[next]) {
          this.caseStyle = next;
          this._perfCtrl?._emit?.();
          this.loadBuiltinGlbCase(next);
          return;
        }

        // Leaving GLB mode -> clean up mounted GLB case and restore procedural dimensions cleanly
        this._loadingGlbStyle = null;
        if (this._mountedGlbCase) {
          if (this._mountedGlbCase.parent) this._mountedGlbCase.parent.remove(this._mountedGlbCase);
          this._disposeObject(this._mountedGlbCase);
          this._mountedGlbCase = null;
        }
        this._glbFitConfig = null;
        this._glbFlattenState = null;
        this._glbCaseStyleId = null;

        if (this._savedProceduralState) {
          this.minMidi = this._savedProceduralState.minMidi;
          this.maxMidi = this._savedProceduralState.maxMidi;
          this.dimensions.whiteKeyLengthExtension = this._savedProceduralState.whiteKeyLengthExtension;
          this.dimensions.whiteKeyHeight = this._savedProceduralState.whiteKeyHeight;
          this._savedProceduralState = null;
        }

        this.caseStyle = next;
        if (next === 'none' && this.dimensions.whiteKeyHeight > 0.3) {
          this.dimensions.whiteKeyHeight = 0.14;
        } else if (next !== 'none' && this.dimensions.whiteKeyHeight < 0.3) {
          this.dimensions.whiteKeyHeight = 0.72;
        }
        this._rebuild();
        this._perfCtrl?._emit?.();
      }
  cycleCaseStyle() {
      const styles = ['wood', 'flat', 'dark', 'none'];
      const idx = (styles.indexOf(this.caseStyle) + 1) % styles.length;
      this.setCaseStyle(styles[idx]);
      return this.caseStyle;
    }

  setKeyDepth(depthVal) {
        this.dimensions.whiteKeyHeight = Math.max(0.10, Math.min(1.10, Number(depthVal) || 0.68));
        this._rebuild();
        this._perfCtrl?._emit?.();
      }

  setLegsVisible(on) {
        this.showLegs = Boolean(on);
        this._rebuild();
        this._perfCtrl?._emit?.();
      }

  setKeyRange(minMidi, maxMidi) {
        this.minMidi = minMidi;
        this.maxMidi = maxMidi;
        this._rebuild();
        this._perfCtrl?._emit?.();
      }
  playDemo() {
      this.stopDemo();
      this.turnOffAllNotes();
      if (this.audioEnabled !== false) {
        this.ensureAudio().catch(() => {});
      }

      // Rich progression featuring both white & black keys (C#, D#, F#, G#, A#)
      // so both full-width white ribbons and split dual-stripe black ribbons showcase cleanly.
      const leadIn = 1400;
      const rawNotes = [
        // Bar 1: DbMaj7 / Fmin9 shimmer
        [49, 0, 1500], [56, 0, 1500], [60, 0, 1500],
        [61, 120, 420], [63, 420, 420], [65, 720, 520], [68, 1120, 520],
        // Bar 2: EbMaj9
        [51, 1600, 1500], [58, 1600, 1500], [62, 1600, 1500],
        [67, 1750, 380], [70, 2050, 420], [74, 2400, 460], [72, 2750, 420],
        // Bar 3: Fm9 -> F#dim7 passing
        [53, 3200, 1400], [60, 3200, 1400], [63, 3200, 1400],
        [68, 3350, 360], [67, 3680, 360], [66, 4000, 520], [70, 4300, 460],
        // Bar 4: Cmaj9 resolution with chromatic flourish
        [48, 4800, 1900], [55, 4800, 1900], [59, 4800, 1900], [62, 4800, 1900],
        [64, 4950, 380], [66, 5250, 380], [67, 5550, 420], [71, 5900, 820]
      ];

      const notes = rawNotes
        .map(([mc, start, dur]) => ({ mc, startMs: leadIn + start, endMs: leadIn + start + dur }))
        .filter(n => n.mc >= this.minMidi && n.mc <= this.maxMidi);

      const timedEvents = [];
      for (const n of notes) {
        timedEvents.push({ type: 'note', mc: n.mc, time: n.startMs, dur: n.endMs - n.startMs });
      }
      const endMs = notes.reduce((m, n) => Math.max(m, n.endMs), leadIn + 2000) + 400;

      if (this.fallingNotes) {
        this.fallingNotes.setEnabled(true);
        this.fallingNotes.setVeq({ timedEvents });
      }

      this._demoState = {
        nowMs: 0,
        endMs,
        notes,
        activeNotes: new Set()
      };
    }

  update(dt = 0.016) {
        const safeDt = Math.min(0.1, Math.max(0, dt));
        if (this.hologramProjector) {
          this.hologramProjector.update(safeDt);
        }
        if (this.effects) {
          this.effects.update(safeDt);
        }
        if (this._glowBridge && typeof this._glowBridge.syncVideoHost === 'function') {
          this._glowBridge.syncVideoHost(safeDt);
        }

        // Smoothly animate rear case clearance when flowAngleDeg tilts backwards/upright
        if (this._targetRearClearance !== undefined) {
          const cur = this._rearClearance || 0;
          const diff = this._targetRearClearance - cur;
          if (Math.abs(diff) > 0.002) {
            const step = Math.min(1, safeDt * 7.5);
            this._applyRearClearance(cur + diff * step);
          } else if (cur !== this._targetRearClearance) {
            this._applyRearClearance(this._targetRearClearance);
          }
        }

        if (this._demoState) {
          this._demoState.nowMs += safeDt * 1000;
          const nowMs = this._demoState.nowMs;

          const shouldBeOn = new Set();
          for (const n of this._demoState.notes) {
            if (n.startMs <= nowMs && n.endMs > nowMs) {
              shouldBeOn.add(n.mc);
            }
          }

          for (const mc of this._demoState.activeNotes) {
            if (!shouldBeOn.has(mc)) {
              this.toggleNoteDisplay(mc, false);
              if (typeof this.noteOff === 'function') this.noteOff(mc, 0);
              this._demoState.activeNotes.delete(mc);
            }
          }
          for (const mc of shouldBeOn) {
            if (!this._demoState.activeNotes.has(mc)) {
              this.toggleNoteDisplay(mc, true);
              if (typeof this.noteOn === 'function') this.noteOn(mc, 96, 0);
              this._demoState.activeNotes.add(mc);
            }
          }

          if (this.fallingNotes) {
            this.fallingNotes.update(nowMs, safeDt);
          }

          if (nowMs >= this._demoState.endMs) {
            this.stopDemo();
          }
          return;
        }

        if (this.fallingNotes && this._glowBridge && this._glowBridge.videoPlayer && this._glowBridge.videoPlayer.isReady) {
          try {
            const acc = this._glowBridge.videoPlayer.getAccurateTime();
            if (acc && Number.isFinite(acc.time)) {
              this.fallingNotes.update(acc.time * 1000, safeDt);
            }
          } catch (e) {}
        }
      }
  openControlsDialog(env = null) {
        return this.openStudioDialog(env || this._env, 'piano3d');
      }

  dispose() {
        this._demoState = null;
        if (this._keyCommandsScope) {
          try { this._keyCommandsScope.destroy(); } catch (e) {}
          this._keyCommandsScope = null;
        }
        if (this._glowBridge) {
          this._glowBridge.dispose();
          this._glowBridge = null;
        }
        if (this._glbLab) {
          this._glbLab.dispose();
          this._glbLab = null;
        }
        if (this.hologramProjector) {
          this.hologramProjector.dispose();
          this.hologramProjector = null;
        }
        if (this.effects) {
          this.effects.dispose();
          this.effects = null;
        }
        if (this.fallingNotes) {
          this.fallingNotes.dispose();
          this.fallingNotes = null;
        }
        this.turnOffAllNotes();
        if (this.caseGroup) this._disposeObject(this.caseGroup);
        if (this.keybedGroup) this._disposeObject(this.keybedGroup);
        if (this.root && this.root.parent) this.root.parent.remove(this.root);
      }
  static mountInto(appOrThree, parent, opts = {}) {
      const THREE = appOrThree?.THREE || appOrThree || globalThis.THREE;
      const inst = new Piano3DAsset(THREE, opts);
      if (appOrThree && appOrThree.scene) inst._app = appOrThree;
      if (Array.isArray(opts.position)) inst.root.position.set(...opts.position);
      if (opts.rotationY) inst.root.rotation.y = opts.rotationY;
      if (opts.scale) inst.root.scale.setScalar(opts.scale);
      if (parent) parent.add(inst.root);
      return inst;
    }

  async run(env) {
      const container = (env && env.container) || document.getElementById('app-container') || document.body;
      container.innerHTML = '';

      this._app = new ThreeJSLoader(null, {
        cameraPos: { x: 0.78, y: 0.92, z: 1.56 },
        cameraTarget: { x: 0, y: 0.42, z: 0 },
        enableControls: true,
        lighting: true,
        environment: true
      });
      await this._app.init(container);

      const THREE = this._app.THREE || globalThis.THREE;
      if (THREE && !globalThis.THREE) globalThis.THREE = THREE;
      this._app.scene.background = new THREE.Color(0x0b101b);

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(6, 6),
        new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.88, metalness: 0.08 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      this._app.scene.add(floor);

      const mounted = Piano3DAsset.mountInto(this._app, this._app.scene, {
        caseStyle: 'wood',
        showLegs: false,
        targetWidth: 0.88,
        whiteKeyHeight: 0.72
      });
      mounted._env = env;
      this._mounted = mounted;

      let lastT = performance.now();
      this._app.onUpdateCallback = () => {
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
        lastT = now;
        mounted.update(dt);
      };
      this.update = (dt) => mounted.update(dt);

      Piano3DAsset._setupViewportGlbDrop(container, mounted, env);
      mounted.openControlsDialog(env);
      return mounted;
    }

  _initSceneObjects() {
        if (this.root || !this.THREE) return;
        this.root = new this.THREE.Group();
        this.root.name = 'ElectronicPiano3D';
        this.innerGroup = new this.THREE.Group();
        this.innerGroup.name = 'PianoInner';
        this.keybedGroup = new this.THREE.Group();
        this.keybedGroup.name = 'PianoKeybed';
        this.innerGroup.add(this.keybedGroup);
        this.root.add(this.innerGroup);
        this._initKeybed();
        this._rebuild();
        if (typeof FallingNotes3D !== 'undefined') {
          this.fallingNotes = new FallingNotes3D(this, { enabled: true });
        }
        if (typeof PianoEffects3D !== 'undefined') {
          this.effects = new PianoEffects3D(this, { mode: 'all', intensity: 1.0 });
        }
      }
  setRainbowKeys(on) {
        this.rainbowKeys = Boolean(on);
        if (this.visuals && typeof this.visuals.setRainbowWhiteKeys === 'function') {
          this.visuals.setRainbowWhiteKeys(this.rainbowKeys);
        }
        this._perfCtrl?._emit?.();
        return this.rainbowKeys;
      }
  toggleRainbowKeys() {
    return this.setRainbowKeys(!this.rainbowKeys);
  }

  openGlowTunesDialog(env = null, initialMode = null) {
        return this.openStudioDialog(env || this._env, 'playlists', {
          initialMode: initialMode || undefined
        });
      }
  static _setupViewportGlbDrop(container, mounted, env = null) {
      if (!container || container._pianoGlbDropBound) return;
      container._pianoGlbDropBound = true;

      const overlay = document.createElement('div');
      overlay.textContent = '📦 Drop .glb / .gltf file to open in GLB Lab';
      Object.assign(overlay.style, {
        position: 'fixed',
        inset: '12px',
        border: '3px dashed #38bdf8',
        borderRadius: '12px',
        background: 'rgba(8, 15, 28, 0.82)',
        color: '#bae6fd',
        display: 'none',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'monospace',
        fontSize: '16px',
        fontWeight: 'bold',
        pointerEvents: 'none',
        zIndex: '999999'
      });
      container.appendChild(overlay);

      let dragDepth = 0;
      const hasFiles = (e) => {
        const types = e.dataTransfer && e.dataTransfer.types;
        return types && (Array.from(types).includes('Files') || e.dataTransfer.files?.length > 0);
      };

      window.addEventListener('dragenter', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth++;
        overlay.style.display = 'flex';
      });
      window.addEventListener('dragover', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      });
      window.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) overlay.style.display = 'none';
      });
      window.addEventListener('drop', async (e) => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        dragDepth = 0;
        overlay.style.display = 'none';
        const files = e.dataTransfer.files;
        const file = Array.from(files).find(f => /\.(glb|gltf)$/i.test(f.name)) || files[0];
        if (!/\.(glb|gltf)$/i.test(file.name)) return;
        const lab = mounted.openGlbLabDialog(env);
        if (lab) await lab.loadFile(file);
      });
    }
  openGlbLabDialog(env = null) {
      if (typeof GlbLab3D === 'undefined') return null;
      if (!this._glbLab) {
        this._glbLab = new GlbLab3D(this, this._app);
      }
      this._glbLab.openDialog(env || this._env);
      return this._glbLab;
    }

  setGlbFit(fitConfig) {
      this._glbFitConfig = fitConfig ? { ...fitConfig } : null;
      if (this._glbFitConfig) {
        this.caseStyle = 'none';
        if (this._glbFitConfig.whiteKeyHeight !== undefined) {
          this.dimensions.whiteKeyHeight = this._glbFitConfig.whiteKeyHeight;
        } else if (this.dimensions.whiteKeyHeight < 0.5) {
          this.dimensions.whiteKeyHeight = 0.85;
        }
        if (this._glbFitConfig.whiteKeyLengthExtension !== undefined) {
          this.dimensions.whiteKeyLengthExtension = this._glbFitConfig.whiteKeyLengthExtension;
        }
        if (this.root) this.root.visible = true;
      }
      this._rebuild();
      return this._glbFitConfig;
    }
  clearGlbFit() {
      this._glbFitConfig = null;
      this.setCaseStyle('wood');
    }

  mountStandardGlbCase(gltfScene, opts = {}) {
      if (!gltfScene || !this.THREE) return null;
      const THREE = this.THREE;
      if (typeof GlbQueryTools !== 'undefined') {
        GlbQueryTools.reassembleMirrors(THREE, gltfScene);
      }
      if (this._mountedGlbCase && this._mountedGlbCase.parent) {
        this._mountedGlbCase.parent.remove(this._mountedGlbCase);
      }
      this._mountedGlbCase = gltfScene;

      // Parent casing inside this.root so position/rotation/scale transform casing + keys + hologram as one prop
      const caseHost = opts.mountInRoot !== false ? this.root : (opts.parent || this._app?.scene || this.root);
      if (caseHost && gltfScene.parent !== caseHost) {
        caseHost.add(gltfScene);
      }

      const meta = Piano3DAsset.getStandardGlbMeta(gltfScene);
      if (meta?.keybedSlot) {
        if (meta.keybedSlot.minMidi !== undefined) this.minMidi = meta.keybedSlot.minMidi;
        if (meta.keybedSlot.maxMidi !== undefined) this.maxMidi = meta.keybedSlot.maxMidi;
        this.setGlbFit(meta.keybedSlot);
      }
      if (meta?.hologramMount) {
        this.setupHologramProjector(meta.hologramMount);
      }
      return gltfScene;
    }
  static isStandardPianoCaseGlb(gltfOrScene) {
      const root = gltfOrScene?.scene || gltfOrScene;
      if (!root) return false;
      if (typeof GlbQueryTools !== 'undefined') {
        return Boolean(GlbQueryTools.findPianoCaseMeta(root));
      }
      return Boolean(root.userData?.lunoAssetType === 'piano-case' || root.userData?.pianoCaseMeta?.schema === 'piano3d-case-v1');
    }

  static createFromStandardGlb(appOrThree, gltfOrScene, opts = {}) {
      const THREE = appOrThree?.THREE || appOrThree || globalThis.THREE;
      const rootScene = gltfOrScene?.scene || gltfOrScene;
      const inst = new Piano3DAsset(THREE, { ...opts, caseStyle: 'none' });
      if (appOrThree && appOrThree.scene) inst._app = appOrThree;
      inst.mountStandardGlbCase(rootScene, opts);

      if (opts.targetWidth && inst.root) {
        inst.root.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(inst.root);
        if (!b.isEmpty()) {
          const w = b.max.x - b.min.x;
          if (w > 0.001) inst.root.scale.setScalar(opts.targetWidth / w);
        }
      } else if (opts.scale) {
        inst.root.scale.setScalar(opts.scale);
      }
      if (Array.isArray(opts.position)) inst.root.position.set(...opts.position);
      if (opts.rotationY) inst.root.rotation.y = opts.rotationY;

      const targetParent = opts.parent || appOrThree?.scene || null;
      if (targetParent && inst.root.parent !== targetParent) {
        targetParent.add(inst.root);
      }
      return inst;
    }

  setupHologramProjector(mountConfig = null) {
        if (typeof HologramProjector3D === 'undefined' || !this.THREE) return null;
        if (this.hologramProjector) {
          this.hologramProjector.dispose();
          this.hologramProjector = null;
        }
        const targetH = this.fallingNotes?.heightMeters || 2.13;
        let cfg = mountConfig ? { ...mountConfig, beamHeight: mountConfig.beamHeight || targetH } : null;
        if (!cfg && this.keybedGroup) {
          this.root.updateMatrixWorld(true);
          const kbBox = new this.THREE.Box3().setFromObject(this.keybedGroup);
          if (!kbBox.isEmpty()) {
            const size = kbBox.getSize(new this.THREE.Vector3());
            const center = kbBox.getCenter(new this.THREE.Vector3());
            cfg = {
              style: 'upright-rail',
              center: [center.x, kbBox.min.y + 0.02, kbBox.min.z + 0.008],
              width: size.x * 0.96,
              deployHeight: 0.024,
              beamHeight: targetH
            };
          }
        }
        if (!cfg) return null;

        this.hologramProjector = new HologramProjector3D(this, cfg);
        this.root.add(this.hologramProjector.group);
        return this.hologramProjector;
      }
  toggleHologramProjector(forceOn) {
      if (!this.hologramProjector) {
        this.setupHologramProjector();
      }
      if (!this.hologramProjector) return false;
      return forceOn !== undefined
        ? this.hologramProjector.setDeployed(forceOn)
        : this.hologramProjector.toggle();
    }

  static canHandleGlb(gltfOrScene) {
      return Piano3DAsset.isStandardPianoCaseGlb(gltfOrScene);
    }

  static getStandardGlbMeta(gltfOrScene) {
      const root = gltfOrScene?.scene || gltfOrScene;
      if (!root) return null;
      if (typeof GlbQueryTools !== 'undefined') {
        return GlbQueryTools.findPianoCaseMeta(root)?.meta || null;
      }
      return root.userData?.pianoCaseMeta || null;
    }

  static createFromGlb(appOrThree, gltfOrScene, opts = {}) {
      return Piano3DAsset.createFromStandardGlb(appOrThree, gltfOrScene, opts);
    }

  static async loadFromGlbUrl(appOrThree, url, opts = {}) {
      const loader = appOrThree?.loaders?.gltf || (appOrThree?.THREE && globalThis.GLTFLoader ? new globalThis.GLTFLoader() : null);
      if (!loader) {
        throw new Error('Piano3DAsset.loadFromGlbUrl requires a GLTFLoader (via ThreeJSLoader).');
      }
      if (typeof ThreeJSLoader !== 'undefined' && ThreeJSLoader.ensureDraco) {
        await ThreeJSLoader.ensureDraco(loader, appOrThree);
      }
      const gltf = await new Promise((resolve, reject) => {
        loader.load(url, resolve, undefined, reject);
      });
      return Piano3DAsset.createFromGlb(appOrThree, gltf, opts);
    }

  applyCaseColorTheme(themeOrMap = 'gloss-black') {
      const target = this._mountedGlbCase;
      if (!target || !this.THREE) return 0;
      const THREE = this.THREE;

      if (themeOrMap === 'walnut' && typeof KeyboardCase3D?.makeProceduralWalnutMaterial === 'function') {
        let changed = 0;
        target.traverse((n) => {
          if (!n.isMesh) return;
          const role = n.userData?.pianoRole || '';
          if (role === 'pedals' || n.userData?.paintable === false) {
            n.material = new THREE.MeshStandardMaterial({
              color: 0xf5c55a, roughness: 0.22, metalness: 0.88, side: THREE.DoubleSide
            });
            changed++;
            return;
          }
          n.geometry?.computeBoundingBox?.();
          const bb = n.geometry?.boundingBox;
          const sx = bb ? bb.max.x - bb.min.x : 0.1;
          const sy = bb ? bb.max.y - bb.min.y : 0.1;
          const sz = bb ? bb.max.z - bb.min.z : 0.1;
          if (Math.max(sx, sy, sz) < 0.09) {
            n.material = new THREE.MeshStandardMaterial({
              color: 0x16181f, roughness: 0.28, metalness: 0.55, side: THREE.DoubleSide
            });
            changed++;
            return;
          }
          const grainAxis = (sy > sx * 1.4 && sy > sz * 1.4) ? 'y' : (sz > sx * 1.2 ? 'z' : 'x');
          const seed = [(changed * 1.7) % 9, (changed * 0.9) % 5, (changed * 2.3) % 11];
          n.material = KeyboardCase3D.makeProceduralWalnutMaterial(THREE, grainAxis, 0.14, seed, { doubleSide: true });
          changed++;
        });
        return changed;
      }

      const presets = {
        'gloss-black': { primary: '#0c0e13', lid: '#14171f', front: '#0e1016', sides: '#12151c', cheeks: '#1a1e28', apron: '#14171f', legs: '#0e1016', back: '#10131a' },
        'pop': { primary: '#0284c7', lid: '#f59e0b', front: '#e11d48', sides: '#7c3aed', cheeks: '#10b981', apron: '#f97316', legs: '#06b6d4', back: '#ec4899' }
      };

      const colorMap = typeof themeOrMap === 'object' ? themeOrMap : (presets[themeOrMap] || presets['gloss-black']);
      let changed = 0;

      target.traverse((n) => {
        if (!n.isMesh || n.userData?.paintable === false) return;
        const grp = n.userData?.colorGroup || 'primary';
        let hex = colorMap[grp] || colorMap.primary;
        if (themeOrMap === 'random') {
          const c = new THREE.Color().setHSL(Math.random(), 0.82, 0.52);
          hex = '#' + c.getHexString();
        }
        if (!hex) return;
        n.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(hex),
          roughness: 0.14,
          metalness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          side: THREE.DoubleSide
        });
        changed++;
      });
      return changed;
    }

  setHologramHeightFeet(feet) {
        const f = Math.max(1.5, Math.min(14.0, Number(feet) || 7.0));
        const meters = f * 0.3048;
        if (this.fallingNotes) {
          this.fallingNotes.setHeightMeters(meters);
        }
        if (this.hologramProjector && typeof this.hologramProjector.setBeamHeight === 'function') {
          this.hologramProjector.setBeamHeight(meters);
        }
        return f;
      }

  setLookaheadMs(ms) {
        if (this.fallingNotes) {
          return this.fallingNotes.setLookaheadMs(ms);
        }
        return ms;
      }
  stopDemo() {
      if (this._demoState) {
        for (const mc of this._demoState.activeNotes) {
          this.toggleNoteDisplay(mc, false);
          if (typeof this.noteOff === 'function') this.noteOff(mc, 0);
        }
        this._demoState = null;
      }
      if (this.fallingNotes && (!this._glowBridge || !this._glowBridge.currentVeq)) {
        this.fallingNotes.setVeq(null);
      }
    }

  async ensureAudio(opts = {}) {
      if (this.audioEnabled === undefined) this.audioEnabled = true;
      if (!this._audioHandles) this._audioHandles = new Map();

      if (typeof globalThis.InstrumentSounds === 'undefined') {
        if (typeof GlowTunesBridge !== 'undefined' && typeof GlowTunesBridge.ensureSoundEngine === 'function') {
          await GlowTunesBridge.ensureSoundEngine();
        } else if (typeof ThreeJSLoader !== 'undefined' && typeof ThreeJSLoader.loadGlobal === 'function') {
          const resolve = (p) => ThreeJSLoader.resolveAppUrl(p);
          const engineDeps = [
            ['WafLoader', 'Library/sound_engines/WafLoader.js'],
            ['WafPlayer', 'Library/sound_engines/WafPlayer.js'],
            ['TinySynth', 'Library/sound_engines/TinySynth.js'],
            ['InstrumentSounds', 'Library/sound_engines/InstrumentSounds.js']
          ];
          for (const [gn, rel] of engineDeps) {
            if (typeof globalThis[gn] === 'undefined') {
              await ThreeJSLoader.loadGlobal(gn, resolve(rel), { optional: true });
            }
          }
        }
      }

      if (typeof globalThis.InstrumentSounds === 'undefined') {
        return null;
      }

      if (!this.instruments) {
        this.instruments = new globalThis.InstrumentSounds(opts);
        const defaultMain = opts.instrument || this._preferredInstrument || 'Piano';
        const defaultSecond = opts.secondInstrument || 'Vibes';
        if (this.instruments.tracks && this.instruments.tracks[0]) {
          this.instruments.tracks[0].instrument = defaultMain;
          this.instruments.tracks[0].volume = opts.volume !== undefined ? opts.volume : 6.0;
        }
        if (this.instruments.tracks && this.instruments.tracks[1]) {
          this.instruments.tracks[1].instrument = defaultSecond;
          this.instruments.tracks[1].volume = opts.volume !== undefined ? opts.volume : 5.5;
        }
      }

      await this.instruments.ensureAudioReady().catch(() => {});

      const t0Inst = this.instruments.tracks?.[0]?.instrument || 'Piano';
      if (this.instruments.wafPlayer && !this.instruments.wafPlayer.activePresets?.[t0Inst]) {
        this.instruments.setActiveInstrument(t0Inst).catch(() => {});
      }

      return this.instruments;
    }

  noteOn(midiCode, velocity = 96, trackId = 0) {
      if (this.audioEnabled === false || !this.instruments) return null;
      try {
        this.instruments.resumeContext?.();
        const handle = this.instruments.noteOn(Number(midiCode), velocity, trackId);
        if (!this._audioHandles) this._audioHandles = new Map();
        this._audioHandles.set(`${trackId}_${midiCode}`, handle);
        return handle;
      } catch (e) {
        return null;
      }
    }

  noteOff(midiCode, trackId = 0) {
      if (!this.instruments) return;
      try {
        const key = `${trackId}_${midiCode}`;
        const handle = this._audioHandles ? this._audioHandles.get(key) : null;
        this.instruments.noteOff(Number(midiCode), trackId, handle);
        this._audioHandles?.delete(key);
      } catch (e) {}
    }

  stopAllAudio() {
      if (this._audioHandles) this._audioHandles.clear();
      if (this.instruments && typeof this.instruments.stopAllNotes === 'function') {
        try { this.instruments.stopAllNotes(); } catch (e) {}
      }
    }

  setAudioEnabled(on) {
      this.audioEnabled = Boolean(on);
      if (!this.audioEnabled) {
        this.stopAllAudio();
      } else {
        this.ensureAudio().catch(() => {});
      }
      return this.audioEnabled;
    }

  async setInstrument(instrumentName, trackId = 0) {
      if (trackId === 0) this._preferredInstrument = instrumentName;
      const inst = await this.ensureAudio({ instrument: instrumentName });
      if (!inst) return false;
      try {
        if (trackId === 0) {
          await inst.setActiveInstrument(instrumentName);
        } else {
          await inst.setTrackInstrument(trackId, instrumentName);
        }
        return true;
      } catch (e) {
        console.warn('[Piano3DAsset] Failed to set instrument:', instrumentName, e);
        return false;
      }
    }

  setFlowAngleDeg(deg, immediate = false) {
        const val = this.fallingNotes ? this.fallingNotes.setFlowAngleDeg(deg) : Math.max(0, Math.min(90, Number(deg) || 0));
        this._targetRearClearance = this._computeTargetClearance(val);
        if (immediate) {
          this._applyRearClearance(this._targetRearClearance);
        }
        return val;
      }

  openStudioDialog(env = null, initialTab = 'playlists', opts = {}) {
        if (typeof PianoPerformanceKit === 'undefined') return null;
        if (!this._glowBridge && typeof GlowTunesBridge !== 'undefined') {
          this._glowBridge = new GlowTunesBridge(this);
        }
        const ctrl = PianoPerformanceKit.fromPiano3D(this);
        return PianoPerformanceKit.openStudioDialog(ctrl, this, {
          env: env || this._env,
          initialTab,
          ...opts
        });
      }
  _computeLocalBox(objs) {
        const THREE = this.THREE;
        const box = new THREE.Box3();
        const tmpBox = new THREE.Box3();
        const localMat = new THREE.Matrix4();
        const chain = [];

        const accumulate = (rootObj) => {
          if (!rootObj) return;
          rootObj.traverse((node) => {
            if (!node.isMesh || !node.geometry) return;
            if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
            const gb = node.geometry.boundingBox;
            if (!gb || gb.isEmpty()) return;

            chain.length = 0;
            let cur = node;
            while (cur && cur !== this.innerGroup) {
              cur.updateMatrix();
              chain.push(cur.matrix);
              cur = cur.parent;
            }
            localMat.identity();
            for (let i = chain.length - 1; i >= 0; i--) {
              localMat.multiply(chain[i]);
            }
            tmpBox.copy(gb).applyMatrix4(localMat);
            box.union(tmpBox);
          });
        };

        for (const obj of objs) accumulate(obj);
        return box;
      }

  _computeTargetClearance(angleDeg) {
        const deg = Math.max(0, Math.min(90, Number(angleDeg) || 0));
        if (deg <= 10) return 0;
        if (deg >= 42) return 1;
        return (deg - 10) / 32;
      }

  _applyRearClearance(t) {
        const clamped = Math.max(0, Math.min(1, Number(t) || 0));
        this._rearClearance = clamped;
        if (this.caseGroup && typeof KeyboardCase3D !== 'undefined' && typeof KeyboardCase3D.setRearClearance === 'function') {
          KeyboardCase3D.setRearClearance(this.caseGroup, clamped);
        }
        if (this.hologramProjector && typeof this.hologramProjector.setRearClearance === 'function') {
          this.hologramProjector.setRearClearance(clamped);
        }
        if (this._mountedGlbCase && this._glbFitConfig) {
          this._applyGlbCorridorClearance(clamped);
        }
      }
  _applyGlbCorridorClearance(t) {
        const glb = this._mountedGlbCase;
        const slot = this._glbFitConfig;
        if (!glb || !slot || !this.THREE) return;

        // Upright piano explicitly keeps its solid classic cabinet un-flattened
        if (this._glbCaseStyleId === 'upright' || this._glbSmartFlatten === false) {
          return;
        }

        // Prefer crisp UV-preserving motorized vertex flattening + knob retraction (Red Baron Steampunk!)
        if (this._glbFlattenState && typeof GlbInspectorKit !== 'undefined') {
          GlbInspectorKit.applyMorphableCorridorFlatten(this._glbFlattenState, t);
          return;
        }

        const THREE = this.THREE;
        const whiteTopY = slot.min[1] + (slot.travelClearance !== undefined ? slot.travelClearance : 0.022);
        const minX = slot.min[0] - 0.02;
        const maxX = slot.max[0] + 0.02;
        const backZ = slot.min[2] + 0.015;

        const invRoot = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
        const tmpMat = new THREE.Matrix4();
        const tmpBox = new THREE.Box3();
        this.root.updateMatrixWorld(true);

        glb.traverse((node) => {
          if (!node.isMesh || !node.geometry) return;
          const role = node.userData?.pianoRole || '';
          if (role === 'pedals' || role === 'stand_legs' || role === 'keybed_apron') return;

          if (node.userData._corridorBlocking === undefined) {
            if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
            if (!node.geometry.boundingBox) return;
            tmpBox.copy(node.geometry.boundingBox);
            tmpMat.multiplyMatrices(invRoot, node.matrixWorld);
            tmpBox.applyMatrix4(tmpMat);

            const overlapsX = tmpBox.max.x > minX && tmpBox.min.x < maxX;
            const aboveKeys = tmpBox.max.y > whiteTopY + 0.015;
            const behindKeys = tmpBox.min.z < backZ;
            node.userData._corridorBlocking = Boolean(overlapsX && aboveKeys && behindKeys);
          }

          if (!node.userData._corridorBlocking) return;

          const mats = Array.isArray(node.material) ? node.material : [node.material];
          if (!node.userData._origClearanceState) {
            node.userData._origClearanceState = mats.map(m => ({
              transparent: Boolean(m?.transparent),
              opacity: m?.opacity !== undefined ? m.opacity : 1,
              depthWrite: m?.depthWrite !== undefined ? m.depthWrite : true
            }));
          }

          const origList = node.userData._origClearanceState;
          mats.forEach((m, idx) => {
            if (!m) return;
            const orig = origList[idx] || { transparent: false, opacity: 1, depthWrite: true };
            if (t <= 0.02) {
              m.transparent = orig.transparent;
              m.opacity = orig.opacity;
              m.depthWrite = orig.depthWrite;
              node.visible = true;
            } else {
              m.transparent = true;
              m.opacity = Math.max(0.08, orig.opacity * (1 - t * 0.88));
              m.depthWrite = t < 0.35 ? orig.depthWrite : false;
              node.visible = t < 0.96;
            }
            m.needsUpdate = true;
          });
        });
      }
  createUIPiece(pieceId = 'studio', opts = {}) {
        if (typeof PianoPerformanceKit === 'undefined') return null;
        if (!this._glowBridge && typeof GlowTunesBridge !== 'undefined') {
          this._glowBridge = new GlowTunesBridge(this);
        }
        const ctrl = PianoPerformanceKit.fromPiano3D(this);
        return PianoPerformanceKit.createUIPiece(pieceId, ctrl, {
          pianoAsset: this,
          env: opts.env || this._env,
          ...opts
        });
      }

  setFxMode(mode) {
        if (!this.effects && typeof PianoEffects3D !== 'undefined' && this.innerGroup) {
          this.effects = new PianoEffects3D(this, { mode });
        }
        const next = this.effects ? this.effects.setMode(mode) : 'off';
        this._perfCtrl?._emit?.();
        return next;
      }

  setFxIntensity(val) {
        const next = this.effects ? this.effects.setIntensity(val) : 1.0;
        this._perfCtrl?._emit?.();
        return next;
      }

  static BUILTIN_GLB_CASES = {
        steampunk: {
          id: 'steampunk',
          label: 'Steampunk Red Baron',
          url: 'WorkshopAssets/3dFiles/cleanSteampunkPiano.glb',
          smartFlatten: true
        },
        upright: {
          id: 'upright',
          label: 'Classic Upright',
          url: 'WorkshopAssets/3dFiles/cleanUprightPiano.glb',
          smartFlatten: false
        }
      };

  async loadBuiltinGlbCase(presetId = 'steampunk') {
        const spec = Piano3DAsset.BUILTIN_GLB_CASES[presetId];
        if (!spec) return null;

        // Ensure GLTFLoader & GlbQueryTools/GlbInspectorKit are ready
        const resolve = (p) => (typeof ThreeJSLoader !== 'undefined' ? ThreeJSLoader.resolveAppUrl(p) : `/${p}`);
        if (typeof ThreeJSLoader !== 'undefined') {
          if (typeof GlbQueryTools === 'undefined') {
            await ThreeJSLoader.loadGlobal('GlbQueryTools', resolve('Piano3D/src/GlbQueryTools.js'), { optional: true });
          }
          if (typeof GlbInspectorKit === 'undefined') {
            await ThreeJSLoader.loadGlobal('GlbInspectorKit', resolve('Library/GlbInspectorKit.js'), { optional: true });
          }
        }

        const loader = this._app?.loaders?.gltf || (this._app?.modules?.GLTFLoader ? new this._app.modules.GLTFLoader() : (globalThis.GLTFLoader ? new globalThis.GLTFLoader() : null));
        if (!loader) {
          console.warn('[Piano3DAsset] No GLTFLoader available to load', spec.url);
          return null;
        }
        if (typeof ThreeJSLoader !== 'undefined' && ThreeJSLoader.ensureDraco) {
          await ThreeJSLoader.ensureDraco(loader, this._app);
        }

        // Save procedural settings before entering GLB mode so switching back restores cleanly
        if (!this._savedProceduralState) {
          this._savedProceduralState = {
            minMidi: this.minMidi,
            maxMidi: this.maxMidi,
            whiteKeyHeight: this.dimensions.whiteKeyHeight,
            whiteKeyLengthExtension: this.dimensions.whiteKeyLengthExtension
          };
        }

        const url = resolve(spec.url);
        this._loadingGlbStyle = presetId;
        try {
          const gltf = await new Promise((res, rej) => loader.load(url, res, undefined, rej));
          if (this._loadingGlbStyle !== presetId) return null; // User switched style while loading
          const gltfScene = gltf.scene || (gltf.scenes && gltf.scenes[0]);
          if (!gltfScene) return null;

          this._glbCaseStyleId = presetId;
          this._glbSmartFlatten = Boolean(spec.smartFlatten);
          this._glbFlattenState = null;

          this.mountStandardGlbCase(gltfScene, { mountInRoot: true });
          this.caseStyle = presetId;

          // Prepare UV-preserving motorized corridor flattening for Steampunk Red Baron (skip for Upright)
          if (this._glbSmartFlatten && this._glbFitConfig && typeof GlbInspectorKit !== 'undefined') {
            this._glbFlattenState = GlbInspectorKit.prepareMorphableCorridorFlatten(
              this.THREE,
              gltfScene,
              this._glbFitConfig,
              { insetX: 0.005, shoulderWidth: 0.024, backZMargin: 0.022 }
            );
            if (this._rearClearance > 0.01) {
              GlbInspectorKit.applyMorphableCorridorFlatten(this._glbFlattenState, this._rearClearance);
            }
          }

          this._perfCtrl?._emit?.();
          return gltfScene;
        } catch (err) {
          console.error('[Piano3DAsset] Failed to load built-in GLB case:', spec.url, err);
          return null;
        } finally {
          if (this._loadingGlbStyle === presetId) this._loadingGlbStyle = null;
        }
      }
}

globalThis.Piano3DAsset = Piano3DAsset;
if (typeof module !== 'undefined' && module.exports) module.exports = Piano3DAsset;