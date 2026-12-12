/**
 * HologramProjector3D: Sleek deployable rail projector & translucent hologram beam
 * positioned cleanly behind the Piano3DAsset keybed.
 */
class HologramProjector3D {
  constructor(pianoAsset, mountConfig = {}) {
    this.piano = pianoAsset;
    this.THREE = pianoAsset?.THREE || globalThis.THREE;
    this.mount = Object.assign({
      style: 'upright-rail',
      center: [0, 0.58, 0.09],
      width: 0.82,
      deployHeight: 0.028,
      beamHeight: 2.13
    }, mountConfig || {});

    this.group = new this.THREE.Group();
    this.group.name = 'HologramProjector3D';
    this.deployed = Boolean(mountConfig.autoDeploy);
    this._progress = this.deployed ? 1 : 0;
    this._target = this.deployed ? 1 : 0;
    this._time = 0;
    this._beamHeight = Math.max(0.25, Number(this.mount.beamHeight) || 2.13);

    this._liftGroup = null;
    this._beamGroup = null;
    this._beamMat = null;
    this._sideBeamMat = null;
    this._lensMats = [];
    this._scanTex = null;

    this._build();
  }

  _createScanlineTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 128, 0, 0);
      grad.addColorStop(0.0, 'rgba(56, 189, 248, 0.85)');
      grad.addColorStop(0.45, 'rgba(56, 189, 248, 0.35)');
      grad.addColorStop(1.0, 'rgba(56, 189, 248, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 128);

      ctx.fillStyle = 'rgba(186, 230, 253, 0.45)';
      for (let y = 0; y < 128; y += 6) {
        ctx.fillRect(0, y, 64, 2);
      }
    }
    const tex = new this.THREE.CanvasTexture(canvas);
    tex.wrapS = this.THREE.RepeatWrapping;
    tex.wrapT = this.THREE.RepeatWrapping;
    return tex;
  }

  _build() {
        const THREE = this.THREE;
        if (!THREE) return;

        const c = this.mount.center || [0, 0.58, 0.09];
        this.group.position.set(c[0] || 0, (c[1] || 0) - 0.009, c[2] || 0);

        const w = Math.max(0.15, Number(this.mount.width) || 0.82);
        const isBrass = this.mount.style === 'steampunk-brass';

        const housingMat = new THREE.MeshStandardMaterial({
          color: isBrass ? 0x452f18 : 0x161b26,
          roughness: 0.34,
          metalness: isBrass ? 0.78 : 0.62
        });
        const trimMat = new THREE.MeshStandardMaterial({
          color: isBrass ? 0xd99b43 : 0x334155,
          roughness: 0.24,
          metalness: 0.85
        });

        const baseRail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.010, 0.020), housingMat);
        baseRail.name = 'HologramBaseRail';
        baseRail.position.y = -0.005;
        baseRail.castShadow = true;
        baseRail.receiveShadow = true;
        this._baseRail = baseRail;
        this.group.add(baseRail);

        this._liftGroup = new THREE.Group();
        this._liftGroup.name = 'HologramLiftRail';
        this.group.add(this._liftGroup);

        const emitterBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, 0.010, 0.016), trimMat);
        this._liftGroup.add(emitterBar);

        const lensCount = Math.max(3, Math.min(12, Math.round(w / 0.12)));
        const lensGeo = new THREE.CylinderGeometry(0.0045, 0.0055, 0.006, 12);
        for (let i = 0; i < lensCount; i++) {
          const frac = lensCount === 1 ? 0.5 : i / (lensCount - 1);
          const lx = (frac - 0.5) * (w * 0.86);
          const lMat = new THREE.MeshBasicMaterial({
            color: 0x7dd3fc,
            transparent: true,
            opacity: 0.85
          });
          this._lensMats.push(lMat);
          const lens = new THREE.Mesh(lensGeo, lMat);
          lens.position.set(lx, 0.006, 0);
          this._liftGroup.add(lens);
        }

        this._beamGroup = new THREE.Group();
        this._beamGroup.name = 'HologramBeam';
        this._beamGroup.position.set(0, 0.006, 0);
        this._liftGroup.add(this._beamGroup);

        this._scanTex = this._createScanlineTexture();
        this._beamMat = new THREE.MeshBasicMaterial({
          map: this._scanTex,
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.34,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const beamGeo = new THREE.PlaneGeometry(w * 0.96, 1);
        beamGeo.translate(0, 0.5, 0);
        const beamMesh = new THREE.Mesh(beamGeo, this._beamMat);
        beamMesh.renderOrder = 6;
        this._beamGroup.add(beamMesh);

        this._sideBeamMat = new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.24,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide
        });
        const sideGeo = new THREE.PlaneGeometry(0.005, 1);
        sideGeo.translate(0, 0.5, 0);
        [-w * 0.48, w * 0.48].forEach((sx) => {
          const edge = new THREE.Mesh(sideGeo, this._sideBeamMat);
          edge.position.set(sx, 0, 0.001);
          edge.renderOrder = 7;
          this._beamGroup.add(edge);
        });

        this._applyPose();
      }
  _applyPose() {
    const t = this._progress;
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const liftY = -0.014 + ease * (0.014 + (this.mount.deployHeight || 0.028));
    if (this._liftGroup) {
      this._liftGroup.position.y = liftY;
      this._liftGroup.visible = ease > 0.01;
    }
    const beamT = Math.max(0, (ease - 0.25) / 0.75);
    const targetH = Math.max(0.2, this._beamHeight || this.mount.beamHeight || 2.13);
    if (this._beamGroup) {
      this._beamGroup.visible = beamT > 0.01;
      this._beamGroup.scale.set(1, Math.max(0.001, beamT * targetH), 1);
    }
    if (this._beamMat) {
      this._beamMat.opacity = 0.34 * beamT;
    }
    if (this._sideBeamMat) {
      this._sideBeamMat.opacity = 0.24 * beamT;
    }
    this._lensMats.forEach(mat => {
      mat.opacity = 0.25 + 0.75 * ease;
    });
  }

  setBeamHeight(meters) {
    this._beamHeight = Math.max(0.25, Math.min(4.5, Number(meters) || 2.13));
    this.mount.beamHeight = this._beamHeight;
    this._applyPose();
    return this._beamHeight;
  }

  setDeployed(on) {
    this.deployed = Boolean(on);
    this._target = this.deployed ? 1 : 0;
    return this.deployed;
  }

  toggle() {
    return this.setDeployed(!this.deployed);
  }

  update(dt = 0.016) {
    const safeDt = Math.min(0.1, Math.max(0, dt));
    this._time += safeDt;
    if (Math.abs(this._progress - this._target) > 0.001) {
      const step = safeDt * 3.2;
      if (this._progress < this._target) this._progress = Math.min(this._target, this._progress + step);
      else this._progress = Math.max(this._target, this._progress - step);
      this._applyPose();
    }
    if (this._scanTex && this._progress > 0.25) {
      this._scanTex.offset.y = (this._scanTex.offset.y - safeDt * 0.35) % 1;
    }
  }

  dispose() {
    if (this._scanTex) {
      this._scanTex.dispose();
      this._scanTex = null;
    }
    this.group.traverse((n) => {
      if (n.geometry) n.geometry.dispose?.();
      if (n.material) {
        if (Array.isArray(n.material)) n.material.forEach(m => m.dispose?.());
        else n.material.dispose?.();
      }
    });
    this._lensMats = [];
    if (this.group.parent) this.group.parent.remove(this.group);
  }

  setRearClearance(t = 0) {
        const c = Math.max(0, Math.min(1, Number(t) || 0));
        this._clearance = c;
        if (c > 0.15 && this.deployed) {
          this.setDeployed(false);
        }
        if (this._baseRail) {
          // Smoothly tuck the base rail flush beneath the deck so horizontal notes never clip it
          this._baseRail.position.y = -0.005 - c * 0.018;
          this._baseRail.visible = c < 0.35;
        }
      }
}

globalThis.HologramProjector3D = HologramProjector3D;
if (typeof module !== 'undefined' && module.exports) module.exports = HologramProjector3D;