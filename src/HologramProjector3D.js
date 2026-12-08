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

    this._liftGroup = null;
    this._beamGroup = null;
    this._beamMat = null;
    this._sideBeamMat = null;
    this._lensMats = [];
    this._scanTex = null;

    this._build();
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
}