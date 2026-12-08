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
    this._floatingHud = null;
    this._hudEls = {};
    this._modeBtns = {};
    this._monitorScreenMesh = null;
    this._stageSaved = null;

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
  }

  _ensurePersistentVideoHost() {
    if (this._videoHost && this._videoHost.isConnected) return this._videoHost;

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
      overflow: 'hidden',
      borderRadius: '6px'
    });

    cam.appendChild(host);
    vp.appendChild(cam);
    document.body.appendChild(vp);

    this._css3dViewport = vp;
    this._css3dCamera = cam;
    this._videoHost = host;
    return host;
  }

  _findStudioMonitorScreen() {
    if (this._monitorScreenMesh && this._monitorScreenMesh.parent) {
      return this._monitorScreenMesh;
    }
    const scene = this.piano?._app?.scene;
    if (!scene) return null;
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

    // Collect ancestor chain of piano.root so we keep the piano (and its parent containers) visible
    const keepSet = new Set();
    let cur = this.piano.root;
    while (cur) {
      keepSet.add(cur);
      cur = cur.parent;
    }

    const hiddenList = [];
    const hideSiblings = (parentObj) => {
      if (!parentObj || !parentObj.children) return;
      for (const child of parentObj.children) {
        if (keepSet.has(child)) {
          if (child !== this.piano.root) hideSiblings(child);
          continue;
        }
        if (child.isLight) continue;
        if (child.visible) {
          hiddenList.push([child, child.visible]);
          child.visible = false;
        }
      }
    };
    hideSiblings(scene);

    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    this._stageSaved = {
      hiddenList,
      sceneBg: scene.background,
      sceneFog: scene.fog,
      clearColor: prevClearColor,
      clearAlpha: prevClearAlpha,
      canvasPos: canvas.style.position,
      canvasZ: canvas.style.zIndex,
      canvasBg: canvas.style.background,
      parentBg: canvas.parentElement ? canvas.parentElement.style.background : '',
      camPos: app.camera ? app.camera.position.clone() : null,
      ctrlTarget: app.controls ? app.controls.target.clone() : null,
      prevCaseStyle: this.piano.caseStyle,
      prevFlowAngle: this.piano.fallingNotes ? this.piano.fallingNotes.flowAngleDeg : 0
    };

    scene.background = null;
    scene.fog = null;
    renderer.setClearColor(0x000000, 0);
    canvas.style.position = 'relative';
    canvas.style.zIndex = '2';
    canvas.style.background = 'transparent';
    if (canvas.parentElement) canvas.parentElement.style.background = 'transparent';

    // Frame the 3D piano suspended handsomely in the lower third in front of the full-bleed music video!
    if (app.camera && this.piano.root) {
      this.piano.root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(this.piano.keybedGroup || this.piano.root);
      if (!box.isEmpty()) {
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const w = Math.max(0.6, size.x);

        const q = new THREE.Quaternion();
        this.piano.root.getWorldQuaternion(q);
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
        const up = new THREE.Vector3(0, 1, 0);

        // Aim target slightly above the keys so the piano rests comfortably in the lower third
        const target = center.clone().addScaledVector(up, w * 0.24);
        const camPos = center.clone()
          .addScaledVector(fwd, w * 1.05)
          .addScaledVector(up, w * 0.62);

        app.camera.position.copy(camPos);
        if (app.controls) {
          app.controls.target.copy(target);
          app.controls.update();
        } else {
          app.camera.lookAt(target);
        }
      }
    }

    // Hide dialog cleanly in stage mode so the fullscreen music video + 3D piano take center stage
    if (this.dialog && this.dialog.element) {
      this.dialog.element.style.display = 'none';
    }
  }

  _exitStageVoidMode() {
    if (!this._stageSaved) return;
    const saved = this._stageSaved;
    this._stageSaved = null;

    const app = this.piano?._app;
    if (app && app.scene && app.renderer) {
      for (const [obj, wasVis] of saved.hiddenList) {
        if (obj) obj.visible = wasVis;
      }
      app.scene.background = saved.sceneBg;
      app.scene.fog = saved.sceneFog;
      app.renderer.setClearColor(saved.clearColor, saved.clearAlpha);
      const canvas = app.renderer.domElement;
      canvas.style.position = saved.canvasPos || '';
      canvas.style.zIndex = saved.canvasZ || '';
      canvas.style.background = saved.canvasBg || '';
      if (canvas.parentElement) canvas.parentElement.style.background = saved.parentBg || '';

      if (app.camera && saved.camPos) {
        app.camera.position.copy(saved.camPos);
      }
      if (app.controls && saved.ctrlTarget) {
        app.controls.target.copy(saved.ctrlTarget);
        app.controls.update();
      }
    }

    if (this.dialog && this.dialog.element && this.displayMode === 'window') {
      this.dialog.element.style.display = '';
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

    if (next === 'stage') {
      this._enterStageVoidMode();
      this._ensureFloatingHud();
      if (this._floatingHud) this._floatingHud.style.display = 'flex';
      this._setStatus('🌌 Stage Void Mode — 3D Piano suspended in front of full-screen video!', '#38bdf8');
    } else if (next === 'monitor') {
      if (this.dialog && this.dialog.element) {
        this.dialog.element.style.display = 'none';
      }
      this._ensureFloatingHud();
      if (this._floatingHud) this._floatingHud.style.display = 'flex';
      this._setStatus('🖥️ 3D Studio Monitor Mode — live YouTube projected on the room TV!', '#4ade80');
    } else {
      if (this.dialog && this.dialog.element) {
        this.dialog.element.style.display = '';
        this.dialog.bringToFront?.();
      }
      if (this._floatingHud) this._floatingHud.style.display = 'none';
    }

    this._updateModeButtonHighlights();
    this.syncVideoHost();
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

    const btnBase = {
      padding: '4px 8px', fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold',
      background: 'rgba(15, 23, 42, 0.85)', color: '#e2e8f0',
      border: '1px solid #334155', borderRadius: '6px', cursor: 'pointer'
    };

    const songSel = mk('select', {
      style: {
        maxWidth: '210px', background: 'rgba(7, 10, 19, 0.92)', color: '#e2e8f0',
        border: '1px solid #334155', borderRadius: '6px', padding: '4px 6px',
        fontFamily: 'monospace', fontSize: '11px', cursor: 'pointer'
      },
      onchange: (e) => {
        if (e.target.value) this.loadSong(e.target.value);
      }
    }, [
      mk('option', { value: '' }, '🎵 Pick Song…'),
      ...GlowTunesBridge.PRESET_SONGS.map(s => mk('option', { value: s.id, selected: s.id === this.currentVideoId }, s.title))
    ]);

    const playPauseBtn = mk('button', {
      style: { ...btnBase, background: '#16a34a', borderColor: '#22c55e', color: '#fff' },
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
      }
    }, '⏯');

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
        const next = cur < 25 ? 52 : (cur < 75 ? 90 : 0);
        this.piano?.setFlowAngleDeg?.(next, true);
        flowBtn.textContent = next === 0 ? '⬇ Vert' : (next === 90 ? '➡ Horiz' : '⬋ Angle');
      }
    }, (this.piano?.fallingNotes?.flowAngleDeg || 0) >= 75 ? '➡ Horiz' : '⬇ Vert');

    const caseBtn = mk('button', {
      style: { ...btnBase },
      title: 'Cycle Case: Wood / Flat / Dark / Floating',
      onclick: () => {
        const st = this.piano?.cycleCaseStyle?.();
        caseBtn.textContent = `🪵 ${st || 'case'}`;
      }
    }, `🪵 ${this.piano?.caseStyle || 'wood'}`);

    const status = mk('span', {
      style: { fontSize: '10.5px', color: '#94a3b8', maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
    }, '');

    const bar = mk('div', {
      style: {
        position: 'fixed',
        top: '12px',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'none',
        alignItems: 'center',
        gap: '6px',
        flexWrap: 'wrap',
        justifyContent: 'center',
        padding: '6px 10px',
        background: 'rgba(9, 13, 22, 0.84)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(56, 189, 248, 0.45)',
        borderRadius: '10px',
        boxShadow: '0 8px 28px rgba(0, 0, 0, 0.55)',
        zIndex: '100200',
        fontFamily: 'monospace'
      }
    }, [
      songSel,
      playPauseBtn,
      flowBtn,
      caseBtn,
      mkHudMode('window', '🪟 Window'),
      this.has3DMonitor() ? mkHudMode('monitor', '🖥️ TV') : null,
      mkHudMode('stage', '🌌 Stage'),
      status
    ]);

    document.body.appendChild(bar);
    this._floatingHud = bar;
    this._hudEls = { songSel, playPauseBtn, flowBtn, caseBtn, status, modeBtns: hudModeBtns };
    this._updateModeButtonHighlights();
    return bar;
  }

  syncVideoHost() {
    if (!this._videoHost || !this._css3dViewport || !this._css3dCamera) return;
    const vp = this._css3dViewport;
    const camEl = this._css3dCamera;
    const host = this._videoHost;

    if (!this.videoPlayer) {
      vp.style.display = 'none';
      return;
    }

    const app = this.piano?._app;
    const canvas = app?.renderer?.domElement;
    const canvasRect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };

    if (this.displayMode === 'stage') {
      vp.style.display = 'block';
      vp.style.left = `${canvasRect.left}px`;
      vp.style.top = `${canvasRect.top}px`;
      vp.style.width = `${canvasRect.width}px`;
      vp.style.height = `${canvasRect.height}px`;
      vp.style.perspective = 'none';
      vp.style.zIndex = '0';
      vp.style.overflow = 'hidden';

      camEl.style.transform = 'none';

      host.style.visibility = 'visible';
      host.style.left = '0px';
      host.style.top = '0px';
      host.style.width = `${canvasRect.width}px`;
      host.style.height = `${canvasRect.height}px`;
      host.style.transform = 'none';
      host.style.borderRadius = '0px';
      host.style.pointerEvents = 'none';
      return;
    }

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

      // Hide cleanly when viewing from behind the walnut monitor back or when behind camera
      screenMesh.getWorldPosition(this._tmpScreenPos);
      screenMesh.getWorldQuaternion(this._tmpQuat);
      this._tmpScreenNormal.set(0, 0, 1).applyQuaternion(this._tmpQuat).normalize();
      this._tmpCamToScreen.subVectors(camera.position, this._tmpScreenPos);
      const facingFront = this._tmpCamToScreen.dot(this._tmpScreenNormal) > 0.02;

      const viewPos = this._tmpScreenPos.clone().applyMatrix4(camera.matrixWorldInverse);
      const inFrontOfCam = viewPos.z < -0.08;

      if (!facingFront || !inFrontOfCam || !screenMesh.visible) {
        vp.style.display = 'none';
        return;
      }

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

      host.style.visibility = 'visible';
      host.style.left = '0px';
      host.style.top = '0px';
      host.style.width = `${pxW}px`;
      host.style.height = `${pxH}px`;
      host.style.borderRadius = '2px';
      host.style.pointerEvents = 'auto';
      host.style.transform = `${GlowTunesBridge._getObjectCSSMatrix(this._tmpMat4)} translate(-50%, -50%)`;
      return;
    }

    // Default: 'window' mode — dock cleanly over the Play-Along dialog placeholder slot
    const dlgEl = this.dialog?.element;
    const isDlgVisible = Boolean(
      dlgEl && dlgEl.isConnected &&
      dlgEl.style.display !== 'none' &&
      !this.dialog._minimized &&
      this.videoSlot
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
    host.style.left = `${r.left}px`;
    host.style.top = `${r.top}px`;
    host.style.width = `${r.width}px`;
    host.style.height = `${r.height}px`;
    host.style.transform = 'none';
    host.style.borderRadius = '6px';
    host.style.pointerEvents = 'auto';
  }

  _handlePlayerState(state) {
    if (!state || state.player !== this.videoPlayer) return;
    const type = String(state.type || '').toLowerCase();
    if (['pause', 'paused', 'end', 'buffering', 'seek', 'seeking', 'seeked'].includes(type)) {
      this.piano?.turnOffAllNotes?.();
      this.instruments?.stopAllNotes?.();
    }
    if (type === 'play' || type === 'playing') {
      this.instruments?.resumeContext?.();
    }
    if (type === 'ready' && this.currentVeq && this.synchronizer) {
      this.synchronizer.loadVEQ(this.currentVeq);
    }
    this.synchronizer?.handlePlayerStateChange(state);
  }

  async loadSong(videoIdOrUrl, opts = {}) {
    await GlowTunesBridge.ensureDependencies();
    await this.ensureAudio();

    const videoId = GlowTunesBridge.extractVideoId(videoIdOrUrl);
    if (!videoId) {
      this._setStatus('Enter a YouTube video ID or URL.', '#fbbf24');
      return;
    }

    this.currentVideoId = videoId;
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

    if (this.videoPlayer && this.videoPlayer.isReady) {
      try {
        this.videoPlayer.loadVideo(videoId, opts.startTime || 0);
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
          startTime: opts.startTime || 0,
          endTime: opts.endTime
        },
        (st) => this._handlePlayerState(st)
      );
      if (this.synchronizer) this.synchronizer.init(this.videoPlayer);
    }

    this._syncAudioEnabled();
    this.syncVideoHost();

    this._setStatus(`⏳ Loading YouTube (${videoId}) & checking pianoroll…`, '#38bdf8');
    const veqUrl = opts.veqUrl || GlowTunesBridge._resolveUrl(`pianorolls/${videoId}.txt`);
    try {
      const res = await fetch(veqUrl);
      if (res.ok) {
        const text = await res.text();
        const trimmed = text.trim();
        if (trimmed && !trimmed.startsWith('<!DOCTYPE') && !trimmed.startsWith('<html') && typeof VideoEventQueue !== 'undefined') {
          const parsed = VideoEventQueue.parse(trimmed);
          if (parsed && Array.isArray(parsed.timedEvents) && parsed.timedEvents.length > 0) {
            VideoEventQueue.load(parsed);
            this.currentVeq = parsed;
            if (this.synchronizer) this.synchronizer.loadVEQ(parsed);
            this.piano?.fallingNotes?.setEnabled?.(true);
            this.piano?.fallingNotes?.setVeq?.(parsed);
            const noteCount = parsed.timedEvents.filter(e => e.type === 'note').length;
            this._setStatus(`✓ Synced (${noteCount} notes) — Soundfonts + 3D notes live!`, '#3fb950');
            if (this.opts.onSongChange) this.opts.onSongChange({ videoId, noteCount, hasVeq: true });
            return;
          }
        }
      }
      this._setStatus(`▶ Playing video (${videoId}) — no pianoroll found for this ID.`, '#94a3b8');
      if (this.opts.onSongChange) this.opts.onSongChange({ videoId, noteCount: 0, hasVeq: false });
    } catch (e) {
      this._setStatus(`▶ Playing video (${videoId}) — video-only mode.`, '#94a3b8');
    }
  }

  openDialog(env = null, initialMode = null) {
      if (this.dialog && this.dialog.element && this.dialog.element.isConnected) {
        if (initialMode) {
          this.setDisplayMode(initialMode);
        } else if (this.displayMode !== 'window') {
          this.setDisplayMode('window');
        } else {
          this.dialog.element.style.display = '';
          this.dialog.bringToFront?.();
        }
        return this.dialog;
      }

      const mk = globalThis.makeElement || ((t, a, ...c) => {
        const el = document.createElement(t);
        if (a) Object.assign(el, a);
        c.flat().forEach(ch => ch && el.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch));
        return el;
      });

      const input = mk('input', {
        type: 'text',
        value: this.currentVideoId || GlowTunesBridge.PRESET_SONGS[0].id,
        placeholder: 'YouTube Video ID or URL…',
        style: {
          flex: '1', background: '#070a13', color: '#38bdf8', border: '1px solid #334155',
          borderRadius: '5px', padding: '5px 8px', fontFamily: 'monospace', fontSize: '12px'
        }
      });

      const presetSelect = mk('select', {
        style: {
          width: '100%', background: '#070a13', color: '#e2e8f0', border: '1px solid #334155',
          borderRadius: '5px', padding: '5px 8px', fontFamily: 'monospace', fontSize: '11.5px', cursor: 'pointer'
        },
        onchange: (e) => {
          if (e.target.value) {
            input.value = e.target.value;
            this.loadSong(e.target.value);
          }
        }
      }, [
        mk('option', { value: '' }, '🎵 Pick a song with pianoroll…'),
        ...GlowTunesBridge.PRESET_SONGS.map(s => mk('option', { value: s.id }, `${s.title} (${s.id})`))
      ]);

      const loadBtn = mk('button', {
        style: {
          padding: '5px 12px', background: '#238636', color: '#fff', border: 'none',
          borderRadius: '5px', fontWeight: 'bold', fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer'
        },
        onclick: () => this.loadSong(input.value)
      }, '▶ Play');

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') this.loadSong(input.value);
      });

      this._modeBtns = {};
      const mkModeBtn = (id, label, disabled = false) => {
        const b = mk('button', {
          style: {
            flex: '1', padding: '5px 4px', fontSize: '11px', fontFamily: 'monospace', fontWeight: 'bold',
            background: this.displayMode === id ? '#0284c7' : '#1e293b',
            color: disabled ? '#64748b' : '#ffffff',
            border: this.displayMode === id ? '1px solid #38bdf8' : '1px solid #334155',
            borderRadius: '5px', cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? '0.5' : '1'
          },
          title: disabled ? 'Available when a 3D Studio Monitor is in the scene (e.g. Workshop)' : label,
          onclick: () => {
            if (disabled) return;
            if (!this.videoPlayer) this.loadSong(input.value);
            this.setDisplayMode(id);
          }
        }, label);
        this._modeBtns[id] = b;
        return b;
      };

      const modeRow = mk('div', { style: { display: 'flex', gap: '5px' } }, [
        mkModeBtn('window', '🪟 Window'),
        mkModeBtn('monitor', '🖥️ 3D Monitor', !this.has3DMonitor()),
        mkModeBtn('stage', '🌌 Stage Void')
      ]);

      let perfControlsNode = null;
      if (typeof PianoPerformanceKit !== 'undefined' && this.piano) {
        const ctrl = PianoPerformanceKit.fromPiano3D(this.piano);
        const videoBar = PianoPerformanceKit.createVideoBar(ctrl, {
          onToggle3D: () => this.piano?.openControlsDialog?.(env)
        });
        const trackArp = PianoPerformanceKit.createTrackAndArpPanel(ctrl);
        perfControlsNode = mk('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, [
          videoBar,
          trackArp
        ]);
        this._perfCleanup = () => {
          videoBar._cleanup?.();
          trackArp._cleanup?.();
        };
      } else {
        perfControlsNode = mk('div', { style: { fontSize: '11px', color: '#94a3b8' } }, 'Click ▶ Play to load performance & arpeggiator controls.');
      }

      this.videoSlot = mk('div', {
        style: {
          width: '100%', aspectRatio: '16 / 9', minHeight: '200px',
          background: '#05070c', border: '1px solid #1e293b', borderRadius: '6px',
          overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#64748b', fontFamily: 'monospace', fontSize: '12px', textAlign: 'center', padding: '12px'
        }
      }, 'Pick a song above or paste a YouTube ID and click ▶ Play');

      this.statusEl = mk('div', {
        style: { fontSize: '11px', fontFamily: 'monospace', color: '#94a3b8' }
      }, 'Ready — pick a song and switch freely between 🪟 Window, 🖥️ 3D Monitor, and 🌌 Stage Void!');

      const wrap = mk('div', {
        style: { display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }
      }, [
        presetSelect,
        mk('div', { style: { display: 'flex', gap: '6px' } }, [input, loadBtn]),
        modeRow,
        perfControlsNode,
        this.videoSlot,
        this.statusEl
      ]);

      if (typeof UITools !== 'undefined' && UITools.makeDialog) {
        this.dialog = UITools.makeDialog({
          title: '📺 GlowTunes Play-Along, Chords & Soundfonts',
          width: '560px',
          contentElement: wrap,
          env,
          onMove: () => this.syncVideoHost(),
          onResize: () => this.syncVideoHost(),
          onClose: () => {
            this._perfCleanup?.();
            this._perfCleanup = null;
            this.stop();
          }
        });
      }

      if (initialMode && initialMode !== 'window') {
        this.setDisplayMode(initialMode);
      } else {
        this._updateModeButtonHighlights();
        this.syncVideoHost();
      }
      return this.dialog;
    }
  stop() {
    if (this.displayMode === 'stage') {
      this._exitStageVoidMode();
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
    if (this.dialog && this.dialog.close) {
      try { this.dialog.close(); } catch (e) {}
    }
    this.dialog = null;
  }
}

globalThis.GlowTunesBridge = GlowTunesBridge;
if (typeof module !== 'undefined' && module.exports) module.exports = GlowTunesBridge;