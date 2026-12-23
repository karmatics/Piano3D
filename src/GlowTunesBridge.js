/**
 * GlowTunesBridge: Drop-in YouTube + Pianoroll + Soundfont play-along controller for Piano3DAsset.
 * Features a zero-reload persistent YouTube host with 3 seamless display modes:
 *   - 'window'  : Docked inside the floating Play-Along dialog
 *   - 'monitor' : Projected in true 3D CSS perspective onto StudioMonitor3D in the scene
 *   - 'stage'   : Fullscreen music video behind the floating 3D Piano (Workshop/room hidden)
 */
class GlowTunesBridge {
  static PRESET_SONGS = [
    { id: 'V9PVRfjEBTI', title: 'Billie Eilish - Birds of a Feather' },
    { id: 'ImKY6TZEyrI', title: 'Mazzy Star - Fade Into You' },
    { id: 'kPa7bsKwL-c', title: 'Lady Gaga & Bruno Mars - Die With A Smile' },
    { id: 'KLVq0IAzh1A', title: 'Sting - Fields Of Gold' },
    { id: 'djV11Xbc914', title: 'a-ha - Take On Me' },
    { id: 'dvgZkm1xWPE', title: 'Coldplay - Viva La Vida' },
    { id: 'H5v3kku4y6Q', title: 'Harry Styles - As It Was' },
    { id: 'qN4ooNx77u0', title: 'Harry Styles - Sign of the Times' },
    { id: 'o6ytLPKscrU', title: 'The Weeknd - Blinding Lights' },
    { id: 'ZmDBbnmKpqQ', title: 'Olivia Rodrigo - drivers license' },
    { id: 'eVli-tstM5E', title: 'Sabrina Carpenter - Espresso' },
    { id: '1RKqOmSkGgM', title: 'Chappell Roan - Good Luck, Babe!' },
    { id: 'cW8VLC9nnTo', title: 'Billie Eilish - What Was I Made For?' },
    { id: 'suAR1PYFNYA', title: 'Dua Lipa - Houdini' }
  ];

  static _depsLoaded = false;

  constructor(pianoAsset, opts = {}) {
      this.piano = pianoAsset;
      this.opts = opts || {};
      this.videoPlayer = null;
      this.synchronizer = null;
      this.videoSlot = null;
      this.statusEl = null;
      this.dialog = null;
      this.currentVideoId = '';
      this.currentVeq = null;
      this.autoplay = true;
      this.instruments = null;

      // Zero-reload video host & 3-mode display state
      this.displayMode = 'window'; // 'window' | 'monitor' | 'stage'
      this._css3dViewport = null;
      this._css3dCamera = null;
      this._videoHost = null;
      this._videoInner = null;
      this._monitorBar = null;
      this._stageVignette = null;
      this._floatingHud = null;
      this._hudEls = {};
      this._hudSyncTimer = null;
      this._hudScrubbing = false;
      this._modeBtns = {};
      this._monitorScreenMesh = null;
      this._stageSaved = null;

      // Monitor & Stage interaction / occlusion state
      this.monitorInteractive = true;
      this.stageInteractive = false;
      this._canvasDragging = false;
      this._canvasDragBound = false;
      this._lastOcclusionCheck = 0;
      this._monitorOccluded = false;
      this._occRaycaster = null;

      // Dramatic Stage Mode state — default clean: NO floor, NO circular glow disc, NO clutter
      const prefs = (typeof PianoPerformanceKit !== 'undefined' && typeof PianoPerformanceKit.loadUserPrefs === 'function')
        ? PianoPerformanceKit.loadUserPrefs()
        : {};
      this.stageFloorMode = ['off', 'glass', 'room'].includes(prefs.stageFloorMode) ? prefs.stageFloorMode : 'off';
      this.stageKeepFloor = this.stageFloorMode !== 'off';
      this.stageKeepTree = prefs.stageKeepTree !== undefined ? Boolean(prefs.stageKeepTree) : false;
      this.stageKeepMidi = prefs.stageKeepMidi !== undefined ? Boolean(prefs.stageKeepMidi) : false;
      this.stageVideoBrightness = prefs.stageVideoBrightness !== undefined ? Number(prefs.stageVideoBrightness) : 0.82;
      this._stageFloorGroup = null;
      this._camAnim = null;

      // Reusable Three.js scratch math objects for 60fps CSS3D monitor projection
      this._tmpMat4 = null;
      this._tmpScaleMat = null;
      this._tmpScreenPos = null;
      this._tmpScreenNormal = null;
      this._tmpCamToScreen = null;
      this._tmpQuat = null;
    }
  static extractVideoId(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/(?:youtube\.com\/(?:[^/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*?[?&]v=)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    if (m && m[1]) return m[1];
    return s;
  }

  static _resolveUrl(relPath) {
    if (typeof ThreeJSLoader !== 'undefined' && typeof ThreeJSLoader.resolveAppUrl === 'function') {
      return ThreeJSLoader.resolveAppUrl(relPath);
    }
    const host = (typeof window !== 'undefined' && window.location && window.location.hostname) || '';
    if (host.endsWith('.github.io')) {
      return `https://${host.split('.')[0]}.github.io/${relPath.replace(/^\/+/, '')}`;
    }
    return '/' + relPath.replace(/^\/+/, '');
  }

  static async ensureDependencies() {
      if (
        GlowTunesBridge._depsLoaded &&
        typeof VideoPlayer !== 'undefined' &&
        typeof Synchronizer !== 'undefined' &&
        typeof PianoPerformanceKit !== 'undefined'
      ) {
        return true;
      }
      const deps = [
        ['VideoPlayer', 'Library/VideoPlayer.js'],
        ['PopupBox', 'Library/PopupBox.js'],
        ['KeyCommandHandler', 'Library/KeyCommandHandler.js'],
        ['AppContext', 'AardvarkPlaylist/glowtunes/js/AppContext.js'],
        ['SmartArpController', 'AardvarkPlaylist/glowtunes/js/SmartArpController.js'],
        ['VideoEventQueue', 'AardvarkPlaylist/glowtunes/js/VideoEventQueue.js'],
        ['VideoEventScheduler', 'AardvarkPlaylist/glowtunes/js/VideoEventScheduler.js'],
        ['EventHandlers', 'AardvarkPlaylist/glowtunes/js/EventHandlers.js'],
        ['Synchronizer', 'AardvarkPlaylist/glowtunes/js/Synchronizer.js'],
        ['PianoPerformanceKit', 'Library/PianoPerformanceKit.js']
      ];
      for (const [gn, rel] of deps) {
        if (typeof globalThis[gn] === 'undefined') {
          await ThreeJSLoader.loadGlobal(gn, GlowTunesBridge._resolveUrl(rel), { optional: true });
        }
      }
      if (typeof VideoEventQueue !== 'undefined' && typeof VideoEventQueue.expose === 'function') {
        VideoEventQueue.expose();
      }
      GlowTunesBridge._depsLoaded = true;
      return true;
    }
  static async ensureSoundEngine() {
    if (typeof globalThis.InstrumentSounds !== 'undefined') return true;
    const deps = [
      ['WafLoader', 'Library/sound_engines/WafLoader.js'],
      ['WafPlayer', 'Library/sound_engines/WafPlayer.js'],
      ['TinySynth', 'Library/sound_engines/TinySynth.js'],
      ['InstrumentSounds', 'Library/sound_engines/InstrumentSounds.js']
    ];
    for (const [gn, rel] of deps) {
      if (typeof globalThis[gn] === 'undefined') {
        await ThreeJSLoader.loadGlobal(gn, GlowTunesBridge._resolveUrl(rel), { optional: true });
      }
    }
    return typeof globalThis.InstrumentSounds !== 'undefined';
  }

  async ensureAudio() {
    await GlowTunesBridge.ensureSoundEngine();
    if (this.piano && typeof this.piano.ensureAudio === 'function') {
      this.instruments = await this.piano.ensureAudio();
    } else if (!this.instruments && typeof globalThis.InstrumentSounds !== 'undefined') {
      this.instruments = new globalThis.InstrumentSounds();
      await this.instruments.ensureAudioReady().catch(() => {});
    }
    if (this.instruments) {
      this._syncAudioEnabled();
    }
    return this.instruments;
  }

  _syncAudioEnabled() {
    const enabled = this.piano ? this.piano.audioEnabled !== false : true;
    if (typeof AppContext !== 'undefined') {
      AppContext.register({
        autoplay: true,
        instruments: enabled ? this.instruments : null,
        pianoVisuals: this.piano,
        synchronizer: this.synchronizer,
        videoPlayer: this.videoPlayer
      });
    }
  }

  _setStatus(msg, color = '#94a3b8') {
        if (this.statusEl) {
          this.statusEl.textContent = msg;
          this.statusEl.style.color = color;
        }
        if (this._hudEls.status) {
          this._hudEls.status.textContent = msg;
          this._hudEls.status.style.color = color;
        }
        const title = this.currentItem?.title || this.currentVideoId || 'GLOWTUNES STUDIO';
        this._updateMonitorScreenMeta(title, msg);
      }

  _ensurePersistentVideoHost() {
        if (this._videoInner && this._videoInner.isConnected) return this._videoInner;

        const vp = document.createElement('div');
        vp.className = 'gt-video-viewport-layer';
        Object.assign(vp.style, {
          position: 'fixed',
          left: '0px',
          top: '0px',
          width: '100vw',
          height: '100vh',
          pointerEvents: 'none',
          overflow: 'hidden',
          display: 'none',
          zIndex: '100050'
        });

        const cam = document.createElement('div');
        cam.className = 'gt-video-camera-layer';
        Object.assign(cam.style, {
          position: 'absolute',
          left: '0px',
          top: '0px',
          width: '0px',
          height: '0px',
          transformOrigin: '0 0',
          transformStyle: 'preserve-3d',
          pointerEvents: 'none'
        });

        const host = document.createElement('div');
        host.className = 'gt-video-persistent-host';
        Object.assign(host.style, {
          position: 'absolute',
          left: '0px',
          top: '0px',
          width: '420px',
          height: '236px',
          transformOrigin: '0 0',
          background: '#05070c',
          pointerEvents: 'auto',
          overflow: 'visible',
          borderRadius: '6px',
          transition: 'opacity 0.28s ease'
        });

        const inner = document.createElement('div');
        inner.className = 'gt-video-iframe-inner';
        Object.assign(inner.style, {
          position: 'absolute',
          inset: '0px',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          borderRadius: 'inherit',
          background: '#05070c',
          transition: 'filter 0.3s ease'
        });
        host.appendChild(inner);

        const vignette = document.createElement('div');
        vignette.className = 'gt-stage-vignette';
        Object.assign(vignette.style, {
          position: 'absolute',
          inset: '0px',
          pointerEvents: 'none',
          display: 'none',
          background: 'radial-gradient(ellipse at 50% 48%, rgba(4,7,14,0.08) 0%, rgba(4,7,14,0.48) 72%, rgba(2,4,9,0.78) 100%)'
        });
        host.appendChild(vignette);

        const mkBtn = (txt, title, bg, onClick) => {
          const b = document.createElement('button');
          b.textContent = txt;
          b.title = title;
          Object.assign(b.style, {
            padding: '4px 9px',
            fontSize: '12px',
            fontFamily: 'monospace',
            fontWeight: 'bold',
            background: bg || 'rgba(15, 23, 42, 0.92)',
            color: '#f8fafc',
            border: '1px solid rgba(56, 189, 248, 0.55)',
            borderRadius: '5px',
            cursor: 'pointer',
            pointerEvents: 'auto'
          });
          b.addEventListener('click', (e) => { e.stopPropagation(); onClick(b); });
          return b;
        };

        const monBar = document.createElement('div');
        monBar.className = 'gt-monitor-bezel-bar';
        Object.assign(monBar.style, {
          position: 'absolute',
          left: '0px',
          top: '-34px',
          width: '100%',
          height: '28px',
          display: 'none',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          padding: '0 4px',
          pointerEvents: 'none'
        });

        const leftBtns = document.createElement('div');
        Object.assign(leftBtns.style, { display: 'flex', gap: '5px', pointerEvents: 'none' });

        const bigBtn = mkBtn('🔍 Big TV', 'Magically grow/shrink the 3D Studio Monitor!', '#0f766e', (btn) => {
          const mon = this._findStudioMonitorInstance();
          if (!mon?.toggleBigMode) return;
          const isBig = mon.toggleBigMode();
          btn.textContent = isBig ? '🔎 Small TV' : '🔍 Big TV';
          btn.style.background = isBig ? '#b45309' : '#0f766e';
        });

        const interactBtn = mkBtn('🖱️ Click: ON', 'Toggle direct clicks on YouTube vs 3D camera orbit over screen', '#0369a1', (btn) => {
          this.monitorInteractive = !this.monitorInteractive;
          btn.textContent = this.monitorInteractive ? '🖱️ Click: ON' : '🧭 Orbit TV';
          btn.style.background = this.monitorInteractive ? '#0369a1' : '#334155';
          this.syncVideoHost();
        });

        leftBtns.append(bigBtn, interactBtn);

        const rightBtns = document.createElement('div');
        Object.assign(rightBtns.style, { display: 'flex', gap: '5px', pointerEvents: 'none' });
        rightBtns.append(
          mkBtn('🎯 Focus', 'Glide camera to a clear view of the monitor', '#1e293b', () => this.focusCameraOnMonitor()),
          mkBtn('🌌 Stage', 'Dramatic Lift-Up Space Stage Mode', '#4c1d95', () => this.setDisplayMode('stage')),
          mkBtn('🪟 Dock', 'Return YouTube into Studio Dialog', '#1e293b', () => this.setDisplayMode('window'))
        );

        monBar.append(leftBtns, rightBtns);
        host.appendChild(monBar);

        cam.appendChild(host);
        vp.appendChild(cam);
        document.body.appendChild(vp);

        this._css3dViewport = vp;
        this._css3dCamera = cam;
        this._videoHost = host;
        this._videoInner = inner;
        this._monitorBar = monBar;
        this._stageVignette = vignette;
        this._bindCanvasDragShield();
        return inner;
      }
  _findStudioMonitorScreen() {
        const scene = this.piano?._app?.scene;
        if (!scene) return null;
        if (this._monitorScreenMesh && this._isAttachedToScene(this._monitorScreenMesh, scene)) {
          return this._monitorScreenMesh;
        }
        let found = null;
        scene.traverse((n) => {
          if (!found && n.isMesh && (n.userData?.isMonitorScreen || n.name === 'studioMonitorScreen')) {
            found = n;
          }
        });
        this._monitorScreenMesh = found;
        return found;
      }
  has3DMonitor() {
    return Boolean(this._findStudioMonitorScreen());
  }

  static _epsilon(v) {
    return Math.abs(v) < 1e-10 ? 0 : v;
  }

  static _getCameraCSSMatrix(m) {
    const e = m.elements;
    const ep = GlowTunesBridge._epsilon;
    return 'matrix3d(' +
      ep(e[0]) + ',' + ep(-e[1]) + ',' + ep(e[2]) + ',' + ep(e[3]) + ',' +
      ep(e[4]) + ',' + ep(-e[5]) + ',' + ep(e[6]) + ',' + ep(e[7]) + ',' +
      ep(e[8]) + ',' + ep(-e[9]) + ',' + ep(e[10]) + ',' + ep(e[11]) + ',' +
      ep(e[12]) + ',' + ep(-e[13]) + ',' + ep(e[14]) + ',' + ep(e[15]) +
    ')';
  }

  static _getObjectCSSMatrix(m) {
    const e = m.elements;
    const ep = GlowTunesBridge._epsilon;
    return 'matrix3d(' +
      ep(e[0]) + ',' + ep(e[1]) + ',' + ep(e[2]) + ',' + ep(e[3]) + ',' +
      ep(-e[4]) + ',' + ep(-e[5]) + ',' + ep(-e[6]) + ',' + ep(-e[7]) + ',' +
      ep(e[8]) + ',' + ep(e[9]) + ',' + ep(e[10]) + ',' + ep(e[11]) + ',' +
      ep(e[12]) + ',' + ep(e[13]) + ',' + ep(e[14]) + ',' + ep(e[15]) +
    ')';
  }

  _enterStageVoidMode() {
        if (this._stageSaved) return;
        const app = this.piano?._app;
        const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;
        if (!app || !app.scene || !app.renderer || !THREE) return;

        const scene = app.scene;
        const renderer = app.renderer;
        const canvas = renderer.domElement;

        if (this._liftAnim) {
          for (const it of this._liftAnim.items) {
            if (it.obj) {
              it.obj.position.y = it.origY;
              it.obj.visible = it.wasVis;
            }
          }
          this._liftAnim = null;
        }

        let pianoKeepRoot = this.piano.root;
        if (pianoKeepRoot.parent && pianoKeepRoot.parent.userData?.pianoInstance === this.piano) {
          pianoKeepRoot = pianoKeepRoot.parent;
        }

        const { floorObjs, midiObjs, treeObjs } = this._findStageKeepGroups();

        // Always keep only the piano + explicit toggleable props; floors are ONLY shown if stageFloorMode === 'room'!
        const keepExact = new Set([pianoKeepRoot, ...floorObjs, ...treeObjs, ...midiObjs]);
        const ancestorContainers = new Set();
        const addAncestors = (node) => {
          let cur = node?.parent;
          while (cur) {
            ancestorContainers.add(cur);
            cur = cur.parent;
          }
        };
        keepExact.forEach(addAncestors);

        const liftItems = [];
        const gatherToLift = (parentObj) => {
          if (!parentObj || !parentObj.children) return;
          for (const child of parentObj.children) {
            if (child.isLight) continue;
            if (keepExact.has(child)) continue;
            if (ancestorContainers.has(child)) {
              gatherToLift(child);
              continue;
            }
            const nm = String(child.name || child.userData?.roomPropId || '').toLowerCase();
            let delay = 0.12;
            if (/ceiling|skyline|hang|edison/.test(nm)) delay = 0.0;
            else if (/wall|glass|floor|ground|rug/.test(nm)) delay = 0.05;
            else if (/furniture|prop|plant|fire|espresso|monitor|human|gear|machine/.test(nm)) delay = 0.14;

            liftItems.push({
              obj: child,
              origY: child.position.y,
              wasVis: child.visible,
              delay,
              liftHeight: 15.5
            });
          }
        };
        gatherToLift(scene);

        const accentProps = treeObjs.map((obj) => {
          const inst = obj.userData?.holoStandInstance || obj.userData?.holoTreeInstance;
          return { obj, wasVis: obj.visible, wasEnabled: inst ? Boolean(inst.enabled) : null };
        });
        const midiSaved = midiObjs.map((obj) => ({ obj, wasVis: obj.visible }));
        const floorSaved = floorObjs.map((obj) => ({ obj, wasVis: obj.visible }));

        const prevClearColor = new THREE.Color();
        renderer.getClearColor(prevClearColor);
        const prevClearAlpha = renderer.getClearAlpha();

        this._stageSaved = {
          liftItems,
          accentProps,
          midiSaved,
          floorSaved,
          sceneBg: scene.background,
          sceneFog: scene.fog,
          clearColor: prevClearColor,
          clearAlpha: prevClearAlpha,
          canvasPos: canvas.style.position,
          canvasZ: canvas.style.zIndex,
          canvasBg: canvas.style.background,
          canvasPointerEvents: canvas.style.pointerEvents,
          parentBg: canvas.parentElement ? canvas.parentElement.style.background : ''
        };

        scene.background = null;
        scene.fog = null;
        renderer.setClearColor(0x000000, 0);
        canvas.style.position = 'relative';
        canvas.style.zIndex = '2';
        canvas.style.background = 'transparent';
        if (canvas.parentElement) canvas.parentElement.style.background = 'transparent';

        this._liftAnim = {
          dir: 'up',
          elapsed: 0,
          duration: 0.95,
          items: liftItems
        };

        // Default clean video backdrop: NO floor blocking the video unless user explicitly chooses Glass or Room!
        if (!['off', 'glass', 'room'].includes(this.stageFloorMode)) {
          this.stageFloorMode = 'off';
        }
        this.stageKeepFloor = this.stageFloorMode !== 'off';
        if (this.stageFloorMode === 'glass') {
          this._buildStageFloor();
        } else {
          this._disposeStageFloor();
        }
        this._applyStageFloorMode();
        this._applyStageSideProps();

        // NOTE: Deliberately do NOT move or hijack the camera angle when hiding the room/showing video!
        // Camera framing stays 100% wherever the user positioned it (use focusCameraOnPiano() explicitly if desired).
      }

  _exitStageVoidMode(immediate = false) {
        if (!this._stageSaved) return;
        const saved = this._stageSaved;
        this._stageSaved = null;

        this._disposeStageFloor();

        const app = this.piano?._app;
        if (app && app.scene && app.renderer) {
          if (immediate) {
            this._liftAnim = null;
            for (const it of saved.liftItems || []) {
              if (it?.obj) {
                it.obj.position.y = it.origY;
                it.obj.visible = it.wasVis;
              }
            }
          } else if (Array.isArray(saved.liftItems) && saved.liftItems.length) {
            for (const it of saved.liftItems) {
              if (it?.obj && it.wasVis) {
                it.obj.visible = true;
                it.obj.position.y = it.origY + it.liftHeight;
              }
            }
            this._liftAnim = {
              dir: 'down',
              elapsed: 0,
              duration: 0.80,
              items: saved.liftItems
            };
          }

          if (Array.isArray(saved.floorSaved)) {
            for (const f of saved.floorSaved) {
              if (f?.obj) f.obj.visible = f.wasVis;
            }
          }
          if (Array.isArray(saved.midiSaved)) {
            for (const m of saved.midiSaved) {
              if (m?.obj) m.obj.visible = m.wasVis;
            }
          }
          if (Array.isArray(saved.accentProps)) {
            for (const entry of saved.accentProps) {
              if (!entry || !entry.obj) continue;
              entry.obj.visible = entry.wasVis;
              const inst = entry.obj.userData?.holoStandInstance || entry.obj.userData?.holoTreeInstance;
              if (entry.wasEnabled !== null && inst && typeof inst.setEnabled === 'function') {
                inst.setEnabled(entry.wasEnabled);
              }
            }
          }
          app.scene.background = saved.sceneBg;
          app.scene.fog = saved.sceneFog;
          app.renderer.setClearColor(saved.clearColor, saved.clearAlpha);
          const canvas = app.renderer.domElement;
          canvas.style.position = saved.canvasPos || '';
          canvas.style.zIndex = saved.canvasZ || '';
          canvas.style.background = saved.canvasBg || '';
          canvas.style.pointerEvents = saved.canvasPointerEvents || '';
          if (canvas.parentElement) canvas.parentElement.style.background = saved.parentBg || '';
        }
      }
  setDisplayMode(mode) {
      const next = ['window', 'monitor', 'stage'].includes(mode) ? mode : 'window';
      if (next === 'monitor' && !this._findStudioMonitorScreen()) {
        this._setStatus('No 3D Studio Monitor found in this scene — staying in Window mode.', '#fbbf24');
        return this.displayMode;
      }

      const prev = this.displayMode;
      if (prev === 'stage' && next !== 'stage') {
        this._exitStageVoidMode();
      }

      this.displayMode = next;

      // Auto-enable GlowTunes keyboard shortcuts unless explicitly disabled by user
      const prefs = (typeof PianoPerformanceKit !== 'undefined' && typeof PianoPerformanceKit.loadUserPrefs === 'function')
        ? PianoPerformanceKit.loadUserPrefs()
        : { keyCommandsEnabled: true };
      if (prefs.keyCommandsEnabled !== false && this.piano) {
        const ctrl = typeof PianoPerformanceKit !== 'undefined' ? PianoPerformanceKit.fromPiano3D(this.piano) : null;
        if (ctrl && !ctrl.isKeyCommandsEnabled()) {
          ctrl.setKeyCommandsEnabled(true, { skipSave: true });
        }
      }

      if (next === 'stage') {
        this._enterStageVoidMode();
        this._ensureFloatingHud();
        if (this._floatingHud) this._floatingHud.style.display = 'flex';
        this._startHudSyncLoop();
        // Keep the Studio dialog accessible as a minimized bar by default (restorable via bar or Controls button)
        if (this.dialog && this.dialog.element) {
          this.dialog.element.style.display = '';
          if (!this.dialog._minimized && typeof this.dialog.toggleMinimize === 'function') {
            this.dialog.toggleMinimize();
          }
          // Keep minimized Studio bar clearly visible above the bottom edge
          if (this.dialog._minimized) {
            this.dialog.element.style.zIndex = '100180';
          }
        }
        this._setStatus('🌌 Stage Mode — clean video view! Use HUD/Arrows to seek, Space play/pause, Controls for Studio.', '#38bdf8');
      } else if (next === 'monitor') {
        if (this.dialog && this.dialog.element) {
          this.dialog.element.style.display = '';
          if (!this.dialog._minimized && typeof this.dialog.toggleMinimize === 'function') {
            this.dialog.toggleMinimize();
          }
          if (this.dialog._minimized) {
            this.dialog.element.style.zIndex = '100180';
          }
        }
        this._ensureFloatingHud();
        if (this._floatingHud) this._floatingHud.style.display = 'flex';
        this._startHudSyncLoop();
        this._setStatus('🖥️ 3D Studio Monitor Mode — live YouTube projected on the room TV!', '#4ade80');
      } else {
        this._stopHudSyncLoop();
        if (this.dialog && this.dialog.element) {
          this.dialog.element.style.display = '';
          if (this.dialog._minimized && typeof this.dialog.restore === 'function') {
            this.dialog.restore();
          }
          this.dialog.bringToFront?.();
        }
        if (this._floatingHud) this._floatingHud.style.display = 'none';
      }

      this.dialog?._studioPanel?._syncDisplayModeUI?.(this.displayMode);
      this._updateModeButtonHighlights();
      this.syncVideoHost();
      this._syncHudTransport();
      this.piano?._perfCtrl?._emit?.({ skipTrackRebuild: true });
      return this.displayMode;
    }
  _updateModeButtonHighlights() {
    Object.entries(this._modeBtns || {}).forEach(([id, btn]) => {
      if (!btn) return;
      const active = this.displayMode === id;
      btn.style.background = active ? '#0284c7' : '#1e293b';
      btn.style.borderColor = active ? '#38bdf8' : '#334155';
      btn.style.color = active ? '#ffffff' : '#cbd5e1';
    });
    if (this._hudEls.modeBtns) {
      Object.entries(this._hudEls.modeBtns).forEach(([id, btn]) => {
        if (!btn) return;
        const active = this.displayMode === id;
        btn.style.background = active ? '#0284c7' : 'rgba(15, 23, 42, 0.85)';
        btn.style.borderColor = active ? '#38bdf8' : '#334155';
        btn.style.color = active ? '#ffffff' : '#cbd5e1';
      });
    }
  }

  _ensureFloatingHud() {
      if (this._floatingHud && this._floatingHud.isConnected) return this._floatingHud;

      const mk = globalThis.makeElement || ((t, a, ...c) => {
        const el = document.createElement(t);
        if (a) Object.assign(el, a);
        c.flat().forEach(ch => ch && el.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch));
        return el;
      });

      const getCtrl = () => (typeof PianoPerformanceKit !== 'undefined' && this.piano
        ? PianoPerformanceKit.fromPiano3D(this.piano)
        : null);

      const fmtTime = (sec) => {
        const s = Math.max(0, Math.floor(Number(sec) || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };

      const btnBase = {
        padding: '4px 7px', fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold',
        background: 'rgba(15, 23, 42, 0.88)', color: '#e2e8f0',
        border: '1px solid #334155', borderRadius: '6px', cursor: 'pointer'
      };

      const songSel = mk('select', {
        style: {
          maxWidth: '175px', background: 'rgba(7, 10, 19, 0.94)', color: '#e2e8f0',
          border: '1px solid #334155', borderRadius: '6px', padding: '4px 6px',
          fontFamily: 'monospace', fontSize: '11px', cursor: 'pointer'
        },
        onchange: (e) => {
          if (e.target.value) this.loadSong(e.target.value);
        }
      }, [
        mk('option', { value: '' }, '🎵 Song…'),
        ...GlowTunesBridge.PRESET_SONGS.map(s => mk('option', { value: s.id, selected: s.id === this.currentVideoId }, s.title))
      ]);

      const backBtn = mk('button', {
        style: btnBase,
        title: 'Back 10s [← or J B]',
        onclick: () => {
          const c = getCtrl();
          if (c) c.seekBy(-10);
          else if (this.videoPlayer?.isReady) {
            this.videoPlayer.seekTo(Math.max(0, (this.videoPlayer.getCurrentRawTime?.() || 0) - 10));
          }
          this._syncHudTransport();
        }
      }, '-10s');

      const playPauseBtn = mk('button', {
        style: { ...btnBase, background: '#16a34a', borderColor: '#22c55e', color: '#fff', minWidth: '30px' },
        title: 'Play / Pause [Space]',
        onclick: () => {
          if (!this.videoPlayer) {
            this.loadSong(this.currentVideoId || GlowTunesBridge.PRESET_SONGS[0].id);
            return;
          }
          try {
            if (this.videoPlayer.isPlaying && this.videoPlayer.isPlaying()) this.videoPlayer.pause();
            else this.videoPlayer.play();
          } catch (e) {
            this.videoPlayer.play?.();
          }
          setTimeout(() => this._syncHudTransport(), 60);
        }
      }, '⏯');

      const fwdBtn = mk('button', {
        style: btnBase,
        title: 'Forward 10s [→ or J F]',
        onclick: () => {
          const c = getCtrl();
          if (c) c.seekBy(10);
          else if (this.videoPlayer?.isReady) {
            this.videoPlayer.seekTo((this.videoPlayer.getCurrentRawTime?.() || 0) + 10);
          }
          this._syncHudTransport();
        }
      }, '+10s');

      const timeLbl = mk('span', {
        style: { fontSize: '10.5px', color: '#bae6fd', minWidth: '72px', textAlign: 'center', fontFamily: 'monospace' }
      }, '0:00 / 0:00');

      const scrubSl = mk('input', {
        type: 'range', min: '0', max: '100', step: '0.25', value: '0',
        title: 'Scrub video position',
        style: { flex: '1', minWidth: '120px', cursor: 'pointer', accentColor: '#00f2fe', height: '14px' },
        onpointerdown: () => { this._hudScrubbing = true; },
        oninput: (e) => {
          const dur = this.videoPlayer?.isReady ? (this.videoPlayer.getDuration?.() || 0) : 0;
          timeLbl.textContent = `${fmtTime(e.target.value)} / ${fmtTime(dur)}`;
        },
        onchange: (e) => {
          this._hudScrubbing = false;
          const t = parseFloat(e.target.value) || 0;
          if (this.videoPlayer?.isReady) this.videoPlayer.seekTo?.(t);
          this._syncHudTransport();
        }
      });
      scrubSl.addEventListener('pointerup', () => { this._hudScrubbing = false; });

      const speedSel = mk('select', {
        title: 'Playback Speed [S]',
        style: {
          background: 'rgba(7, 10, 19, 0.94)', color: '#38bdf8',
          border: '1px solid #334155', borderRadius: '6px', padding: '3px 4px',
          fontFamily: 'monospace', fontSize: '10.5px', cursor: 'pointer'
        },
        onchange: (e) => {
          const r = parseFloat(e.target.value) || 1;
          const c = getCtrl();
          if (c) c.setPlaybackRate(r);
          else this.videoPlayer?.setPlaybackRate?.(r);
        }
      }, [0.25, 0.5, 0.75, 1, 1.25, 1.5].map(r => mk('option', { value: String(r), selected: r === 1 }, `${r}x`)));

      const muteBtn = mk('button', {
        style: { ...btnBase, padding: '3px 6px' },
        title: 'Mute / Unmute Video [V M]',
        onclick: () => {
          const c = getCtrl();
          if (c) c.toggleVideoMute();
          this._syncHudTransport();
        }
      }, '🔊');

      const volSl = mk('input', {
        type: 'range', min: '0', max: '100', step: '1', value: '100',
        title: 'Video Volume [↑ / ↓]',
        style: { width: '58px', cursor: 'pointer', accentColor: '#38bdf8' },
        oninput: (e) => {
          const c = getCtrl();
          if (c) c.setVideoVolume(e.target.value);
          else this.videoPlayer?.setVolume?.(Number(e.target.value));
          this._syncHudTransport();
        }
      });

      const hudModeBtns = {};
      const mkHudMode = (id, lbl) => {
        const b = mk('button', {
          style: { ...btnBase },
          onclick: () => this.setDisplayMode(id)
        }, lbl);
        hudModeBtns[id] = b;
        return b;
      };

      const flowBtn = mk('button', {
        style: { ...btnBase },
        title: 'Cycle Vertical / Angled / Horizontal note flow',
        onclick: () => {
          const cur = this.piano?.fallingNotes?.flowAngleDeg || 0;
          const next = cur < 25 ? 48 : (cur < 75 ? 90 : 0);
          this.piano?.setFlowAngleDeg?.(next, false);
          flowBtn.textContent = next === 0 ? '⬇ Vert' : (next === 90 ? '➡ Horiz' : '⬋ Angle');
        }
      }, (this.piano?.fallingNotes?.flowAngleDeg || 0) >= 75 ? '➡ Horiz' : '⬇ Vert');

      const fxBtn = mk('button', {
        style: { ...btnBase, borderColor: '#a855f7', color: '#e9d5ff' },
        title: 'Cycle Key-Strike FX',
        onclick: () => {
          const next = this.piano?.effects?.cycleMode?.() || 'off';
          this.piano?._perfCtrl?._emit?.({ skipTrackRebuild: true });
          fxBtn.textContent = `⚡ ${next}`;
        }
      }, `⚡ ${this.piano?.effects?.mode || 'all'}`);

      const clickTargetBtn = mk('button', {
        style: { ...btnBase, background: '#0369a1', borderColor: '#38bdf8', color: '#ffffff' },
        title: 'Flip mouse clicks in Stage Mode: 3D Piano vs YouTube Video [V L]',
        onclick: () => this.toggleStageInteractive()
      }, this.stageInteractive ? '🖱️ Clicks: YT' : '🖱️ Clicks: 3D');

      const floorLabels = { off: '🌌 Floor: Off', glass: '🪞 Floor: Glass', room: '🧱 Floor: Room' };
      const floorBtn = mk('button', {
        style: { ...btnBase, borderColor: this.stageFloorMode === 'off' ? '#334155' : '#38bdf8', color: this.stageFloorMode === 'off' ? '#94a3b8' : '#7dd3fc' },
        title: 'Cycle Stage Floor: Off (clear video) / Glass disc / Room Floor [O F]',
        onclick: () => {
          const order = ['off', 'glass', 'room'];
          const cur = this.stageFloorMode || 'off';
          this.stageFloorMode = order[(order.indexOf(cur) + 1) % order.length];
          this.stageKeepFloor = this.stageFloorMode !== 'off';
          if (typeof PianoPerformanceKit !== 'undefined') {
            PianoPerformanceKit.saveUserPrefs({ stageFloorMode: this.stageFloorMode });
          }
          if (this.stageFloorMode === 'glass' && !this._stageFloorGroup) {
            this._buildStageFloor();
          }
          this._applyStageFloorMode();
        }
      }, floorLabels[this.stageFloorMode] || '🌌 Floor: Off');

      const hasTree = this._findStageKeepGroups().treeObjs.length > 0;
      const treeBtn = hasTree ? mk('button', {
        style: { ...btnBase, borderColor: this.stageKeepTree ? '#34d399' : '#334155', color: this.stageKeepTree ? '#6ee7b7' : '#94a3b8' },
        title: 'Toggle glowing Holo Christmas Tree / Stand in Stage Mode [O T]',
        onclick: () => {
          this.stageKeepTree = !this.stageKeepTree;
          if (typeof PianoPerformanceKit !== 'undefined') {
            PianoPerformanceKit.saveUserPrefs({ stageKeepTree: this.stageKeepTree });
          }
          this._applyStageSideProps();
          treeBtn.style.borderColor = this.stageKeepTree ? '#34d399' : '#334155';
          treeBtn.style.color = this.stageKeepTree ? '#6ee7b7' : '#94a3b8';
        }
      }, '🎄 Tree') : null;

      const dimSlider = mk('input', {
        type: 'range', min: '0.25', max: '1.0', step: '0.05',
        value: String(this.stageVideoBrightness),
        title: 'Stage backdrop video brightness',
        style: { width: '54px', cursor: 'pointer', accentColor: '#38bdf8' },
        oninput: (e) => {
          this.stageVideoBrightness = Number(e.target.value);
          if (typeof PianoPerformanceKit !== 'undefined') {
            PianoPerformanceKit.saveUserPrefs({ stageVideoBrightness: this.stageVideoBrightness });
          }
          this.syncVideoHost();
        }
      });

      const stageControls = mk('div', {
        style: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }
      }, [clickTargetBtn, floorBtn, treeBtn, dimSlider]);

      const keysBtn = mk('button', {
        style: { ...btnBase },
        title: 'Toggle GlowTunes Keyboard Shortcuts (Space, Arrows, V, I, T, B, A, J, S, O, P)',
        onclick: () => {
          const c = getCtrl();
          if (c) c.setKeyCommandsEnabled(!c.isKeyCommandsEnabled());
          this._syncHudTransport();
        }
      }, '⌨️ Keys');

      const helpBtn = mk('button', {
        style: { ...btnBase, padding: '4px 6px' },
        title: 'Show Keyboard Shortcuts [K or ?]',
        onclick: () => {
          if (typeof PianoPerformanceKit !== 'undefined') {
            PianoPerformanceKit.showShortcutsDialog(this.piano?._keyCommandsScope);
          }
        }
      }, '?');

      const studioBtn = mk('button', {
        style: { ...btnBase, background: '#1e293b', color: '#bae6fd', borderColor: '#38bdf866' },
        title: 'Restore / Minimize Studio Dialog (Sounds, Arp, Defaults, Playlists, 3D) [V C]',
        onclick: () => this.toggleStudioControlsDialog()
      }, '🎛️ Controls');

      const status = mk('span', {
        style: { fontSize: '10px', color: '#94a3b8', maxWidth: '170px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
      }, '');

      const topRow = mk('div', {
        style: { display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', justifyContent: 'center', width: '100%' }
      }, [
        songSel,
        flowBtn,
        fxBtn,
        stageControls,
        mkHudMode('window', '🪟 Window'),
        this.has3DMonitor() ? mkHudMode('monitor', '🖥️ TV') : null,
        mkHudMode('stage', '🌌 Stage'),
        keysBtn,
        helpBtn,
        studioBtn
      ]);

      const transportRow = mk('div', {
        style: { display: 'flex', alignItems: 'center', gap: '6px', width: '100%', paddingTop: '2px', borderTop: '1px solid rgba(51, 65, 85, 0.55)' }
      }, [
        backBtn, playPauseBtn, fwdBtn, scrubSl, timeLbl, speedSel, muteBtn, volSl, status
      ]);

      const bar = mk('div', {
        style: {
          position: 'fixed',
          top: '10px',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'none',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '5px',
          width: 'min(980px, calc(100vw - 20px))',
          padding: '6px 10px',
          background: 'rgba(9, 13, 22, 0.88)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(56, 189, 248, 0.48)',
          borderRadius: '10px',
          boxShadow: '0 8px 28px rgba(0, 0, 0, 0.6)',
          zIndex: '100200',
          fontFamily: 'monospace'
        }
      }, [topRow, transportRow]);

      document.body.appendChild(bar);
      this._floatingHud = bar;
      this._hudEls = {
        songSel, backBtn, playPauseBtn, fwdBtn, scrubSl, timeLbl, speedSel, muteBtn, volSl,
        flowBtn, fxBtn, clickTargetBtn, stageControls, floorBtn, treeBtn, keysBtn, studioBtn, status,
        modeBtns: hudModeBtns
      };
      this._updateModeButtonHighlights();
      this._syncHudTransport();
      return bar;
    }
  syncVideoHost(dt = 0.016) {
          if (this._camAnim) {
            this._stepCameraGlide(dt);
          }
          if (this._liftAnim) {
            this._stepLiftAnimation(dt);
          }
          if (!this._videoHost || !this._css3dViewport || !this._css3dCamera) return;
          const vp = this._css3dViewport;
          const camEl = this._css3dCamera;
          const host = this._videoHost;
          const inner = this._videoInner || host;

          if (this._hudEls?.stageControls) {
            this._hudEls.stageControls.style.display = this.displayMode === 'stage' ? 'flex' : 'none';
          }
          if (this._hudEls?.clickTargetBtn) {
            this._hudEls.clickTargetBtn.textContent = this.stageInteractive ? '🖱️ Clicks: YouTube' : '🖱️ Clicks: 3D';
            this._hudEls.clickTargetBtn.style.background = this.stageInteractive ? '#b45309' : '#0369a1';
            this._hudEls.clickTargetBtn.style.borderColor = this.stageInteractive ? '#fbbf24' : '#38bdf8';
          }

          if (!this.videoPlayer) {
            vp.style.display = 'none';
            return;
          }

          const app = this.piano?._app;
          const canvas = app?.renderer?.domElement;
          const canvasRect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

          if (this.displayMode === 'stage') {
            const allowYtClicks = Boolean(this.stageInteractive);
            vp.style.display = 'block';
            vp.style.left = `${canvasRect.left}px`;
            vp.style.top = `${canvasRect.top}px`;
            vp.style.width = `${canvasRect.width}px`;
            vp.style.height = `${canvasRect.height}px`;
            vp.style.perspective = 'none';
            vp.style.zIndex = '0';
            vp.style.overflow = 'hidden';
            vp.style.pointerEvents = allowYtClicks ? 'auto' : 'none';

            if (canvas) {
              canvas.style.pointerEvents = allowYtClicks ? 'none' : 'auto';
            }

            camEl.style.transform = 'none';

            host.style.visibility = 'visible';
            host.style.opacity = '1';
            host.style.left = '0px';
            host.style.top = '0px';
            host.style.width = `${canvasRect.width}px`;
            host.style.height = `${canvasRect.height}px`;
            host.style.transform = 'none';
            host.style.borderRadius = '0px';
            host.style.pointerEvents = allowYtClicks ? 'auto' : 'none';
            inner.style.pointerEvents = allowYtClicks ? 'auto' : 'none';
            inner.style.filter = `brightness(${this.stageVideoBrightness}) contrast(1.06)`;
            if (this._monitorBar) this._monitorBar.style.display = 'none';
            if (this._stageVignette) this._stageVignette.style.display = 'block';
            return;
          }

          if (canvas && canvas.style.pointerEvents === 'none') {
            canvas.style.pointerEvents = '';
          }
          vp.style.pointerEvents = 'none';
          if (this._stageVignette) this._stageVignette.style.display = 'none';
          inner.style.filter = 'none';

          if (this.displayMode === 'monitor') {
            const screenMesh = this._findStudioMonitorScreen();
            const camera = app?.camera;
            const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;

            if (!screenMesh || !camera || !THREE || canvasRect.width < 4 || canvasRect.height < 4) {
              vp.style.display = 'none';
              return;
            }

            if (!this._tmpMat4) {
              this._tmpMat4 = new THREE.Matrix4();
              this._tmpScaleMat = new THREE.Matrix4();
              this._tmpScreenPos = new THREE.Vector3();
              this._tmpScreenNormal = new THREE.Vector3();
              this._tmpCamToScreen = new THREE.Vector3();
              this._tmpQuat = new THREE.Quaternion();
            }

            screenMesh.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);

            screenMesh.getWorldPosition(this._tmpScreenPos);
            screenMesh.getWorldQuaternion(this._tmpQuat);
            this._tmpScreenNormal.set(0, 0, 1).applyQuaternion(this._tmpQuat).normalize();
            this._tmpCamToScreen.subVectors(camera.position, this._tmpScreenPos);
            const facingFront = this._tmpCamToScreen.dot(this._tmpScreenNormal) > 0.03;

            const viewPos = this._tmpScreenPos.clone().applyMatrix4(camera.matrixWorldInverse);
            const inFrontOfCam = viewPos.z < -0.08;

            if (!facingFront || !inFrontOfCam || !screenMesh.visible) {
              vp.style.display = 'none';
              return;
            }

            const occluded = this._checkMonitorOccluded(screenMesh, camera);

            const W = canvasRect.width;
            const H = canvasRect.height;
            const fovPx = camera.projectionMatrix.elements[5] * (H * 0.5);

            const pxW = 640;
            const pxH = 360;
            const geomParams = screenMesh.geometry?.parameters || {};
            const scrW = geomParams.width || 0.58;
            const scrH = geomParams.height || 0.33;

            this._tmpScaleMat.makeScale(scrW / pxW, scrH / pxH, 1);
            this._tmpMat4.multiplyMatrices(screenMesh.matrixWorld, this._tmpScaleMat);

            vp.style.display = 'block';
            vp.style.left = `${canvasRect.left}px`;
            vp.style.top = `${canvasRect.top}px`;
            vp.style.width = `${W}px`;
            vp.style.height = `${H}px`;
            vp.style.perspective = `${fovPx}px`;
            vp.style.perspectiveOrigin = '50% 50%';
            vp.style.zIndex = '6';
            vp.style.overflow = 'hidden';

            camEl.style.transform =
              `translate(${W * 0.5}px, ${H * 0.5}px) ` +
              `translateZ(${fovPx}px) ` +
              GlowTunesBridge._getCameraCSSMatrix(camera.matrixWorldInverse);

            const allowInput = this.monitorInteractive && !occluded && !this._canvasDragging;
            host.style.visibility = occluded ? 'hidden' : 'visible';
            host.style.opacity = occluded ? '0' : '1';
            host.style.left = '0px';
            host.style.top = '0px';
            host.style.width = `${pxW}px`;
            host.style.height = `${pxH}px`;
            host.style.borderRadius = '2px';
            host.style.pointerEvents = allowInput ? 'auto' : 'none';
            inner.style.pointerEvents = allowInput ? 'auto' : 'none';
            host.style.transform = `${GlowTunesBridge._getObjectCSSMatrix(this._tmpMat4)} translate(-50%, -50%)`;
            if (this._monitorBar) this._monitorBar.style.display = occluded ? 'none' : 'flex';
            return;
          }

          if (this._monitorBar) this._monitorBar.style.display = 'none';

          const dlgEl = this.dialog?.element;
          const isDlgVisible = Boolean(
            dlgEl && dlgEl.isConnected &&
            dlgEl.style.display !== 'none' &&
            !this.dialog._minimized &&
            this.videoSlot &&
            this.videoSlot.offsetParent !== null
          );
          if (!isDlgVisible) {
            vp.style.display = 'none';
            return;
          }

          const r = this.videoSlot.getBoundingClientRect();
          if (r.width < 10 || r.height < 10) {
            vp.style.display = 'none';
            return;
          }

          const dlgZ = parseInt(dlgEl.style.zIndex, 10) || 100001;
          vp.style.display = 'block';
          vp.style.left = '0px';
          vp.style.top = '0px';
          vp.style.width = '100vw';
          vp.style.height = '100vh';
          vp.style.perspective = 'none';
          vp.style.zIndex = String(dlgZ + 1);
          vp.style.overflow = 'visible';

          camEl.style.transform = 'none';

          host.style.visibility = 'visible';
          host.style.opacity = '1';
          host.style.left = `${r.left}px`;
          host.style.top = `${r.top}px`;
          host.style.width = `${r.width}px`;
          host.style.height = `${r.height}px`;
          host.style.transform = 'none';
          host.style.borderRadius = '6px';
          host.style.pointerEvents = 'auto';
          inner.style.pointerEvents = 'auto';
        }

  _handlePlayerState(state) {
      if (!state || state.player !== this.videoPlayer) return;
      const type = String(state.type || '').toLowerCase();
      if (['ad_start', 'pause', 'paused', 'end', 'buffering', 'seek', 'seeking', 'seeked'].includes(type)) {
        this.piano?.turnOffAllNotes?.();
        this.instruments?.stopAllNotes?.();
      }
      if (type === 'ad_start') {
        this._setStatus('📺 YouTube ad playing — pianoroll held until song starts…', '#fbbf24');
      }
      if (type === 'ad_end') {
        this.instruments?.resumeContext?.();
        if (this.currentVeq) {
          const noteCount = (this.currentVeq.timedEvents || []).filter(e => e.type === 'note').length;
          this._setStatus(`✓ Synced (${noteCount} notes) — Soundfonts + 3D notes live!`, '#3fb950');
        } else {
          this._setStatus(`▶ Playing video (${this.currentVideoId}) — video-only mode.`, '#94a3b8');
        }
      }
      if (type === 'play' || type === 'playing') {
        this.instruments?.resumeContext?.();
      }
      if (type === 'ready') {
        // Re-apply user's saved video volume & playback speed on every newly loaded YouTube video
        if (typeof PianoPerformanceKit !== 'undefined') {
          const prefs = PianoPerformanceKit.loadUserPrefs();
          if (prefs.videoVolume !== undefined && this.videoPlayer?.setVolume) {
            this.videoPlayer.setVolume(Number(prefs.videoVolume));
          }
          if (prefs.playbackRate && this.videoPlayer?.setPlaybackRate) {
            this.videoPlayer.setPlaybackRate(Number(prefs.playbackRate));
          }
        }
        if (this.currentVeq && this.synchronizer) {
          this.synchronizer.loadVEQ(this.currentVeq);
        }
      }
      this.synchronizer?.handlePlayerStateChange(state);
      this._syncHudTransport();
    }

  async loadSong(videoIdOrItem, opts = {}) {
      await GlowTunesBridge.ensureDependencies();
      await this.ensureAudio();

      const itemObj = (videoIdOrItem && typeof videoIdOrItem === 'object') ? videoIdOrItem : null;
      const rawId = itemObj ? itemObj.id : videoIdOrItem;
      const videoId = GlowTunesBridge.extractVideoId(rawId);
      if (!videoId) {
        this._setStatus('Enter a YouTube video ID or URL.', '#fbbf24');
        return;
      }

      this.currentVideoId = videoId;
      this.currentItem = itemObj || { id: videoId, title: videoId };
      this.currentVeq = null;
      this.piano?.stopDemo?.();
      this.piano?.turnOffAllNotes?.();
      this.piano?.fallingNotes?.setVeq?.(null);

      if (this._hudEls.songSel) {
        this._hudEls.songSel.value = videoId;
      }

      if (typeof VideoEventScheduler !== 'undefined') {
        if (!VideoEventScheduler.isInitialized && typeof EventHandlers !== 'undefined') {
          VideoEventScheduler.init(EventHandlers);
        }
        VideoEventScheduler.stopAndClearQueue();
      }
      if (typeof VideoEventQueue !== 'undefined') VideoEventQueue.clear();
      if (this.synchronizer) this.synchronizer.unloadVEQ();

      if (!this.synchronizer && typeof Synchronizer !== 'undefined') {
        this.synchronizer = new Synchronizer();
      }

      const host = this._ensurePersistentVideoHost();
      const startTime = opts.startTime !== undefined ? opts.startTime : (itemObj?.startTime || 0);
      const endTime = opts.endTime !== undefined ? opts.endTime : itemObj?.endTime;
      const savedPrefs = (typeof PianoPerformanceKit !== 'undefined') ? PianoPerformanceKit.loadUserPrefs() : {};

      if (this.videoPlayer && this.videoPlayer.isReady) {
        try {
          this.videoPlayer.loadVideo(videoId, startTime);
          if (savedPrefs.videoVolume !== undefined) this.videoPlayer.setVolume?.(Number(savedPrefs.videoVolume));
          if (savedPrefs.playbackRate) this.videoPlayer.setPlaybackRate?.(Number(savedPrefs.playbackRate));
          this.videoPlayer.play();
        } catch (e) {
          this.videoPlayer.destroy();
          this.videoPlayer = null;
        }
      }

      if (!this.videoPlayer && host && typeof VideoPlayer !== 'undefined') {
        host.innerHTML = '';
        this.videoPlayer = new VideoPlayer(
          {
            container: host,
            playerType: 'youtube',
            videoId,
            autoplay: true,
            controls: true,
            startTime,
            endTime
          },
          (st) => this._handlePlayerState(st)
        );
        if (savedPrefs.videoVolume !== undefined) this.videoPlayer.expectedVolume = Number(savedPrefs.videoVolume);
        if (this.synchronizer) this.synchronizer.init(this.videoPlayer);
      }

      this._syncAudioEnabled();
      this.syncVideoHost();
      if (this.displayMode !== 'window') {
        this._startHudSyncLoop();
      }

      const label = this.currentItem?.title && this.currentItem.title !== videoId
        ? `${this.currentItem.title} (${videoId})`
        : videoId;
      this._setStatus(`⏳ Loading YouTube (${label}) & checking pianoroll…`, '#38bdf8');

      const normTitle = (s) => String(s || '')
        .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

      const tryFetchVeq = async (url) => {
        if (!url) return null;
        try {
          const res = await fetch(url);
          if (!res.ok) return null;
          const text = await res.text();
          const trimmed = text.trim();
          if (!trimmed || trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html')) return null;
          if (typeof VideoEventQueue === 'undefined') return null;
          const parsed = VideoEventQueue.parse(trimmed);
          if (parsed && Array.isArray(parsed.timedEvents) && parsed.timedEvents.length > 0) {
            return parsed;
          }
        } catch (e) {}
        return null;
      };

      const ensureCatalogIndex = async () => {
        if (GlowTunesBridge._rollCatalog) return GlowTunesBridge._rollCatalog;
        const cat = { byId: new Map(), byAlnum: new Map(), byTitle: new Map() };
        const addKey = (fileKey, displayTitle, ytId) => {
          if (!fileKey) return;
          const base = String(fileKey).replace(/\.txt$/i, '');
          const fname = `${base}.txt`;
          cat.byId.set(base, fname);
          const al = base.replace(/[^a-zA-Z0-9]/g, '');
          if (al && !cat.byAlnum.has(al)) cat.byAlnum.set(al, fname);
          if (ytId) {
            cat.byId.set(String(ytId), fname);
            const yal = String(ytId).replace(/[^a-zA-Z0-9]/g, '');
            if (yal && !cat.byAlnum.has(yal)) cat.byAlnum.set(yal, fname);
          }
          const nt = normTitle(displayTitle || base);
          if (nt && nt.length >= 6 && !cat.byTitle.has(nt)) cat.byTitle.set(nt, fname);
          const nb = normTitle(base);
          if (nb && nb.length >= 6 && !cat.byTitle.has(nb)) cat.byTitle.set(nb, fname);
        };

        try {
          const idxRes = await fetch(GlowTunesBridge._resolveUrl('pianorolls/index.json'));
          if (idxRes.ok) {
            const idxJson = await idxRes.json();
            if (idxJson && typeof idxJson === 'object' && !Array.isArray(idxJson)) {
              for (const [k, v] of Object.entries(idxJson)) addKey(k, v, null);
            }
          }
        } catch (e) {}

        try {
          const metaRes = await fetch(GlowTunesBridge._resolveUrl('pianorolls/file_metadata.json'));
          if (metaRes.ok) {
            const metaJson = await metaRes.json();
            if (metaJson && typeof metaJson === 'object') {
              const entries = Array.isArray(metaJson) ? metaJson.map(m => [m.file || m.filename || m.id, m]) : Object.entries(metaJson);
              for (const [k, v] of entries) {
                if (v && typeof v === 'object') {
                  addKey(k, v.name || v.title, v.youtubeId || v.videoId || v.id);
                } else {
                  addKey(k, v, null);
                }
              }
            }
          }
        } catch (e) {}

        GlowTunesBridge._rollCatalog = cat;
        return cat;
      };

      const tried = new Set();
      const candidates = [];
      const pushUrl = (u) => {
        if (u && !tried.has(u)) {
          tried.add(u);
          candidates.push(u);
        }
      };

      if (opts.veqUrl) pushUrl(opts.veqUrl);
      pushUrl(GlowTunesBridge._resolveUrl(`pianorolls/${videoId}.txt`));
      const alnumId = videoId.replace(/[^a-zA-Z0-9]/g, '');
      if (alnumId && alnumId !== videoId) {
        pushUrl(GlowTunesBridge._resolveUrl(`pianorolls/${alnumId}.txt`));
      }

      try {
        let parsed = null;
        for (const url of candidates) {
          parsed = await tryFetchVeq(url);
          if (parsed) break;
        }

        if (!parsed) {
          const cat = await ensureCatalogIndex();
          const metaCandidates = [];
          const hitExact = cat.byId.get(videoId) || cat.byAlnum.get(alnumId);
          if (hitExact) metaCandidates.push(hitExact);
          const nt = normTitle(this.currentItem?.title);
          if (nt) {
            const hitTitle = cat.byTitle.get(nt);
            if (hitTitle) metaCandidates.push(hitTitle);
            else {
              for (const [kTitle, fname] of cat.byTitle.entries()) {
                if (kTitle.length >= 10 && (kTitle.includes(nt) || nt.includes(kTitle))) {
                  metaCandidates.push(fname);
                  break;
                }
              }
            }
          }
          for (const fname of metaCandidates) {
            const u = GlowTunesBridge._resolveUrl(`pianorolls/${fname}`);
            if (tried.has(u)) continue;
            tried.add(u);
            parsed = await tryFetchVeq(u);
            if (parsed) break;
          }
        }

        if (this.currentVideoId !== videoId) return;

        if (parsed) {
          VideoEventQueue.load(parsed);
          this.currentVeq = parsed;

          // Reset transpose cleanly to 0 before applying song transpose inside applySongSettings
          this.transposeOffset = 0;

          if (typeof PianoPerformanceKit !== 'undefined' && this.piano) {
            const ctrl = PianoPerformanceKit.fromPiano3D(this.piano);
            await PianoPerformanceKit.applySongSettings(ctrl, this.currentItem, { veq: parsed });
          }

          if (this.currentVideoId !== videoId) return;

          this.piano?.turnOffAllNotes?.();
          this.piano?.fallingNotes?.setEnabled?.(true);
          this.piano?.fallingNotes?.setVeq?.(parsed);
          if (this.synchronizer) this.synchronizer.loadVEQ(parsed);

          const noteCount = parsed.timedEvents.filter(e => e.type === 'note').length;
          this._setStatus(`✓ Synced (${noteCount} notes) — prefs & 3D notes live!`, '#3fb950');
          this.piano?._perfCtrl?._emit?.();
          this._syncHudTransport();
          if (this.opts.onSongChange) this.opts.onSongChange({ videoId, item: this.currentItem, noteCount, hasVeq: true });
          return;
        }

        this._setStatus(`▶ Playing video (${label}) — no pianoroll found for this ID.`, '#94a3b8');
        this.piano?._perfCtrl?._emit?.();
        this._syncHudTransport();
        if (this.opts.onSongChange) this.opts.onSongChange({ videoId, item: this.currentItem, noteCount: 0, hasVeq: false });
      } catch (e) {
        this._setStatus(`▶ Playing video (${label}) — video-only mode.`, '#94a3b8');
        this.piano?._perfCtrl?._emit?.();
        this._syncHudTransport();
      }
    }
  openDialog(env = null, initialMode = null) {
        if (this.piano && typeof PianoPerformanceKit !== 'undefined') {
          return this.piano.openStudioDialog(env || this.piano._env, 'playlists', {
            initialMode: initialMode || undefined
          });
        }
        return this.dialog;
      }

  stop() {
      this._stopHudSyncLoop();
      if (this.displayMode === 'stage') {
        this._exitStageVoidMode(true);
      }
      this.displayMode = 'window';
      if (this._floatingHud) this._floatingHud.style.display = 'none';
      if (this._css3dViewport) this._css3dViewport.style.display = 'none';

      this.piano?.turnOffAllNotes?.();
      if (this.synchronizer) {
        try { this.synchronizer.destroy(); } catch (e) {}
        this.synchronizer = null;
      }
      if (this.videoPlayer) {
        try { this.videoPlayer.destroy(); } catch (e) {}
        this.videoPlayer = null;
      }
      if (typeof VideoEventScheduler !== 'undefined') {
        try { VideoEventScheduler.stopAndClearQueue(); } catch (e) {}
      }
    }
  dispose() {
        this.stop();
        this._disposeStageFloor();
        if (this._canvasDragBound) {
          const canvas = this.piano?._app?.renderer?.domElement;
          if (canvas && this._onCanvasDown) canvas.removeEventListener('pointerdown', this._onCanvasDown, { capture: true });
          if (this._onCanvasUp) {
            window.removeEventListener('pointerup', this._onCanvasUp);
            window.removeEventListener('pointercancel', this._onCanvasUp);
          }
          this._canvasDragBound = false;
        }
        if (this._floatingHud && this._floatingHud.parentNode) {
          this._floatingHud.parentNode.removeChild(this._floatingHud);
        }
        this._floatingHud = null;
        if (this._css3dViewport && this._css3dViewport.parentNode) {
          this._css3dViewport.parentNode.removeChild(this._css3dViewport);
        }
        this._css3dViewport = null;
        this._css3dCamera = null;
        this._videoHost = null;
        this._videoInner = null;
        if (this.dialog && this.dialog.close) {
          try { this.dialog.close(); } catch (e) {}
        }
        this.dialog = null;
      }
  _bindCanvasDragShield() {
        if (this._canvasDragBound) return;
        const canvas = this.piano?._app?.renderer?.domElement;
        if (!canvas) return;
        this._canvasDragBound = true;

        this._onCanvasDown = () => {
          this._canvasDragging = true;
          if (this._videoHost && this.displayMode === 'monitor') {
            this._videoHost.style.pointerEvents = 'none';
            if (this._videoInner) this._videoInner.style.pointerEvents = 'none';
          }
        };
        this._onCanvasUp = () => {
          if (!this._canvasDragging) return;
          this._canvasDragging = false;
          if (this._videoHost && this.displayMode === 'monitor') {
            const allow = this.monitorInteractive && !this._monitorOccluded;
            this._videoHost.style.pointerEvents = allow ? 'auto' : 'none';
            if (this._videoInner) this._videoInner.style.pointerEvents = allow ? 'auto' : 'none';
          }
        };
        canvas.addEventListener('pointerdown', this._onCanvasDown, { capture: true, passive: true });
        window.addEventListener('pointerup', this._onCanvasUp, { passive: true });
        window.addEventListener('pointercancel', this._onCanvasUp, { passive: true });
      }

  _isAttachedToScene(obj, scene) {
        if (!obj || !scene) return false;
        let cur = obj;
        while (cur) {
          if (cur === scene) return true;
          cur = cur.parent;
        }
        return false;
      }

  _findAccentSideProps() {
        const scene = this.piano?._app?.scene;
        if (!scene) return [];
        const found = [];
        scene.traverse((n) => {
          if (
            n.userData?.holoStandInstance ||
            n.userData?.holoTreeInstance ||
            n.userData?.roomPropId === 'holo_stand' ||
            n.userData?.roomPropId === 'holo_christmas_tree'
          ) {
            found.push(n);
          }
        });
        return found;
      }

  _startCameraGlide(targetPos, targetLookAt, durationSec = 0.85) {
        const app = this.piano?._app;
        const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;
        if (!app?.camera || !THREE || !targetPos || !targetLookAt) return;
        const startLook = app.controls ? app.controls.target.clone() : new THREE.Vector3(0, 0.5, 0);
        this._camAnim = {
          elapsed: 0,
          duration: Math.max(0.15, durationSec),
          startPos: app.camera.position.clone(),
          endPos: targetPos.clone(),
          startTarget: startLook,
          endTarget: targetLookAt.clone()
        };
      }

  _stepCameraGlide(dt) {
        if (!this._camAnim) return;
        const app = this.piano?._app;
        if (!app?.camera) { this._camAnim = null; return; }
        const a = this._camAnim;
        a.elapsed += Math.min(0.08, Math.max(0.001, dt || 0.016));
        const raw = Math.min(1, a.elapsed / a.duration);
        // Smooth cubic ease-out
        const t = 1 - Math.pow(1 - raw, 3);

        app.camera.position.lerpVectors(a.startPos, a.endPos, t);
        if (app.controls) {
          app.controls.target.lerpVectors(a.startTarget, a.endTarget, t);
          app.controls.update();
        } else {
          app.camera.lookAt(a.startTarget.clone().lerp(a.endTarget, t));
        }
        if (raw >= 1) this._camAnim = null;
      }

  focusCameraOnMonitor() {
        const screen = this._findStudioMonitorScreen();
        const app = this.piano?._app;
        const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;
        if (!screen || !app?.camera || !THREE) return;
        screen.updateMatrixWorld(true);
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        screen.getWorldPosition(pos);
        screen.getWorldQuaternion(quat);
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        const camPos = pos.clone().addScaledVector(fwd, 0.82).addScaledVector(up, 0.06);
        this._startCameraGlide(camPos, pos, 0.72);
      }

  _checkMonitorOccluded(screenMesh, camera) {
        const scene = this.piano?._app?.scene;
        const THREE = this.piano?.THREE || this.piano?._app?.THREE || globalThis.THREE;
        if (!screenMesh || !camera || !scene || !THREE) return false;

        const now = performance.now();
        if (now - this._lastOcclusionCheck < 90) {
          return this._monitorOccluded;
        }
        this._lastOcclusionCheck = now;

        if (!this._occRaycaster) this._occRaycaster = new THREE.Raycaster();
        const ray = this._occRaycaster;

        // Identify the monitor's root ancestor so monitor bezel/housing never self-occludes the screen
        let monRoot = screenMesh;
        while (monRoot.parent && monRoot.parent !== scene && !monRoot.userData?.isRoomPropRoot && monRoot.name !== 'StudioMonitor3D') {
          monRoot = monRoot.parent;
        }
        const isPartOfMonitor = (obj) => {
          let cur = obj;
          while (cur) {
            if (cur === monRoot || cur === screenMesh) return true;
            cur = cur.parent;
          }
          return false;
        };

        const gp = screenMesh.geometry?.parameters || {};
        const hw = (gp.width || 0.58) * 0.36;
        const hh = (gp.height || 0.33) * 0.36;
        const sampleLocals = [
          [0, 0, 0], [-hw, -hh, 0], [hw, -hh, 0], [-hw, hh, 0], [hw, hh, 0]
        ];

        const worldPt = new THREE.Vector3();
        const dir = new THREE.Vector3();
        let blockedCount = 0;

        for (const [lx, ly, lz] of sampleLocals) {
          worldPt.set(lx, ly, lz).applyMatrix4(screenMesh.matrixWorld);
          dir.subVectors(worldPt, camera.position);
          const dist = dir.length();
          if (dist < 0.05) continue;
          dir.divideScalar(dist);

          ray.set(camera.position, dir);
          ray.near = 0.05;
          ray.far = Math.max(0.06, dist - 0.03);

          const hits = ray.intersectObjects(scene.children, true);
          let hitBlocker = false;
          for (const h of hits) {
            const obj = h.object;
            if (!obj || !obj.visible || obj.isLine || obj.isSprite) continue;
            if (isPartOfMonitor(obj)) continue;
            // Ignore transparent glass / falling notes / hologram beams
            const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
            if (mat && mat.transparent && (mat.opacity === undefined || mat.opacity < 0.65)) continue;
            if (obj.userData?.isInspectorHelper || obj.userData?.isAccuDrawManipulator) continue;
            hitBlocker = true;
            break;
          }
          if (hitBlocker) blockedCount++;
        }

        // Hide CSS3D overlay when the screen is substantially occluded (4+ of 5 sample points blocked)
        this._monitorOccluded = blockedCount >= 4;
        return this._monitorOccluded;
      }

  _buildStageFloor() {
      this._disposeStageFloor();
      const app = this.piano?._app;
      const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;
      if (!app?.scene || !this.piano?.root || !THREE) return null;

      this.piano.root.updateMatrixWorld(true);
      const pBox = new THREE.Box3().setFromObject(this.piano.root);
      const center = pBox.isEmpty() ? new THREE.Vector3() : pBox.getCenter(new THREE.Vector3());
      const minY = pBox.isEmpty() ? 0 : pBox.min.y;
      const radius = Math.max(1.15, (pBox.max.x - pBox.min.x) * 1.35);

      const g = new THREE.Group();
      g.name = 'GlowTunesStageFloor';
      g.position.set(center.x, minY - 0.003, center.z);

      // Subtle smoked-glass disc (only built when user explicitly toggles Floor: Glass)
      const c = document.createElement('canvas');
      c.width = 256; c.height = 256;
      const ctx = c.getContext('2d');
      if (ctx) {
        const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
        grad.addColorStop(0.0, 'rgba(8, 14, 28, 0.58)');
        grad.addColorStop(0.68, 'rgba(10, 18, 36, 0.30)');
        grad.addColorStop(0.90, 'rgba(56, 189, 248, 0.22)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 256, 256);
      }
      const tex = new THREE.CanvasTexture(c);
      const discMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.renderOrder = 1;
      g.add(disc);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.89, radius * 0.905, 64), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.002;
      ring.renderOrder = 2;
      g.add(ring);

      g.visible = (this.stageFloorMode === 'glass');
      app.scene.add(g);
      this._stageFloorGroup = g;
      return g;
    }
  _disposeStageFloor() {
        if (!this._stageFloorGroup) return;
        this._stageFloorGroup.traverse((n) => {
          if (n.geometry) n.geometry.dispose?.();
          if (n.material) {
            n.material.map?.dispose?.();
            n.material.dispose?.();
          }
        });
        if (this._stageFloorGroup.parent) {
          this._stageFloorGroup.parent.remove(this._stageFloorGroup);
        }
        this._stageFloorGroup = null;
      }

  _applyStageSideProps() {
      if (!this._stageSaved) return;
      if (Array.isArray(this._stageSaved.accentProps)) {
        for (const entry of this._stageSaved.accentProps) {
          if (!entry || !entry.obj) continue;
          entry.obj.visible = Boolean(this.stageKeepTree) && entry.wasVis;
          const inst = entry.obj.userData?.holoStandInstance || entry.obj.userData?.holoTreeInstance;
          if (this.stageKeepTree && entry.wasVis && inst && typeof inst.setEnabled === 'function' && !inst.enabled) {
            inst.setEnabled(true);
          }
        }
      }
      if (Array.isArray(this._stageSaved.midiSaved)) {
        for (const entry of this._stageSaved.midiSaved) {
          if (!entry || !entry.obj) continue;
          entry.obj.visible = Boolean(this.stageKeepMidi) && entry.wasVis;
        }
      }
    }
  _updateMonitorScreenMeta(title, subtitle) {
        const scene = this.piano?._app?.scene;
        if (!scene) return;
        scene.traverse((n) => {
          if (n.userData?.monitorInstance?.setScreenInfo) {
            n.userData.monitorInstance.setScreenInfo({ title, subtitle });
          }
        });
      }

  _findStudioMonitorInstance() {
        const scene = this.piano?._app?.scene;
        if (!scene) return null;
        let inst = null;
        scene.traverse((n) => {
          if (!inst && n.userData?.monitorInstance) inst = n.userData.monitorInstance;
        });
        return inst;
      }

  _findStageKeepGroups() {
          const scene = this.piano?._app?.scene;
          if (!scene) return { floorObjs: [], midiObjs: [], treeObjs: [] };
          const floorObjs = [];
          const midiObjs = [];
          const treeObjs = [];

          const isFloorCandidate = (n) => {
            const nm = String(n.name || n.userData?.roomPropId || '').toLowerCase();
            if (nm === 'workshop-floor' || nm === 'pianostandalonefloor' || /(^|[_-])(floor|ground|rug|carpet|grid)($|[_-])/.test(nm)) {
              return true;
            }
            if (n.isMesh && n.geometry?.type === 'PlaneGeometry' && Math.abs(n.position.y) < 0.08) {
              return true;
            }
            return false;
          };

          const isMidiCandidate = (n) => Boolean(
            n.name === 'WorkshopDjControllerWrapper' ||
            n.userData?.roomPropId === 'WorkshopDjControllerWrapper' ||
            n.userData?.roomPropId === 'mix101_midi' ||
            n.userData?.djInstance
          );

          const isTreeCandidate = (n) => Boolean(
            n.userData?.holoStandInstance ||
            n.userData?.holoTreeInstance ||
            n.userData?.roomPropId === 'holo_stand' ||
            n.userData?.roomPropId === 'holo_christmas_tree'
          );

          const collect = (parent) => {
            if (!parent || !parent.children) return;
            for (const child of parent.children) {
              if (isFloorCandidate(child)) { floorObjs.push(child); continue; }
              if (isMidiCandidate(child)) { midiObjs.push(child); continue; }
              if (isTreeCandidate(child)) { treeObjs.push(child); continue; }
              if (child.name === 'CyberpunkWorkshopRoot' || child.name === 'WorkshopRoomGroup') collect(child);
            }
          };
          collect(scene);
          return { floorObjs, midiObjs, treeObjs };
        }
  _applyStageFloorMode() {
      const mode = ['off', 'glass', 'room'].includes(this.stageFloorMode) ? this.stageFloorMode : 'off';
      this.stageFloorMode = mode;
      this.stageKeepFloor = mode !== 'off';

      if (this._stageSaved && Array.isArray(this._stageSaved.floorSaved)) {
        for (const f of this._stageSaved.floorSaved) {
          if (f?.obj) f.obj.visible = (mode === 'room') && f.wasVis;
        }
      }
      if (this._stageFloorGroup) {
        this._stageFloorGroup.visible = (mode === 'glass');
      }
      if (this._hudEls?.floorBtn) {
        const labels = { off: '🌌 Floor: Off', glass: '🪞 Floor: Glass', room: '🧱 Floor: Room' };
        this._hudEls.floorBtn.textContent = labels[mode] || '🌌 Floor: Off';
        this._hudEls.floorBtn.style.borderColor = mode === 'off' ? '#334155' : '#38bdf8';
        this._hudEls.floorBtn.style.color = mode === 'off' ? '#94a3b8' : '#7dd3fc';
      }
    }
  _stepLiftAnimation(dt) {
        if (!this._liftAnim) return;
        const a = this._liftAnim;
        a.elapsed += Math.min(0.06, Math.max(0.001, dt || 0.016));
        let allDone = true;

        for (const it of a.items) {
          if (!it.obj || !it.wasVis) continue;
          const localT = (a.elapsed - (a.dir === 'up' ? it.delay : (0.16 - it.delay))) / a.duration;
          if (localT < 0) {
            allDone = false;
            if (a.dir === 'down') {
              it.obj.visible = true;
              it.obj.position.y = it.origY + it.liftHeight;
            }
            continue;
          }
          const p = Math.min(1, localT);
          if (p < 1) allDone = false;

          if (a.dir === 'up') {
            const ease = p * p * (3 - 2 * p);
            const boost = p * p;
            it.obj.position.y = it.origY + it.liftHeight * (ease * 0.45 + boost * 0.55);
            it.obj.visible = p < 0.98;
          } else {
            const easeOut = 1 - Math.pow(1 - p, 3);
            it.obj.visible = true;
            it.obj.position.y = it.origY + it.liftHeight * (1 - easeOut);
            if (p >= 1) it.obj.position.y = it.origY;
          }
        }

        if (allDone) {
          if (a.dir === 'down') {
            for (const it of a.items) {
              if (it.obj) {
                it.obj.position.y = it.origY;
                it.obj.visible = it.wasVis;
              }
            }
          }
          this._liftAnim = null;
        }
      }

  toggleStageInteractive(forceVal = null) {
          this.stageInteractive = forceVal === null ? !this.stageInteractive : Boolean(forceVal);
          this.syncVideoHost();
          this.piano?._perfCtrl?._emit?.();
          this._setStatus(
            this.stageInteractive
              ? '🖱️ Mouse clicks routed to YouTube video (HUD & Controls remain clickable)'
              : '🖱️ Mouse clicks routed to 3D Piano & Camera',
            this.stageInteractive ? '#fbbf24' : '#38bdf8'
          );
          return this.stageInteractive;
        }

  toggleStudioControlsDialog(forceOpen = null) {
      if (!this.dialog || !this.dialog.element || !this.dialog.element.isConnected) {
        if (forceOpen === false) return null;
        return this.piano?.openStudioDialog?.(this.piano?._env, 'perf', {
          initialMode: this.displayMode,
          videoCollapsed: this.displayMode !== 'window'
        });
      }
      this.dialog.element.style.display = '';
      const shouldExpand = forceOpen === null ? Boolean(this.dialog._minimized) : Boolean(forceOpen);
      if (shouldExpand) {
        if (this.dialog._minimized) this.dialog.restore?.();
        this.dialog.bringToFront?.();
        // Keep restored dialog cleanly below the floating HUD in Stage/TV modes
        if (this.displayMode !== 'window' && this._floatingHud) {
          setTimeout(() => {
            const hr = this._floatingHud?.getBoundingClientRect?.();
            const curTop = parseFloat(this.dialog?.element?.style?.top) || 0;
            if (hr && curTop < hr.bottom + 8) {
              this.dialog.element.style.top = `${Math.round(hr.bottom + 8)}px`;
            }
          }, 420);
        }
      } else {
        if (!this.dialog._minimized) this.dialog.toggleMinimize?.();
        if (this.dialog._minimized) this.dialog.element.style.zIndex = '100180';
      }
      this.dialog._studioPanel?._syncDisplayModeUI?.(this.displayMode);
      this._syncHudTransport();
      return this.dialog;
    }
  _syncHudTransport() {
      const h = this._hudEls;
      if (!h || !this._floatingHud || !this._floatingHud.isConnected) return;
      const fmtTime = (sec) => {
        const s = Math.max(0, Math.floor(Number(sec) || 0));
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      };

      const vp = this.videoPlayer;
      const ready = Boolean(vp && vp.isReady);
      const playing = Boolean(ready && vp.isPlaying && vp.isPlaying());
      if (h.playPauseBtn) {
        h.playPauseBtn.textContent = playing ? '⏸' : '▶';
      }
      if (h.scrubSl && h.timeLbl) {
        const dur = ready ? (vp.getDuration?.() || 0) : 0;
        const cur = ready ? (vp.getCurrentRawTime?.() || 0) : 0;
        h.scrubSl.disabled = !ready || dur <= 0;
        if (dur > 0) h.scrubSl.max = String(dur);
        if (!this._hudScrubbing) {
          h.scrubSl.value = String(Math.min(dur || 100, cur));
          h.timeLbl.textContent = `${fmtTime(cur)} / ${fmtTime(dur)}`;
        }
      }
      const ctrl = this.piano?._perfCtrl || null;
      if (h.volSl && h.muteBtn && ctrl) {
        const v = ctrl.getVideoVolume();
        h.volSl.value = String(v);
        h.muteBtn.textContent = v === 0 ? '🔇' : (v < 40 ? '🔈' : '🔊');
      }
      if (h.speedSel && ctrl) {
        h.speedSel.value = String(ctrl.getPlaybackRate() || 1);
      }
      if (h.keysBtn && ctrl) {
        const on = Boolean(ctrl.isKeyCommandsEnabled?.());
        h.keysBtn.style.background = on ? '#0c4a6e' : 'rgba(15, 23, 42, 0.88)';
        h.keysBtn.style.borderColor = on ? '#38bdf8' : '#334155';
        h.keysBtn.style.color = on ? '#7dd3fc' : '#94a3b8';
      }
      if (h.studioBtn && this.dialog) {
        const expanded = !this.dialog._minimized;
        h.studioBtn.textContent = expanded ? '▁ Hide Controls' : '🎛️ Controls';
        h.studioBtn.style.background = expanded ? '#0369a1' : '#1e293b';
      }
    }

  _startHudSyncLoop() {
      this._stopHudSyncLoop();
      this._hudSyncTimer = setInterval(() => {
        if (this.displayMode === 'window') {
          this._stopHudSyncLoop();
          return;
        }
        this._syncHudTransport();
      }, 250);
    }

  _stopHudSyncLoop() {
      if (this._hudSyncTimer) {
        clearInterval(this._hudSyncTimer);
        this._hudSyncTimer = null;
      }
    }

  focusCameraOnPiano() {
        const app = this.piano?._app;
        const THREE = this.piano?.THREE || app?.THREE || globalThis.THREE;
        if (!app?.camera || !this.piano?.root || !THREE) return;
        this.piano.root.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(this.piano.keybedGroup || this.piano.root);
        if (box.isEmpty()) return;
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const w = Math.max(0.6, size.x);
        const q = new THREE.Quaternion();
        this.piano.root.getWorldQuaternion(q);
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        const target = center.clone().addScaledVector(up, w * 0.24);
        const camPos = center.clone().addScaledVector(fwd, w * 1.18).addScaledVector(up, w * 0.62);
        this._startCameraGlide(camPos, target, 0.72);
      }
}

globalThis.GlowTunesBridge = GlowTunesBridge;
if (typeof module !== 'undefined' && module.exports) module.exports = GlowTunesBridge;