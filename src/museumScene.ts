import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EXHIBITS, type ExhibitId, type ExhibitInfo, type HeadPose, type ViewMode } from './types';

interface CachedExhibit {
  group: THREE.Group;
  mixer: THREE.AnimationMixer | null;
}

export class MuseumScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly exhibitPivot = new THREE.Group();
  private readonly gltfLoader: GLTFLoader;

  private readonly cache = new Map<ExhibitId, CachedExhibit>();
  private currentExhibit: CachedExhibit | null = null;
  private activeRequestId = 0;

  private dustPoints: THREE.Points;
  private pedestalRing: THREE.Mesh;

  // Interactive exhibit transform (driven by Hand Pinch/Zoom OR Mouse Drag!)
  private targetYaw = 0;
  private targetPitch = 0;
  private yawVel = 0;
  private targetScale = 1.0;
  private autoRotate = true;

  // Camera view mode & depth intensity
  private viewMode: ViewMode = 'hologram';
  private depthStrength = 1.25;
  private time = 0;

  // Screen glass half-height at z = 0 plane (meters)
  private readonly screenHalfH = 1.7;

  public onLoadingChange?: (loading: boolean, label?: string, error?: string) => void;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const cw = Math.max(1, container.clientWidth);
    const ch = Math.max(1, container.clientHeight);
    this.renderer.setPixelRatio(this.getCappedPixelRatio(cw, ch));
    this.renderer.setSize(cw, ch);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a14);
    this.scene.fog = new THREE.FogExp2(0x070a14, 0.036);

    // Studio HDR PBR Environment for photorealistic reflections, glass & gold!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.12,
      80
    );

    // GLTF + Draco loader (streams real high-res models directly from jsDelivr CDN!)
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath(
      'https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/libs/draco/gltf/'
    );
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(dracoLoader);
    this.gltfLoader.setCrossOrigin('anonymous');

    // Dramatic Grand Museum Hall Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1a1525, 0.75);
    this.scene.add(hemi);

    const keySpot = new THREE.SpotLight(0xfff5dc, 75, 28, Math.PI / 4.2, 0.55, 1.25);
    keySpot.position.set(1.2, 7.5, 3.2);
    keySpot.target.position.set(0, -0.1, -1.6);
    keySpot.castShadow = true;
    keySpot.shadow.mapSize.set(1024, 1024);
    this.scene.add(keySpot, keySpot.target);

    const rimCyan = new THREE.PointLight(0x38bdf8, 22, 18, 1.4);
    rimCyan.position.set(-5.2, 2.6, -2.5);
    this.scene.add(rimCyan);

    const rimGold = new THREE.PointLight(0xf59e0b, 22, 18, 1.4);
    rimGold.position.set(5.2, 2.2, -3.2);
    this.scene.add(rimGold);

    // Build spacious cathedral-scale open museum hall (no cramped shoebox walls!)
    const { pedestalRing } = this.buildGrandMuseumHall();
    this.pedestalRing = pedestalRing;

    // Wide-space floating dust motes
    this.dustPoints = this.buildDustMotes();
    this.scene.add(this.dustPoints);

    // Central exhibit focal stage positioned cleanly in the grand hall
    this.exhibitPivot.position.set(0, 0.05, -1.55);
    this.scene.add(this.exhibitPivot);

    window.addEventListener('resize', this.handleResize);
  }

  private buildGrandMuseumHall(): { pedestalRing: THREE.Mesh } {
    // 1. Expansive polished dark-marble museum floor extending far into the misty distance
    const floorCanvas = document.createElement('canvas');
    floorCanvas.width = 512;
    floorCanvas.height = 512;
    const fctx = floorCanvas.getContext('2d')!;
    fctx.fillStyle = '#0c101b';
    fctx.fillRect(0, 0, 512, 512);
    // Subtle grand marble tile seams
    fctx.strokeStyle = 'rgba(212, 162, 76, 0.14)';
    fctx.lineWidth = 2;
    fctx.strokeRect(1, 1, 510, 510);
    fctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    fctx.beginPath();
    fctx.moveTo(256, 0);
    fctx.lineTo(256, 512);
    fctx.moveTo(0, 256);
    fctx.lineTo(512, 256);
    fctx.stroke();

    const floorTex = new THREE.CanvasTexture(floorCanvas);
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(16, 16);
    floorTex.colorSpace = THREE.SRGBColorSpace;

    const floorY = -1.65;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.22,
        metalness: 0.58,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, floorY, -10);
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Architectural concentric floor rings radiating outward from central exhibit
    for (const [rad, col, op] of [
      [2.6, 0xd4a24c, 0.35],
      [4.8, 0x38bdf8, 0.16],
      [8.2, 0xd4a24c, 0.12],
    ] as Array<[number, number, number]>) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rad - 0.025, rad + 0.025, 72),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, floorY + 0.006, -1.55);
      this.scene.add(ring);
    }

    // 2. Soaring Distant Museum Colonnade Pillars (wide spacing at x = ±6.8m so it feels HUGE!)
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x131929,
      roughness: 0.42,
      metalness: 0.38,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a24c,
      roughness: 0.28,
      metalness: 0.85,
    });

    const pillarGeo = new THREE.CylinderGeometry(0.36, 0.42, 11.5, 16);
    const collarGeo = new THREE.CylinderGeometry(0.52, 0.54, 0.28, 16);
    const stripGeo = new THREE.BoxGeometry(0.06, 9.5, 0.06);
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xd4a24c, transparent: true, opacity: 0.35 });

    for (let i = 0; i < 5; i++) {
      const z = -2.5 - i * 4.8;
      for (const side of [-1, 1]) {
        const x = side * 6.8;
        const p = new THREE.Mesh(pillarGeo, pillarMat);
        p.position.set(x, floorY + 5.75, z);
        const base = new THREE.Mesh(collarGeo, brassMat);
        base.position.set(x, floorY + 0.14, z);
        const lightStrip = new THREE.Mesh(stripGeo, stripMat);
        lightStrip.position.set(x - side * 0.38, floorY + 5.0, z);
        this.scene.add(p, base, lightStrip);
      }

      // High soaring overhead cathedral arch beam (far above camera view, adds grand scale!)
      const arch = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.45, 0.5), pillarMat);
      arch.position.set(0, floorY + 11.2, z);
      this.scene.add(arch);
    }

    // Distant softly glowing apse backdrop arc far down the hall (z = -24)
    const apseGlow = new THREE.Mesh(
      new THREE.CircleGeometry(7.5, 48),
      new THREE.MeshBasicMaterial({
        color: 0x1e3a5f,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    apseGlow.position.set(0, 2.2, -23.5);
    this.scene.add(apseGlow);

    // 3. Soft Volumetric Spotlight Cone descending from the high ceiling onto the centerpiece
    const coneGeo = new THREE.ConeGeometry(2.6, 9.5, 32, 1, true);
    coneGeo.translate(0, -4.75, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xfff3d1,
      transparent: true,
      opacity: 0.045,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const spotCone = new THREE.Mesh(coneGeo, coneMat);
    spotCone.position.set(0, 6.8, -1.55);
    this.scene.add(spotCone);

    // 4. Sleek Low Marble Centerpiece Pedestal
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.85, 0.42, 48),
      new THREE.MeshStandardMaterial({ color: 0x141824, roughness: 0.24, metalness: 0.68 })
    );
    plinth.position.set(0, floorY + 0.21, -1.55);
    plinth.receiveShadow = true;
    this.scene.add(plinth);

    const pedestalRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.58, 0.02, 12, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    pedestalRing.rotation.x = Math.PI / 2;
    pedestalRing.position.set(0, floorY + 0.425, -1.55);
    this.scene.add(pedestalRing);

    return { pedestalRing };
  }

  private buildDustMotes(): THREE.Points {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 16;
      positions[i * 3 + 1] = -1.2 + Math.random() * 7.5;
      positions[i * 3 + 2] = 0.5 - Math.random() * 18;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfef3c7,
      size: 0.04,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  public async loadExhibit(id: ExhibitId): Promise<void> {
    const info: ExhibitInfo = EXHIBITS.find((e) => e.id === id) ?? EXHIBITS[0];
    const reqId = ++this.activeRequestId;

    // Remove previous exhibit cleanly
    if (this.currentExhibit) {
      this.exhibitPivot.remove(this.currentExhibit.group);
      this.currentExhibit = null;
    }

    this.targetYaw = info.initialYaw;
    this.targetPitch = 0;
    this.yawVel = 0;
    this.targetScale = 1.0;
    this.exhibitPivot.rotation.set(0, info.initialYaw, 0);
    this.exhibitPivot.scale.setScalar(1);

    // Serve instantaneously from memory cache if already fetched!
    const cached = this.cache.get(id);
    if (cached) {
      this.currentExhibit = cached;
      this.exhibitPivot.add(cached.group);
      this.onLoadingChange?.(false);
      return;
    }

    this.onLoadingChange?.(true, `Streaming high-res ${info.title} from CDN...`);

    try {
      const gltf = await this.gltfLoader.loadAsync(info.modelUrl);
      if (reqId !== this.activeRequestId) return; // Superseded by another click/swipe

      const modelRoot = gltf.scene;
      modelRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });

      // Auto-center & normalize bounding box cleanly onto our museum pedestal
      const wrapper = new THREE.Group();
      wrapper.add(modelRoot);
      modelRoot.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = info.targetSize / maxDim;
      modelRoot.scale.setScalar(scale);

      // Recompute scaled bounds to rest neatly above the marble pedestal (y = -1.22 in pivot space)
      modelRoot.position.set(
        -center.x * scale,
        -center.y * scale + info.yOffset,
        -center.z * scale
      );

      // Play embedded skeletal / diorama animations if present!
      let mixer: THREE.AnimationMixer | null = null;
      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(modelRoot);
        const clipIdx = Math.min(info.animIndex ?? 0, gltf.animations.length - 1);
        const action = mixer.clipAction(gltf.animations[clipIdx]);
        action.play();
      }

      const built: CachedExhibit = { group: wrapper, mixer };
      this.cache.set(id, built);
      this.currentExhibit = built;
      this.exhibitPivot.add(wrapper);
      this.onLoadingChange?.(false);
    } catch (err) {
      if (reqId !== this.activeRequestId) return;
      const msg = err instanceof Error ? err.message : String(err);
      console.error('Failed to load GLB exhibit:', msg);
      this.onLoadingChange?.(false, undefined, `Could not load CDN model: ${msg}`);
    }
  }

  public setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    if (mode === 'orbit') {
      this.camera.updateProjectionMatrix();
    }
  }

  public setDepthStrength(strength: number): void {
    this.depthStrength = Math.max(0.4, Math.min(2.4, strength));
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
  }

  public applyInteractiveDelta(yawDelta: number, pitchDelta: number, scaleDelta: number): void {
    this.targetYaw += yawDelta;
    this.targetPitch = Math.max(-0.6, Math.min(0.6, this.targetPitch + pitchDelta));
    this.yawVel = yawDelta * 18;
    if (scaleDelta !== 0) {
      this.targetScale = Math.max(0.55, Math.min(1.85, this.targetScale + scaleDelta));
    }
  }

  public resetExhibitTransform(id: ExhibitId): void {
    const info = EXHIBITS.find((e) => e.id === id);
    this.targetYaw = info?.initialYaw ?? 0;
    this.targetPitch = 0;
    this.yawVel = 0;
    this.targetScale = 1.0;
  }

  public update(dt: number, head: HeadPose): void {
    this.time += dt;

    // Advance real GLB animations (moving tram, windmill, waving robot, etc.)
    this.currentExhibit?.mixer?.update(dt);

    // Subtle museum ambiance
    this.dustPoints.rotation.y = Math.sin(this.time * 0.08) * 0.1;
    (this.pedestalRing.material as THREE.MeshBasicMaterial).color.setHSL(
      0.54 + Math.sin(this.time * 0.6) * 0.04,
      0.85,
      0.6
    );

    // Exhibit rotational inertia & slow gallery turntable
    if (Math.abs(this.yawVel) > 0.01) {
      this.targetYaw += this.yawVel * dt * 0.25;
      this.yawVel *= Math.exp(-4.5 * dt);
    } else if (this.autoRotate) {
      this.targetYaw += dt * 0.16;
    }

    const lerp = 1 - Math.exp(-10 * dt);
    this.exhibitPivot.rotation.y += (this.targetYaw - this.exhibitPivot.rotation.y) * lerp;
    this.exhibitPivot.rotation.x += (this.targetPitch - this.exhibitPivot.rotation.x) * lerp;
    const curS = this.exhibitPivot.scale.x;
    this.exhibitPivot.scale.setScalar(curS + (this.targetScale - curS) * lerp);

    // Head-tracked Off-Axis Hologram Window OR Wide Orbit Look
    const aspect =
      this.renderer.domElement.clientWidth / Math.max(1, this.renderer.domElement.clientHeight);
    const s = this.depthStrength;

    if (this.viewMode === 'hologram') {
      const halfH = this.screenHalfH;
      const halfW = halfH * aspect;

      const ex = head.x * 1.65 * s;
      const ey = head.y * 1.05 * s + 0.08;
      const ez = Math.max(2.2, 4.35 * head.z);

      this.camera.position.set(ex, ey, ez);
      this.camera.rotation.set(0, 0, 0);

      const near = 0.12;
      const far = 80;
      const k = near / ez;

      const left = (-halfW - ex) * k;
      const right = (halfW - ex) * k;
      const bottom = (-halfH - ey) * k;
      const top = (halfH - ey) * k;

      this.camera.projectionMatrix.makePerspective(left, right, top, bottom, near, far);
      this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    } else {
      const radius = 4.25 * head.z;
      const azim = head.x * 0.85 * s;
      const elev = head.y * 0.52 * s;

      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        Math.sin(azim) * Math.cos(elev) * radius,
        Math.sin(elev) * radius + 0.15,
        -1.55 + Math.cos(azim) * Math.cos(elev) * radius
      );
      this.camera.lookAt(0, 0.0, -1.55);
    }

    this.renderer.render(this.scene, this.camera);
  }

  private getCappedPixelRatio(w: number, h: number): number {
    const maxPixels = 1920 * 1080;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pixels = Math.max(1, w * h * dpr * dpr);
    return pixels <= maxPixels ? dpr : Math.max(0.5, dpr * Math.sqrt(maxPixels / pixels));
  }

  private handleResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getCappedPixelRatio(w, h));
    this.renderer.setSize(w, h);
  };
}
