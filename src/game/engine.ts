import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FootstepSurface, TacticalAudio } from './audio';
import { CHARACTERS, DEFAULT_SETTINGS, MAPS, WEAPON_ORDER, WEAPONS } from './constants';
import {
  CharacterId,
  CompanionChatMsg,
  CompanionInviteSnapshot,
  CompanionTargetDoor,
  GameMode,
  GamePhase,
  GameSettings,
  HudSnapshot,
  KillFeedEntry,
  MapConfig,
  MapId,
  MatchSummary,
  MinimapEntity,
  PingType,
  ProjectedPing,
  RemotePlayerUpdate,
  SuiteGatherStage,
  TeamId,
  TouchInput,
  VehicleKind,
  ViceMarker,
  ViceModalKind,
  WeaponId,
} from './types';
import type { MultiplayerClient } from './multiplayer';
import {
  MaternityCutsceneRig,
  MorningCutsceneRig,
  RealisticHumanRig,
  WardrobeCutsceneRig,
  buildMaternityHospitalCutscene,
  buildMorningBedroomCutscene,
  buildSleepingNightCutscene,
  buildWardrobeChangeCutscene,
  createRealisticHumanMesh,
  updateMaternityHospitalCutscene,
  updateMorningBedroomCutscene,
} from './humans';
import { ViceCityRuntimeData, createDetailedVehicleRig } from './viceCityWorld';
import {
  AMBULANCE_CALL_FEE,
  BankAccountState,
  COMPANION_PROFILES,
  CompanionProfile,
  DEFAULT_POCKET_CAP,
  GUN_CATALOG,
  GunBrandTier,
  HOSPITAL_HEAL_BASE_COST,
  HOSPITAL_RESPAWN_BILL,
  PHONE_CATALOG,
  STORY_COOLDOWN_MS,
  VICE_TARGET_CASH,
  WALLET_UPGRADES,
  createDefaultBankAccount,
  createDefaultViceSave,
  exportViceSaveCode,
  formatTaka,
  generateAccountNumber,
  getGunItem,
  importViceSaveCode,
  loadViceSave,
  pickFreshCompanionId,
  pushTransaction,
  saveViceSave,
} from './viceEconomy';
import {
  AirdropRig,
  BuildingInterior,
  InteractiveDoor,
  InteractiveFurniture,
  ObstacleBox,
  SoldierRig,
  VehicleRig,
  buildIslandEnvironment,
  createAirdropMesh,
  createLootCrateMesh,
  createSoldierMesh,
  createVehicleMesh,
  getActiveBridgeDefs,
  getSurfaceHeightAt,
  groundHeightAt,
  highestSurfaceAt,
  isPointInWater,
  riverCenterZ,
  setActiveWorldMap,
  updateWorldAnimations,
} from './world';

interface Combatant {
  id: number;
  name: string;
  teamId: number;
  isPlayer: boolean;
  isAlly: boolean;
  alive: boolean;
  rig: SoldierRig;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  crouching: boolean;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  armorLevel: number;
  helmet: number;
  helmetLevel: number;
  isBleeding: boolean;
  bleedRate: number;
  weaponId: WeaponId;
  mag: Record<WeaponId, number>;
  reserve: Record<WeaponId, number>;
  fireCooldown: number;
  reloadTimer: number;
  healTimer: number;
  healKind: 'bandage' | 'medkit' | null;
  bandages: number;
  medkits: number;
  walkCycle: number;
  inVehicleId: number | null;
  aiGoalX: number;
  aiGoalZ: number;
  aiTimer: number;
  aiStrafeDir: number;
  aiSkill: number;
  knockVx?: number;
  knockVz?: number;
  staggerPitch?: number;
  staggerRoll?: number;
}

interface Vehicle {
  id: number;
  kind: VehicleKind;
  rig: VehicleRig;
  rotors?: Array<{ obj: THREE.Object3D; axis: 'y' | 'x' | 'z'; speed: number }>;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  vy: number;
  steer: number;
  fuel: number;
  hp: number;
  driverId: number | null;
  aiTraffic?: boolean;
  trafficLoop?: number;
  trafficWpIndex?: number;
  cruiseSpeed?: number;
  knockVx?: number;
  knockVz?: number;
  jamTimer?: number;
  smokeTimer?: number;
  prevSpeed?: number;
}

interface AmbientNpc {
  id: number;
  rig: SoldierRig;
  name: string;
  gender: 'male' | 'female';
  role: 'citizen' | 'vendor' | 'guard' | 'manager' | 'police' | 'doctor' | 'nurse' | 'patient';
  skinHex: string;
  hairHex: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  goalX: number;
  goalZ: number;
  hp: number;
  alive: boolean;
  alerted: boolean;
  hostile?: boolean;
  callingPhone?: boolean;
  callTimer?: number;
  punchCooldown?: number;
  chaseTimer?: number;
  doorBangCooldown?: number;
  fireCooldown: number;
  walkCycle: number;
  waitTimer: number;
  knockVx?: number;
  knockVz?: number;
  staggerTimer?: number;
  staggerPitch?: number;
}

interface Projectile {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  ownerId: number;
  ownerTeam: number;
  weaponId: WeaponId;
}

interface LootDrop {
  id: number;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  kind: 'armor' | 'meds' | 'ammo';
  label: string;
  picked: boolean;
}

interface PingWorld {
  id: number;
  type: PingType;
  label: string;
  x: number;
  y: number;
  z: number;
  mesh: THREE.Group;
  expiresAt: number;
}

interface SparkPuff {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camPos = new THREE.Vector3();

const BOT_NAMES = [
  'Viper-01', 'Raptor-07', 'Ghost-12', 'Kestrel-04', 'Jackal-09',
  'Nomad-15', 'Talon-22', 'Falcon-03', 'Specter-11', 'Cobra-18',
  'Ranger-05', 'Wolf-14', 'Atlas-08', 'Orion-19', 'Delta-06', 'Bravo-13',
];

const ZONE_PHASES = [
  { wait: 16, radius: 138, dps: 2 },
  { wait: 16, radius: 88, dps: 5 },
  { wait: 15, radius: 46, dps: 9 },
  { wait: 14, radius: 16, dps: 16 },
];

export class BattleRoyaleEngine {
  private container: HTMLElement;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private onContextLost: () => void;
  private onLoadProgress?: (percent: number, label: string) => void;
  private initialized = false;
  private firstFrameReported = false;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private audio = new TacticalAudio();

  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private worldGroup = new THREE.Group();
  private obstacles: ObstacleBox[] = [];
  private interiors: BuildingInterior[] = [];
  private doors: InteractiveDoor[] = [];
  private furniture: InteractiveFurniture[] = [];
  private openDoorObsSet = new Set<number>();
  private timeSinceDamage = 0;
  private playerFallPeakY = 0;
  private interiorLootCoords: { x: number; z: number; y: number; label: string }[] = [];
  private waterMesh: THREE.Mesh | null = null;
  private waterTexture: THREE.CanvasTexture | null = null;
  private worldTimeHours = 9.5;
  private nightFactor = 0;
  private streetLampMats: THREE.MeshStandardMaterial[] = [];
  private nightWindowMats: THREE.MeshStandardMaterial[] = [];
  private headlightBeam: THREE.PointLight | null = null;
  private rainPoints: THREE.Points | null = null;
  private rainGeo: THREE.BufferGeometry | null = null;
  private rainMat: THREE.PointsMaterial | null = null;
  private rainActive = false;
  private rainIntensity = 0;
  private weatherTimer = 72;
  private tmpColorA = new THREE.Color();
  private tmpColorB = new THREE.Color();
  private tmpColorC = new THREE.Color();
  private practiceMode = false;
  private viceData: ViceCityRuntimeData | null = null;
  private ambientNpcs: AmbientNpc[] = [];
  private carriedCash = 0;
  private depositedCash = 0;
  private targetCash = VICE_TARGET_CASH;
  private pocketCap = DEFAULT_POCKET_CAP;
  private walletLevel = 1;
  private safeCash = 1500;
  private bankAccount: BankAccountState = createDefaultBankAccount();
  private ownedPhoneTier = 0;
  private ownedWeaponTiers: Partial<Record<WeaponId, GunBrandTier>> = { ak47: 1 };
  private weaponHolstered = true;
  private injuryPct = 0;
  private frustrationPct = 12;
  private energyPct = 92;
  private immunityPct = 78;
  private homeActivity: 'sleeping' | 'cooking' | 'walking_to_dine' | 'eating' | 'showering' | null = null;
  private homeActivityTimer = 0;
  private homePrevSunIntensity = 2.3;
  private storyCooldownUntil = 0;
  private activeModal: ViceModalKind = null;
  private phoneOpen = false;
  private bookedHotelRoom: string | null = null;
  private hotelElevatorFloor = 1;
  private hotelShowerActiveSuite: string | null = null;
  private hotelShowerTimer = 0;
  private hotelTvOnMap: Record<string, boolean> = {};
  private viceSaveTimer = 0;
  private rescueAmbulanceId: number | null = null;
  private ambulanceActive = false;
  private maternityRig: MaternityCutsceneRig | null = null;
  private maternityActive = false;
  private maternityTimer = 0;
  private wantedStars = 0;
  private wantedCooldownPct = 0;
  private policeSeenTimer = 0;
  private policeSpawnTimer = 0;
  private pickpocketChaseSec = 0;
  private pickpocketChaserName: string | null = null;
  private pickpocketDoorBlocked = false;
  private companionInvite: CompanionInviteSnapshot = this.createDefaultCompanionInvite();
  private invitedNpc: AmbientNpc | null = null;
  private inviteKnockCooldown = 0;
  private inviteOldWaitTimer = 0;
  private inviteOrigDest: { kind: CompanionTargetDoor; suiteNo: string | null; x: number; y: number; z: number } | null = null;
  private inviteChatSeq = 1;
  private taskCompleted = false;
  private oxygenPct = 100;
  private flyVerticalInput: -1 | 0 | 1 = 0;
  private storyActive = false;
  private storyStep = 0;
  private storyTimer = 0;
  private storyStepDuration = 0;
  private storyPartner: AmbientNpc | null = null;
  private suiteGatherActive = false;
  private suiteGatherStage: SuiteGatherStage = 'sofa_chat';
  private suiteGatherTimer = 0;
  private suiteGatherDuration = 0;
  private suiteGatherPartner: AmbientNpc | null = null;
  private suiteGatherSuiteNo: string | null = null;
  private suiteGatherFirstShower: 'player' | 'partner' | null = null;
  private suiteGatherPlayerShowered = false;
  private suiteGatherPartnerShowered = false;
  private suiteGatherOutfitIdx = 0;
  private suiteGatherSofaLineIdx = 0;
  private equippedOutfitIdx: number | null = null;
  private suiteShowerRig: RealisticHumanRig | null = null;
  private nightSleepRig: THREE.Group | null = null;
  private wardrobeRig: WardrobeCutsceneRig | null = null;
  private morningRig: MorningCutsceneRig | null = null;
  private zoneWallMesh!: THREE.Mesh;
  private zoneGroundRing!: THREE.Mesh;
  private nextZoneRingMesh!: THREE.Mesh;
  private muzzleLight!: THREE.PointLight;
  private muzzleLightTimer = 0;

  private mapConfig: MapConfig = MAPS.vice_city;
  private settings: GameSettings = { ...DEFAULT_SETTINGS };
  private characterId: CharacterId = 'ranger';

  private combatants: Combatant[] = [];
  private vehicles: Vehicle[] = [];
  private projectiles: Projectile[] = [];
  private loots: LootDrop[] = [];
  private pings: PingWorld[] = [];
  private sparks: SparkPuff[] = [];

  private mp: MultiplayerClient | null = null;
  private isMultiplayer = false;
  private localTeam: TeamId = 0;
  private mpIncludeBots = false;
  private mpTargetKills = 15;
  private teamBlueScore = 0;
  private teamRedScore = 0;
  private respawnTimer = 0;
  private remoteAvatars = new Map<
    string,
    {
      rig: SoldierRig;
      nameSprite: THREE.Sprite;
      x: number;
      y: number;
      z: number;
      tx: number;
      ty: number;
      tz: number;
      yaw: number;
      tyaw: number;
      team: TeamId;
      name: string;
      alive: boolean;
      walkCycle: number;
      inVehicle: boolean;
    }
  >();

  private airdrop: {
    active: boolean;
    landed: boolean;
    looted: boolean;
    x: number;
    y: number;
    z: number;
    rig: AirdropRig;
  } | null = null;

  private phase: GamePhase = 'lobby';
  private mode: GameMode = 'squad';
  private botCount = 11;
  private totalAliveStart = 12;

  private zonePhase = 0;
  private zoneTimer = ZONE_PHASES[0].wait;
  private zoneShrinking = false;
  private zoneCenterX = 0;
  private zoneCenterZ = 0;
  private zoneRadius = 210;
  private nextZoneCenterX = 12;
  private nextZoneCenterZ = -18;
  private nextZoneRadius = ZONE_PHASES[0].radius;

  private airdropTimer = 15;
  private elapsedMatch = 0;
  private kills = 0;
  private headshots = 0;
  private damageDealt = 0;
  private damageBlocked = 0;
  private distanceTraveled = 0;
  private summary: MatchSummary | null = null;

  private recoilPitchOffset = 0;
  private recoilYawOffset = 0;
  private hitFlash = 0;
  private killFlash = 0;
  private headshotHit = false;
  private damageVignette = 0;
  private statusNote: string | null = null;
  private statusNoteTimer = 0;
  private killFeed: KillFeedEntry[] = [];
  private nextId = 1;

  private keys = new Set<string>();
  private mouseDown = false;
  private rightMouseDown = false;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private pointerLocked = false;
  private pttActive = false;
  private rotatedViewport = false;
  private playerSprinting = false;
  private footstepDistAccum = 0;
  private aiTrafficHornCooldown = 0;
  private touch: TouchInput = {
    moveX: 0, moveZ: 0, lookDx: 0, lookDy: 0, firing: false, ads: false, sprint: false, crouch: false, jumpQueued: false,
  };

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private paused = false;
  private hudThrottle = 0;
  private lobbyAngle = 0;
  private lobbyYawOffset = 0;

  private tracerGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.45, 5);
  private tracerMatPlayer = new THREE.MeshBasicMaterial({ color: 0xffd27a });
  private tracerMatEnemy = new THREE.MeshBasicMaterial({ color: 0xff6b52 });
  private sparkGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xd9c29c });
  private smokeGeo = new THREE.SphereGeometry(0.28, 6, 5);
  private smokeMat = new THREE.MeshBasicMaterial({ color: 0x3a3e42, transparent: true, opacity: 0.55 });

  constructor(
    container: HTMLElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    onContextLost: () => void,
    onLoadProgress?: (percent: number, label: string) => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;
    this.onLoadProgress = onLoadProgress;

    this.reportLoad(8, 'WebGL কনটেক্সট পরীক্ষা ও তৈরি হচ্ছে...');

    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.scene = new THREE.Scene();
    this.scene.add(this.worldGroup);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.25, 2000);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.tracerGeo.rotateX(Math.PI / 2);
    void this.runStartup();
  }

  private reportLoad(percent: number, label: string): void {
    if (this.disposed) return;
    this.onLoadProgress?.(Math.max(0, Math.min(100, Math.round(percent))), label);
  }

  private yieldForPaint(): Promise<void> {
    return new Promise((resolve) => {
      requestAnimationFrame(() => {
        window.setTimeout(resolve, 0);
      });
    });
  }

  private async runStartup(): Promise<void> {
    try {
      await this.yieldForPaint();
      if (this.disposed) return;

      this.reportLoad(22, 'আলো, পরিবেশ ও সেফ জোন তৈরি হচ্ছে...');
      await this.yieldForPaint();
      if (this.disposed) return;

      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      this.setupLighting();
      this.setupZoneVisuals();

      this.reportLoad(40, 'ম্যাপের ভবন, রাস্তা ও পরিবেশ তৈরি হচ্ছে...');
      await this.yieldForPaint();
      if (this.disposed) return;

      await this.rebuildWorldStaged(this.mapConfig.id);
      if (this.disposed) return;

      this.reportLoad(84, 'থ্রিডি শেডার ও গ্রাফিক্স কম্পাইল হচ্ছে...');
      await this.yieldForPaint();
      if (this.disposed) return;

      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }

      this.reportLoad(94, 'কন্ট্রোল ও প্রথম ফ্রেম প্রস্তুত হচ্ছে...');
      await this.yieldForPaint();
      if (this.disposed) return;

      this.bindEvents();
      this.clock.start();
      this.initialized = true;
      this.stepSimulation(0);
      this.renderer.render(this.scene, this.camera);
      this.firstFrameReported = true;
      this.reportLoad(100, 'প্রস্তুত! লবিতে প্রবেশ করা হচ্ছে...');
      this.emitHud();
      this.tick();
    } catch (err) {
      console.error('Engine startup error:', err);
      if (!this.disposed) this.onContextLost();
    }
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0xc2e2f7, 0x5c533c, 0.94);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 2.25);
    this.sunLight.position.set(125, 165, 92);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 25;
    this.sunLight.shadow.camera.far = 420;
    const d = 72;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rim = new THREE.DirectionalLight(0x94c2e8, 0.54);
    rim.position.set(-80, 55, -90);
    this.scene.add(rim);

    this.muzzleLight = new THREE.PointLight(0xffc966, 0, 14, 2);
    this.scene.add(this.muzzleLight);

    // Single mobile-friendly dynamic headlight illumination pool for player vehicle at night
    this.headlightBeam = new THREE.PointLight(0xfff1c9, 0, 32, 1.4);
    this.scene.add(this.headlightBeam);

    // Lightweight single-draw-call rain particle system (750 streaks following player)
    const count = 750;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 68;
      positions[i * 3 + 1] = Math.random() * 30;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 68;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.rainMat = new THREE.PointsMaterial({
      color: 0xcbe4f7,
      size: 0.24,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);
  }

  private setupZoneVisuals(): void {
    // Tall visible shrinking blue storm barrier
    const wallGeo = new THREE.CylinderGeometry(1, 1, 95, 64, 1, true);
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0x3b86c4,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.zoneWallMesh = new THREE.Mesh(wallGeo, wallMat);
    this.zoneWallMesh.position.y = 42;
    this.scene.add(this.zoneWallMesh);

    const gRingGeo = new THREE.RingGeometry(0.99, 1.0, 64);
    gRingGeo.rotateX(-Math.PI / 2);
    this.zoneGroundRing = new THREE.Mesh(
      gRingGeo,
      new THREE.MeshBasicMaterial({ color: 0x56b4f0, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.zoneGroundRing.position.y = 3.2;
    this.scene.add(this.zoneGroundRing);

    const ringGeo = new THREE.RingGeometry(0.988, 1.0, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.nextZoneRingMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xf5f9fc, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.nextZoneRingMesh.position.y = 3.6;
    this.scene.add(this.nextZoneRingMesh);
  }

  private async rebuildWorldStaged(mapId: MapId): Promise<void> {
    this.mapConfig = MAPS[mapId];
    setActiveWorldMap(this.mapConfig);

    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children[0];
      this.worldGroup.remove(child);
    }
    this.obstacles = [];
    this.interiors = [];
    this.doors = [];
    this.furniture = [];
    this.openDoorObsSet.clear();
    this.timeSinceDamage = 0;
    this.playerFallPeakY = 0;
    this.interiorLootCoords = [];

    this.scene.background = new THREE.Color(this.mapConfig.skyHex);
    const fogScale = this.settings.graphics === 'low' ? 1.35 : this.settings.graphics === 'high' ? 0.82 : 1.0;
    this.scene.fog = new THREE.FogExp2(this.mapConfig.fogHex, this.mapConfig.fogDensity * fogScale);
    this.sunLight.color.setHex(this.mapConfig.sunHex);
    this.sunLight.intensity = this.mapConfig.sunIntensity;
    this.hemiLight.color.setHex(this.mapConfig.hemiSkyHex);
    this.hemiLight.groundColor.setHex(this.mapConfig.hemiGroundHex);

    const built = buildIslandEnvironment(
      this.worldGroup,
      this.mapConfig,
      this.renderer.capabilities.getMaxAnisotropy(),
      this.obstacles,
      this.interiors,
    );
    this.waterMesh = built.waterMesh;
    this.waterTexture = built.waterTexture;
    this.interiorLootCoords = built.interiorLootPoints;
    this.doors = built.doors;
    this.furniture = built.furniture;
    this.viceData = built.viceData ?? null;
    this.cacheNightEmissiveMaterials();

    this.reportLoad(64, 'গাড়ি, লুট ও ক্যারেক্টার স্পন হচ্ছে...');
    await this.yieldForPaint();
    if (this.disposed) return;

    this.resetZoneForMap();
    this.spawnInitialShowcase();
  }

  private rebuildWorld(mapId: MapId): void {
    this.mapConfig = MAPS[mapId];
    setActiveWorldMap(this.mapConfig);

    // Clear previous world geometry safely
    while (this.worldGroup.children.length > 0) {
      const child = this.worldGroup.children[0];
      this.worldGroup.remove(child);
    }
    this.obstacles = [];
    this.interiors = [];
    this.doors = [];
    this.furniture = [];
    this.openDoorObsSet.clear();
    this.timeSinceDamage = 0;
    this.playerFallPeakY = 0;
    this.interiorLootCoords = [];

    // Update sky, fog & lighting mood for selected map
    this.scene.background = new THREE.Color(this.mapConfig.skyHex);
    const fogScale = this.settings.graphics === 'low' ? 1.35 : this.settings.graphics === 'high' ? 0.82 : 1.0;
    this.scene.fog = new THREE.FogExp2(this.mapConfig.fogHex, this.mapConfig.fogDensity * fogScale);
    this.sunLight.color.setHex(this.mapConfig.sunHex);
    this.sunLight.intensity = this.mapConfig.sunIntensity;
    this.hemiLight.color.setHex(this.mapConfig.hemiSkyHex);
    this.hemiLight.groundColor.setHex(this.mapConfig.hemiGroundHex);

    const built = buildIslandEnvironment(
      this.worldGroup,
      this.mapConfig,
      this.renderer.capabilities.getMaxAnisotropy(),
      this.obstacles,
      this.interiors,
    );
    this.waterMesh = built.waterMesh;
    this.waterTexture = built.waterTexture;
    this.interiorLootCoords = built.interiorLootPoints;
    this.doors = built.doors;
    this.furniture = built.furniture;
    this.viceData = built.viceData ?? null;
    this.cacheNightEmissiveMaterials();

    this.resetZoneForMap();
    this.spawnInitialShowcase();
  }

  private cacheNightEmissiveMaterials(): void {
    const lampSet = new Set<THREE.MeshStandardMaterial>();
    const winSet = new Set<THREE.MeshStandardMaterial>();
    this.worldGroup.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.name === 'streetLampBulb' && obj.material instanceof THREE.MeshStandardMaterial) {
        lampSet.add(obj.material);
      } else if (obj.name === 'nightWindow' && obj.material instanceof THREE.MeshStandardMaterial) {
        winSet.add(obj.material);
      }
    });
    this.streetLampMats = Array.from(lampSet);
    this.nightWindowMats = Array.from(winSet);
  }

  private updateDayNightAndWeather(player: Combatant | null, dt: number): void {
    if (this.mapConfig.id !== 'vice_city') {
      if (this.rainPoints) this.rainPoints.visible = false;
      if (this.headlightBeam) this.headlightBeam.intensity = 0;
      return;
    }

    // Smooth tropical weather cycling (clear 70-105s <-> refreshing rain 26-38s)
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      this.rainActive = !this.rainActive;
      this.weatherTimer = this.rainActive ? 26 + Math.random() * 12 : 70 + Math.random() * 35;
      if (this.rainActive) {
        this.showNote('শহরে হালকা বৃষ্টি শুরু হয়েছে!');
      }
    }
    this.rainIntensity = THREE.MathUtils.damp(this.rainIntensity, this.rainActive ? 1 : 0, 1.2, dt);

    // Pause sky override during sleep/story cutscenes
    if (!this.storyActive && !this.maternityActive && this.homeActivity !== 'sleeping') {
      // Full 24h cycle in ~320 seconds (5.3 min)
      this.worldTimeHours = (this.worldTimeHours + dt * 0.075) % 24;
      const h = this.worldTimeHours;

      // Compute smooth day elevation & nightFactor (0 = day, 1 = full night)
      const sunAngle = ((h - 6) / 12) * Math.PI; // 6am horizon -> 12pm zenith -> 6pm horizon
      const sinElev = Math.sin(sunAngle);
      const dayT = THREE.MathUtils.clamp((sinElev + 0.18) / 0.52, 0, 1);
      const duskT = THREE.MathUtils.clamp(1 - Math.abs(sinElev) / 0.32, 0, 1);
      this.nightFactor = 1 - dayT;

      // Move sunlight smoothly across the sky dome
      const sunX = Math.cos(sunAngle) * 165;
      const sunY = Math.max(40, Math.abs(sinElev) * 175 + 28);
      this.sunLight.position.set(sunX, sunY, 86);

      // Sky color: bright cyan day -> warm sunset orange -> deep indigo night
      const skyDay = this.tmpColorA.setHex(this.mapConfig.skyHex);
      const skyNight = this.tmpColorB.setHex(0x0d162a);
      skyDay.lerp(skyNight, this.nightFactor);
      if (duskT > 0.02) {
        skyDay.lerp(this.tmpColorC.setHex(0xe08d58), duskT * 0.52);
      }
      if (this.rainIntensity > 0.01) {
        skyDay.lerp(this.tmpColorC.setHex(0x4b5c6e), this.rainIntensity * 0.42);
      }
      if (this.scene.background instanceof THREE.Color) {
        this.scene.background.copy(skyDay);
      } else {
        this.scene.background = skyDay.clone();
      }

      // Match fog smoothly to sky + slightly thicker mist during rain
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.copy(skyDay);
        const fogScale = this.settings.graphics === 'low' ? 1.35 : this.settings.graphics === 'high' ? 0.82 : 1.0;
        this.scene.fog.density = this.mapConfig.fogDensity * fogScale * (1 + this.rainIntensity * 0.95);
      }

      // Sunlight & Hemisphere balance
      const sunDay = this.tmpColorA.setHex(this.mapConfig.sunHex);
      const sunMoon = this.tmpColorB.setHex(0x7ca2d6);
      sunDay.lerp(sunMoon, this.nightFactor);
      if (duskT > 0.05) sunDay.lerp(this.tmpColorC.setHex(0xffa45b), duskT * 0.55);
      this.sunLight.color.copy(sunDay);
      this.sunLight.intensity = THREE.MathUtils.lerp(this.mapConfig.sunIntensity, 0.46, this.nightFactor) * (1 - this.rainIntensity * 0.32);

      this.hemiLight.intensity = THREE.MathUtils.lerp(0.92, 0.38, this.nightFactor) * (1 - this.rainIntensity * 0.15);
    }

    // Light up boulevard streetlights & 3D skyscraper/mall windows smoothly at dusk/night
    const lampGlow = 0.12 + this.nightFactor * 2.5;
    for (const m of this.streetLampMats) {
      m.emissiveIntensity = lampGlow;
    }
    const winGlow = 0.05 + this.nightFactor * 0.78;
    for (const m of this.nightWindowMats) {
      m.emissiveIntensity = winGlow;
    }

    // Vehicle headlight emissive bulbs + dynamic forward beam when player drives at night
    const headHex = this.nightFactor > 0.25 ? 0xffffff : 0xdbeafe;
    for (const v of this.vehicles) {
      for (const hl of v.rig.headlights) {
        if (hl.material instanceof THREE.MeshBasicMaterial || hl.material instanceof THREE.MeshStandardMaterial) {
          if (hl.material.color.getHex() !== headHex) hl.material.color.setHex(headHex);
        }
      }
    }
    if (this.headlightBeam) {
      if (player && player.inVehicleId !== null && this.nightFactor > 0.22) {
        const pv = this.vehicles.find((vh) => vh.id === player.inVehicleId);
        if (pv) {
          const fx = -Math.sin(pv.yaw);
          const fz = -Math.cos(pv.yaw);
          this.headlightBeam.position.set(pv.x + fx * 6.8, pv.y + 1.8, pv.z + fz * 6.8);
          this.headlightBeam.intensity = this.nightFactor * 2.8;
        } else {
          this.headlightBeam.intensity = 0;
        }
      } else {
        this.headlightBeam.intensity = 0;
      }
    }

    // Animate falling rain streaks centered around the player
    if (this.rainPoints && this.rainGeo && this.rainMat && player) {
      if (this.rainIntensity > 0.02) {
        this.rainPoints.visible = true;
        this.rainMat.opacity = this.rainIntensity * 0.56;
        this.rainPoints.position.set(player.x, player.y, player.z);
        const pos = this.rainGeo.getAttribute('position') as THREE.BufferAttribute;
        const arr = pos.array as Float32Array;
        const fall = dt * 28;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= fall;
          if (arr[i + 1] < -2) {
            arr[i + 1] = 28;
          }
        }
        pos.needsUpdate = true;
      } else {
        this.rainPoints.visible = false;
      }
    }
  }

  private resetZoneForMap(): void {
    this.zonePhase = 0;
    this.zoneTimer = ZONE_PHASES[0].wait;
    this.zoneShrinking = false;
    this.zoneCenterX = 0;
    this.zoneCenterZ = 0;
    this.zoneRadius = this.mapConfig.playableHalf * 0.98;
    this.nextZoneCenterX = (Math.random() - 0.5) * 44;
    this.nextZoneCenterZ = (Math.random() - 0.5) * 44;
    this.nextZoneRadius = Math.round(this.mapConfig.playableHalf * 0.62);
    this.updateZoneMeshes();
  }

  private spawnInitialShowcase(): void {
    this.clearEntities();
    this.resetViceCityState();
    this.spawnVehicles();
    this.spawnLootDrops();
    this.spawnCombatants();
    this.spawnViceCityNpcs();
    this.updateZoneMeshes();
  }

  private resetViceCityState(): void {
    const saved = loadViceSave();
    const base = saved ?? createDefaultViceSave();
    this.carriedCash = base.carriedCash;
    this.safeCash = base.safeCash;
    this.pocketCap = base.pocketCap || DEFAULT_POCKET_CAP;
    this.walletLevel = base.walletLevel || 1;
    this.bankAccount = base.bankAccount ?? createDefaultBankAccount();
    this.ownedPhoneTier = base.ownedPhoneTier ?? 0;
    this.ownedWeaponTiers = base.ownedWeaponTiers ?? { ak47: 1 };
    this.weaponHolstered = true; // Always start empty-handed naturally in Vice City
    this.injuryPct = base.injuryPct ?? 0;
    this.frustrationPct = base.frustrationPct ?? 12;
    this.energyPct = base.energyPct ?? 92;
    this.immunityPct = base.immunityPct ?? 78;
    this.storyCooldownUntil = base.storyCooldownUntil ?? 0;
    this.depositedCash = this.safeCash + (this.bankAccount.opened ? this.bankAccount.balance : 0);
    this.wantedStars = 0;
    this.wantedCooldownPct = 0;
    this.policeSeenTimer = 0;
    this.policeSpawnTimer = 0;
    this.pickpocketChaseSec = 0;
    this.pickpocketChaserName = null;
    this.pickpocketDoorBlocked = false;
    this.taskCompleted = Boolean(base.taskCompleted || this.depositedCash >= this.targetCash);
    this.oxygenPct = 100;
    this.flyVerticalInput = 0;
    this.activeModal = null;
    this.phoneOpen = false;
    this.bookedHotelRoom = base.bookedHotelRoom ?? null;
    this.hotelElevatorFloor = 1;
    this.hotelShowerActiveSuite = null;
    this.hotelShowerTimer = 0;
    this.hotelTvOnMap = {};
    this.equippedOutfitIdx = saved?.equippedOutfitIdx ?? null;
    this.ambulanceActive = false;
    this.rescueAmbulanceId = null;
    this.resetCompanionInvite();
    this.exitSuiteGather(true);
    this.exitHomeActivity(true);
    this.exitMaternityCutscene(true);
    this.exitStory(true);
    if (this.viceData) {
      for (const cn of this.viceData.cashNodes) {
        cn.taken = false;
        cn.mesh.visible = true;
      }
    }
  }

  private persistViceSave(): void {
    if (this.mapConfig.id !== 'vice_city' || this.isMultiplayer) return;
    const p = this.getPlayer();
    const save = createDefaultViceSave();
    save.playerX = p ? p.x : -62;
    save.playerZ = p ? p.z : 96;
    save.playerYaw = p ? p.yaw : 0;
    save.carriedCash = Math.round(this.carriedCash);
    save.safeCash = Math.round(this.safeCash);
    save.pocketCap = this.pocketCap;
    save.walletLevel = this.walletLevel;
    save.bankAccount = this.bankAccount;
    save.ownedPhoneTier = this.ownedPhoneTier;
    save.ownedWeaponTiers = this.ownedWeaponTiers;
    save.weaponReserveAmmo = p ? { ...p.reserve } : save.weaponReserveAmmo;
    save.activeWeaponId = p ? p.weaponId : 'ak47';
    save.weaponHolstered = this.weaponHolstered;
    save.hp = p ? Math.round(p.hp) : 100;
    save.injuryPct = Math.round(this.injuryPct);
    save.frustrationPct = Math.round(this.frustrationPct);
    save.energyPct = Math.round(this.energyPct);
    save.immunityPct = Math.round(this.immunityPct);
    save.storyCooldownUntil = this.storyCooldownUntil;
    save.taskCompleted = this.taskCompleted;
    save.bookedHotelRoom = this.bookedHotelRoom;
    save.equippedOutfitIdx = this.equippedOutfitIdx;
    saveViceSave(save);
  }

  private syncTotalProgress(): void {
    this.depositedCash = this.safeCash + (this.bankAccount.opened ? this.bankAccount.balance : 0);
    if (!this.taskCompleted && this.depositedCash >= this.targetCash) {
      this.taskCompleted = true;
      this.showNote('অভিনন্দন! লক্ষ্য পূরণ হয়েছে: ৳১,০০,০০০+ সঞ্চিত!');
    }
  }

  private spendFromAccountOrPocket(amount: number, label: string, source: 'shop' | 'hospital' | 'phone' | 'hotel'): boolean {
    if (this.bankAccount.opened && this.bankAccount.balance >= amount) {
      this.bankAccount.balance -= amount;
      this.bankAccount = pushTransaction(this.bankAccount, label, -amount, source);
      this.syncTotalProgress();
      this.persistViceSave();
      return true;
    }
    if (this.carriedCash >= amount) {
      this.carriedCash -= amount;
      this.persistViceSave();
      return true;
    }
    if (this.safeCash >= amount) {
      this.safeCash -= amount;
      this.syncTotalProgress();
      this.persistViceSave();
      return true;
    }
    this.showNote(`পর্যাপ্ত টাকা নেই! প্রয়োজন ${formatTaka(amount)} (ব্যাংক বা পকেট চেক করুন)`);
    return false;
  }

  private addPocketCash(amount: number, reason: string): number {
    const space = Math.max(0, this.pocketCap - this.carriedCash);
    if (space <= 0) {
      this.showNote(`পকেট ভর্তি! (সর্বোচ্চ ${formatTaka(this.pocketCap)}) আগে ব্যাংকে বা সিন্দুকে জমা দিন!`);
      return 0;
    }
    const gained = Math.min(amount, space);
    this.carriedCash += gained;
    if (gained < amount) {
      this.showNote(`${reason}: +${formatTaka(gained)} নেওয়া গেছে (পকেট ভর্তি! বাকি টাকা নিতে আগে জমা দিন)`);
    } else {
      this.showNote(`${reason}: +${formatTaka(gained)}`);
    }
    this.persistViceSave();
    return gained;
  }

  private clearEntities(): void {
    this.combatants.forEach((c) => this.scene.remove(c.rig.group));
    this.combatants = [];
    this.ambientNpcs.forEach((n) => this.scene.remove(n.rig.group));
    this.ambientNpcs = [];
    if (this.invitedNpc) {
      this.scene.remove(this.invitedNpc.rig.group);
      this.invitedNpc = null;
    }
    if (this.suiteShowerRig) {
      this.scene.remove(this.suiteShowerRig.group);
      this.suiteShowerRig = null;
    }
    if (this.morningRig) {
      this.scene.remove(this.morningRig.group);
      this.morningRig = null;
    }
    this.vehicles.forEach((v) => this.scene.remove(v.rig.group));
    this.vehicles = [];
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.loots.forEach((l) => this.scene.remove(l.mesh));
    this.loots = [];
    this.pings.forEach((p) => this.scene.remove(p.mesh));
    this.pings = [];
    this.sparks.forEach((s) => this.scene.remove(s.mesh));
    this.sparks = [];
    if (this.airdrop) {
      this.scene.remove(this.airdrop.rig.group);
      this.airdrop = null;
    }
    this.remoteAvatars.forEach((av) => {
      this.scene.remove(av.rig.group);
      this.scene.remove(av.nameSprite);
    });
    this.remoteAvatars.clear();
  }

  private spawnVehicles(): void {
    if (this.mapConfig.id === 'vice_city' && this.viceData) {
      this.viceData.vehicleSpawns.forEach((sp, i) => {
        const detailed = createDetailedVehicleRig(sp.kind, sp.paintHex);
        const y = sp.kind === 'boat' ? this.mapConfig.waterY + 0.15 : groundHeightAt(sp.x, sp.z, this.mapConfig);
        detailed.group.position.set(sp.x, y, sp.z);
        detailed.group.rotation.y = sp.yaw;
        this.scene.add(detailed.group);
        this.vehicles.push({
          id: i + 1,
          kind: sp.kind,
          rig: detailed,
          rotors: detailed.rotors,
          x: sp.x,
          y,
          z: sp.z,
          yaw: sp.yaw,
          speed: sp.aiTraffic ? 10 : 0,
          vy: 0,
          steer: 0,
          fuel: 100,
          hp: 100,
          driverId: null,
          aiTraffic: Boolean(sp.aiTraffic),
          trafficLoop: sp.trafficLoop ?? 0,
          trafficWpIndex: sp.trafficWpIndex ?? (i % Math.max(1, this.viceData!.trafficWaypoints.length)),
          cruiseSpeed: sp.cruiseSpeed ?? 10.5,
          knockVx: 0,
          knockVz: 0,
          jamTimer: 0,
          smokeTimer: 0,
          prevSpeed: sp.aiTraffic ? (sp.cruiseSpeed ?? 10) : 0,
        });
      });
      return;
    }
    const spots =
      this.mapConfig.id === 'alpine'
        ? [
            { x: 6, z: 42, yaw: 0, color: 0x3b6e9c },
            { x: -38, z: 26, yaw: Math.PI / 2, color: 0xc24336 },
            { x: 42, z: 26, yaw: -Math.PI / 2, color: 0x5c6850 },
            { x: -92, z: 62, yaw: 0, color: 0xd98a2b },
            { x: 92, z: 62, yaw: Math.PI, color: 0x4b5d69 },
            { x: 0, z: 102, yaw: Math.PI / 2, color: 0x8f7e58 },
            { x: 0, z: -108, yaw: Math.PI / 2, color: 0x5a6e66 },
            { x: -92, z: -108, yaw: 0, color: 0x735244 },
            { x: 92, z: -108, yaw: 0, color: 0x3b4d3e },
          ]
        : this.mapConfig.id === 'rooppur'
          ? [
              { x: -12, z: 36, yaw: 0, color: 0x1b6d48 },
              { x: -12, z: 112, yaw: Math.PI / 2, color: 0xd98a2b },
              { x: 84, z: 36, yaw: 0, color: 0x3b6e9c },
              { x: 84, z: 112, yaw: -Math.PI / 2, color: 0xc24336 },
              { x: -64, z: 112, yaw: Math.PI / 2, color: 0x5c6850 },
              { x: 12, z: -104, yaw: Math.PI / 2, color: 0x5a6e66 },
              { x: -12, z: -124, yaw: 0, color: 0x4b5d69 },
              { x: 84, z: -104, yaw: -Math.PI / 2, color: 0x8f7e58 },
              { x: 124, z: 112, yaw: Math.PI, color: 0x735244 },
            ]
        : this.mapConfig.id === 'desert'
          ? [
              { x: 6, z: 42, yaw: Math.PI / 2, color: 0xd98a2b },
              { x: -58, z: 42, yaw: Math.PI / 2, color: 0x8f7e58 },
              { x: 62, z: 42, yaw: -Math.PI / 2, color: 0x3b6e9c },
              { x: 0, z: 98, yaw: 0, color: 0xc24336 },
              { x: 0, z: -112, yaw: Math.PI / 2, color: 0x5a6e66 },
              { x: -90, z: -112, yaw: 0, color: 0x735244 },
              { x: 90, z: -112, yaw: 0, color: 0x54635d },
              { x: -12, z: 162, yaw: 0, color: 0x4b5d69 },
            ]
          : [
              { x: 6, z: 40, yaw: Math.PI / 2, color: 0x5c6850 },
              { x: 8, z: 86, yaw: 0, color: 0xc24336 },
              { x: -64, z: 40, yaw: Math.PI / 2, color: 0x8f7e58 },
              { x: 64, z: 40, yaw: -Math.PI / 2, color: 0x4b5d69 },
              { x: 0, z: -108, yaw: Math.PI / 2, color: 0xd98a2b },
              { x: -72, z: -108, yaw: Math.PI / 2, color: 0x5a6e66 },
              { x: 72, z: -108, yaw: -Math.PI / 2, color: 0x735244 },
              { x: -52, z: 118, yaw: Math.PI / 2, color: 0x3b4d3e },
              { x: 52, z: 118, yaw: -Math.PI / 2, color: 0x54635d },
            ];
    spots.forEach((sp, i) => {
      const rig = createVehicleMesh(sp.color);
      const y = groundHeightAt(sp.x, sp.z, this.mapConfig);
      rig.group.position.set(sp.x, y, sp.z);
      rig.group.rotation.y = sp.yaw;
      this.scene.add(rig.group);
      this.vehicles.push({
        id: i + 1,
        kind: 'jeep',
        rig,
        x: sp.x,
        y,
        z: sp.z,
        yaw: sp.yaw,
        speed: 0,
        vy: 0,
        steer: 0,
        fuel: 100,
        hp: 100,
        driverId: null,
      });
    });
  }

  private spawnViceCityNpcs(): void {
    if (this.mapConfig.id !== 'vice_city' || !this.viceData || this.isMultiplayer) return;
    const casualShirts = [0xd9534f, 0x3b82c4, 0x3ba87a, 0xe09f3e, 0xb85ca3, 0x546e7a, 0xe37b92, 0x5e72e4];
    const hairPalette = [0x1c1614, 0x2b1d16, 0x452b1d, 0x181718];
    const skinPalette = ['#deb190', '#cfa07c', '#e6be9e', '#be8c67'];
    let nid = 1;

    for (const sp of this.viceData.npcSpawns) {
      const isArmed = sp.role === 'guard' || sp.role === 'police';
      const shirtHex =
        sp.role === 'police'
          ? 0x1d4d82
          : sp.role === 'guard'
            ? 0x2b332e
            : sp.role === 'manager'
              ? 0x1e293b
              : sp.role === 'doctor'
                ? 0xf8fafc
                : sp.role === 'nurse'
                  ? 0x7dd3fc
                  : sp.role === 'patient'
                    ? 0x93c5fd
                    : casualShirts[nid % casualShirts.length];
      const pantsHex =
        sp.role === 'police'
          ? 0x162438
          : sp.role === 'doctor'
            ? 0x334155
            : sp.role === 'nurse'
              ? 0xe2e8f0
              : sp.gender === 'female'
                ? 0x2b3648
                : 0x252a32;
      const skinHex = skinPalette[nid % skinPalette.length];
      const hairHex = hairPalette[nid % hairPalette.length];

      const rig = createRealisticHumanMesh(shirtHex, false, {
        gender: sp.gender,
        armed: isArmed,
        showPack: false,
        hatStyle: sp.role === 'police' ? 'police_cap' : sp.role === 'guard' ? 'guard_cap' : 'none',
        uniformHex: shirtHex,
        pantsHex,
        skinHex,
        hairHex,
        facialHair: sp.gender === 'male' && sp.role !== 'guard' && sp.role !== 'doctor' && nid % 2 === 0,
      });
      rig.teamRing.visible = isArmed;
      const y = sp.y !== undefined ? sp.y : groundHeightAt(sp.x, sp.z, this.mapConfig);
      rig.group.position.set(sp.x, y, sp.z);
      rig.group.rotation.y = Math.random() * Math.PI * 2;
      this.scene.add(rig.group);

      this.ambientNpcs.push({
        id: nid++,
        rig,
        name: sp.name,
        gender: sp.gender,
        role: sp.role,
        skinHex,
        hairHex,
        x: sp.x,
        y,
        z: sp.z,
        yaw: rig.group.rotation.y,
        goalX: sp.x + (Math.random() - 0.5) * 28,
        goalZ: sp.z + (Math.random() - 0.5) * 28,
        hp: sp.role === 'police' || sp.role === 'guard' ? 110 : 75,
        alive: true,
        alerted: false,
        fireCooldown: Math.random() * 0.6,
        walkCycle: Math.random() * 6,
        waitTimer: Math.random() * 2.5,
      });
    }
  }

  private spawnLootDrops(): void {
    let id = 1;
    // Place real loot INSIDE every enterable building!
    this.interiorLootCoords.forEach((pt, idx) => {
      const kind: LootDrop['kind'] = idx % 3 === 0 ? 'armor' : idx % 3 === 1 ? 'meds' : 'ammo';
      const color = kind === 'armor' ? 0x3b6e9c : kind === 'meds' ? 0x4f9160 : 0xc99636;
      const mesh = createLootCrateMesh(color);
      mesh.position.set(pt.x, pt.y, pt.z);
      this.scene.add(mesh);
      this.loots.push({
        id: id++,
        mesh,
        x: pt.x,
        y: pt.y,
        z: pt.z,
        kind,
        label: pt.label,
        picked: false,
      });
    });

    // Extra outdoor roadside loot crates
    [
      { x: -4, z: 6, kind: 'ammo' as const, color: 0xc99636, label: 'অ্যামো বক্স (+৬০)' },
      { x: 10, z: 36, kind: 'meds' as const, color: 0x4f9160, label: 'মেডকিট ও ব্যান্ডেজ' },
    ].forEach((pt) => {
      const mesh = createLootCrateMesh(pt.color);
      const y = groundHeightAt(pt.x, pt.z, this.mapConfig);
      mesh.position.set(pt.x, y, pt.z);
      this.scene.add(mesh);
      this.loots.push({ id: id++, mesh, x: pt.x, y, z: pt.z, kind: pt.kind, label: pt.label, picked: false });
    });
  }

  private createCombatant(
    id: number,
    name: string,
    teamId: number,
    isPlayer: boolean,
    isAlly: boolean,
    x: number,
    z: number,
    weaponId: WeaponId,
  ): Combatant {
    const color = isPlayer ? CHARACTERS[this.characterId].uniformHex : isAlly ? 0x3a6e8c : 0x7a3a35;
    const rig = createSoldierMesh(color, isPlayer, isPlayer ? CHARACTERS[this.characterId] : undefined);
    const y = groundHeightAt(x, z, this.mapConfig);
    rig.group.position.set(x, y, z);
    this.scene.add(rig.group);
    return {
      id,
      name,
      teamId,
      isPlayer,
      isAlly,
      alive: true,
      rig,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      crouching: false,
      yaw: isPlayer ? 0 : Math.random() * Math.PI * 2,
      pitch: 0,
      hp: 100,
      maxHp: 100,
      armor: isPlayer ? 65 : 40,
      armorLevel: isPlayer ? 2 : 1,
      helmet: isPlayer ? 55 : 35,
      helmetLevel: isPlayer ? 2 : 1,
      isBleeding: false,
      bleedRate: 0,
      weaponId,
      mag: { ak47: 30, mp5: 32, m24: 6, m870: 6 },
      reserve: { ak47: 120, mp5: 128, m24: 24, m870: 30 },
      fireCooldown: 0,
      reloadTimer: 0,
      healTimer: 0,
      healKind: null,
      bandages: isPlayer ? 4 : 2,
      medkits: isPlayer ? 2 : 1,
      walkCycle: 0,
      inVehicleId: null,
      aiGoalX: x + (Math.random() - 0.5) * 45,
      aiGoalZ: z + (Math.random() - 0.5) * 45,
      aiTimer: 1 + Math.random() * 2,
      aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
      aiSkill: 0.46 + Math.random() * 0.4,
    };
  }

  private spawnCombatants(): void {
    const isVice = this.mapConfig.id === 'vice_city' && !this.isMultiplayer;
    const spawnX = isVice ? -34 : 0;
    const spawnZ = isVice ? 64 : 22;
    const player = this.createCombatant(1, 'আপনি (Host)', 0, true, false, spawnX, spawnZ, 'ak47');
    player.yaw = 0;
    this.combatants.push(player);

    if (isVice) {
      // Vice City is an open-world story map: no Battle Royale shrinking zone bots!
      this.practiceMode = true;
      this.totalAliveStart = 1;
      const savedVice = loadViceSave();
      if (savedVice) {
        player.x = savedVice.playerX;
        player.z = savedVice.playerZ;
        player.y = Math.max(this.mapConfig.waterY, groundHeightAt(player.x, player.z, this.mapConfig));
        player.yaw = savedVice.playerYaw;
        player.hp = THREE.MathUtils.clamp(savedVice.hp || 100, 25, player.maxHp);
        if (savedVice.weaponReserveAmmo) {
          player.reserve = { ...player.reserve, ...savedVice.weaponReserveAmmo };
        }
        if (savedVice.activeWeaponId) player.weaponId = savedVice.activeWeaponId;
      }
      if (player.rig.weaponGroup) player.rig.weaponGroup.visible = !this.weaponHolstered;
      if (this.equippedOutfitIdx !== null) {
        this.applySuiteOutfitSet(this.equippedOutfitIdx);
      }
      return;
    }

    const exactBots = Math.max(0, Math.min(30, Math.round(this.botCount)));
    const alliesNeeded = this.mode === 'squad' ? 2 : this.mode === 'duo' ? 1 : 0;
    // In Solo with 0 bots, spawn ZERO bots for pure free exploration / practice
    const totalAllies = this.phase === 'playing' && this.mode === 'solo' ? 0 : alliesNeeded;
    const totalEnemies = exactBots;

    let idCounter = 2;
    for (let i = 0; i < totalAllies; i++) {
      const sx = i === 0 ? -2.2 : 2.2;
      const sz = 23.6;
      const weapon = WEAPON_ORDER[i % WEAPON_ORDER.length];
      const ally = this.createCombatant(idCounter++, `স্কোয়াড-${i + 1}`, 0, false, true, sx, sz, weapon);
      ally.yaw = 0;
      this.combatants.push(ally);
    }

    let nextTeamId = 1;
    for (let i = 0; i < totalEnemies; i++) {
      const angle = (i / Math.max(1, totalEnemies)) * Math.PI * 2 + Math.random() * 0.35;
      const dist = 48 + Math.random() * (this.mapConfig.playableHalf * 0.65);
      let sx = Math.cos(angle) * dist;
      let sz = Math.sin(angle) * dist;
      const clamped = this.pushOutOfObstacles(sx, sz, 1.2);
      sx = clamped.x;
      sz = clamped.z;
      const weapon = WEAPON_ORDER[i % WEAPON_ORDER.length];
      const name = BOT_NAMES[i % BOT_NAMES.length];
      this.combatants.push(
        this.createCombatant(idCounter++, name, nextTeamId++, false, false, sx, sz, weapon),
      );
    }

    this.practiceMode = totalEnemies === 0;
    this.totalAliveStart = this.combatants.length;

    // Apply Vice City saved player state (position, ammo, holster, HP) cleanly
    if (this.mapConfig.id === 'vice_city' && !this.isMultiplayer) {
      const p = this.getPlayer();
      const saved = loadViceSave();
      if (p) {
        if (saved) {
          p.x = saved.playerX;
          p.z = saved.playerZ;
          p.y = Math.max(this.mapConfig.waterY, groundHeightAt(p.x, p.z, this.mapConfig));
          p.yaw = saved.playerYaw;
          p.hp = THREE.MathUtils.clamp(saved.hp || 100, 25, p.maxHp);
          if (saved.weaponReserveAmmo) {
            p.reserve = { ...p.reserve, ...saved.weaponReserveAmmo };
          }
          if (saved.activeWeaponId) p.weaponId = saved.activeWeaponId;
        }
        if (p.rig.weaponGroup) p.rig.weaponGroup.visible = !this.weaponHolstered;
      }
    }
  }

  public setMap(mapId: MapId): void {
    if (!this.initialized || this.mapConfig.id === mapId) return;
    this.rebuildWorld(mapId);
    this.showNote(`ম্যাপ পরিবর্তন হয়েছে: ${this.mapConfig.name} (${this.mapConfig.sizeLabel})`);
    this.emitHud();
  }

  public applySettings(next: GameSettings): void {
    this.settings = { ...next };
    this.audio.setVolume(next.volume);
    if (!this.isSoftwareGl) {
      const pr = next.graphics === 'low' ? 0.85 : next.graphics === 'high' ? Math.min(window.devicePixelRatio, 2) : Math.min(window.devicePixelRatio, 1.4);
      this.renderer.setPixelRatio(pr);
      this.renderer.shadowMap.enabled = next.graphics !== 'low';
    }
    const fogScale = next.graphics === 'low' ? 1.35 : next.graphics === 'high' ? 0.82 : 1.0;
    this.scene.fog = new THREE.FogExp2(this.mapConfig.fogHex, this.mapConfig.fogDensity * fogScale);
    if (this.initialized) this.emitHud();
  }

  public setCharacter(id: CharacterId): void {
    this.characterId = id;
    const skin = CHARACTERS[id];
    const p = this.getPlayer();
    if (p) {
      p.rig.uniformMat.color.setHex(skin.uniformHex);
      p.rig.armorMat.color.setHex(skin.armorHex);
      p.rig.accentMat.color.setHex(skin.visorHex);
      p.rig.packMat.color.setHex(skin.packHex);
    }
    if (!this.initialized) return;
    this.showNote(`ক্যারেক্টার পরিবর্তিত: ${skin.name}`);
    this.emitHud();
  }

  public setMode(mode: GameMode): void {
    this.mode = mode;
    if (!this.initialized) return;
    if (this.phase === 'lobby') this.spawnInitialShowcase();
    this.emitHud();
  }

  public setBotCount(count: number): void {
    this.botCount = Math.max(0, Math.min(30, Math.round(count)));
    if (!this.initialized) return;
    if (this.phase === 'lobby') this.spawnInitialShowcase();
    this.emitHud();
  }

  public startMatch(): void {
    if (!this.initialized) return;
    this.audio.unlock();
    this.phase = 'playing';
    this.resetZoneForMap();
    this.airdropTimer = 14;
    this.elapsedMatch = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.damageBlocked = 0;
    this.distanceTraveled = 0;
    this.killFeed = [];
    this.summary = null;
    this.recoilPitchOffset = 0;
    this.recoilYawOffset = 0;
    this.hitFlash = 0;
    this.killFlash = 0;
    this.damageVignette = 0;
    this.spawnInitialShowcase();
    const isVice = this.mapConfig.id === 'vice_city' && !this.isMultiplayer;
    this.showNote(
      isVice
        ? 'টাস্ক-১: কেন্দ্রীয় ব্যাংক থেকে ৳১,০০,০০০ সংগ্রহ করে নিজের বাড়ি বা ব্যাংকে জমা দিন!'
        : this.practiceMode
          ? `${this.mapConfig.name} — একা প্র্যাকটিস মোড (০ বট): রাস্তা, বিল্ডিং, লুট ও গাড়ি পরীক্ষা করুন!`
          : `${this.mapConfig.name} — ${this.botCount} জন বটের সাথে ম্যাচ শুরু হয়েছে, বিল্ডিংয়ে লুট নিন!`,
    );
    this.emitHud();
  }

  public returnToLobby(): void {
    this.phase = 'lobby';
    this.isMultiplayer = false;
    this.respawnTimer = 0;
    this.remoteAvatars.forEach((av) => {
      this.scene.remove(av.rig.group);
      this.scene.remove(av.nameSprite);
    });
    this.remoteAvatars.clear();
    this.audio.updateVehicleEngine(false, 0);
    this.audio.updateSiren(false, 1, false);
    this.audio.updateAmbience(false, { indoors: false, rainIntensity: 0, inWater: false, speedRatio: 0 });
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.emitHud();
  }

  public setMultiplayerClient(mp: MultiplayerClient | null): void {
    this.mp = mp;
  }

  private makeNameSprite(name: string, isAlly: boolean): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 52;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = isAlly ? 'rgba(30, 74, 128, 0.88)' : 'rgba(138, 34, 30, 0.88)';
    ctx.fillRect(10, 6, 236, 40);
    ctx.strokeStyle = isAlly ? '#6fb3ff' : '#ff7b70';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 6, 236, 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 14), 128, 27);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(2.4, 0.48, 1);
    return sp;
  }

  public startMultiplayerMatch(opts: {
    mapId: MapId;
    localTeam: TeamId;
    includeBots: boolean;
    targetKills: number;
    spawn: { x: number; z: number; yaw: number };
  }): void {
    this.audio.unlock();
    this.isMultiplayer = true;
    this.localTeam = opts.localTeam;
    this.mpIncludeBots = opts.includeBots;
    this.mpTargetKills = opts.targetKills;
    this.teamBlueScore = 0;
    this.teamRedScore = 0;
    this.respawnTimer = 0;
    this.practiceMode = true; // no shrinking storm in 2-team custom deathmatch
    if (this.mapConfig.id !== opts.mapId) {
      this.rebuildWorld(opts.mapId);
    }
    this.phase = 'playing';
    this.botCount = opts.includeBots ? 6 : 0;
    this.elapsedMatch = 0;
    this.kills = 0;
    this.headshots = 0;
    this.damageDealt = 0;
    this.damageBlocked = 0;
    this.distanceTraveled = 0;
    this.killFeed = [];
    this.summary = null;
    this.clearEntities();
    this.spawnVehicles();
    this.spawnLootDrops();

    const p = this.createCombatant(1, 'আপনি', opts.localTeam, true, false, opts.spawn.x, opts.spawn.z, 'ak47');
    p.yaw = opts.spawn.yaw;
    p.y = getSurfaceHeightAt(p.x, p.z, 3, this.mapConfig);
    this.combatants.push(p);

    if (opts.includeBots) {
      let idC = 100;
      for (let i = 0; i < 6; i++) {
        const bTeam: TeamId = i % 2 === 0 ? 0 : 1;
        const bx = (i - 2.5) * 14;
        const bz = bTeam === 0 ? 80 : -80;
        const isAlly = bTeam === opts.localTeam;
        this.combatants.push(this.createCombatant(idC++, BOT_NAMES[i % BOT_NAMES.length], bTeam, false, isAlly, bx, bz, WEAPON_ORDER[i % WEAPON_ORDER.length]));
      }
    }
    this.showNote(`${this.mapConfig.name} — কাস্টম ২-দল ম্যাচ শুরু! (${opts.localTeam === 0 ? 'টিম নীল' : 'টিম লাল'})`);
    this.emitHud();
  }

  public updateRemotePlayer(st: RemotePlayerUpdate): void {
    if (!this.isMultiplayer) return;
    let av = this.remoteAvatars.get(st.id);
    if (!av) {
      const isAlly = st.team === this.localTeam;
      const skin = CHARACTERS[st.characterId] ?? CHARACTERS.desert_fox;
      const rig = createSoldierMesh(isAlly ? 0x3b82f6 : 0xdc4c3e, false, {
        uniformHex: isAlly ? 0x245c9e : 0x9e2c26,
        armorHex: skin.armorHex,
        visorHex: isAlly ? 0x7dd3fc : 0xff8a7a,
        packHex: skin.packHex,
      });
      const nameSprite = this.makeNameSprite(st.name, isAlly);
      rig.group.position.set(st.x, st.y, st.z);
      nameSprite.position.set(st.x, st.y + 2.55, st.z);
      this.scene.add(rig.group);
      this.scene.add(nameSprite);
      av = {
        rig,
        nameSprite,
        x: st.x,
        y: st.y,
        z: st.z,
        tx: st.x,
        ty: st.y,
        tz: st.z,
        yaw: st.yaw,
        tyaw: st.yaw,
        team: st.team,
        name: st.name,
        alive: st.alive,
        walkCycle: 0,
        inVehicle: st.inVehicle,
      };
      this.remoteAvatars.set(st.id, av);
    }
    av.tx = st.x;
    av.ty = st.y;
    av.tz = st.z;
    av.tyaw = st.yaw;
    av.alive = st.alive;
    av.inVehicle = st.inVehicle;
    av.rig.group.visible = st.alive && !st.inVehicle;
    av.nameSprite.visible = st.alive;
    av.rig.group.scale.y = st.crouching ? 0.78 : 1.0;
  }

  public removeRemotePlayer(id: string): void {
    const av = this.remoteAvatars.get(id);
    if (!av) return;
    this.scene.remove(av.rig.group);
    this.scene.remove(av.nameSprite);
    this.remoteAvatars.delete(id);
  }

  public spawnRemoteTracer(data: {
    id: string;
    x: number;
    y: number;
    z: number;
    dx: number;
    dy: number;
    dz: number;
    weaponId: WeaponId;
  }): void {
    const def = WEAPONS[data.weaponId] ?? WEAPONS.ak47;
    const p = this.getPlayer();
    const dist = p ? Math.hypot(data.x - p.x, data.z - p.z) : 0;
    this.audio.playGunshot(data.weaponId, THREE.MathUtils.clamp(dist / 150, 0, 1));
    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMatEnemy);
    mesh.position.set(data.x, data.y, data.z);
    _vecB.set(data.x + data.dx, data.y + data.dy, data.z + data.dz);
    mesh.lookAt(_vecB);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      x: data.x,
      y: data.y,
      z: data.z,
      vx: data.dx * def.bulletSpeed,
      vy: data.dy * def.bulletSpeed,
      vz: data.dz * def.bulletSpeed,
      life: def.range / def.bulletSpeed,
      ownerId: -999,
      ownerTeam: this.localTeam, // visual only; server handles authoritative hit!
      weaponId: data.weaponId,
    });
  }

  public handleLocalHit(hp: number, fromName: string, isHeadshot: boolean): void {
    const p = this.getPlayer();
    if (!p) return;
    p.hp = hp;
    this.damageVignette = Math.min(1, this.damageVignette + (isHeadshot ? 0.85 : 0.55));
    this.audio.playDamageTaken();
    if (hp <= 0) {
      p.alive = false;
      p.rig.group.visible = false;
      this.respawnTimer = 3.5;
      this.showNote(`${fromName} আপনাকে এলিমিনেট করেছেন! ৩.৫ সেকেন্ডে রিস্পন...`);
    }
    this.emitHud();
  }

  public handleRemoteKill(data: {
    killerId: string;
    killerName: string;
    killerTeam: TeamId;
    victimId: string;
    victimName: string;
    weaponId: WeaponId;
    isHeadshot: boolean;
    teamBlueScore: number;
    teamRedScore: number;
  }): void {
    this.teamBlueScore = data.teamBlueScore;
    this.teamRedScore = data.teamRedScore;
    const iKilled = this.mp?.playerId === data.killerId;
    const iDied = this.mp?.playerId === data.victimId;
    if (iKilled) {
      this.kills += 1;
      if (data.isHeadshot) this.headshots += 1;
      this.killFlash = 1;
      this.showNote(`এলিমিনেট: ${data.victimName}${data.isHeadshot ? ' (হেডশট)' : ''}`);
    }
    this.killFeed.unshift({
      id: this.nextId++,
      killer: data.killerName,
      victim: data.victimName,
      weapon: WEAPONS[data.weaponId]?.name ?? data.weaponId,
      isHeadshot: data.isHeadshot,
      isPlayerInvolved: iKilled || iDied,
    });
    if (this.killFeed.length > 5) this.killFeed.pop();
    this.emitHud();
  }

  public handleRemoteRespawn(id: string, spawn: { x: number; z: number; yaw: number }): void {
    if (this.mp?.playerId === id) {
      const p = this.getPlayer();
      if (p) {
        p.alive = true;
        p.hp = p.maxHp;
        p.x = spawn.x;
        p.z = spawn.z;
        p.y = getSurfaceHeightAt(p.x, p.z, 3, this.mapConfig);
        p.yaw = spawn.yaw;
        p.inVehicleId = null;
        p.rig.group.visible = true;
        this.respawnTimer = 0;
        this.showNote('আপনি আবার রিস্পন হয়েছেন — যুদ্ধ চালিয়ে যান!');
      }
    } else {
      const av = this.remoteAvatars.get(id);
      if (av) {
        av.alive = true;
        av.x = spawn.x;
        av.tx = spawn.x;
        av.z = spawn.z;
        av.tz = spawn.z;
        av.ty = getSurfaceHeightAt(spawn.x, spawn.z, 3, this.mapConfig);
        av.rig.group.visible = true;
        av.nameSprite.visible = true;
      }
    }
    this.emitHud();
  }

  public handleMultiplayerMatchEnd(winnerTeam: TeamId): void {
    const won = winnerTeam === this.localTeam;
    this.phase = won ? 'victory' : 'eliminated';
    this.summary = {
      won,
      placement: won ? 1 : 2,
      totalAliveStart: Math.max(2, this.remoteAvatars.size + 1),
      kills: this.kills,
      headshots: this.headshots,
      damageDealt: this.damageDealt,
      damageBlocked: this.damageBlocked,
      survivalSeconds: Math.round(this.elapsedMatch),
      distanceTraveled: Math.round(this.distanceTraveled),
    };
    this.audio.updateVehicleEngine(false, 0);
    this.audio.updateSiren(false, 1, false);
    this.audio.updateAmbience(false, { indoors: false, rainIntensity: 0, inWater: false, speedRatio: 0 });
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.audio.updateVehicleEngine(false, 0);
      this.audio.updateSiren(false, 1, false);
      this.audio.updateAmbience(false, { indoors: false, rainIntensity: 0, inWater: false, speedRatio: 0 });
      this.keys.clear();
      this.mouseDown = false;
      this.rightMouseDown = false;
    }
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public selectWeapon(id: WeaponId): void {
    const p = this.getPlayer();
    if (!p || !p.alive) return;
    if (this.mapConfig.id === 'vice_city' && !this.isMultiplayer) {
      if (!this.ownedWeaponTiers[id]) {
        this.showNote('এই অস্ত্রটি আগে গান শপ থেকে কিনে নিন!');
        return;
      }
      this.weaponHolstered = false;
      if (p.rig.weaponGroup) p.rig.weaponGroup.visible = true;
    }
    if (p.weaponId === id) {
      this.emitHud();
      return;
    }
    p.weaponId = id;
    p.reloadTimer = 0;
    this.audio.playReloadClick();
    this.emitHud();
  }

  public toggleHolster(): void {
    const p = this.getPlayer();
    if (!p || !p.alive) return;
    this.weaponHolstered = !this.weaponHolstered;
    if (p.rig.weaponGroup) p.rig.weaponGroup.visible = !this.weaponHolstered;
    this.showNote(this.weaponHolstered ? 'অস্ত্র খাপে রাখা হয়েছে — এখন হাত খালি' : `হাতে নেওয়া হয়েছে: ${WEAPONS[p.weaponId].name}`);
    this.persistViceSave();
    this.emitHud();
  }

  public setPhoneOpen(open: boolean): void {
    if (open && this.ownedPhoneTier <= 0) {
      this.showNote('প্রথমে মোবাইল শপ থেকে একটি ফোন কিনুন!');
      return;
    }
    this.phoneOpen = open;
    if (open && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.emitHud();
  }

  public closeViceModal(): void {
    this.activeModal = null;
    this.emitHud();
  }

  public bookHotelSuite(roomNo: string): boolean {
    if (!this.viceData) return false;
    const suite = this.viceData.hotelSuites.find((s) => s.roomNo === roomNo);
    if (!suite) return false;
    if (this.bookedHotelRoom === roomNo) {
      this.showNote(`রুম ${roomNo} ইতিমধ্যেই আপনার নামে বুক করা আছে!`);
      return false;
    }
    if (!this.spendFromAccountOrPocket(suite.price, `৫-স্টার হোটেল বুকিং: রুম ${suite.roomNo}`, 'hotel')) {
      return false;
    }
    this.bookedHotelRoom = suite.roomNo;
    this.activeModal = null;
    this.persistViceSave();
    this.audio.playHealComplete();
    this.showNote(`রুম ${suite.roomNo} (${suite.label}) বুক হয়েছে! লিফট দিয়ে ${suite.floor} তলায় যান।`);
    this.emitHud();
    return true;
  }

  public selectHotelFloor(floor: number): void {
    const p = this.getPlayer();
    if (!p || !this.viceData) return;
    const idx = THREE.MathUtils.clamp(Math.round(floor) - 1, 0, this.viceData.hotelFloorYs.length - 1);
    const targetY = this.viceData.hotelFloorYs[idx];
    const el = this.viceData.hotelElevatorPos;
    p.x = el.x;
    p.y = targetY;
    p.z = el.z;
    p.vy = 0;
    p.grounded = true;
    p.rig.group.position.set(p.x, p.y, p.z);
    this.hotelElevatorFloor = idx + 1;
    this.activeModal = null;
    this.audio.playReloadClick();
    const floorNames = ['১ম তলা — গ্র্যান্ড লবি', '২য় তলা — স্ট্যান্ডার্ড স্যুইট', '৩য় তলা — ডিলাক্স স্যুইট', '৪র্থ তলা — রয়্যাল ভিআইপি', '৫ম তলা — রুফটপ স্কাই-পুল'];
    this.showNote(`লিফট থেমেছে: ${floorNames[idx] ?? `${idx + 1} তলা`}`);
    this.emitHud();
  }

  private getCurrentHotelFloor(x: number, y: number, z: number): number | null {
    if (!this.viceData) return null;
    const hc = this.viceData.hotelCenter;
    if (Math.abs(x - hc.x) > 15.5 || Math.abs(z - hc.z) > 11.5) return null;
    let bestFloor = 1;
    let bestDiff = 999;
    this.viceData.hotelFloorYs.forEach((fy, i) => {
      const d = Math.abs(y - fy);
      if (d < bestDiff) {
        bestDiff = d;
        bestFloor = i + 1;
      }
    });
    return bestFloor;
  }

  public openBankAccount(name: string, pin: string, initialDeposit: number): boolean {
    const cleanName = name.trim();
    const cleanPin = pin.replace(/\D/g, '').slice(0, 4);
    if (cleanName.length < 2) {
      this.showNote('অনুগ্রহ করে সঠিক নাম লিখুন');
      return false;
    }
    if (cleanPin.length !== 4) {
      this.showNote('৪ সংখ্যার একটি PIN সেট করুন');
      return false;
    }
    const dep = Math.max(0, Math.min(Math.round(initialDeposit), this.carriedCash));
    const accNo = generateAccountNumber();
    this.carriedCash -= dep;
    this.bankAccount = {
      opened: true,
      accountName: cleanName,
      accountNumber: accNo,
      pin: cleanPin,
      balance: dep,
      cardLast4: accNo.slice(-4),
      transactions: [],
    };
    if (dep > 0) {
      this.bankAccount = pushTransaction(this.bankAccount, 'প্রাথমিক জমা (ব্যাংক)', dep, 'bank');
    }
    this.syncTotalProgress();
    this.persistViceSave();
    this.audio.playHealComplete();
    this.showNote(`অভিনন্দন! ব্যাংক অ্যাকাউন্ট চালু হয়েছে (${accNo})`);
    this.emitHud();
    return true;
  }

  public bankDeposit(amount: number, source: 'bank' | 'atm' = 'bank'): boolean {
    if (!this.bankAccount.opened) {
      this.showNote('আগে ব্যাংক অফিসারের কাছ থেকে অ্যাকাউন্ট খুলুন!');
      return false;
    }
    const amt = Math.min(Math.round(amount), this.carriedCash);
    if (amt <= 0) {
      this.showNote('পকেটে জমা দেওয়ার মতো টাকা নেই');
      return false;
    }
    this.carriedCash -= amt;
    this.bankAccount.balance += amt;
    this.bankAccount = pushTransaction(
      this.bankAccount,
      source === 'atm' ? 'এটিএম জমা' : 'ব্যাংক কাউন্টার জমা',
      amt,
      source,
    );
    this.syncTotalProgress();
    this.persistViceSave();
    this.audio.playHealComplete();
    this.showNote(`${formatTaka(amt)} ব্যাংকে জমা হয়েছে!`);
    this.emitHud();
    return true;
  }

  public bankWithdraw(amount: number, pin?: string): boolean {
    if (!this.bankAccount.opened) return false;
    if (pin !== undefined && pin !== this.bankAccount.pin) {
      this.showNote('ভুল PIN নম্বর!');
      return false;
    }
    const space = Math.max(0, this.pocketCap - this.carriedCash);
    if (space <= 0) {
      this.showNote(`পকেট ভর্তি! (সর্বোচ্চ ${formatTaka(this.pocketCap)})`);
      return false;
    }
    const amt = Math.min(Math.round(amount), this.bankAccount.balance, space);
    if (amt <= 0) {
      this.showNote('ব্যাংকে পর্যাপ্ত ব্যালেন্স নেই');
      return false;
    }
    this.bankAccount.balance -= amt;
    this.carriedCash += amt;
    this.bankAccount = pushTransaction(this.bankAccount, 'এটিএম উত্তোলন', -amt, 'atm');
    this.syncTotalProgress();
    this.persistViceSave();
    this.audio.playReloadClick();
    this.showNote(`${formatTaka(amt)} পকেটে উত্তোলন হয়েছে`);
    this.emitHud();
    return true;
  }

  public safeDeposit(amount: number): boolean {
    const amt = Math.min(Math.round(amount), this.carriedCash);
    if (amt <= 0) {
      this.showNote('পকেটে জমা দেওয়ার মতো টাকা নেই');
      return false;
    }
    this.carriedCash -= amt;
    this.safeCash += amt;
    this.syncTotalProgress();
    this.persistViceSave();
    this.audio.playHealComplete();
    this.showNote(`বাড়ির সিন্দুকে ${formatTaka(amt)} নিরাপদে জমা হয়েছে!`);
    this.emitHud();
    return true;
  }

  public safeWithdraw(amount: number): boolean {
    const space = Math.max(0, this.pocketCap - this.carriedCash);
    if (space <= 0) {
      this.showNote(`পকেট ভর্তি! (সর্বোচ্চ ${formatTaka(this.pocketCap)})`);
      return false;
    }
    const amt = Math.min(Math.round(amount), this.safeCash, space);
    if (amt <= 0) {
      this.showNote('সিন্দুকে পর্যাপ্ত টাকা নেই');
      return false;
    }
    this.safeCash -= amt;
    this.carriedCash += amt;
    this.syncTotalProgress();
    this.persistViceSave();
    this.showNote(`সিন্দুক থেকে ${formatTaka(amt)} নেওয়া হয়েছে`);
    this.emitHud();
    return true;
  }

  public buyPhone(tier: number): boolean {
    const def = PHONE_CATALOG.find((x) => x.tier === tier);
    if (!def) return false;
    if (this.ownedPhoneTier >= tier) {
      this.showNote('এই ফোন বা এর চেয়ে উন্নত মডেল ইতিমধ্যে আপনার কাছে আছে');
      return false;
    }
    if (!this.spendFromAccountOrPocket(def.price, `মোবাইল: ${def.name}`, 'shop')) return false;
    this.ownedPhoneTier = tier;
    this.audio.playHealComplete();
    this.showNote(`${def.name} কেনা হয়েছে! এখন 'ফোন' বাটন দিয়ে কল ও ব্যাংকিং করুন।`);
    this.persistViceSave();
    this.emitHud();
    return true;
  }

  public buyWalletUpgrade(level: number): boolean {
    const def = WALLET_UPGRADES.find((w) => w.level === level);
    if (!def || this.walletLevel >= level) return false;
    if (!this.spendFromAccountOrPocket(def.price, `ওয়ালেট আপগ্রেড: ${def.label}`, 'shop')) return false;
    this.walletLevel = level;
    this.pocketCap = def.cap;
    this.audio.playHealComplete();
    this.showNote(`পকেট লিমিট বেড়ে এখন ${formatTaka(def.cap)}!`);
    this.persistViceSave();
    this.emitHud();
    return true;
  }

  public buyGun(weaponId: WeaponId, tier: GunBrandTier): boolean {
    const item = getGunItem(weaponId, tier);
    if (!item) return false;
    const owned = this.ownedWeaponTiers[weaponId] ?? 0;
    if (owned >= tier) {
      this.selectWeapon(weaponId);
      return true;
    }
    if (!this.spendFromAccountOrPocket(item.price, `অস্ত্র: ${item.name}`, 'shop')) return false;
    this.ownedWeaponTiers[weaponId] = tier;
    const p = this.getPlayer();
    if (p) {
      p.reserve[weaponId] += item.ammoBundleQty;
      p.weaponId = weaponId;
      this.weaponHolstered = false;
      if (p.rig.weaponGroup) p.rig.weaponGroup.visible = true;
    }
    this.audio.playHealComplete();
    this.showNote(`${item.name} (${item.qualityLabel}) কেনা হয়েছে!`);
    this.persistViceSave();
    this.emitHud();
    return true;
  }

  public buyAmmo(weaponId: WeaponId): boolean {
    const ownedTier = this.ownedWeaponTiers[weaponId] ?? 1;
    const item = getGunItem(weaponId, ownedTier) ?? GUN_CATALOG.find((g) => g.weaponId === weaponId);
    if (!item) return false;
    if (!this.spendFromAccountOrPocket(item.ammoBundlePrice, `গুলি: ${item.name}`, 'shop')) return false;
    const p = this.getPlayer();
    if (p) p.reserve[weaponId] += item.ammoBundleQty;
    this.audio.playReloadClick();
    this.showNote(`+${item.ammoBundleQty} গুলি যোগ হয়েছে (${WEAPONS[weaponId].name})`);
    this.persistViceSave();
    this.emitHud();
    return true;
  }

  public getHospitalBillCost(): number {
    const base = HOSPITAL_HEAL_BASE_COST + Math.round(this.injuryPct * 6);
    return this.ownedPhoneTier >= 4 ? Math.round(base * 0.8) : base;
  }

  public healAtHospital(): boolean {
    const p = this.getPlayer();
    if (!p) return false;
    const cost = this.getHospitalBillCost();
    if (!this.spendFromAccountOrPocket(cost, 'হাসপাতাল চিকিৎসা বিল', 'hospital')) return false;
    p.hp = p.maxHp;
    p.isBleeding = false;
    p.bleedRate = 0;
    this.injuryPct = 0;
    this.frustrationPct = Math.max(0, this.frustrationPct - 40);
    this.energyPct = Math.min(100, this.energyPct + 35);
    this.audio.playHealComplete();
    this.showNote(`চিকিৎসা সম্পন্ন! (${formatTaka(cost)}) সব গভীর ইনজুরি সেরে গেছে।`);
    this.activeModal = null;
    this.persistViceSave();
    this.emitHud();
    return true;
  }

  public callEmergencyService(service: 'ambulance' | 'police' | 'bank'): void {
    const p = this.getPlayer();
    if (!p || !this.viceData) return;
    if (service === 'bank') {
      const bal = this.bankAccount.opened ? formatTaka(this.bankAccount.balance) : 'অ্যাকাউন্ট খোলা হয়নি';
      this.showNote(`ব্যাংক হেল্পলাইন: ব্যালেন্স ${bal} | সিন্দুক ${formatTaka(this.safeCash)}`);
      return;
    }
    if (service === 'police') {
      if (this.wantedStars === 0 && this.pickpocketChaseSec > 0) {
        let cleared = false;
        for (const n of this.ambientNpcs) {
          if (n.hostile && (n.chaseTimer ?? 0) > 0) {
            n.hostile = false;
            n.alerted = false;
            n.chaseTimer = 0;
            n.rig.rightArm.rotation.x = 0;
            cleared = true;
          }
        }
        this.pickpocketChaseSec = 0;
        this.pickpocketChaserName = null;
        this.pickpocketDoorBlocked = false;
        if (cleared) {
          this.audio.playAirdropHorn();
          this.showNote('পুলিশের সাইরেন শুনে ধাওয়াকারীরা পালিয়ে গেছে!');
          this.phoneOpen = false;
          this.emitHud();
          return;
        }
      }
      this.showNote('পুলিশ কন্ট্রোল রুম: আপনার লোকেশন নথিভুক্ত হয়েছে। শান্ত থাকুন।');
      return;
    }
    if (AMBULANCE_CALL_FEE > 0 && (this.bankAccount.balance >= AMBULANCE_CALL_FEE || this.carriedCash >= AMBULANCE_CALL_FEE)) {
      this.spendFromAccountOrPocket(AMBULANCE_CALL_FEE, 'অ্যাম্বুলেন্স সার্ভিস কল', 'phone');
    }
    this.dispatchAmbulanceTo(p.x, p.z);
    this.phoneOpen = false;
    this.emitHud();
  }

  private dispatchAmbulanceTo(tx: number, tz: number): void {
    const amb = this.vehicles.find((v) => v.kind === 'ambulance' && v.driverId === null);
    if (!amb) {
      this.showNote('সব অ্যাম্বুলেন্স এখন ব্যস্ত — কিছুক্ষণ পর চেষ্টা করুন');
      return;
    }
    this.rescueAmbulanceId = amb.id;
    this.ambulanceActive = true;
    amb.aiTraffic = false;
    const dist = Math.hypot(amb.x - tx, amb.z - tz);
    if (dist > 95) {
      const ang = Math.atan2(amb.z - tz, amb.x - tx);
      amb.x = tx + Math.cos(ang) * 48;
      amb.z = tz + Math.sin(ang) * 48;
      amb.y = groundHeightAt(amb.x, amb.z, this.mapConfig);
    }
    this.audio.playAirdropHorn();
    this.showNote('অ্যাম্বুলেন্স সাইরেন বাজিয়ে আপনার লোকেশনে আসছে!');
  }

  private createDefaultCompanionInvite(lastIds: string[] = []): CompanionInviteSnapshot {
    const first = COMPANION_PROFILES[0];
    return {
      phase: 'idle',
      companionId: first.id,
      companionName: first.name,
      styleLabel: first.styleLabel,
      askingPrice: first.askPrice,
      minAcceptPrice: first.minAcceptPrice,
      agreedPrice: null,
      haggleRounds: 0,
      paid: false,
      paymentMethod: null,
      targetKind: 'house_front',
      targetSuiteNo: null,
      distanceM: 0,
      chat: [],
      lastCompanionIds: lastIds,
    };
  }

  private pushCompanionChat(sender: CompanionChatMsg['sender'], text: string): void {
    this.companionInvite.chat = [
      ...this.companionInvite.chat,
      { id: this.inviteChatSeq++, sender, text, ts: Date.now() },
    ].slice(-24);
  }

  private getDefaultTargetForPlayer(): { kind: CompanionTargetDoor; suiteNo: string | null } {
    const p = this.getPlayer();
    if (p && this.viceData && this.bookedHotelRoom) {
      const hc = this.viceData.hotelCenter;
      if (this.getCurrentHotelFloor(p.x, p.y, p.z) !== null || Math.hypot(p.x - hc.x, p.z - hc.z) < 28) {
        return { kind: 'hotel_suite', suiteNo: this.bookedHotelRoom };
      }
    }
    if (p && this.viceData) {
      const bd = this.viceData.safeHouseBackDoorPos;
      if (Math.hypot(p.x - bd.x, p.z - bd.z) < 9.5) {
        return { kind: 'house_back', suiteNo: null };
      }
    }
    return { kind: 'house_front', suiteNo: null };
  }

  private getCompanionDestinationCoords(kind: CompanionTargetDoor, suiteNo: string | null): {
    waitPos: { x: number; y: number; z: number };
    insidePos: { x: number; y: number; z: number };
    doorId: number | null;
    label: string;
  } | null {
    if (!this.viceData) return null;
    const sh = this.viceData.safeHousePos;
    if (kind === 'hotel_suite' && suiteNo) {
      const suite = this.viceData.hotelSuites.find((s) => s.roomNo === suiteNo);
      const door = suite ? this.doors.find((d) => d.id === suite.doorId) : undefined;
      if (suite && door) {
        return {
          waitPos: { x: door.x + 1.0, y: suite.floorY, z: this.viceData.hotelCenter.z },
          insidePos: { x: suite.centerX - 0.5, y: suite.floorY, z: suite.centerZ },
          doorId: suite.doorId,
          label: `৫-স্টার হোটেল স্যুইট ${suite.roomNo}`,
        };
      }
    }
    if (kind === 'house_back') {
      return {
        waitPos: { x: -59.3, y: sh.y, z: 70.6 },
        insidePos: { x: -59.6, y: sh.y, z: 74.4 },
        doorId: this.viceData.safeHouseBackDoorId,
        label: 'বাড়ির পেছনের ২য় দরজা',
      };
    }
    return {
      waitPos: { x: -68.0, y: sh.y, z: 89.3 },
      insidePos: { x: -68.8, y: sh.y, z: 84.8 },
      doorId: this.viceData.safeHouseDoorId,
      label: 'বাড়ির সামনের দরজা',
    };
  }

  private isPlayerAtCompanionDest(player: Combatant, kind: CompanionTargetDoor, suiteNo: string | null): boolean {
    if (!this.viceData) return false;
    if (kind === 'hotel_suite' && suiteNo) {
      const suite = this.viceData.hotelSuites.find((s) => s.roomNo === suiteNo);
      if (!suite) return false;
      const hc = this.viceData.hotelCenter;
      return Math.abs(player.x - hc.x) < 18 && Math.abs(player.z - hc.z) < 14 && Math.abs(player.y - suite.floorY) < 4.5;
    }
    return Math.hypot(player.x - (-68), player.z - 80) < 17;
  }

  public resetCompanionInvite(): void {
    const keepRecent = [...this.companionInvite.lastCompanionIds];
    if (this.invitedNpc) {
      this.scene.remove(this.invitedNpc.rig.group);
      this.invitedNpc = null;
    }
    this.inviteKnockCooldown = 0;
    this.inviteOldWaitTimer = 0;
    this.inviteOrigDest = null;
    this.companionInvite = this.createDefaultCompanionInvite(keepRecent);
    this.emitHud();
  }

  public startCompanionCall(requestedId?: string): void {
    if (this.ownedPhoneTier <= 0) {
      this.showNote('আগে মোবাইল শপ থেকে ফোন কিনুন!');
      return;
    }
    if (this.invitedNpc) {
      this.scene.remove(this.invitedNpc.rig.group);
      this.invitedNpc = null;
    }
    const chosenId =
      !requestedId || requestedId === 'random'
        ? pickFreshCompanionId(this.companionInvite.lastCompanionIds)
        : requestedId;
    const profile: CompanionProfile =
      COMPANION_PROFILES.find((c) => c.id === chosenId) ?? COMPANION_PROFILES[0];
    const defDest = this.getDefaultTargetForPlayer();
    const destInfo = this.getCompanionDestinationCoords(defDest.kind, defDest.suiteNo);
    const recent = [...this.companionInvite.lastCompanionIds];

    this.companionInvite = {
      phase: 'negotiating',
      companionId: profile.id,
      companionName: profile.name,
      styleLabel: profile.styleLabel,
      askingPrice: profile.askPrice,
      minAcceptPrice: profile.minAcceptPrice,
      agreedPrice: null,
      haggleRounds: 0,
      paid: false,
      paymentMethod: null,
      targetKind: defDest.kind,
      targetSuiteNo: defDest.suiteNo,
      distanceM: 0,
      chat: [],
      lastCompanionIds: recent,
    };
    const destText = destInfo?.label ?? 'আমার বাসায়';
    this.pushCompanionChat('player', `হ্যালো ${profile.name}, ফ্রি আছো? এখন ${destText}-এ আসতে পারবে?`);
    this.pushCompanionChat(
      'her',
      `হ্যাঁ ফ্রি আছি! আসব তবে আজকের ভাড়া ${formatTaka(profile.askPrice)} লাগবে। তুমি কত দেবে বলো?`,
    );
    this.audio.playPhoneRing();
    this.emitHud();
  }

  public setCompanionTargetDoor(kind: CompanionTargetDoor): void {
    if (kind === 'hotel_suite' && !this.bookedHotelRoom) {
      this.showNote('৫-স্টার হোটেলে আগে রিসেপশন থেকে একটি রুম বুক করুন!');
      return;
    }
    this.companionInvite.targetKind = kind;
    this.companionInvite.targetSuiteNo = kind === 'hotel_suite' ? this.bookedHotelRoom : null;
    const info = this.getCompanionDestinationCoords(kind, this.companionInvite.targetSuiteNo);
    if (info) {
      this.pushCompanionChat('system', `ঠিকানা নির্ধারিত: ${info.label}`);
    }
    this.emitHud();
  }

  public sendCompanionHaggleOffer(rawOffer: number): void {
    if (this.companionInvite.phase !== 'negotiating') return;
    const offer = Math.max(50, Math.round(rawOffer));
    const c = this.companionInvite;
    this.pushCompanionChat('player', `আমি ${formatTaka(offer)} দিতে পারব — এই ভাড়ায় রাজি?`);
    c.haggleRounds += 1;

    if (offer >= c.askingPrice || offer >= c.minAcceptPrice) {
      c.agreedPrice = offer;
      c.phase = 'agreed';
      this.pushCompanionChat(
        'her',
        `আচ্ছা ঠিক আছে, তোমার কথায় ${formatTaka(offer)}-তেই রাজি হলাম! ক্যাশ না মোবাইল ব্যাংকিং-এ পে করবে?`,
      );
    } else if (offer >= Math.round(c.minAcceptPrice * 0.72) && c.haggleRounds < 3) {
      const nextAsk = Math.max(c.minAcceptPrice, Math.round((c.askingPrice + offer) * 0.52 / 10) * 10);
      c.askingPrice = nextAsk;
      this.pushCompanionChat(
        'her',
        `উফ, ${formatTaka(offer)} একদম কম হয়ে যায়! শেষ কথা ${formatTaka(nextAsk)} দাও, এখনি বের হচ্ছি।`,
      );
    } else {
      c.askingPrice = c.minAcceptPrice;
      this.pushCompanionChat(
        'her',
        `এর নিচে যাওয়া সম্ভব না! কমপক্ষে ${formatTaka(c.minAcceptPrice)} দিলে এখনি রওনা হব।`,
      );
    }
    this.audio.playPhoneRing();
    this.emitHud();
  }

  public acceptCompanionCurrentAsk(): void {
    if (this.companionInvite.phase !== 'negotiating') return;
    this.sendCompanionHaggleOffer(this.companionInvite.askingPrice);
  }

  public confirmCompanionPayAndCome(method: 'cash' | 'mobile_banking'): boolean {
    const p = this.getPlayer();
    if (!p || !this.viceData) return false;
    const c = this.companionInvite;
    const price = c.agreedPrice ?? c.askingPrice;

    if (method === 'mobile_banking') {
      if (!this.bankAccount.opened) {
        this.showNote('মোবাইল ব্যাংকিং করতে আগে কেন্দ্রীয় ব্যাংকে অ্যাকাউন্ট খুলুন, অথবা ক্যাশ দিন!');
        return false;
      }
      if (this.bankAccount.balance < price) {
        this.showNote(`ব্যাংকে পর্যাপ্ত ব্যালেন্স নেই! প্রয়োজন ${formatTaka(price)}`);
        return false;
      }
      this.bankAccount.balance -= price;
      this.bankAccount = pushTransaction(this.bankAccount, `সঙ্গিনী ভাড়া (${c.companionName})`, -price, 'phone');
      this.syncTotalProgress();
    } else {
      if (this.carriedCash >= price) {
        this.carriedCash -= price;
      } else if (Math.hypot(p.x - (-68), p.z - 80) < 16 && this.safeCash >= price) {
        this.safeCash -= price;
        this.syncTotalProgress();
      } else {
        this.showNote(`পকেটে পর্যাপ্ত ক্যাশ নেই! প্রয়োজন ${formatTaka(price)}`);
        return false;
      }
    }

    c.paid = true;
    c.paymentMethod = method;
    c.lastCompanionIds = [...c.lastCompanionIds.filter((x) => x !== c.companionId), c.companionId].slice(-4);

    const dest = this.getCompanionDestinationCoords(c.targetKind, c.targetSuiteNo);
    if (!dest) return false;
    this.inviteOrigDest = {
      kind: c.targetKind,
      suiteNo: c.targetSuiteNo,
      x: dest.waitPos.x,
      y: dest.waitPos.y,
      z: dest.waitPos.z,
    };

    const profile = COMPANION_PROFILES.find((cp) => cp.id === c.companionId) ?? COMPANION_PROFILES[0];
    if (this.invitedNpc) {
      this.scene.remove(this.invitedNpc.rig.group);
      this.invitedNpc = null;
    }

    const angle = Math.random() * Math.PI * 2;
    const spawnDist = 42 + Math.random() * 14;
    const sx = THREE.MathUtils.clamp(dest.waitPos.x + Math.cos(angle) * spawnDist, -185, 175);
    const sz = THREE.MathUtils.clamp(dest.waitPos.z + Math.sin(angle) * spawnDist, -175, 165);
    const sy = groundHeightAt(sx, sz, this.mapConfig);

    const rig = createRealisticHumanMesh(profile.shirtHex, false, {
      gender: 'female',
      armed: false,
      showPack: false,
      uniformHex: profile.shirtHex,
      pantsHex: profile.pantsHex,
      skinHex: profile.skinHex,
      hairHex: profile.hairHex,
    });
    rig.teamRing.visible = false;
    rig.group.position.set(sx, sy, sz);
    this.scene.add(rig.group);

    this.invitedNpc = {
      id: 98000 + Math.floor(Math.random() * 900),
      rig,
      name: profile.name,
      gender: 'female',
      role: 'citizen',
      skinHex: profile.skinHex,
      hairHex: profile.hairHex,
      x: sx,
      y: sy,
      z: sz,
      yaw: 0,
      goalX: dest.waitPos.x,
      goalZ: dest.waitPos.z,
      hp: 100,
      alive: true,
      alerted: false,
      fireCooldown: 0,
      walkCycle: 0,
      waitTimer: 0,
    };

    c.phase = 'traveling';
    c.distanceM = Math.round(Math.hypot(sx - dest.waitPos.x, sz - dest.waitPos.z));
    this.inviteKnockCooldown = 0.5;
    this.inviteOldWaitTimer = 0;

    const payTxt = method === 'mobile_banking' ? 'মোবাইল ব্যাংকিং-এ' : 'ক্যাশ';
    this.pushCompanionChat(
      'her',
      `${payTxt} ${formatTaka(price)} পেয়েছি! আমি রওনা দিয়েছি — ${dest.label}-এর বাইরে এসে নক করছি।`,
    );
    this.audio.playHealComplete();
    this.persistViceSave();
    this.showNote(`${profile.name} আপনার ঠিকানায় রওনা হয়েছে (${dest.label})!`);
    this.emitHud();
    return true;
  }

  public relocateInvitedCompanionHere(): void {
    const p = this.getPlayer();
    if (!p || !this.viceData || !this.invitedNpc) return;
    const c = this.companionInvite;

    let nextKind: CompanionTargetDoor = 'house_front';
    let nextSuite: string | null = null;
    const hc = this.viceData.hotelCenter;
    if (this.bookedHotelRoom && (this.getCurrentHotelFloor(p.x, p.y, p.z) !== null || Math.hypot(p.x - hc.x, p.z - hc.z) < 28)) {
      nextKind = 'hotel_suite';
      nextSuite = this.bookedHotelRoom;
    } else if (Math.hypot(p.x - this.viceData.safeHouseBackDoorPos.x, p.z - this.viceData.safeHouseBackDoorPos.z) < 12) {
      nextKind = 'house_back';
    } else if (Math.hypot(p.x - (-68), p.z - 80) < 20) {
      nextKind = 'house_front';
    } else if (this.bookedHotelRoom) {
      nextKind = 'hotel_suite';
      nextSuite = this.bookedHotelRoom;
    }

    c.targetKind = nextKind;
    c.targetSuiteNo = nextSuite;
    const dest = this.getCompanionDestinationCoords(nextKind, nextSuite);
    if (!dest) return;

    this.inviteOrigDest = {
      kind: nextKind,
      suiteNo: nextSuite,
      x: dest.waitPos.x,
      y: dest.waitPos.y,
      z: dest.waitPos.z,
    };
    c.phase = 'traveling';
    this.inviteOldWaitTimer = 0;
    this.inviteKnockCooldown = 0.5;
    this.pushCompanionChat('player', `আমি এখন ${dest.label}-এ আছি — এখানে চলে আসো!`);
    this.pushCompanionChat('her', `আচ্ছা ঠিক আছে! আমি এখন ${dest.label}-এ চলে আসছি।`);
    this.audio.playPhoneRing();
    this.showNote(`${c.companionName} এখন ${dest.label}-এর দিকে আসছে!`);
    this.emitHud();
  }

  public letInvitedCompanionInside(): void {
    if (!this.invitedNpc || !this.viceData) return;
    const c = this.companionInvite;
    const dest = this.getCompanionDestinationCoords(c.targetKind, c.targetSuiteNo);
    if (!dest) return;

    if (dest.doorId !== null) {
      const door = this.doors.find((d) => d.id === dest.doorId);
      if (door && !door.open) {
        door.open = true;
        this.openDoorObsSet.add(door.obstacleIndex);
      }
    }
    this.invitedNpc.x = dest.insidePos.x;
    this.invitedNpc.y = dest.insidePos.y;
    this.invitedNpc.z = dest.insidePos.z;
    this.invitedNpc.rig.group.position.set(dest.insidePos.x, dest.insidePos.y, dest.insidePos.z);
    this.invitedNpc.rig.rightArm.rotation.x = 0;
    c.phase = 'inside';
    c.distanceM = 0;
    this.audio.playReloadClick();
    this.pushCompanionChat('her', `ভিতরে এসেছি! ঘরে এসে পাশে দাঁড়িয়ে কথা বলো।`);
    this.showNote(`${c.companionName} ভিতরে এসেছে! পাশে গিয়ে [E / কথা বলুন] চাপুন।`);
    this.emitHud();
  }

  private readonly suiteOutfitPalette = [
    { playerHex: 0x3b82f6, partnerHex: 0xe14b7b, label: 'রয়্যাল নীল ও গোলাপি' },
    { playerHex: 0x1e293b, partnerHex: 0xd97706, label: 'ক্লাসিক ডার্ক ও গোল্ডেন' },
    { playerHex: 0x7c3aed, partnerHex: 0x10b981, label: 'পার্পল নাইট ও এমারেল্ড' },
  ];

  private getSuiteGatherVenue() {
    if (!this.viceData) return null;
    const suite = this.suiteGatherSuiteNo
      ? this.viceData.hotelSuites.find((s) => s.roomNo === this.suiteGatherSuiteNo)
      : undefined;
    if (suite) {
      const isNorth = suite.roomNo.endsWith('03') || suite.roomNo.endsWith('04');
      const outDir = isNorth ? -1 : 1;
      return {
        locationLabel: `৫-স্টার হোটেল রুম ${suite.roomNo}`,
        sofa1: { x: suite.sofaPos.x - 0.14, y: suite.floorY - 0.06, z: suite.sofaPos.z - 0.44 },
        sofa2: { x: suite.sofaPos.x - 0.14, y: suite.floorY - 0.06, z: suite.sofaPos.z + 0.44 },
        sofaYaw: Math.PI * 0.5,
        sofaCam: { x: suite.sofaPos.x - 2.35, y: suite.floorY + 1.55, z: suite.sofaPos.z + 1.45 },
        sofaLook: { x: suite.sofaPos.x - 0.25, y: suite.floorY + 1.05, z: suite.sofaPos.z },
        showerStand: { x: suite.showerPos.x, y: suite.floorY, z: suite.showerPos.z },
        playerShowerYaw: Math.PI * 0.5,
        partnerShowerYaw: -Math.PI * 0.5,
        showerCam: { x: suite.showerPos.x - 2.25, y: suite.floorY + 1.52, z: suite.showerPos.z - outDir * 0.22 },
        showerLook: { x: suite.showerPos.x, y: suite.floorY + 1.25, z: suite.showerPos.z },
        showerFx: suite.showerFx,
        wardrobe1: { x: suite.wardrobePos.x - 0.15, y: suite.floorY, z: suite.wardrobePos.z - 0.48 },
        wardrobe2: { x: suite.wardrobePos.x - 0.15, y: suite.floorY, z: suite.wardrobePos.z + 0.48 },
        wardrobeYaw: -Math.PI * 0.5,
        wardrobeCam: { x: suite.wardrobePos.x - 2.65, y: suite.floorY + 1.65, z: suite.wardrobePos.z + 1.3 },
        wardrobeLook: { x: suite.wardrobePos.x + 0.1, y: suite.floorY + 1.25, z: suite.wardrobePos.z },
        bedStand1: { x: suite.bedPos.x - 0.48, y: suite.floorY, z: suite.bedPos.z - outDir * 2.05 },
        bedStand2: { x: suite.bedPos.x + 0.48, y: suite.floorY, z: suite.bedPos.z - outDir * 2.05 },
        bedStandYaw: isNorth ? 0 : Math.PI,
        bedLean1: { x: suite.bedPos.x - 0.52, y: suite.floorY + 0.25, z: suite.bedPos.z + outDir * 0.42 },
        bedLean2: { x: suite.bedPos.x + 0.52, y: suite.floorY + 0.25, z: suite.bedPos.z + outDir * 0.42 },
        bedLeanYaw: isNorth ? Math.PI : 0,
        bedCam: { x: suite.bedPos.x + 2.35, y: suite.floorY + 1.88, z: suite.bedPos.z - outDir * 2.45 },
        bedLook: { x: suite.bedPos.x, y: suite.floorY + 1.08, z: suite.bedPos.z + outDir * 0.28 },
      };
    }

    const sh = this.viceData.safeHousePos;
    const f2Y = this.viceData.safeHouseBedPos.y;
    const wPos = this.viceData.safeHouseWardrobePos;
    const bPos = this.viceData.safeHouseBedPos;
    const sPos = this.viceData.safeHouseShowerPos;
    return {
      locationLabel: 'নিজের ডুপ্লেক্স বাড়ি',
      sofa1: { x: -72.75, y: sh.y - 0.08, z: 83.35 },
      sofa2: { x: -72.75, y: sh.y - 0.08, z: 84.25 },
      sofaYaw: Math.PI * 0.5,
      sofaCam: { x: -76.0, y: sh.y + 1.6, z: 85.4 },
      sofaLook: { x: -72.6, y: sh.y + 1.1, z: 83.8 },
      showerStand: { x: sPos.x, y: f2Y, z: sPos.z },
      playerShowerYaw: -Math.PI * 0.22,
      partnerShowerYaw: Math.PI * 0.85,
      showerCam: { x: sPos.x + 3.1, y: f2Y + 1.55, z: sPos.z + 2.6 },
      showerLook: { x: sPos.x, y: f2Y + 1.25, z: sPos.z },
      showerFx: this.viceData.safeHouseShowerFx,
      wardrobe1: { x: wPos.x - 0.6, y: f2Y, z: wPos.z + 0.2 },
      wardrobe2: { x: wPos.x + 0.6, y: f2Y, z: wPos.z + 0.2 },
      wardrobeYaw: 0,
      wardrobeCam: { x: wPos.x, y: f2Y + 1.65, z: wPos.z + 2.9 },
      wardrobeLook: { x: wPos.x, y: f2Y + 1.25, z: wPos.z - 0.5 },
      bedStand1: { x: bPos.x + 2.2, y: f2Y, z: bPos.z - 0.5 },
      bedStand2: { x: bPos.x + 2.2, y: f2Y, z: bPos.z + 0.5 },
      bedStandYaw: Math.PI * 0.5,
      bedLean1: { x: bPos.x - 0.24, y: f2Y + 0.25, z: bPos.z - 0.55 },
      bedLean2: { x: bPos.x - 0.24, y: f2Y + 0.25, z: bPos.z + 0.55 },
      bedLeanYaw: -Math.PI * 0.5,
      bedCam: { x: bPos.x + 2.8, y: f2Y + 1.9, z: bPos.z + 2.0 },
      bedLook: { x: bPos.x - 0.25, y: f2Y + 1.08, z: bPos.z },
    };
  }

  public startSuiteGatherSequence(npc?: AmbientNpc): void {
    const p = this.getPlayer();
    const partner = npc ?? this.invitedNpc ?? this.findNearestCompanion(p?.x ?? 0, p?.z ?? 0, 5.5);
    if (!p || !partner || !this.viceData) return;

    const floorHere = this.getCurrentHotelFloor(p.x, p.y, p.z);
    if (floorHere && this.bookedHotelRoom) {
      this.suiteGatherSuiteNo = this.bookedHotelRoom;
    } else if (this.companionInvite.targetKind === 'hotel_suite' && this.companionInvite.targetSuiteNo) {
      this.suiteGatherSuiteNo = this.companionInvite.targetSuiteNo;
    } else {
      this.suiteGatherSuiteNo = null;
    }

    this.suiteGatherActive = true;
    this.suiteGatherPartner = partner;
    this.suiteGatherFirstShower = null;
    this.suiteGatherPlayerShowered = false;
    this.suiteGatherPartnerShowered = false;
    this.suiteGatherSofaLineIdx = 0;
    this.phoneOpen = false;
    this.activeModal = null;
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.touch.firing = false;
    this.touch.moveX = 0;
    this.touch.moveZ = 0;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }

    this.applySuiteGatherStage('sofa_chat');
    this.emitHud();
  }

  private applySuiteGatherStage(stage: SuiteGatherStage): void {
    const p = this.getPlayer();
    const partner = this.suiteGatherPartner;
    const venue = this.getSuiteGatherVenue();
    if (!p || !partner || !venue) return;

    this.suiteGatherStage = stage;
    this.suiteGatherTimer = 0;

    if (this.suiteShowerRig) {
      this.scene.remove(this.suiteShowerRig.group);
      this.suiteShowerRig = null;
    }
    if (venue.showerFx) {
      venue.showerFx.activeGlow.visible = stage === 'player_shower' || stage === 'partner_shower';
      venue.showerFx.drops.forEach((d) => (d.visible = stage === 'player_shower' || stage === 'partner_shower'));
    }

    p.rig.group.rotation.order = 'XYZ';
    p.rig.group.rotation.set(0, 0, 0);
    p.rig.vestMesh.visible = false;
    p.rig.helmetMesh.visible = false;
    if (p.rig.packMesh) p.rig.packMesh.visible = false;
    if (p.rig.weaponGroup) p.rig.weaponGroup.visible = false;
    p.rig.leftLeg.rotation.set(0, 0, 0);
    p.rig.rightLeg.rotation.set(0, 0, 0);
    p.rig.leftArm.rotation.set(0.08, 0, 0);
    p.rig.rightArm.rotation.set(0.08, 0, 0);

    partner.rig.group.rotation.order = 'XYZ';
    partner.rig.group.rotation.set(0, 0, 0);
    partner.rig.leftLeg.rotation.set(0, 0, 0);
    partner.rig.rightLeg.rotation.set(0, 0, 0);
    partner.rig.leftArm.rotation.set(0.05, 0, 0);
    partner.rig.rightArm.rotation.set(0.05, 0, 0);

    if (stage === 'sofa_chat') {
      this.suiteGatherDuration = 0;
      p.rig.group.visible = true;
      partner.rig.group.visible = true;
      p.x = venue.sofa1.x;
      p.y = venue.sofa1.y;
      p.z = venue.sofa1.z;
      p.yaw = venue.sofaYaw;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.leftLeg.rotation.x = 1.38;
      p.rig.rightLeg.rotation.x = 1.38;

      partner.x = venue.sofa2.x;
      partner.y = venue.sofa2.y;
      partner.z = venue.sofa2.z;
      partner.yaw = venue.sofaYaw;
      partner.rig.group.position.set(partner.x, partner.y, partner.z);
      partner.rig.group.rotation.y = partner.yaw;
      partner.rig.leftLeg.rotation.x = 1.38;
      partner.rig.rightLeg.rotation.x = 1.38;
    } else if (stage === 'player_shower') {
      this.suiteGatherDuration = 6.0;
      // Player inside rain shower facing front (male: full front view in shorts)
      p.rig.group.visible = false;
      partner.rig.group.visible = true;
      partner.x = venue.sofa2.x;
      partner.y = venue.sofa2.y;
      partner.z = venue.sofa2.z;
      partner.yaw = venue.sofaYaw;
      partner.rig.group.position.set(partner.x, partner.y, partner.z);
      partner.rig.group.rotation.y = partner.yaw;

      const sRig = createRealisticHumanMesh(0x1e293b, false, {
        gender: 'male',
        armed: false,
        showPack: false,
        skinHex: '#cfa07c',
        pantsHex: 0x1b2434,
        bareChest: true,
        bareArms: true,
        bareLegs: true,
        shortsHex: 0x1e3a5f,
        facialHair: true,
      });
      sRig.teamRing.visible = false;
      sRig.group.position.set(venue.showerStand.x, venue.showerStand.y, venue.showerStand.z);
      sRig.group.rotation.y = venue.playerShowerYaw;
      this.scene.add(sRig.group);
      this.suiteShowerRig = sRig;
      this.audio.playHealComplete();
    } else if (stage === 'partner_shower') {
      this.suiteGatherDuration = 6.0;
      // Partner inside frosted-glass rain shower facing strictly AWAY (female: rear/back view in modest spa wrap!)
      p.rig.group.visible = true;
      partner.rig.group.visible = false;
      p.x = venue.sofa1.x;
      p.y = venue.sofa1.y;
      p.z = venue.sofa1.z;
      p.yaw = venue.sofaYaw;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;

      const pShower = createRealisticHumanMesh(0xf8fafc, false, {
        gender: 'female',
        armed: false,
        showPack: false,
        skinHex: partner.skinHex,
        hairHex: partner.hairHex,
        uniformHex: 0xf8fafc,
        pantsHex: 0xf1f5f9,
      });
      pShower.teamRing.visible = false;
      pShower.group.position.set(venue.showerStand.x, venue.showerStand.y, venue.showerStand.z);
      pShower.group.rotation.y = venue.partnerShowerYaw;
      this.scene.add(pShower.group);
      this.suiteShowerRig = pShower;
      this.audio.playHealComplete();
    } else if (stage === 'wardrobe_change') {
      this.suiteGatherDuration = 0;
      p.rig.group.visible = true;
      partner.rig.group.visible = true;
      p.x = venue.wardrobe1.x;
      p.y = venue.wardrobe1.y;
      p.z = venue.wardrobe1.z;
      p.yaw = venue.wardrobeYaw;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;

      partner.x = venue.wardrobe2.x;
      partner.y = venue.wardrobe2.y;
      partner.z = venue.wardrobe2.z;
      partner.yaw = venue.wardrobeYaw;
      partner.rig.group.position.set(partner.x, partner.y, partner.z);
      partner.rig.group.rotation.y = partner.yaw;
      this.applySuiteOutfitSet(this.suiteGatherOutfitIdx);
    } else if (stage === 'bed_stand') {
      this.suiteGatherDuration = 0;
      p.rig.group.visible = true;
      partner.rig.group.visible = true;
      p.x = venue.bedStand1.x;
      p.y = venue.bedStand1.y;
      p.z = venue.bedStand1.z;
      p.yaw = venue.bedStandYaw;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;

      partner.x = venue.bedStand2.x;
      partner.y = venue.bedStand2.y;
      partner.z = venue.bedStand2.z;
      partner.yaw = venue.bedStandYaw;
      partner.rig.group.position.set(partner.x, partner.y, partner.z);
      partner.rig.group.rotation.y = partner.yaw;
    } else if (stage === 'bed_lean') {
      this.suiteGatherDuration = 10.0;
      p.rig.group.visible = true;
      partner.rig.group.visible = true;
      p.x = venue.bedLean1.x;
      p.y = venue.bedLean1.y;
      p.z = venue.bedLean1.z;
      p.yaw = venue.bedLeanYaw;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.order = 'YXZ';
      p.rig.group.rotation.set(0.58, p.yaw, 0);
      p.rig.leftLeg.rotation.x = 0.94;
      p.rig.rightLeg.rotation.x = 0.94;
      p.rig.leftArm.rotation.x = -0.35;
      p.rig.rightArm.rotation.x = -0.25;

      partner.x = venue.bedLean2.x;
      partner.y = venue.bedLean2.y;
      partner.z = venue.bedLean2.z;
      partner.yaw = venue.bedLeanYaw;
      partner.rig.group.position.set(partner.x, partner.y, partner.z);
      partner.rig.group.rotation.order = 'YXZ';
      partner.rig.group.rotation.set(0.58, partner.yaw, 0);
      partner.rig.leftLeg.rotation.x = 0.94;
      partner.rig.rightLeg.rotation.x = 0.94;
      partner.rig.leftArm.rotation.x = -0.28;
      partner.rig.rightArm.rotation.x = -0.32;
    }
  }

  public chooseSuiteFirstShower(who: 'player' | 'partner'): void {
    if (!this.suiteGatherActive) return;
    this.suiteGatherFirstShower = who;
    this.applySuiteGatherStage(who === 'player' ? 'player_shower' : 'partner_shower');
    this.emitHud();
  }

  public cycleSuiteSofaLine(): void {
    if (!this.suiteGatherActive) return;
    this.suiteGatherSofaLineIdx = (this.suiteGatherSofaLineIdx + 1) % 3;
    this.emitHud();
  }

  public selectSuiteOutfit(idx: number): void {
    this.suiteGatherOutfitIdx = Math.max(0, idx % this.suiteOutfitPalette.length);
    this.equippedOutfitIdx = this.suiteGatherOutfitIdx;
    this.applySuiteOutfitSet(this.suiteGatherOutfitIdx);
    this.persistViceSave();
    this.audio.playReloadClick();
    this.emitHud();
  }

  private applySuiteOutfitSet(idx: number): void {
    const opt = this.suiteOutfitPalette[idx % this.suiteOutfitPalette.length];
    const p = this.getPlayer();
    if (p) p.rig.uniformMat.color.setHex(opt.playerHex);
    if (this.suiteGatherPartner) {
      this.suiteGatherPartner.rig.uniformMat.color.setHex(opt.partnerHex);
    }
  }

  public advanceSuiteGatherStage(): void {
    if (!this.suiteGatherActive) return;
    const st = this.suiteGatherStage;
    if (st === 'sofa_chat') {
      this.chooseSuiteFirstShower('player');
      return;
    }
    if (st === 'player_shower') {
      this.suiteGatherPlayerShowered = true;
      this.applySuiteGatherStage(this.suiteGatherPartnerShowered ? 'wardrobe_change' : 'partner_shower');
    } else if (st === 'partner_shower') {
      this.suiteGatherPartnerShowered = true;
      this.applySuiteGatherStage(this.suiteGatherPlayerShowered ? 'wardrobe_change' : 'player_shower');
    } else if (st === 'wardrobe_change') {
      this.applySuiteGatherStage('bed_stand');
    } else if (st === 'bed_stand') {
      this.applySuiteGatherStage('bed_lean');
    } else if (st === 'bed_lean') {
      this.exitSuiteGather(false);
      return;
    }
    this.emitHud();
  }

  public exitSuiteGather(silent = false): void {
    if (!this.suiteGatherActive && !this.suiteShowerRig) return;
    const venue = this.getSuiteGatherVenue();
    if (venue?.showerFx) {
      venue.showerFx.activeGlow.visible = false;
      venue.showerFx.drops.forEach((d) => (d.visible = false));
    }
    if (this.suiteShowerRig) {
      this.scene.remove(this.suiteShowerRig.group);
      this.suiteShowerRig = null;
    }
    const p = this.getPlayer();
    if (p) {
      p.rig.group.visible = p.inVehicleId === null;
      p.rig.group.rotation.order = 'XYZ';
      p.rig.group.rotation.set(0, p.yaw, 0);
      p.rig.vestMesh.visible = p.armor > 0;
      p.rig.helmetMesh.visible = p.helmet > 0;
      if (p.rig.packMesh) p.rig.packMesh.visible = this.mapConfig.id !== 'vice_city';
      if (p.rig.weaponGroup) p.rig.weaponGroup.visible = !this.weaponHolstered;
      p.rig.leftLeg.rotation.set(0, 0, 0);
      p.rig.rightLeg.rotation.set(0, 0, 0);
      p.rig.leftArm.rotation.set(0.65, 0, 0);
      p.rig.rightArm.rotation.set(0, 0, 0);
      if (venue && this.suiteGatherStage === 'bed_lean') {
        p.x = venue.bedStand1.x;
        p.y = venue.bedStand1.y;
        p.z = venue.bedStand1.z;
        p.rig.group.position.set(p.x, p.y, p.z);
      }
    }
    if (this.suiteGatherPartner) {
      const part = this.suiteGatherPartner;
      part.rig.group.visible = true;
      part.rig.group.rotation.order = 'XYZ';
      part.rig.group.rotation.set(0, part.yaw, 0);
      part.rig.leftLeg.rotation.set(0, 0, 0);
      part.rig.rightLeg.rotation.set(0, 0, 0);
      part.rig.leftArm.rotation.set(0.05, 0, 0);
      part.rig.rightArm.rotation.set(0, 0, 0);
      if (venue && this.suiteGatherStage === 'bed_lean') {
        part.x = venue.bedStand2.x;
        part.y = venue.bedStand2.y;
        part.z = venue.bedStand2.z;
        part.rig.group.position.set(part.x, part.y, part.z);
      }
      this.suiteGatherPartner = null;
    }
    this.suiteGatherActive = false;
    this.suiteGatherStage = 'sofa_chat';
    this.suiteGatherTimer = 0;
    this.suiteGatherDuration = 0;
    if (!silent) {
      if (p) {
        p.hp = p.maxHp;
        p.isBleeding = false;
        p.bleedRate = 0;
      }
      this.injuryPct = 0;
      this.frustrationPct = 0;
      this.energyPct = 100;
      this.immunityPct = 100;
      this.audio.playHealComplete();
      this.persistViceSave();
      this.showNote('বিশ্রাম ও রুম গেট-টুগেদার সম্পন্ন! হেলথ ১০০%, ইনজুরি ০%, এনার্জি ১০০%!');
      this.emitHud();
    }
  }

  private getSuiteGatherDialogue(): { speaker: string; line: string } {
    const name = this.suiteGatherPartner?.name ?? 'সঙ্গিনী';
    const st = this.suiteGatherStage;
    if (st === 'sofa_chat') {
      const lines = [
        {
          speaker: name,
          line: `"রুমটা দারুণ সাজানো—ফুল, লাইটিং, টিভি সব মিলিয়ে অসাধারণ! বলো, কে আগে ফ্রেশ হয়ে শাওয়ার নেবে?"`,
        },
        {
          speaker: 'আপনি',
          line: `"শহরের সারা দিনের ধকল আজ একদম কমে গেল ${name}... আগে একজন ফ্রেশ হয়ে নিই, তারপর দুজনে আরাম করব।"`,
        },
        {
          speaker: name,
          line: `"তুমি চাইলে আগে গোসল করে নাও, নাহলে বলো আমি আগে গিয়ে ফ্রেশ হয়ে আসি!"`,
        },
      ];
      return lines[this.suiteGatherSofaLineIdx % lines.length];
    }
    if (st === 'player_shower') {
      return {
        speaker: 'আপনি',
        line: `"ঠান্ডা-গরম বৃষ্টির মতো শাওয়ারে সারা দিনের ক্লান্তি ধুয়ে যাচ্ছে... একটু পরেই ফ্রেশ হয়ে বের হচ্ছি!"`,
      };
    }
    if (st === 'partner_shower') {
      return {
        speaker: name,
        line: `"হালকা গরম পানিতে শাওয়ারটা খুব আরামদায়ক... আর কিছুক্ষণের মধ্যেই ফ্রেশ হয়ে আসছি!"`,
      };
    }
    if (st === 'wardrobe_change') {
      const setLabel = this.suiteOutfitPalette[this.suiteGatherOutfitIdx]?.label ?? '';
      return {
        speaker: name,
        line: `"ওয়ারড্রোবের নতুন পোশাক (${setLabel}) দুজনকে দারুণ মানিয়েছে! এবার বিছানার কাছে চলো..."`,
      };
    }
    if (st === 'bed_stand') {
      return {
        speaker: name,
        line: `"ফুলের সুবাস আর মৃদু আলোয় ঘরটা ভীষণ সুন্দর লাগছে... চলো দুজনে বিছানায় হেলান দিয়ে আরাম করে শুয়ে পড়ি?"`,
      };
    }
    return {
      speaker: `${name} ও আপনি`,
      line: `"নরম বালিশ আর হেডবোর্ডে হেলান দিয়ে একসাথে বিশ্রাম ও গল্প... পুরো শরীর ও মন সতেজ হয়ে উঠেছে!"`,
    };
  }

  public sleepAtSafeHouseBed(): void {
    this.startHomeSleepCutscene();
  }

  public startHomeSleepCutscene(): void {
    const p = this.getPlayer();
    if (!p || !this.viceData || this.homeActivity) return;
    this.activeModal = null;
    this.phoneOpen = false;
    this.homePrevSunIntensity = this.sunLight.intensity;
    this.homeActivity = 'sleeping';
    this.homeActivityTimer = 0;
    const bed = this.viceData.safeHouseBedPos;
    p.x = bed.x;
    p.y = bed.y + 0.55;
    p.z = bed.z;
    p.yaw = Math.PI * 0.5;
    p.rig.group.position.set(p.x, p.y, p.z);
    p.rig.group.rotation.set(-Math.PI * 0.48, p.yaw, 0);
    if (p.rig.weaponGroup) p.rig.weaponGroup.visible = false;
    this.emitHud();
  }

  public startCookAndDineSequence(): void {
    const p = this.getPlayer();
    if (!p || !this.viceData || this.homeActivity) return;
    this.activeModal = null;
    this.phoneOpen = false;
    this.homeActivity = 'cooking';
    this.homeActivityTimer = 0;
    const ck = this.viceData.safeHouseCookPos;
    p.x = ck.x;
    p.y = ck.y;
    p.z = ck.z;
    p.yaw = Math.PI; // face North toward stove
    p.rig.group.position.set(p.x, p.y, p.z);
    p.rig.group.rotation.set(0, p.yaw, 0);
    if (p.rig.weaponGroup) p.rig.weaponGroup.visible = false;
    if (this.viceData.safeHouseKitchenFx) {
      this.viceData.safeHouseKitchenFx.flame.visible = true;
      this.viceData.safeHouseKitchenFx.foodPlate.visible = false;
      this.viceData.safeHouseKitchenFx.steam.forEach((s) => (s.visible = true));
    }
    const kitchenDoor = this.doors.find((d) => d.id === 9002);
    if (kitchenDoor && !kitchenDoor.open) {
      kitchenDoor.open = true;
      if (kitchenDoor.obstacleIndex >= 0 && this.obstacles[kitchenDoor.obstacleIndex]) {
        this.openDoorObsSet.add(kitchenDoor.obstacleIndex);
      }
    }
    this.emitHud();
  }

  public startShowerCutscene(): void {
    const p = this.getPlayer();
    if (!p || !this.viceData || this.homeActivity) return;
    this.activeModal = null;
    this.phoneOpen = false;
    this.homeActivity = 'showering';
    this.homeActivityTimer = 0;
    const sh = this.viceData.safeHouseShowerPos;
    p.x = sh.x;
    p.y = sh.y;
    p.z = sh.z;
    p.yaw = Math.PI * 0.5;
    p.rig.group.position.set(p.x, p.y, p.z);
    p.rig.group.rotation.set(0, p.yaw, 0);
    if (p.rig.weaponGroup) p.rig.weaponGroup.visible = false;
    if (this.viceData.safeHouseShowerFx) {
      this.viceData.safeHouseShowerFx.activeGlow.visible = true;
      this.viceData.safeHouseShowerFx.drops.forEach((d) => (d.visible = true));
    }
    this.emitHud();
  }

  public exitHomeActivity(silent = false): void {
    const prev = this.homeActivity;
    this.homeActivity = null;
    this.homeActivityTimer = 0;
    const p = this.getPlayer();
    if (this.viceData?.safeHouseKitchenFx) {
      this.viceData.safeHouseKitchenFx.flame.visible = false;
      this.viceData.safeHouseKitchenFx.steam.forEach((s) => (s.visible = false));
      this.viceData.safeHouseKitchenFx.foodPlate.visible = false;
      this.viceData.safeHouseKitchenFx.pot.rotation.set(0, 0, 0);
    }
    if (this.viceData?.safeHouseShowerFx) {
      this.viceData.safeHouseShowerFx.activeGlow.visible = false;
      this.viceData.safeHouseShowerFx.drops.forEach((d) => (d.visible = false));
    }
    if (prev === 'sleeping') {
      this.sunLight.intensity = this.homePrevSunIntensity || 2.3;
      if (p && this.viceData) {
        p.x = this.viceData.safeHouseBedPos.x + 2.4;
        p.y = this.viceData.safeHouseBedPos.y;
        p.z = this.viceData.safeHouseBedPos.z;
      }
    }
    if (p) {
      p.rig.group.rotation.set(0, p.yaw, 0);
      p.rig.rightArm.rotation.set(0, 0, 0);
      p.rig.leftArm.rotation.set(0, 0, 0);
      p.rig.rightLeg.rotation.set(0, 0, 0);
      p.rig.leftLeg.rotation.set(0, 0, 0);
      p.rig.group.position.set(p.x, p.y, p.z);
      if (p.rig.weaponGroup) p.rig.weaponGroup.visible = !this.weaponHolstered;
    }
    if (!silent && prev) {
      this.persistViceSave();
      this.emitHud();
    }
  }

  private updateHomeActivity(p: Combatant, dt: number): void {
    if (!this.homeActivity || !this.viceData) return;
    this.homeActivityTimer += dt;
    const t = this.homeActivityTimer;

    if (this.homeActivity === 'sleeping') {
      // Smoothly dim sunlight to calm night rest then rise gently into bright morning!
      const dim = t < 2.2 ? Math.min(1, t / 1.1) : Math.max(0, 1 - (t - 2.2) / 1.4);
      this.sunLight.intensity = THREE.MathUtils.lerp(this.homePrevSunIntensity || 2.3, 0.55, dim);
      if (t >= 3.2) {
        // Wake up sitting/standing back upright
        const wakeT = Math.min(1, (t - 3.2) / 1.0);
        p.x = THREE.MathUtils.lerp(this.viceData.safeHouseBedPos.x, this.viceData.safeHouseBedPos.x + 2.4, wakeT);
        p.y = THREE.MathUtils.lerp(this.viceData.safeHouseBedPos.y + 0.55, this.viceData.safeHouseBedPos.y, wakeT);
        p.rig.group.position.set(p.x, p.y, p.z);
        p.rig.group.rotation.x = THREE.MathUtils.lerp(-Math.PI * 0.48, 0, wakeT);
      }
      if (t >= 4.5) {
        p.hp = Math.min(p.maxHp - this.injuryPct * 0.45, p.hp + 35);
        this.frustrationPct = Math.max(0, this.frustrationPct - 55);
        this.energyPct = 100;
        this.immunityPct = Math.min(100, this.immunityPct + 10);
        this.worldTimeHours = 7.5; // Wake up to bright fresh morning sunrise!
        this.audio.playHealComplete();
        this.showNote('সকাল হয়ে গেছে! ঘুম থেকে উঠলেন — এনার্জি ১০০% ও ইমিউনিটি +১০%।');
        this.exitHomeActivity(false);
      }
      return;
    }

    if (this.homeActivity === 'cooking') {
      const fx = this.viceData.safeHouseKitchenFx;
      if (fx) {
        const flicker = 0.85 + Math.sin(t * 28) * 0.18;
        fx.flame.scale.set(flicker, 0.85 + Math.cos(t * 22) * 0.25, flicker);
        fx.pot.rotation.z = Math.sin(t * 6) * 0.04;
        fx.steam.forEach((s, idx) => {
          const cycle = (t * 1.15 + idx * 0.25) % 1;
          s.position.y = 1.78 + cycle * 1.35;
          s.position.x = 3.4 + Math.sin(t * 3 + idx) * 0.12;
          s.scale.setScalar(0.65 + cycle * 0.75);
        });
      }
      // Subtle stirring arm motion
      p.rig.rightArm.rotation.x = -0.85 + Math.sin(t * 7) * 0.18;
      p.rig.rightArm.rotation.z = Math.cos(t * 7) * 0.14;
      if (t >= 5.0) {
        if (fx) {
          fx.flame.visible = false;
          fx.steam.forEach((s) => (s.visible = false));
          fx.pot.rotation.set(0, 0, 0);
          fx.foodPlate.visible = true;
        }
        p.rig.rightArm.rotation.set(0, 0, 0);
        this.homeActivity = 'walking_to_dine';
        this.homeActivityTimer = 0;
        this.emitHud();
      }
      return;
    }

    if (this.homeActivity === 'walking_to_dine') {
      const dine = this.viceData.safeHouseDiningPos;
      // Smooth curved path: kitchen stove -> doorway -> dining table chair
      const ck = this.viceData.safeHouseCookPos;
      const midX = ck.x - 0.6;
      const midZ = dine.z + 3.2;
      const wt = Math.min(1, t / 2.2);
      const ease = wt < 0.5 ? 2 * wt * wt : 1 - Math.pow(-2 * wt + 2, 2) / 2;
      if (ease < 0.45) {
        const s = ease / 0.45;
        p.x = THREE.MathUtils.lerp(ck.x, midX, s);
        p.z = THREE.MathUtils.lerp(ck.z, midZ, s);
      } else {
        const s = (ease - 0.45) / 0.55;
        p.x = THREE.MathUtils.lerp(midX, dine.x, s);
        p.z = THREE.MathUtils.lerp(midZ, dine.z, s);
      }
      p.y = dine.y;
      p.yaw = Math.atan2(-(midX - p.x), -(dine.z - p.z));
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.leftLeg.rotation.x = Math.sin(t * 10) * 0.45;
      p.rig.rightLeg.rotation.x = -Math.sin(t * 10) * 0.45;
      p.rig.leftArm.rotation.x = -Math.sin(t * 10) * 0.35;
      p.rig.rightArm.rotation.x = Math.sin(t * 10) * 0.35;
      if (wt >= 1) {
        p.rig.leftLeg.rotation.x = 0;
        p.rig.rightLeg.rotation.x = 0;
        p.rig.leftArm.rotation.x = 0;
        p.rig.rightArm.rotation.x = 0;
        p.x = dine.x;
        p.z = dine.z;
        p.yaw = Math.PI; // face North toward dining table
        p.rig.group.rotation.y = p.yaw;
        this.homeActivity = 'eating';
        this.homeActivityTimer = 0;
        this.emitHud();
      }
      return;
    }

    if (this.homeActivity === 'eating') {
      p.rig.group.position.set(p.x, p.y - 0.18, p.z); // lowered gently sitting at dining chair
      p.rig.rightArm.rotation.x = -0.9 + Math.sin(t * 5.2) * 0.25;
      p.rig.leftArm.rotation.x = -0.5;
      if (t >= 4.5) {
        p.rig.group.position.set(p.x, p.y, p.z);
        this.injuryPct = Math.max(0, this.injuryPct - 18);
        p.hp = Math.min(p.maxHp, p.hp + 40);
        this.energyPct = Math.min(100, this.energyPct + 45);
        this.immunityPct = Math.min(100, this.immunityPct + 22);
        this.frustrationPct = Math.max(0, this.frustrationPct - 20);
        this.audio.playHealComplete();
        this.showNote('খাওয়া শেষ — হেলথ +৪০, ইনজুরি -১৮%, এনার্জি +৪৫% ও ইমিউনিটি +২২%!');
        this.exitHomeActivity(false);
      }
      return;
    }

    if (this.homeActivity === 'showering') {
      const fx = this.viceData.safeHouseShowerFx;
      if (fx) {
        fx.drops.forEach((d, idx) => {
          const cycle = (t * 2.8 + idx * 0.13) % 1;
          d.position.y = 4.2 + 2.2 - cycle * 1.95;
        });
      }
      p.rig.leftArm.rotation.x = -0.4 + Math.sin(t * 4) * 0.15;
      p.rig.rightArm.rotation.x = -0.4 + Math.cos(t * 4) * 0.15;
      if (t >= 4.0) {
        this.energyPct = Math.min(100, this.energyPct + 35);
        this.frustrationPct = Math.max(0, this.frustrationPct - 35);
        this.immunityPct = Math.min(100, this.immunityPct + 15);
        this.injuryPct = Math.max(0, this.injuryPct - 6);
        this.audio.playHealComplete();
        this.showNote('শাওয়ার সম্পন্ন — ফ্রেশনেস ও ইমিউনিটি +১৫% বেড়েছে!');
        this.exitHomeActivity(false);
      }
    }
  }

  public startMaternityCutscene(): void {
    if (!this.viceData) return;
    this.activeModal = null;
    this.phoneOpen = false;
    this.maternityActive = true;
    this.maternityTimer = 0;
    if (this.maternityRig) this.scene.remove(this.maternityRig.group);
    const h = this.viceData.hospitalReceptionPos;
    this.maternityRig = buildMaternityHospitalCutscene(h.x + 1.5, h.y, h.z + 2.5);
    this.scene.add(this.maternityRig.group);
    this.emitHud();
  }

  public exitMaternityCutscene(silent = false): void {
    this.maternityActive = false;
    this.maternityTimer = 0;
    if (this.maternityRig) {
      this.scene.remove(this.maternityRig.group);
      this.maternityRig = null;
    }
    if (!silent) {
      this.showNote('হাসপাতালের বিশেষ দৃশ্য শেষ হয়েছে');
      this.emitHud();
    }
  }

  public exportSaveBackupString(): string {
    this.persistViceSave();
    const cur = loadViceSave() ?? createDefaultViceSave();
    return exportViceSaveCode(cur);
  }

  public importSaveBackupString(code: string): boolean {
    const parsed = importViceSaveCode(code);
    if (!parsed) {
      this.showNote('ব্যাকআপ কোড সঠিক নয়!');
      return false;
    }
    saveViceSave(parsed);
    this.resetViceCityState();
    const p = this.getPlayer();
    if (p) {
      p.x = parsed.playerX;
      p.z = parsed.playerZ;
      p.y = groundHeightAt(p.x, p.z, this.mapConfig);
      p.yaw = parsed.playerYaw;
      p.hp = parsed.hp;
      if (parsed.weaponReserveAmmo) p.reserve = { ...p.reserve, ...parsed.weaponReserveAmmo };
    }
    this.showNote('ব্যাকআপ সেভ সফলভাবে রিস্টোর হয়েছে!');
    this.emitHud();
    return true;
  }

  public triggerReload(): void {
    const p = this.getPlayer();
    if (!p || !p.alive || p.inVehicleId !== null) return;
    this.startReload(p);
  }

  public triggerHeal(kind: 'bandage' | 'medkit'): void {
    const p = this.getPlayer();
    if (!p || !p.alive || p.inVehicleId !== null) return;
    if (kind === 'bandage' && p.bandages <= 0) return void this.showNote('ব্যান্ডেজ শেষ হয়ে গেছে');
    if (kind === 'medkit' && p.medkits <= 0) return void this.showNote('মেডকিট শেষ হয়ে গেছে');
    if (p.hp >= p.maxHp && !p.isBleeding) return void this.showNote('স্বাস্থ্য সম্পূর্ণ ঠিক আছে');
    p.healKind = kind;
    p.healTimer = kind === 'bandage' ? 1.8 : 3.0;
    this.showNote(kind === 'bandage' ? 'ব্যান্ডেজ লাগানো হচ্ছে...' : 'মেডকিট ব্যবহার হচ্ছে...');
  }

  public setFlyVerticalInput(dir: -1 | 0 | 1): void {
    this.flyVerticalInput = dir;
  }

  public advanceStory(): void {
    if (!this.storyActive) return;
    if (this.storyStep >= 8) {
      this.exitStory(false);
      return;
    }
    this.applyStoryStage(this.storyStep + 1);
    this.emitHud();
  }

  public exitStory(silent = false): void {
    if (!this.storyActive && !this.morningRig && !this.nightSleepRig && !this.wardrobeRig) return;
    this.storyActive = false;
    this.storyStep = 0;
    this.storyTimer = 0;
    this.storyStepDuration = 0;
    if (this.nightSleepRig) {
      this.scene.remove(this.nightSleepRig);
      this.nightSleepRig = null;
    }
    if (this.wardrobeRig) {
      this.scene.remove(this.wardrobeRig.group);
      this.wardrobeRig = null;
    }
    if (this.morningRig) {
      this.scene.remove(this.morningRig.group);
      this.morningRig = null;
    }
    if (this.viceData?.safeHouseAlmirahDoors) {
      this.viceData.safeHouseAlmirahDoors.left.rotation.y = 0;
      this.viceData.safeHouseAlmirahDoors.right.rotation.y = 0;
    }
    if (this.viceData?.sunriseSun) {
      this.viceData.sunriseSun.visible = false;
    }
    if (this.storyPartner) {
      this.storyPartner.rig.group.visible = true;
      this.storyPartner.rig.leftArm.rotation.set(0.05, 0, 0);
      this.storyPartner.rig.rightArm.rotation.set(0, 0, 0);
      this.storyPartner.rig.leftLeg.rotation.set(0, 0, 0);
      this.storyPartner.rig.rightLeg.rotation.set(0, 0, 0);
      this.storyPartner.rig.headGroup.rotation.set(0, 0, 0);
      this.storyPartner = null;
    }
    const p = this.getPlayer();
    if (p) {
      p.rig.group.visible = p.inVehicleId === null;
      p.rig.headGroup.rotation.set(0, 0, 0);
      p.rig.leftArm.rotation.set(0.65, 0, 0);
      p.rig.rightArm.rotation.set(0, 0, 0);
      p.rig.leftLeg.rotation.set(0, 0, 0);
      p.rig.rightLeg.rotation.set(0, 0, 0);
    }
    // Restore Vice City bright morning sunlight
    this.scene.background = new THREE.Color(this.mapConfig.skyHex);
    this.sunLight.color.setHex(this.mapConfig.sunHex);
    this.sunLight.intensity = this.mapConfig.sunIntensity;
    this.hemiLight.intensity = 0.88;
    if (!silent) {
      // Completing companion recovery heals deep injury, relieves frustration, boosts energy & sets 5-min cooldown
      const pHeal = this.getPlayer();
      if (pHeal) {
        pHeal.hp = pHeal.maxHp;
        pHeal.isBleeding = false;
        pHeal.bleedRate = 0;
      }
      this.injuryPct = 0;
      this.frustrationPct = 0;
      this.energyPct = 100;
      this.storyCooldownUntil = Date.now() + STORY_COOLDOWN_MS;
      this.persistViceSave();
      this.showNote('গভীর ইনজুরি সেরেছে, স্ট্রেস দূর হয়েছে ও এনার্জি ১০০%! (পরবর্তী ৫ মিনিট পর)');
      this.emitHud();
    }
  }

  private getStoryDialogues(name: string): Array<{ speaker: string; line: string; timeLabel: string; duration: number }> {
    return [
      {
        speaker: name,
        line: `"অ্যাই! রাস্তায় এভাবে দাঁড়িয়ে আছো কেন? সারাদিন দেখি শহরের এক প্রান্ত থেকে আরেক প্রান্তে ছুটে বেড়াও!"`,
        timeLabel: 'বিকেল ৪:৩০ — শহরের রাস্তা',
        duration: 0,
      },
      {
        speaker: 'আপনি',
        line: `"সত্যি বলতে কী ${name}, ব্যস্ততার মাঝেও তোমার কথাই মনে হচ্ছিল... চলো না, আজ আমার বাড়িতে গিয়ে একটু নিরিবিলিতে সময় কাটাই?"`,
        timeLabel: 'বিকেল ৫:১৫ — অভিমান ও মানভঞ্জন',
        duration: 0,
      },
      {
        speaker: name,
        line: `"বাহ! তোমার ঘরটা তো বেশ গোছানো—বড় টিভি, সোফা, ফ্রিজ, আলমারি সবই আছে! দরজাটা বন্ধ করে দাও।"`,
        timeLabel: 'সন্ধ্যা ৬:৫০ — নিজের বাড়িতে প্রবেশ',
        duration: 4.2,
      },
      {
        speaker: `আপনি ও ${name}`,
        line: `"আমি একটু ঘামের জামাটা বদলে আসি... হ্যাঙ্গারে ঝুলিয়ে আলমারি থেকে ফ্রেশ শার্টটা পরে নিই।" — "ঠিক আছে, আমি এখানে দাঁড়িয়ে দেখছি।"`,
        timeLabel: 'সন্ধ্যা ৭:০৫ — পোশাক বদলানো ও আলমারি',
        duration: 8.4,
      },
      {
        speaker: 'আপনি',
        line: `"এখন একটু ক্ষুধা পেয়েছে—তুমি কী খাবে বলো? তুমি রান্না করবে, নাকি আজ আমিই তোমার জন্য রান্না করবো?"`,
        timeLabel: 'সন্ধ্যা ৭:৩০ — রান্নাঘরের পাশে',
        duration: 4.4,
      },
      {
        speaker: `আপনি ও ${name}`,
        line: `"দুজনে মিলে রান্না ও খাওয়া সেরে সোফায় বসে অনেক গল্প হলো... বাইরে নিস্তব্ধ রাত, আর ঘরের ভেতর শুধুই আপন সময়।"`,
        timeLabel: 'রাত ৯:৪৫ — খাওয়া ও আড্ডা',
        duration: 4.6,
      },
      {
        speaker: 'গল্প',
        line: `"গভীর রাত... সারাদিনের ব্যস্ততার পর দুজনে একই বিছানায় পাশাপাশি শুয়ে ঘুমিয়ে পড়ে।"`,
        timeLabel: 'রাত ১২:১৫ — একই বিছানায় ঘুম',
        duration: 4.6,
      },
      {
        speaker: 'সকালের সূর্যোদয়',
        line: `"ভোর হলো... শহরের নদীর ওপার থেকে সোনালি সূর্য উঠছে, ভোরের আলো জানালার কাঁচ ভেদ করে ঘরের ভেতর ঢুকে পড়ছে!"`,
        timeLabel: 'সকাল ৬:০৫ — বাইরের সূর্যোদয়',
        duration: 4.6,
      },
      {
        speaker: name,
        line: `"উফ, সকাল হয়ে গেছে! আড়মোড়া ভাঙতেই চাদর সরে গেল... তুমি প্যান্ট আর শার্ট পরো, আমি চাদরটা বুকে তুলে জড়িয়ে নিচ্ছি!"`,
        timeLabel: 'সকাল ৬:২০ — বিছানায় সকাল',
        duration: 10.0,
      },
    ];
  }

  private startCompanionStory(npc: AmbientNpc): void {
    const p = this.getPlayer();
    if (!p || !this.viceData) return;
    if (
      (this.invitedNpc && npc.id === this.invitedNpc.id) ||
      this.getCurrentHotelFloor(p.x, p.y, p.z) !== null
    ) {
      this.startSuiteGatherSequence(npc);
      return;
    }
    const remMs = this.storyCooldownUntil - Date.now();
    if (remMs > 0) {
      const remSec = Math.ceil(remMs / 1000);
      const mins = Math.floor(remSec / 60);
      const secs = remSec % 60;
      this.showNote(`একটু বিশ্রাম নিন! পরবর্তী রিকভারি দৃশ্য ${mins}:${secs.toString().padStart(2, '0')} পরে চালু হবে।`);
      return;
    }
    this.storyActive = true;
    this.storyPartner = npc;
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.touch.firing = false;
    this.touch.moveX = 0;
    this.touch.moveZ = 0;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.applyStoryStage(0);
    this.emitHud();
  }

  private applyStoryStage(step: number): void {
    this.storyStep = step;
    this.storyTimer = 0;
    const p = this.getPlayer();
    const npc = this.storyPartner;
    if (!p || !npc || !this.viceData) return;

    const dialogues = this.getStoryDialogues(npc.name);
    this.storyStepDuration = dialogues[step]?.duration ?? 0;

    if (this.nightSleepRig) {
      this.scene.remove(this.nightSleepRig);
      this.nightSleepRig = null;
    }
    if (this.wardrobeRig) {
      this.scene.remove(this.wardrobeRig.group);
      this.wardrobeRig = null;
    }
    if (this.morningRig) {
      this.scene.remove(this.morningRig.group);
      this.morningRig = null;
    }
    if (this.viceData.safeHouseAlmirahDoors) {
      this.viceData.safeHouseAlmirahDoors.left.rotation.y = 0;
      this.viceData.safeHouseAlmirahDoors.right.rotation.y = 0;
    }
    this.viceData.sunriseSun.visible = step === 7;

    if (step === 0 || step === 1) {
      // Street meeting / persuasion facing each other (manual Next!)
      const dx = npc.x - p.x;
      const dz = npc.z - p.z;
      p.yaw = Math.atan2(-dx, -dz);
      p.rig.group.rotation.y = p.yaw;
      p.rig.group.visible = true;
      npc.yaw = Math.atan2(dx, dz);
      npc.rig.group.rotation.y = npc.yaw;
      npc.rig.group.visible = true;
      this.scene.background = new THREE.Color(step === 1 ? 0xd99b6d : this.mapConfig.skyHex);
      this.sunLight.color.setHex(step === 1 ? 0xffb878 : this.mapConfig.sunHex);
      this.sunLight.intensity = step === 1 ? 1.85 : this.mapConfig.sunIntensity;
    } else if (step === 2) {
      // Auto Step 2: Walk into Safe House living room & lock front door!
      const sh = this.viceData.safeHousePos;
      p.x = sh.x - 2.4;
      p.y = sh.y;
      p.z = sh.z - 0.6;
      p.yaw = -Math.PI * 0.25;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.group.visible = true;

      npc.x = sh.x - 1.2;
      npc.y = sh.y;
      npc.z = sh.z - 1.2;
      npc.yaw = Math.PI * 0.75;
      npc.rig.group.position.set(npc.x, npc.y, npc.z);
      npc.rig.group.rotation.y = npc.yaw;
      npc.rig.group.visible = true;

      const shDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseDoorId);
      if (shDoor) {
        shDoor.open = false;
        this.openDoorObsSet.delete(shDoor.obstacleIndex);
      }
      const shBackDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseBackDoorId);
      if (shBackDoor) {
        shBackDoor.open = false;
        this.openDoorObsSet.delete(shBackDoor.obstacleIndex);
      }
      this.scene.background = new THREE.Color(0x526488);
      this.sunLight.color.setHex(0xffc99e);
      this.sunLight.intensity = 1.25;
    } else if (step === 3) {
      // Auto Step 3: Continuous Wardrobe-Change Video (take off shirt -> bare torso -> hang on hanger -> open Almirah -> wear new shirt while partner watches!)
      p.rig.group.visible = false;
      npc.rig.group.visible = false;
      const wp = this.viceData.safeHouseWardrobePos;
      this.wardrobeRig = buildWardrobeChangeCutscene(wp.x, wp.y, wp.z, npc.skinHex, npc.hairHex);
      this.scene.add(this.wardrobeRig.group);

      this.scene.background = new THREE.Color(0x455373);
      this.sunLight.color.setHex(0xffcca0);
      this.sunLight.intensity = 1.22;
      this.hemiLight.intensity = 0.78;
    } else if (step === 4) {
      // Auto Step 4: Standing & walking by Kitchen & Fridge asking what to cook/eat
      const sh = this.viceData.safeHousePos;
      p.x = sh.x + 1.0;
      p.y = sh.y;
      p.z = sh.z - 5.2;
      p.yaw = -Math.PI * 0.48;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.group.visible = true;
      p.rig.uniformMat.color.setHex(0x4b8bbe);

      npc.x = sh.x + 3.4;
      npc.y = sh.y;
      npc.z = sh.z - 6.2;
      npc.yaw = Math.PI * 0.52;
      npc.rig.group.position.set(npc.x, npc.y, npc.z);
      npc.rig.group.rotation.y = npc.yaw;
      npc.rig.group.visible = true;

      this.scene.background = new THREE.Color(0x3a4768);
      this.sunLight.color.setHex(0xffc288);
      this.sunLight.intensity = 1.08;
      this.hemiLight.intensity = 0.7;
    } else if (step === 5) {
      // Auto Step 5: Evening dining & chatting cozily in living room
      const sh = this.viceData.safeHousePos;
      p.x = sh.x - 1.9;
      p.y = sh.y;
      p.z = sh.z - 4.2;
      p.yaw = -Math.PI * 0.45;
      p.rig.group.position.set(p.x, p.y, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.group.visible = true;

      npc.x = sh.x - 0.6;
      npc.y = sh.y;
      npc.z = sh.z - 4.3;
      npc.yaw = Math.PI * 0.55;
      npc.rig.group.position.set(npc.x, npc.y, npc.z);
      npc.rig.group.rotation.y = npc.yaw;
      npc.rig.group.visible = true;

      this.scene.background = new THREE.Color(0x162238);
      this.sunLight.color.setHex(0x8ea6da);
      this.sunLight.intensity = 0.72;
      this.hemiLight.intensity = 0.5;
    } else if (step === 6) {
      // Auto Step 6: Nighttime sleeping together side-by-side in the same double bed!
      p.rig.group.visible = false;
      npc.rig.group.visible = false;
      const bed = this.viceData.safeHouseBedPos;
      this.nightSleepRig = buildSleepingNightCutscene(bed.x, bed.y, bed.z, npc.skinHex, npc.hairHex);
      this.scene.add(this.nightSleepRig);

      this.scene.background = new THREE.Color(0x0b1222);
      this.sunLight.color.setHex(0x6b84be);
      this.sunLight.intensity = 0.35;
      this.hemiLight.intensity = 0.38;
    } else if (step === 7) {
      // Auto Step 7: Outside morning sunrise pan overlooking the river & rising golden sun!
      p.rig.group.visible = false;
      npc.rig.group.visible = false;
      this.viceData.sunriseSun.position.set(220, 6, 25);
      this.scene.background = new THREE.Color(0xd47856);
      this.sunLight.color.setHex(0xffb463);
      this.sunLight.intensity = 1.65;
      this.hemiLight.intensity = 0.78;
    } else if (step === 8) {
      // Auto Step 8: Morning inside sunlit bedroom:
      // Guy rises beside the bed putting on his shirt; partner sits wrapped in chador up to her neck!
      p.rig.group.visible = false;
      npc.rig.group.visible = false;
      const bed = this.viceData.safeHouseBedPos;
      this.morningRig = buildMorningBedroomCutscene(bed.x, bed.y, bed.z, npc.skinHex, npc.hairHex);
      this.scene.add(this.morningRig.group);

      this.scene.background = new THREE.Color(0xf6be83);
      this.sunLight.color.setHex(0xffd58f);
      this.sunLight.intensity = 2.1;
      this.hemiLight.intensity = 0.96;
    }
  }

  public triggerVehicleToggle(): void {
    const p = this.getPlayer();
    if (!p || !p.alive || this.storyActive) return;
    this.audio.unlock();
    if (p.inVehicleId !== null) {
      const v = this.vehicles.find((vh) => vh.id === p.inVehicleId);
      if (v) {
        v.driverId = null;
        p.x = v.x + Math.cos(v.yaw) * 2.8;
        p.z = v.z - Math.sin(v.yaw) * 2.8;
        p.y = groundHeightAt(p.x, p.z, this.mapConfig);
        p.rig.group.visible = true;
      }
      p.inVehicleId = null;
      this.flyVerticalInput = 0;
      this.audio.updateVehicleEngine(false, 0);
      this.showNote('যানবাহন থেকে নেমেছেন');
      return;
    }
    const near = this.findNearestVehicle(p.x, p.z, 6.4);
    if (near && near.hp > 0) {
      near.driverId = p.id;
      near.aiTraffic = false;
      p.inVehicleId = near.id;
      p.healTimer = 0;
      this.footstepDistAccum = 0;
      p.rig.group.visible = false;
      const msg =
        near.kind === 'helicopter'
          ? 'হেলিকপ্টার উড়াচ্ছেন! [Space] উপরে উঠুন, [C] নিচে নামুন'
          : near.kind === 'plane'
            ? 'এয়ারপ্লেন চালাচ্ছেন! গতি তুলে [Space] দিয়ে আকাশে উড়ুন'
            : near.kind === 'boat'
              ? 'স্পিডবোট চালাচ্ছেন — নদীর ঢেউয়ের ওপর দ্রুত চলুন!'
              : near.kind === 'police_car'
                ? 'পুলিশ প্যাট্রোল কার চালাচ্ছেন!'
                : 'গাড়ি চালাচ্ছেন — শহরের রাস্তায় ঘুরে বেড়ান';
      this.showNote(msg);
    }
  }

  private findNearestDoor(x: number, y: number, z: number, maxDist: number): InteractiveDoor | null {
    let best: InteractiveDoor | null = null;
    let bestD = maxDist;
    for (const d of this.doors) {
      if (Math.abs(y + 1.1 - d.y) > 2.6) continue;
      const dist = Math.hypot(x - d.x, z - d.z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }

  private findNearestFurniture(x: number, y: number, z: number, maxDist: number): InteractiveFurniture | null {
    let best: InteractiveFurniture | null = null;
    let bestD = maxDist;
    for (const f of this.furniture) {
      if (f.opened) continue;
      if (Math.abs(y + 0.9 - f.y) > 2.2) continue;
      const dist = Math.hypot(x - f.x, z - f.z);
      if (dist < bestD) {
        bestD = dist;
        best = f;
      }
    }
    return best;
  }

  private findNearestCompanion(x: number, z: number, maxDist: number): AmbientNpc | null {
    const p = this.getPlayer();
    if (this.invitedNpc && this.invitedNpc.alive && this.companionInvite.phase === 'inside') {
      const dy = p ? Math.abs(p.y - this.invitedNpc.y) : 0;
      if (dy < 2.6 && Math.hypot(x - this.invitedNpc.x, z - this.invitedNpc.z) < maxDist) {
        return this.invitedNpc;
      }
    }
    let best: AmbientNpc | null = null;
    let bestD = maxDist;
    for (const n of this.ambientNpcs) {
      if (!n.alive || n.gender !== 'female' || n.role !== 'citizen') continue;
      const dy = p ? Math.abs(p.y - n.y) : 0;
      if (dy > 2.6) continue;
      const d = Math.hypot(x - n.x, z - n.z);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  public triggerLoot(): void {
    const p = this.getPlayer();
    if (!p || !p.alive || p.inVehicleId !== null || this.storyActive) return;

    // 0. Vice City Interactions (Bank Cash, Safe, Bank Officer, ATM, Shops, Hospital, Bed, Pickpocket, Companion)
    if (this.mapConfig.id === 'vice_city' && this.viceData) {
      // 0a. Loot cash stacks inside Central Bank (respects pocketCap!)
      for (const cn of this.viceData.cashNodes) {
        if (!cn.taken && Math.hypot(p.x - cn.x, p.z - cn.z) < 3.4) {
          const space = Math.max(0, this.pocketCap - this.carriedCash);
          if (space <= 0) {
            this.showNote(`পকেট ভর্তি! (সর্বোচ্চ ${formatTaka(this.pocketCap)}) আগে ব্যাংকে বা সিন্দুকে জমা দিন!`);
            this.emitHud();
            return;
          }
          cn.taken = true;
          cn.mesh.visible = false;
          this.carriedCash += cn.amount;
          this.wantedStars = Math.max(this.wantedStars, 2);
          this.wantedCooldownPct = 0;
          this.policeSeenTimer = 0;
          this.frustrationPct = Math.min(100, this.frustrationPct + 12);
          for (const n of this.ambientNpcs) {
            if (n.role === 'guard' || n.role === 'manager' || n.role === 'police') n.alerted = true;
          }
          this.audio.playAirdropHorn();
          this.showNote(`+${formatTaka(cn.amount)} ব্যাংক থেকে লুট! দ্রুত পালিয়ে নিরাপদে জমা দিন!`);
          this.persistViceSave();
          this.emitHud();
          return;
        }
      }

      // 0b. Bank Officer Account Opening / Banking Desk
      if (Math.hypot(p.x - this.viceData.bankOfficerPos.x, p.z - this.viceData.bankOfficerPos.z) < 4.0) {
        this.activeModal = 'bank_account';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0c. ATM Booths
      for (const atm of this.viceData.atmPoints) {
        if (Math.hypot(p.x - atm.x, p.z - atm.z) < 3.4) {
          this.activeModal = 'atm';
          if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
          this.emitHud();
          return;
        }
      }

      // 0d. Safe House Safe Box / Vault (height-aware upstairs)
      if (Math.abs(p.y - this.viceData.safeHouseSafePos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseSafePos.x, p.z - this.viceData.safeHouseSafePos.z) < 3.4) {
        this.activeModal = 'safehouse_safe';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0e. Safe House Bed Sleep Cutscene (upstairs)
      if (Math.abs(p.y - this.viceData.safeHouseBedPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseBedPos.x, p.z - this.viceData.safeHouseBedPos.z) < 3.2) {
        this.startHomeSleepCutscene();
        return;
      }

      // 0e2. Safe House Kitchen Stove -> Cook & Auto-Walk to Dining Room & Eat! (downstairs)
      if (Math.abs(p.y - this.viceData.safeHouseCookPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseCookPos.x, p.z - this.viceData.safeHouseCookPos.z) < 3.2) {
        this.startCookAndDineSequence();
        return;
      }

      // 0e3. Safe House Rain Shower (upstairs bathroom)
      if (Math.abs(p.y - this.viceData.safeHouseShowerPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseShowerPos.x, p.z - this.viceData.safeHouseShowerPos.z) < 2.8) {
        this.startShowerCutscene();
        return;
      }

      // 0f. Mobile Shop
      if (Math.hypot(p.x - this.viceData.mobileShopPos.x, p.z - this.viceData.mobileShopPos.z) < 4.2) {
        this.activeModal = 'mobile_shop';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0g. Gun Shop / Armory
      if (Math.hypot(p.x - this.viceData.gunShopPos.x, p.z - this.viceData.gunShopPos.z) < 4.2) {
        this.activeModal = 'gun_shop';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0h. Hospital Reception & Billing
      if (Math.hypot(p.x - this.viceData.hospitalReceptionPos.x, p.z - this.viceData.hospitalReceptionPos.z) < 4.5) {
        this.activeModal = 'hospital_reception';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0h2. Five-Star Hotel Reception Desk
      if (Math.abs(p.y - this.viceData.hotelReceptionPos.y) < 2.2 && Math.hypot(p.x - this.viceData.hotelReceptionPos.x, p.z - this.viceData.hotelReceptionPos.z) < 4.2) {
        this.activeModal = 'hotel_reception';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0h3. Five-Star Hotel Elevator (Floors 1..5)
      if (this.getCurrentHotelFloor(p.x, p.y, p.z) !== null && Math.hypot(p.x - this.viceData.hotelElevatorPos.x, p.z - this.viceData.hotelElevatorPos.z) < 3.1) {
        this.activeModal = 'hotel_elevator';
        if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
        this.emitHud();
        return;
      }

      // 0h4. Booked Hotel Suite Quick Interactables (TV, Shower, Bed)
      if (this.bookedHotelRoom) {
        const suite = this.viceData.hotelSuites.find((s) => s.roomNo === this.bookedHotelRoom);
        if (suite && Math.abs(p.y - suite.floorY) < 2.2) {
          if (Math.hypot(p.x - suite.tvPos.x, p.z - suite.tvPos.z) < 2.6) {
            const on = !(this.hotelTvOnMap[suite.roomNo] ?? true);
            this.hotelTvOnMap[suite.roomNo] = on;
            const mat = suite.tvMesh.material as THREE.MeshStandardMaterial;
            mat.emissiveIntensity = on ? 0.65 : 0.04;
            this.audio.playReloadClick();
            this.showNote(on ? `রুম ${suite.roomNo} স্মার্ট টিভি চালু হয়েছে` : `রুম ${suite.roomNo} স্মার্ট টিভি বন্ধ হয়েছে`);
            this.emitHud();
            return;
          }
          if (Math.hypot(p.x - suite.showerPos.x, p.z - suite.showerPos.z) < 2.4) {
            this.hotelShowerActiveSuite = suite.roomNo;
            this.hotelShowerTimer = 0;
            suite.showerFx.activeGlow.visible = true;
            suite.showerFx.drops.forEach((d) => (d.visible = true));
            this.audio.playHealComplete();
            this.showNote(`রুম ${suite.roomNo} শাওয়ার চালু হয়েছে — সতেজ হচ্ছেন!`);
            this.emitHud();
            return;
          }
          if (Math.hypot(p.x - suite.bedPos.x, p.z - suite.bedPos.z) < 2.8) {
            p.hp = Math.min(p.maxHp, p.hp + 30);
            this.energyPct = 100;
            this.frustrationPct = Math.max(0, this.frustrationPct - 35);
            this.immunityPct = Math.min(100, this.immunityPct + 12);
            this.audio.playHealComplete();
            this.showNote(`রুম ${suite.roomNo}-এর আরামদায়ক বিছানায় বিশ্রাম নিলেন (+৩০ HP ও ১০০% এনার্জি)!`);
            this.persistViceSave();
            this.emitHud();
            return;
          }
        }
      }

      // 0i. Second Deposit Bank (quick deposit)
      if (this.carriedCash > 0) {
        for (const dp of this.viceData.depositPoints) {
          if (Math.hypot(p.x - dp.x, p.z - dp.z) < 4.5) {
            this.bankAccount.opened ? this.bankDeposit(this.carriedCash, 'bank') : this.safeDeposit(this.carriedCash);
            return;
          }
        }
      }

      // 0j. Pickpocket nearby citizen (male/vendor/non-police)
      let nearCitizen: AmbientNpc | null = null;
      let bestCD = 2.9;
      for (const n of this.ambientNpcs) {
        if (!n.alive || (n.role !== 'citizen' && n.role !== 'vendor')) continue;
        const d = Math.hypot(p.x - n.x, p.z - n.z);
        if (d < bestCD) {
          bestCD = d;
          nearCitizen = n;
        }
      }
      if (nearCitizen && nearCitizen.gender === 'male') {
        const gain = 180 + Math.floor(Math.random() * 290);
        this.addPocketCash(gain, `${nearCitizen.name}-এর পকেট থেকে`);
        const caughtByVictim = Math.random() < 0.55;
        let chaser: AmbientNpc | null = caughtByVictim ? nearCitizen : null;
        if (!chaser) {
          const witness = this.ambientNpcs.find(
            (w) =>
              w.alive &&
              w.id !== nearCitizen!.id &&
              (w.role === 'citizen' || w.role === 'vendor') &&
              w.gender === 'male' &&
              Math.hypot(w.x - nearCitizen!.x, w.z - nearCitizen!.z) < 9.5,
          );
          if (witness && Math.random() < 0.5) chaser = witness;
        }
        if (chaser) {
          chaser.hostile = true;
          chaser.alerted = true;
          chaser.chaseTimer = 180;
          chaser.doorBangCooldown = 1.5;
          this.pickpocketChaseSec = 180;
          this.pickpocketChaserName = chaser.name;
          this.showNote(`${chaser.name} পকেট মারা দেখে ফেলেছে! ৩ মিনিট ধরে ধাওয়া করবে — বাড়ি/হোটেলের দরজা বন্ধ করুন!`);
        }
        this.frustrationPct = Math.min(100, this.frustrationPct + 6);
        this.emitHud();
        return;
      }

      // 0k. Talk to any nearby female companion -> launch visual story recovery cutscene (5-min cooldown)!
      const partner = this.findNearestCompanion(p.x, p.z, 3.8);
      if (partner) {
        this.startCompanionStory(partner);
        return;
      }
    }

    // 1. Landed Airdrop (Top-tier weapon + instant HP boost + Level-3 Armor!)
    if (this.airdrop && this.airdrop.landed && !this.airdrop.looted) {
      if (Math.hypot(p.x - this.airdrop.x, p.z - this.airdrop.z) < 4.8) {
        this.airdrop.looted = true;
        p.armor = 100;
        p.armorLevel = 3;
        p.helmet = 100;
        p.helmetLevel = 3;
        p.hp = Math.min(p.maxHp, p.hp + 50);
        p.isBleeding = false;
        p.bleedRate = 0;
        p.medkits += 2;
        p.bandages += 3;
        p.reserve.m24 += 18;
        p.reserve.ak47 += 60;
        p.weaponId = 'm24';
        p.mag.m24 = WEAPONS.m24.magSize;
        this.audio.playHealComplete();
        this.showNote('এয়ারড্রপ লুট: M24-TAC, লেভেল-৩ আর্মার ও +৫০ HP!');
        this.emitHud();
        return;
      }
    }

    // 2. Openable Almirah / Searchable Bed inside buildings
    const furn = this.findNearestFurniture(p.x, p.y, p.z, 3.6);
    if (furn) {
      furn.opened = true;
      p.hp = Math.min(p.maxHp, p.hp + 20);
      p.bandages += 2;
      if (furn.kind === 'almirah') {
        p.reserve.ak47 += 45;
        p.reserve.mp5 += 40;
        p.armor = Math.min(100, p.armor + 35);
        p.armorLevel = Math.max(p.armorLevel, 2);
        this.showNote('আলমারি খোলা হয়েছে: অ্যামো, আর্মার ও +২০ HP পাওয়া গেছে!');
      } else {
        p.medkits += 1;
        p.reserve.m24 += 6;
        p.reserve.m870 += 8;
        this.showNote('বিছানা সার্চ সম্পন্ন: মেডকিট, ব্যান্ডেজ ও +২০ HP!');
      }
      this.audio.playReloadClick();
      this.emitHud();
      return;
    }

    // 3. Open / Close Hinged Building Door
    const door = this.findNearestDoor(p.x, p.y, p.z, 3.8);
    if (door) {
      if (door.id >= 9100 && door.id <= 9199 && this.viceData) {
        const suite = this.viceData.hotelSuites.find((s) => s.doorId === door.id);
        if (suite && this.bookedHotelRoom !== suite.roomNo) {
          this.showNote(`রুম ${suite.roomNo} তালাবদ্ধ — আগে নিচে রিসেপশন থেকে রুমটি বুক করুন!`);
          this.audio.playReloadClick();
          return;
        }
      }
      door.open = !door.open;
      if (door.open) {
        this.openDoorObsSet.add(door.obstacleIndex);
        if (this.invitedNpc && (this.companionInvite.phase === 'knocking' || this.companionInvite.phase === 'knocking_old')) {
          const dest = this.getCompanionDestinationCoords(this.companionInvite.targetKind, this.companionInvite.targetSuiteNo);
          if (dest && dest.doorId === door.id) {
            this.letInvitedCompanionInside();
            return;
          }
        }
      } else {
        this.openDoorObsSet.delete(door.obstacleIndex);
      }
      this.audio.playReloadClick();
      this.showNote(door.open ? 'দরজা খোলা হয়েছে' : 'দরজা বন্ধ করা হয়েছে');
      this.emitHud();
      return;
    }

    // 4. Ground / Interior Loot Crate
    const drop = this.findNearestLoot(p.x, p.z, 4.2);
    if (!drop) return;
    drop.picked = true;
    drop.mesh.visible = false;
    if (drop.kind === 'armor') {
      p.armor = 95;
      p.armorLevel = Math.max(p.armorLevel, 3);
      p.helmet = 90;
      p.helmetLevel = Math.max(p.helmetLevel, 3);
    } else if (drop.kind === 'meds') {
      p.medkits += 1;
      p.bandages += 3;
      p.hp = Math.min(p.maxHp, p.hp + 15);
    } else {
      p.reserve.ak47 += 60;
      p.reserve.mp5 += 64;
      p.reserve.m24 += 10;
      p.reserve.m870 += 12;
    }
    this.audio.playReloadClick();
    this.showNote(`লুট নেওয়া হয়েছে: ${drop.label}`);
    this.emitHud();
  }

  public triggerPing(type: PingType = 'enemy'): void {
    const p = this.getPlayer();
    if (!p || !p.alive || this.phase !== 'playing') return;
    this.audio.unlock();
    const dirX = -Math.sin(p.yaw);
    const dirZ = -Math.cos(p.yaw);
    const dist = 36;
    const half = this.mapConfig.playableHalf;
    const px = THREE.MathUtils.clamp(p.x + dirX * dist, -half, half);
    const pz = THREE.MathUtils.clamp(p.z + dirZ * dist, -half, half);
    const py = groundHeightAt(px, pz, this.mapConfig);

    const group = new THREE.Group();
    const color = type === 'enemy' ? 0xdc4c3e : type === 'loot' ? 0xd98a2b : type === 'vehicle' ? 0x4b8bbe : 0x5aa66c;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.22, 11, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    beam.position.y = 5.5;
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), new THREE.MeshBasicMaterial({ color }));
    diamond.position.y = 11.4;
    group.add(beam, diamond);
    group.position.set(px, py, pz);
    this.scene.add(group);

    const label = type === 'enemy' ? 'শত্রু' : type === 'loot' ? 'লুট' : type === 'vehicle' ? 'গাড়ি' : 'এখানে যাও';
    this.pings.push({ id: this.nextId++, type, label, x: px, y: py + 11.8, z: pz, mesh: group, expiresAt: this.elapsedMatch + 10 });
    if (this.pings.length > 5) {
      const old = this.pings.shift();
      if (old) this.scene.remove(old.mesh);
    }
    this.audio.playPing(type === 'enemy');
    this.showNote(`ট্যাকটিক্যাল পিং: ${label} (${Math.round(dist)}m)`);
  }

  public setPtt(active: boolean): void {
    this.pttActive = active;
    if (active) {
      this.audio.unlock();
      this.audio.playPing(false);
    }
    this.emitHud();
  }

  public setTouchInput(partial: Partial<TouchInput>): void {
    Object.assign(this.touch, partial);
  }

  public addTouchLook(dx: number, dy: number): void {
    this.touch.lookDx += dx;
    this.touch.lookDy += dy;
  }

  public triggerJump(): void {
    if (this.phase !== 'playing') return;
    this.touch.jumpQueued = true;
  }

  public toggleCrouch(): void {
    if (this.phase !== 'playing') return;
    this.touch.crouch = !this.touch.crouch;
    this.emitHud();
  }

  public toggleSprint(): void {
    if (this.phase !== 'playing') return;
    this.touch.sprint = !this.touch.sprint;
    this.emitHud();
  }

  public setRotatedViewport(rotated: boolean): void {
    this.rotatedViewport = rotated;
    this.handleResize();
  }

  public resize(): void {
    this.handleResize();
  }

  public addLobbyYaw(delta: number): void {
    this.lobbyYawOffset += delta;
  }

  public requestPointerLock(): void {
    if (this.phase === 'playing' && !this.pointerLocked) {
      try {
        this.renderer.domElement.requestPointerLock();
      } catch {
        // Drag look fallback remains active
      }
    }
  }

  private getPlayer(): Combatant | undefined {
    return this.combatants.find((c) => c.isPlayer);
  }

  private isInsideBuilding(x: number, z: number, y?: number): boolean {
    return this.interiors.some(
      (b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ && (y === undefined || y < b.roofY - 0.35),
    );
  }

  private getPlayerSurface(p: Combatant): FootstepSurface {
    if (isPointInWater(p.x, p.z, this.mapConfig) && p.y <= this.mapConfig.waterY + 0.55) {
      return 'water';
    }
    if (this.isInsideBuilding(p.x, p.z, p.y)) {
      return 'indoor';
    }
    if (this.mapConfig.id === 'vice_city') {
      const onRoad =
        Math.abs(p.x + 12) < 7.2 ||
        Math.abs(p.x - 92) < 6.5 ||
        (Math.abs(p.x + 124) < 6.0 && p.z > 48 && p.z < 218) ||
        Math.abs(p.z - 44) < 6.6 ||
        Math.abs(p.z - 122) < 6.4 ||
        Math.abs(p.z + 114) < 6.0 ||
        p.y > groundHeightAt(p.x, p.z, this.mapConfig) + 0.65;
      if (onRoad) return 'road';
    }
    return 'grass';
  }

  public triggerVehicleHorn(): void {
    const p = this.getPlayer();
    if (!p || !p.alive || p.inVehicleId === null) return;
    const v = this.vehicles.find((vh) => vh.id === p.inVehicleId);
    if (!v || v.hp <= 0 || v.kind === 'boat' || v.kind === 'helicopter' || v.kind === 'plane') return;
    this.audio.unlock();
    this.audio.playCarHorn(v.kind, 0);
  }

  private getPlayerShelterState(player: Combatant): {
    locked: boolean;
    building: 'house' | 'hotel' | null;
    openDoorPos?: { x: number; z: number };
    frontWaitPos?: { x: number; z: number };
    backWaitPos?: { x: number; z: number };
  } {
    if (!this.viceData) return { locked: false, building: null };
    const sh = this.viceData.safeHousePos;
    const shX = -68;
    const shZ = 80;
    // Duplex Villa (22x16 around -68, 80)
    if (Math.abs(player.x - shX) < 11.2 && Math.abs(player.z - shZ) < 8.2 && player.y < sh.y + 8.6) {
      const shDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseDoorId);
      const shBackDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseBackDoorId);
      const frontOpen = Boolean(shDoor?.open);
      const backOpen = Boolean(shBackDoor?.open);
      if (!frontOpen && !backOpen) {
        return {
          locked: true,
          building: 'house',
          frontWaitPos: { x: shX, z: shZ + 10.6 },
          backWaitPos: { x: this.viceData.safeHouseBackDoorPos.x, z: this.viceData.safeHouseBackDoorPos.z - 0.4 },
        };
      }
      return {
        locked: false,
        building: 'house',
        openDoorPos: frontOpen
          ? { x: shX, z: shZ + 7.2 }
          : { x: this.viceData.safeHouseBackDoorPos.x, z: shZ - 7.0 },
      };
    }
    // Booked 5-Star Hotel Suite
    if (this.bookedHotelRoom) {
      const suite = this.viceData.hotelSuites.find((s) => s.roomNo === this.bookedHotelRoom);
      if (
        suite &&
        Math.abs(player.x - suite.centerX) < 5.0 &&
        Math.abs(player.z - suite.centerZ) < 4.6 &&
        Math.abs(player.y - suite.floorY) < 2.2
      ) {
        const sDoor = this.doors.find((d) => d.id === suite.doorId);
        if (sDoor && !sDoor.open) {
          const hc = this.viceData.hotelCenter;
          return {
            locked: true,
            building: 'hotel',
            frontWaitPos: { x: hc.x, z: hc.z + 13.8 },
          };
        }
      }
    }
    return { locked: false, building: null };
  }

  private showNote(text: string): void {
    this.statusNote = text;
    this.statusNoteTimer = 3.0;
  }

  private startReload(c: Combatant): void {
    const def = WEAPONS[c.weaponId];
    if (c.reloadTimer > 0 || c.mag[c.weaponId] >= def.magSize) return;
    if (c.reserve[c.weaponId] <= 0) {
      if (c.isPlayer) this.showNote('রিজার্ভ অ্যামো শেষ');
      return;
    }
    c.reloadTimer = def.reloadTime;
    c.healTimer = 0;
    if (c.isPlayer) this.audio.playReloadClick();
  }

  private findNearestVehicle(x: number, z: number, maxDist: number): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const d = Math.hypot(x - v.x, z - v.z);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private findNearestLoot(x: number, z: number, maxDist: number): LootDrop | null {
    let best: LootDrop | null = null;
    let bestD = maxDist;
    for (const l of this.loots) {
      if (l.picked) continue;
      const d = Math.hypot(x - l.x, z - l.z);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  private pushOutOfObstacles(x: number, z: number, radius: number, currentY?: number): { x: number; z: number } {
    const half = this.mapConfig.playableHalf;
    let rx = THREE.MathUtils.clamp(x, -half, half);
    let rz = THREE.MathUtils.clamp(z, -half, half);
    for (let i = 0; i < this.obstacles.length; i++) {
      if (this.openDoorObsSet.has(i)) continue;
      const ob = this.obstacles[i];
      if (currentY !== undefined) {
        if (currentY + 0.35 > ob.topY) continue;
        if (ob.minY !== undefined && currentY + 1.8 < ob.minY) continue;
      }
      const cx = THREE.MathUtils.clamp(rx, ob.minX, ob.maxX);
      const cz = THREE.MathUtils.clamp(rz, ob.minZ, ob.maxZ);
      const dx = rx - cx;
      const dz = rz - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          rx = cx + (dx / dist) * radius;
          rz = cz + (dz / dist) * radius;
        } else {
          const left = Math.abs(rx - ob.minX);
          const right = Math.abs(ob.maxX - rx);
          const back = Math.abs(rz - ob.minZ);
          const front = Math.abs(ob.maxZ - rz);
          const m = Math.min(left, right, back, front);
          if (m === left) rx = ob.minX - radius;
          else if (m === right) rx = ob.maxX + radius;
          else if (m === back) rz = ob.minZ - radius;
          else rz = ob.maxZ + radius;
        }
      }
    }
    return { x: rx, z: rz };
  }

  private getVehicleRadius(kind: VehicleKind): number {
    if (kind === 'plane') return 3.6;
    if (kind === 'helicopter') return 2.9;
    if (kind === 'ambulance') return 2.55;
    if (kind === 'boat') return 2.55;
    return 2.18;
  }

  private getVehicleMass(kind: VehicleKind): number {
    if (kind === 'plane') return 2.8;
    if (kind === 'helicopter') return 2.2;
    if (kind === 'boat') return 1.85;
    if (kind === 'ambulance') return 1.75;
    if (kind === 'police_car') return 1.18;
    if (kind === 'sport') return 0.94;
    return 1.05;
  }

  private getAircraftLandingY(x: number, z: number, currentY: number): number {
    let best = Math.max(this.mapConfig.waterY + 0.2, getSurfaceHeightAt(x, z, currentY, this.mapConfig));
    for (let i = 0; i < this.obstacles.length; i++) {
      if (this.openDoorObsSet.has(i)) continue;
      const ob = this.obstacles[i];
      if (ob.topY < 2.2) continue;
      if (x >= ob.minX - 0.6 && x <= ob.maxX + 0.6 && z >= ob.minZ - 0.6 && z <= ob.maxZ + 0.6) {
        if (currentY + 1.5 >= ob.topY && ob.topY > best) {
          best = ob.topY;
        }
      }
    }
    return best;
  }

  private setVehicleBrakeLights(v: Vehicle, braking: boolean): void {
    const lights = v.rig.brakeLights;
    if (!lights || lights.length === 0) return;
    const hex = braking ? 0xff2222 : 0x5c0c0c;
    for (const m of lights) {
      const mat = m.material as THREE.MeshBasicMaterial;
      if (mat.color.getHex() !== hex) mat.color.setHex(hex);
    }
  }

  private flashEmergencySiren(v: Vehicle): void {
    const siren = v.rig.group.getObjectByName('sirenBar');
    if (!siren) return;
    const flash = Math.sin(performance.now() * 0.015 + v.id * 1.3) > 0;
    const rLamp = siren.children[0] as THREE.Mesh | undefined;
    const bLamp = siren.children[1] as THREE.Mesh | undefined;
    if (rLamp) (rLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0xff2222 : 0x450a0a);
    if (bLamp) (bLamp.material as THREE.MeshBasicMaterial).color.setHex(flash ? 0x172554 : 0x3b82f6);
  }

  private spawnCrashSmoke(x: number, y: number, z: number, count = 2): void {
    if (this.sparks.length > 90) return;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.smokeGeo, this.smokeMat);
      m.position.set(x + (Math.random() - 0.5) * 0.9, y, z + (Math.random() - 0.5) * 0.9);
      const sc = 0.7 + Math.random() * 0.7;
      m.scale.setScalar(sc);
      this.scene.add(m);
      this.sparks.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 1.8 + Math.random() * 1.6,
        vz: (Math.random() - 0.5) * 1.4,
        life: 0.7 + Math.random() * 0.45,
      });
    }
  }

  private resolveVehicleCollisions(mover: Vehicle, player: Combatant, applyPlayerEffects: boolean): void {
    const rA = this.getVehicleRadius(mover.kind);
    const mA = this.getVehicleMass(mover.kind);
    const fxA = -Math.sin(mover.yaw);
    const fzA = -Math.cos(mover.yaw);
    const vxA = fxA * mover.speed + (mover.knockVx ?? 0);
    const vzA = fzA * mover.speed + (mover.knockVz ?? 0);

    for (const other of this.vehicles) {
      if (other.id === mover.id) continue;
      // Separate airborne craft cleanly from ground traffic below them
      if (Math.abs(mover.y - other.y) > 3.2) continue;

      const rB = this.getVehicleRadius(other.kind);
      const minDist = rA + rB;
      const dx = mover.x - other.x;
      const dz = mover.z - other.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) continue;

      const dist = Math.sqrt(distSq);
      let nx = 1;
      let nz = 0;
      if (dist > 0.001) {
        nx = dx / dist;
        nz = dz / dist;
      } else {
        nx = fxA;
        nz = fzA;
      }
      const pen = minDist - dist;
      const mB = this.getVehicleMass(other.kind);
      const invSum = 1 / (mA + mB);
      const shareA = mB * invSum;
      const shareB = mA * invSum;

      // Mass-weighted positional separation clamped out of buildings
      const sepA = this.pushOutOfObstacles(mover.x + nx * pen * shareA, mover.z + nz * pen * shareA, rA * 0.85, mover.y);
      mover.x = sepA.x;
      mover.z = sepA.z;
      const sepB = this.pushOutOfObstacles(other.x - nx * pen * shareB, other.z - nz * pen * shareB, rB * 0.85, other.y);
      other.x = sepB.x;
      other.z = sepB.z;
      other.y =
        other.kind === 'helicopter' || other.kind === 'plane'
          ? Math.max(other.y, this.getAircraftLandingY(other.x, other.z, other.y))
          : Math.max(this.mapConfig.waterY - 0.35, getSurfaceHeightAt(other.x, other.z, other.y, this.mapConfig));
      other.rig.group.position.set(other.x, other.y, other.z);

      const fxB = -Math.sin(other.yaw);
      const fzB = -Math.cos(other.yaw);
      const vxB = fxB * other.speed + (other.knockVx ?? 0);
      const vzB = fzB * other.speed + (other.knockVz ?? 0);

      // Relative velocity along contact normal (negative means closing in)
      const relN = (vxA - vxB) * nx + (vzA - vzB) * nz;
      if (relN < 0) {
        const impact = -relN;
        const restitution = 0.28;
        const impulse = (-(1 + restitution) * relN) / (1 / mA + 1 / mB);

        const dvAx = (impulse / mA) * nx;
        const dvAz = (impulse / mA) * nz;
        const dvBx = -(impulse / mB) * nx;
        const dvBz = -(impulse / mB) * nz;

        // Transfer forward component directly to speed, sideways to skid/knock velocity
        mover.speed = THREE.MathUtils.clamp(mover.speed + (dvAx * fxA + dvAz * fzA) * 0.72, -16, 46);
        mover.knockVx = THREE.MathUtils.clamp((mover.knockVx ?? 0) + dvAx * 0.45, -14, 14);
        mover.knockVz = THREE.MathUtils.clamp((mover.knockVz ?? 0) + dvAz * 0.45, -14, 14);

        other.speed = THREE.MathUtils.clamp(other.speed + (dvBx * fxB + dvBz * fzB) * 0.55, -14, 34);
        other.knockVx = THREE.MathUtils.clamp((other.knockVx ?? 0) + dvBx * 0.85, -16, 16);
        other.knockVz = THREE.MathUtils.clamp((other.knockVz ?? 0) + dvBz * 0.85, -16, 16);
        if (other.aiTraffic && impact > 2.5) {
          other.jamTimer = Math.max(other.jamTimer ?? 0, 1.4);
        }

        if (impact > 4.2) {
          const cx = other.x + nx * rB;
          const cz = other.z + nz * rB;
          this.spawnSparks(cx, mover.y + 1.0, cz, Math.min(10, Math.round(impact * 0.8)));
          if (impact > 8.5) this.spawnCrashSmoke(cx, mover.y + 1.1, cz, 2);

          const dmgA = Math.min(28, Math.round((impact - 3.5) * 1.15 * shareA * 2));
          const dmgB = Math.min(32, Math.round((impact - 3.5) * 1.25 * shareB * 2));
          mover.hp = Math.max(0, mover.hp - dmgA);
          other.hp = Math.max(0, other.hp - dmgB);

          if (applyPlayerEffects && impact > 6.0) {
            const pDmg = Math.min(26, Math.round((impact - 4.5) * 0.95));
            if (pDmg > 0) {
              player.hp = Math.max(0, player.hp - pDmg);
              this.injuryPct = Math.min(100, this.injuryPct + Math.round(pDmg * 0.55));
              this.timeSinceDamage = 0;
              this.damageVignette = Math.min(1, this.damageVignette + Math.min(0.65, impact * 0.045));
              this.audio.playDamageTaken();
              this.showNote(`গাড়িতে ধাক্কা! -${pDmg} HP`);
              if (player.hp <= 0) {
                this.eliminate(player, null, 'গাড়ি দুর্ঘটনা', false);
              }
            }
          }
        }
      }
    }
  }

  private resolveVehicleVsPeople(v: Vehicle, player: Combatant): void {
    const spd = Math.abs(v.speed);
    if (spd < 4.5) return;
    const hitR = this.getVehicleRadius(v.kind) + 0.55;
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);

    // Light bump against standing ambient NPCs
    for (const npc of this.ambientNpcs) {
      if (!npc.alive || Math.abs(npc.y - v.y) > 2.2) continue;
      const dx = npc.x - v.x;
      const dz = npc.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d < hitR) {
        const nx = d > 0.01 ? dx / d : fx;
        const nz = d > 0.01 ? dz / d : fz;
        const impulse = 4.6 + spd * 0.55;
        npc.knockVx = (npc.knockVx ?? 0) + nx * impulse;
        npc.knockVz = (npc.knockVz ?? 0) + nz * impulse;
        npc.staggerTimer = 0.48;
        npc.staggerPitch = 0.36;
        const safe = this.pushOutOfObstacles(npc.x + nx * 0.85, npc.z + nz * 0.85, 0.55, npc.y);
        npc.x = safe.x;
        npc.z = safe.z;
        npc.rig.group.position.set(npc.x, npc.y, npc.z);
        if (spd > 7.5) {
          npc.hp -= Math.min(45, spd * 2.1);
          npc.alerted = true;
          this.spawnSparks(npc.x, npc.y + 1.0, npc.z, 4);
          if (npc.hp <= 0) {
            npc.alive = false;
            npc.rig.group.rotation.x = Math.PI * 0.48;
            npc.rig.group.position.y = npc.y + 0.25;
            if (v.driverId === player.id && this.mapConfig.id === 'vice_city') {
              this.wantedStars = Math.min(4, Math.max(this.wantedStars, 1));
              this.wantedCooldownPct = 100;
              this.showNote('গাড়ি চাপা দুর্ঘটনা! পুলিশ সতর্ক হয়েছে।');
            }
          }
        }
      }
    }

    // Knockback against enemy combatants in BR/TDM mode
    for (const c of this.combatants) {
      if (!c.alive || c.id === v.driverId || c.inVehicleId !== null || Math.abs(c.y - v.y) > 2.2) continue;
      const dx = c.x - v.x;
      const dz = c.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d < hitR) {
        const nx = d > 0.01 ? dx / d : fx;
        const nz = d > 0.01 ? dz / d : fz;
        const impulse = 5.2 + spd * 0.58;
        c.knockVx = (c.knockVx ?? 0) + nx * impulse;
        c.knockVz = (c.knockVz ?? 0) + nz * impulse;
        c.staggerPitch = 0.34;
        c.staggerRoll = (Math.random() - 0.5) * 0.32;
        const safe = this.pushOutOfObstacles(c.x + nx * 1.1, c.z + nz * 1.1, 0.7, c.y);
        c.x = safe.x;
        c.z = safe.z;
        if (spd > 8.5) {
          const hitDmg = Math.min(52, Math.round(spd * 2.2));
          c.hp = Math.max(0, c.hp - hitDmg);
          if (c.isPlayer) {
            this.damageVignette = Math.min(1, this.damageVignette + 0.55);
            this.recoilPitchOffset += 0.05;
            this.audio.playDamageTaken();
            this.showNote(`গাড়ির ধাক্কা! -${hitDmg} HP`);
          }
          if (c.hp <= 0) {
            const drv = this.combatants.find((x) => x.id === v.driverId) ?? null;
            this.eliminate(c, drv, 'গাড়ি দুর্ঘটনা', false);
          }
        }
      }
    }
  }

  private stepVehicleKnockback(v: Vehicle, dt: number): void {
    const kvx = v.knockVx ?? 0;
    const kvz = v.knockVz ?? 0;
    if (Math.abs(kvx) < 0.04 && Math.abs(kvz) < 0.04) {
      v.knockVx = 0;
      v.knockVz = 0;
      return;
    }
    const r = this.getVehicleRadius(v.kind) * 0.85;
    const next = this.pushOutOfObstacles(v.x + kvx * dt, v.z + kvz * dt, r, v.y);
    v.x = next.x;
    v.z = next.z;
    v.y =
      v.kind === 'helicopter' || v.kind === 'plane'
        ? Math.max(v.y, this.getAircraftLandingY(v.x, v.z, v.y))
        : Math.max(this.mapConfig.waterY - 0.35, getSurfaceHeightAt(v.x, v.z, v.y, this.mapConfig));
    v.knockVx = THREE.MathUtils.damp(kvx, 0, 5.2, dt);
    v.knockVz = THREE.MathUtils.damp(kvz, 0, 5.2, dt);
    v.rig.group.position.set(v.x, v.y, v.z);
  }

  private fireWeapon(shooter: Combatant, aimDirX: number, aimDirY: number, aimDirZ: number): void {
    const def = WEAPONS[shooter.weaponId];
    if (shooter.fireCooldown > 0 || shooter.reloadTimer > 0 || shooter.inVehicleId !== null) return;
    if (shooter.isPlayer && this.mapConfig.id === 'vice_city' && !this.isMultiplayer && this.weaponHolstered) {
      this.showNote('হাত খালি! গুলি করতে আগে অস্ত্র বের করুন (G বা হোলস্টার বাটন)');
      return;
    }
    if (shooter.mag[shooter.weaponId] <= 0) {
      this.startReload(shooter);
      return;
    }

    shooter.mag[shooter.weaponId] -= 1;
    shooter.fireCooldown = 1 / def.fireRate;
    shooter.healTimer = 0;

    shooter.rig.muzzlePoint.getWorldPosition(_vecA);
    const player = this.getPlayer();
    const distToPlayer = player ? Math.hypot(shooter.x - player.x, shooter.z - player.z) : 0;
    this.audio.playGunshot(shooter.weaponId, THREE.MathUtils.clamp(distToPlayer / 150, 0, 1));

    this.muzzleLight.position.copy(_vecA);
    this.muzzleLight.intensity = shooter.isPlayer ? 4.2 : 2.5;
    this.muzzleLightTimer = 0.05;

    const speed = Math.hypot(shooter.vx, shooter.vz);
    const isAds = shooter.isPlayer && (this.rightMouseDown || this.touch.ads);
    const spread = (def.spreadBase + (speed > 2 ? def.spreadMove : 0)) * (isAds ? 0.42 : 1);

    for (let i = 0; i < def.pellets; i++) {
      const dx = aimDirX + (Math.random() - 0.5) * spread;
      const dy = aimDirY + (Math.random() - 0.5) * spread;
      const dz = aimDirZ + (Math.random() - 0.5) * spread;
      const len = Math.hypot(dx, dy, dz) || 1;
      const nx = dx / len;
      const ny = dy / len;
      const nz = dz / len;

      const mesh = new THREE.Mesh(this.tracerGeo, shooter.isPlayer || shooter.isAlly ? this.tracerMatPlayer : this.tracerMatEnemy);
      mesh.position.copy(_vecA);
      _vecB.set(_vecA.x + nx, _vecA.y + ny, _vecA.z + nz);
      mesh.lookAt(_vecB);
      this.scene.add(mesh);

      this.projectiles.push({
        mesh,
        x: _vecA.x,
        y: _vecA.y,
        z: _vecA.z,
        vx: nx * def.bulletSpeed,
        vy: ny * def.bulletSpeed,
        vz: nz * def.bulletSpeed,
        life: def.range / def.bulletSpeed,
        ownerId: shooter.id,
        ownerTeam: shooter.teamId,
        weaponId: shooter.weaponId,
      });
    }

    if (shooter.isPlayer && this.isMultiplayer) {
      this.mp?.sendFire({
        x: _vecA.x,
        y: _vecA.y,
        z: _vecA.z,
        dx: aimDirX,
        dy: aimDirY,
        dz: aimDirZ,
        weaponId: shooter.weaponId,
      });
    }

    if (shooter.isPlayer) {
      const kickMult = isAds ? 0.7 : 1.0;
      this.recoilPitchOffset += def.recoilPitch * kickMult;
      this.recoilYawOffset += (Math.random() - 0.5) * def.recoilYaw * 2 * kickMult;
      if (this.mapConfig.id === 'vice_city') {
        for (const n of this.ambientNpcs) {
          if (!n.alive) continue;
          const d = Math.hypot(n.x - shooter.x, n.z - shooter.z);
          if (d < 42) {
            n.alerted = true;
            if (n.role === 'police' || n.role === 'guard') {
              this.wantedStars = Math.max(this.wantedStars, 1);
              this.wantedCooldownPct = 0;
              this.policeSeenTimer = 0;
            }
          }
        }
      }
    }

    if (shooter.isPlayer && this.mapConfig.id === 'vice_city') {
      // Alert nearby citizens within 38m so they panic and sprint away from gunshots!
      for (const npc of this.ambientNpcs) {
        if (!npc.alive || npc.role !== 'citizen') continue;
        const d = Math.hypot(npc.x - shooter.x, npc.z - shooter.z);
        if (d < 38) {
          npc.alerted = true;
          npc.waitTimer = 0;
          const awayX = d > 0.1 ? (npc.x - shooter.x) / d : 1;
          const awayZ = d > 0.1 ? (npc.z - shooter.z) / d : 0;
          npc.goalX = npc.x + awayX * 34 + (Math.random() - 0.5) * 10;
          npc.goalZ = npc.z + awayZ * 34 + (Math.random() - 0.5) * 10;
        }
      }
    }
    if (shooter.mag[shooter.weaponId] === 0 && shooter.reserve[shooter.weaponId] > 0) {
      this.startReload(shooter);
    }
  }

  private spawnSparks(x: number, y: number, z: number, count = 4): void {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this.sparkMat);
      m.position.set(x, y, z);
      this.scene.add(m);
      this.sparks.push({
        mesh: m,
        vx: (Math.random() - 0.5) * 6,
        vy: 1.5 + Math.random() * 4.5,
        vz: (Math.random() - 0.5) * 6,
        life: 0.25 + Math.random() * 0.2,
      });
    }
  }

  private applyDamage(
    victim: Combatant,
    attacker: Combatant | null,
    weaponId: WeaponId,
    isHeadshot: boolean,
    shotDirX = 0,
    shotDirZ = 0,
  ): void {
    if (!victim.alive) return;
    const def = WEAPONS[weaponId];
    const raw = def.damage * (isHeadshot ? def.headshotMult : 1.0);
    let absorbed = 0;

    if (isHeadshot && victim.helmet > 0) {
      const blockRatio = 0.22 * victim.helmetLevel * (1 - def.armorPen * 0.45);
      absorbed = Math.min(victim.helmet, raw * blockRatio);
      victim.helmet = Math.max(0, victim.helmet - absorbed * 0.9);
      if (victim.helmet <= 0) victim.helmetLevel = 0;
    } else if (!isHeadshot && victim.armor > 0) {
      const blockRatio = 0.2 * victim.armorLevel * (1 - def.armorPen * 0.4);
      absorbed = Math.min(victim.armor, raw * blockRatio);
      victim.armor = Math.max(0, victim.armor - absorbed * 0.85);
      if (victim.armor <= 0) victim.armorLevel = 0;
    }

    const finalDmg = Math.max(3, raw - absorbed);
    victim.hp = Math.max(0, victim.hp - finalDmg);

    // Directional knockback & hit flinch
    let kx = shotDirX;
    let kz = shotDirZ;
    if (kx === 0 && kz === 0 && attacker) {
      const d = Math.hypot(victim.x - attacker.x, victim.z - attacker.z) || 1;
      kx = (victim.x - attacker.x) / d;
      kz = (victim.z - attacker.z) / d;
    }
    const kickScale = weaponId === 'm870' ? 6.5 : weaponId === 'm24' ? 5.8 : 3.2;
    victim.knockVx = (victim.knockVx ?? 0) + kx * kickScale;
    victim.knockVz = (victim.knockVz ?? 0) + kz * kickScale;
    victim.staggerPitch = isHeadshot ? -0.35 : -0.22;
    victim.staggerRoll = (Math.random() - 0.5) * 0.26;

    if (Math.random() < def.bleedChance && victim.hp > 0) {
      victim.isBleeding = true;
      victim.bleedRate = Math.min(5.5, victim.bleedRate + 1.8);
    }

    if (attacker?.isPlayer) {
      this.damageDealt += Math.round(finalDmg);
      this.hitFlash = 1;
      this.headshotHit = isHeadshot;
      this.audio.playHitMarker(isHeadshot, absorbed > 4);
    }
    if (victim.isPlayer) {
      this.timeSinceDamage = 0;
      this.damageBlocked += Math.round(absorbed);
      this.damageVignette = Math.min(1, this.damageVignette + 0.65);
      this.recoilPitchOffset += isHeadshot ? 0.055 : 0.032;
      this.recoilYawOffset += (Math.random() - 0.5) * 0.04;
      if (this.mapConfig.id === 'vice_city' && !this.isMultiplayer) {
        this.injuryPct = Math.min(85, this.injuryPct + finalDmg * 0.48);
        this.frustrationPct = Math.min(100, this.frustrationPct + 5);
        this.energyPct = Math.max(10, this.energyPct - 2.5);
      }
    }

    if (victim.hp <= 0) this.eliminate(victim, attacker, def.name, isHeadshot);
  }

  private eliminate(victim: Combatant, killer: Combatant | null, weaponName: string, isHeadshot: boolean): void {
    // In Vice City story map, player is rescued by ambulance & wakes up at Hospital Bed instead of match over
    if (victim.isPlayer && this.mapConfig.id === 'vice_city' && !this.isMultiplayer && this.viceData) {
      if (victim.inVehicleId !== null) {
        const v = this.vehicles.find((vh) => vh.id === victim.inVehicleId);
        if (v) v.driverId = null;
        victim.inVehicleId = null;
      }
      const hb = this.viceData.hospitalBedRespawnPos;
      victim.x = hb.x;
      victim.y = hb.y;
      victim.z = hb.z;
      victim.yaw = hb.yaw;
      victim.hp = 85;
      victim.isBleeding = false;
      victim.bleedRate = 0;
      this.wantedStars = 0;
      this.wantedCooldownPct = 0;
      for (const n of this.ambientNpcs) n.alerted = false;
      this.injuryPct = Math.min(45, Math.max(18, this.injuryPct * 0.6));
      this.energyPct = 70;
      const paid = Math.min(HOSPITAL_RESPAWN_BILL, this.bankAccount.balance + this.carriedCash + this.safeCash);
      if (paid > 0) this.spendFromAccountOrPocket(paid, 'জরুরি অ্যাম্বুলেন্স ও হাসপাতাল বিল', 'hospital');
      this.audio.playHealComplete();
      this.showNote(`অ্যাম্বুলেন্স আপনাকে হাসপাতালে এনেছে! জরুরি বিল ${formatTaka(paid)}`);
      this.persistViceSave();
      this.emitHud();
      return;
    }
    victim.alive = false;
    victim.rig.group.visible = false;
    if (victim.inVehicleId !== null) {
      const v = this.vehicles.find((vh) => vh.id === victim.inVehicleId);
      if (v) v.driverId = null;
      victim.inVehicleId = null;
    }

    if (killer?.isPlayer && victim.teamId !== killer.teamId) {
      this.kills += 1;
      if (isHeadshot) this.headshots += 1;
      this.killFlash = 1;
      this.showNote(`এলিমিনেট: ${victim.name}${isHeadshot ? ' (হেডশট)' : ''}`);
    }

    this.killFeed.unshift({
      id: this.nextId++,
      killer: killer ? killer.name : 'স্টর্ম জোন',
      victim: victim.name,
      weapon: weaponName,
      isHeadshot,
      isPlayerInvolved: Boolean(killer?.isPlayer || victim.isPlayer),
    });
    if (this.killFeed.length > 5) this.killFeed.pop();
    this.checkMatchEnd();
  }

  private checkMatchEnd(): void {
    if (this.phase !== 'playing') return;
    const player = this.getPlayer();
    const alive = this.combatants.filter((c) => c.alive);
    const enemyAlive = alive.filter((c) => c.teamId !== 0);

    if (player && !player.alive) {
      this.phase = 'eliminated';
      this.audio.updateVehicleEngine(false, 0);
      this.summary = {
        won: false,
        placement: alive.length + 1,
        totalAliveStart: this.totalAliveStart,
        kills: this.kills,
        headshots: this.headshots,
        damageDealt: this.damageDealt,
        damageBlocked: this.damageBlocked,
        survivalSeconds: Math.round(this.elapsedMatch),
        distanceTraveled: Math.round(this.distanceTraveled),
      };
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      this.emitHud();
    } else if (!this.practiceMode && enemyAlive.length === 0) {
      this.phase = 'victory';
      this.audio.updateVehicleEngine(false, 0);
      this.summary = {
        won: true,
        placement: 1,
        totalAliveStart: this.totalAliveStart,
        kills: this.kills,
        headshots: this.headshots,
        damageDealt: this.damageDealt,
        damageBlocked: this.damageBlocked,
        survivalSeconds: Math.round(this.elapsedMatch),
        distanceTraveled: Math.round(this.distanceTraveled),
      };
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
      this.emitHud();
    }
  }

  private spawnAirdrop(): void {
    if (this.airdrop) this.scene.remove(this.airdrop.rig.group);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * Math.max(8, this.nextZoneRadius * 0.55);
    const x = THREE.MathUtils.clamp(this.nextZoneCenterX + Math.cos(angle) * dist, -110, 110);
    const z = THREE.MathUtils.clamp(this.nextZoneCenterZ + Math.sin(angle) * dist, -110, 110);
    const rig = createAirdropMesh();
    const startY = 85;
    rig.group.position.set(x, startY, z);
    this.scene.add(rig.group);

    this.airdrop = { active: true, landed: false, looted: false, x, y: startY, z, rig };
    this.audio.playAirdropHorn();
    this.showNote('সতর্কতা: আকাশ থেকে এয়ারড্রপ সাপ্লাই নামছে!');
  }

  private updateZoneMeshes(): void {
    const hideStorm = this.mapConfig.id === 'vice_city' || this.isMultiplayer;
    this.zoneWallMesh.visible = !hideStorm;
    this.zoneGroundRing.visible = !hideStorm;
    this.nextZoneRingMesh.visible = !hideStorm;

    this.zoneWallMesh.position.x = this.zoneCenterX;
    this.zoneWallMesh.position.z = this.zoneCenterZ;
    this.zoneWallMesh.scale.set(this.zoneRadius, 1, this.zoneRadius);

    this.zoneGroundRing.position.x = this.zoneCenterX;
    this.zoneGroundRing.position.z = this.zoneCenterZ;
    this.zoneGroundRing.scale.set(this.zoneRadius, this.zoneRadius, 1);

    this.nextZoneRingMesh.position.x = this.nextZoneCenterX;
    this.nextZoneRingMesh.position.z = this.nextZoneCenterZ;
    this.nextZoneRingMesh.scale.set(this.nextZoneRadius, this.nextZoneRadius, 1);
  }

  private stepSimulation(dt: number): void {
    // Heroic wide-landscape Lobby framing around player & squadmates
    if (this.phase === 'lobby') {
      this.lobbyAngle += dt * 0.14;
      const p = this.getPlayer();
      const px = p ? p.x : 0;
      const pz = p ? p.z : 18;
      const py = p ? p.y : groundHeightAt(px, pz, this.mapConfig);
      const orbitAngle = this.lobbyYawOffset + Math.sin(this.lobbyAngle) * 0.22;
      const camDist = 6.9;
      const camY = py + 2.35 + Math.sin(this.lobbyAngle * 0.6) * 0.18;
      this.camera.position.set(px + Math.sin(orbitAngle) * camDist, camY, pz + Math.cos(orbitAngle) * camDist);
      this.camera.lookAt(px, py + 1.25, pz - 1.5);
      if (this.waterMesh) {
        this.waterMesh.position.y = this.mapConfig.waterY + Math.sin(performance.now() * 0.001) * 0.1;
      }
      if (this.waterTexture) {
        this.waterTexture.offset.x = (performance.now() * 0.00003) % 1;
        this.waterTexture.offset.y = (performance.now() * 0.000018) % 1;
      }
      updateWorldAnimations(performance.now() * 0.001);
      return;
    }

    if (this.phase !== 'playing') return;
    this.elapsedMatch += dt;

    this.hitFlash = Math.max(0, this.hitFlash - dt * 4.5);
    this.killFlash = Math.max(0, this.killFlash - dt * 2.1);
    this.damageVignette = Math.max(0, this.damageVignette - dt * 1.8);
    if (this.statusNoteTimer > 0) {
      this.statusNoteTimer -= dt;
      if (this.statusNoteTimer <= 0) this.statusNote = null;
    }
    if (this.muzzleLightTimer > 0) {
      this.muzzleLightTimer -= dt;
      if (this.muzzleLightTimer <= 0) this.muzzleLight.intensity = 0;
    }

    this.recoilPitchOffset = THREE.MathUtils.damp(this.recoilPitchOffset, 0, 8, dt);
    this.recoilYawOffset = THREE.MathUtils.damp(this.recoilYawOffset, 0, 8, dt);

    // Smoothly interpolate real human remote avatars + emit local state at 20Hz
    if (this.isMultiplayer) {
      if (this.respawnTimer > 0) {
        this.respawnTimer = Math.max(0, this.respawnTimer - dt);
      }
      const pMe = this.getPlayer();
      if (pMe && pMe.alive) {
        this.mp?.sendState({
          x: pMe.x,
          y: pMe.y,
          z: pMe.z,
          yaw: pMe.yaw,
          crouching: pMe.crouching,
          weaponId: pMe.weaponId,
          inVehicle: pMe.inVehicleId !== null,
        });
      }
      this.remoteAvatars.forEach((av) => {
        if (!av.alive) return;
        const moveDist = Math.hypot(av.tx - av.x, av.tz - av.z);
        av.x = THREE.MathUtils.damp(av.x, av.tx, 14, dt);
        av.y = THREE.MathUtils.damp(av.y, av.ty, 14, dt);
        av.z = THREE.MathUtils.damp(av.z, av.tz, 14, dt);
        av.yaw = THREE.MathUtils.damp(av.yaw, av.tyaw, 14, dt);
        av.rig.group.position.set(av.x, av.y, av.z);
        av.rig.group.rotation.y = av.yaw;
        av.nameSprite.position.set(av.x, av.y + 2.55, av.z);
        if (moveDist > 0.08 && !av.inVehicle) {
          av.walkCycle += dt * 10;
          const sw = Math.sin(av.walkCycle) * 0.52;
          av.rig.leftLeg.rotation.x = sw;
          av.rig.rightLeg.rotation.x = -sw;
        } else {
          av.rig.leftLeg.rotation.x = THREE.MathUtils.damp(av.rig.leftLeg.rotation.x, 0, 10, dt);
          av.rig.rightLeg.rotation.x = THREE.MathUtils.damp(av.rig.rightLeg.rotation.x, 0, 10, dt);
        }
      });
    }

    // Clear, steady Safe Zone shrinking lifecycle (gentle pause in 0-bot solo free-explore mode or 2-team TDM)
    const currentPhaseCfg = ZONE_PHASES[Math.min(this.zonePhase, ZONE_PHASES.length - 1)];
    if (!this.practiceMode && !this.isMultiplayer) {
      if (!this.zoneShrinking) {
        this.zoneTimer -= dt;
        if (this.zoneTimer <= 0) {
          this.zoneShrinking = true;
          this.showNote(`সেফ-জোন সংকুচিত হচ্ছে (ফেজ ${this.zonePhase + 1})!`);
        }
      } else {
      const shrinkSpeed = Math.max(3.6, (this.zoneRadius - this.nextZoneRadius) * 0.14);
      this.zoneRadius = Math.max(this.nextZoneRadius, this.zoneRadius - shrinkSpeed * dt);
      this.zoneCenterX = THREE.MathUtils.lerp(this.zoneCenterX, this.nextZoneCenterX, dt * 0.22);
      this.zoneCenterZ = THREE.MathUtils.lerp(this.zoneCenterZ, this.nextZoneCenterZ, dt * 0.22);

      if (Math.abs(this.zoneRadius - this.nextZoneRadius) < 0.8) {
        this.zoneShrinking = false;
        if (this.zonePhase < ZONE_PHASES.length - 1) {
          this.zonePhase += 1;
          const np = ZONE_PHASES[this.zonePhase];
          this.zoneTimer = np.wait;
          this.nextZoneRadius = Math.min(this.zoneRadius * 0.65, np.radius);
          this.nextZoneCenterX += (Math.random() - 0.5) * 18;
          this.nextZoneCenterZ += (Math.random() - 0.5) * 18;
          this.showNote(`নতুন সেফ-জোন ফেজ ${this.zonePhase + 1} ঘোষিত হয়েছে`);
        } else {
          this.zoneTimer = 0;
        }
      }
      }
    }
    this.updateZoneMeshes();

    // Airdrop cycle (Battle Royale / non-Vice-City maps)
    if (this.mapConfig.id !== 'vice_city') {
      this.airdropTimer -= dt;
      if (this.airdropTimer <= 0 && !this.airdrop) this.spawnAirdrop();
    }
    if (this.airdrop) {
      const groundY = highestSurfaceAt(this.airdrop.x, this.airdrop.z, this.mapConfig);
      if (!this.airdrop.landed) {
        this.airdrop.y = Math.max(groundY, this.airdrop.y - dt * 11.5);
        this.airdrop.rig.group.position.y = this.airdrop.y;
        this.airdrop.rig.group.rotation.y += dt * 0.35;
        if (this.airdrop.y <= groundY + 0.05) {
          this.airdrop.landed = true;
          this.airdrop.rig.chute.visible = false;
          this.airdrop.rig.smokePuffs.forEach((sf) => (sf.visible = true));
          this.showNote('এয়ারড্রপ মাটিতে নেমেছে — লাল ধোঁয়া অনুসরণ করুন');
        }
      } else {
        this.airdrop.rig.smokePuffs.forEach((sf, idx) => {
          sf.position.y = 2.8 + ((this.elapsedMatch * 2.2 + idx * 3.1) % 19);
          sf.rotation.y += dt * 0.6;
        });
      }
    }

    // Vice City Continuous Living Video Cutscene Playback (Street manual; Inside House 100% Automatic!)
    if (this.storyActive && this.viceData) {
      this.storyTimer += dt;
      const st = this.storyTimer;
      const pCut = this.getPlayer();
      const npcCut = this.storyPartner;

      if ((this.storyStep === 0 || this.storyStep === 1) && pCut && npcCut) {
        // Living conversational gestures & natural breathing on the street
        pCut.rig.leftArm.rotation.x = 0.25 + Math.sin(st * 2.6) * 0.22;
        pCut.rig.headGroup.rotation.y = Math.sin(st * 1.4) * 0.1;
        npcCut.rig.leftArm.rotation.x = 0.18 + Math.cos(st * 2.9) * 0.24;
        npcCut.rig.rightArm.rotation.x = -0.18 + Math.sin(st * 2.4) * 0.2;
        npcCut.rig.headGroup.rotation.y = Math.sin(st * 1.6) * 0.12;
      } else if (this.storyStep === 2 && pCut && npcCut) {
        // Continuous walk inside Safe House living room toward sofa/TV
        const walkPct = THREE.MathUtils.clamp(st / 2.6, 0, 1);
        const sh = this.viceData.safeHousePos;
        pCut.x = THREE.MathUtils.lerp(sh.x - 2.4, sh.x - 1.1, walkPct);
        pCut.z = THREE.MathUtils.lerp(sh.z - 0.6, sh.z - 2.9, walkPct);
        pCut.rig.group.position.set(pCut.x, pCut.y, pCut.z);
        npcCut.x = THREE.MathUtils.lerp(sh.x - 1.2, sh.x + 0.1, walkPct);
        npcCut.z = THREE.MathUtils.lerp(sh.z - 1.2, sh.z - 3.6, walkPct);
        npcCut.rig.group.position.set(npcCut.x, npcCut.y, npcCut.z);
        const stride = walkPct < 1 ? Math.sin(st * 7.2) * 0.48 : 0;
        pCut.rig.leftLeg.rotation.x = stride;
        pCut.rig.rightLeg.rotation.x = -stride;
        npcCut.rig.leftLeg.rotation.x = -stride;
        npcCut.rig.rightLeg.rotation.x = stride;
        pCut.rig.leftArm.rotation.x = walkPct < 1 ? -stride * 0.65 : 0.22 + Math.sin(st * 2.5) * 0.2;
        npcCut.rig.leftArm.rotation.x = walkPct < 1 ? stride * 0.65 : 0.28 + Math.cos(st * 3.1) * 0.24;
        npcCut.rig.headGroup.rotation.y = Math.sin(st * 1.8) * 0.15;
      } else if (this.storyStep === 3 && this.wardrobeRig) {
        // Continuous 8.4s Wardrobe-Change Video:
        // 0.0..2.8s: Slip off old olive shirt exposing sculpted bare chest
        // 2.8..4.8s: Turn & hang old shirt cleanly onto wooden Hanger Stand
        // 4.8..6.4s: Open Almirah doors & draw out fresh sky-blue shirt
        // 6.4..8.4s: Put on & button fresh shirt while partner stands watching!
        const wr = this.wardrobeRig;
        const wp = this.viceData.safeHouseWardrobePos;
        const doors = this.viceData.safeHouseAlmirahDoors;
        const guy = wr.guyRig;
        const girl = wr.partnerRig;

        // Female partner breathing & attentive watching tracking his movement
        girl.leftArm.rotation.x = 0.08 + Math.sin(st * 1.9) * 0.05;
        girl.rightArm.rotation.x = 0.06 - Math.sin(st * 1.9) * 0.05;
        girl.headGroup.rotation.y = THREE.MathUtils.clamp((st - 3.0) * 0.08, -0.18, 0.24) + Math.sin(st * 1.3) * 0.04;
        girl.headGroup.rotation.x = Math.sin(st * 1.7) * 0.04;

        if (st < 2.8) {
          const t = THREE.MathUtils.clamp(st / 2.8, 0, 1);
          const armRaise = Math.sin(t * Math.PI) * 1.45;
          guy.leftArm.rotation.x = -armRaise;
          guy.rightArm.rotation.x = -armRaise;
          guy.group.position.set(wp.x - 0.65, wp.y, wp.z - 0.15);
          guy.group.rotation.y = Math.PI * 0.72;
          // Lift old shirt off chest & forward off shoulders
          wr.oldShirtGroup.position.set(
            wp.x - 0.65 - t * 0.18,
            wp.y + Math.sin(t * Math.PI * 0.65) * 0.34,
            wp.z - 0.15 + t * 0.28,
          );
          wr.oldShirtGroup.rotation.y = THREE.MathUtils.lerp(Math.PI * 0.72, Math.PI * 0.2, t);
        } else if (st < 4.8) {
          const t = THREE.MathUtils.clamp((st - 2.8) / 2.0, 0, 1);
          // Turn & step slightly toward hanger stand, extending right arm to hang old shirt
          guy.group.position.set(
            THREE.MathUtils.lerp(wp.x - 0.65, wp.x - 0.52, t),
            wp.y,
            THREE.MathUtils.lerp(wp.z - 0.15, wp.z + 0.18, t),
          );
          guy.group.rotation.y = THREE.MathUtils.lerp(Math.PI * 0.72, Math.PI * 0.06, t);
          guy.leftLeg.rotation.x = Math.sin(t * Math.PI * 2) * 0.25;
          guy.rightLeg.rotation.x = -Math.sin(t * Math.PI * 2) * 0.25;
          guy.rightArm.rotation.x = THREE.MathUtils.lerp(-0.9, -1.15 * (1 - t), t);
          guy.leftArm.rotation.x = 0.05;
          // Glide old shirt seamlessly onto the wooden hanger hook & keep it hanging there!
          wr.oldShirtGroup.position.set(
            THREE.MathUtils.lerp(wp.x - 0.83, wp.x - 0.22, t),
            THREE.MathUtils.lerp(wp.y + 0.28, wp.y + 0.16, t),
            THREE.MathUtils.lerp(wp.z + 0.13, wp.z + 0.75, t),
          );
          wr.oldShirtGroup.rotation.y = THREE.MathUtils.lerp(Math.PI * 0.2, 0, t);
        } else if (st < 6.4) {
          const t = THREE.MathUtils.clamp((st - 4.8) / 1.6, 0, 1);
          // Old shirt stays hung on hanger
          wr.oldShirtGroup.position.set(wp.x - 0.22, wp.y + 0.16, wp.z + 0.75);
          wr.oldShirtGroup.rotation.y = 0;

          // Swing Almirah doors wide open!
          if (doors) {
            doors.left.rotation.y = THREE.MathUtils.lerp(0, -1.7, Math.min(1, t * 1.4));
            doors.right.rotation.y = THREE.MathUtils.lerp(0, 1.7, Math.min(1, t * 1.4));
          }

          // Hero faces Almirah (+X), cleanly showing sculpted back, spinal groove & tapered waist to camera!
          guy.group.position.set(
            THREE.MathUtils.lerp(wp.x - 0.52, wp.x + 0.25, t),
            wp.y,
            THREE.MathUtils.lerp(wp.z + 0.18, wp.z - 0.35, t),
          );
          guy.group.rotation.y = THREE.MathUtils.lerp(Math.PI * 0.06, -Math.PI * 0.48, t);
          guy.leftLeg.rotation.x = Math.sin(t * Math.PI * 2) * 0.25;
          guy.rightLeg.rotation.x = -Math.sin(t * Math.PI * 2) * 0.25;
          guy.rightArm.rotation.x = -Math.sin(t * Math.PI) * 1.05;
          guy.leftArm.rotation.x = -Math.sin(t * Math.PI) * 0.75;

          // Fresh shirt glides out of Almirah onto his torso
          wr.newShirtGroup.position.set(
            THREE.MathUtils.lerp(wp.x + 1.55, guy.group.position.x, t),
            THREE.MathUtils.lerp(wp.y + 0.1, wp.y, t),
            THREE.MathUtils.lerp(wp.z - 0.55, guy.group.position.z, t),
          );
          wr.newShirtGroup.rotation.y = THREE.MathUtils.lerp(Math.PI * 0.5, guy.group.rotation.y, t);
        } else {
          const t = THREE.MathUtils.clamp((st - 6.4) / 2.0, 0, 1);
          if (doors) {
            doors.left.rotation.y = -1.7;
            doors.right.rotation.y = 1.7;
          }
          // Hero turns back toward partner & camera & buttons up fresh shirt panels seamlessly!
          guy.group.position.set(
            THREE.MathUtils.lerp(wp.x + 0.25, wp.x - 0.35, t),
            wp.y,
            wp.z - 0.35,
          );
          guy.group.rotation.y = THREE.MathUtils.lerp(-Math.PI * 0.48, Math.PI * 0.65, Math.min(1, t * 1.3));
          guy.leftLeg.rotation.x = 0;
          guy.rightLeg.rotation.x = 0;
          wr.newShirtGroup.position.copy(guy.group.position);
          wr.newShirtGroup.rotation.copy(guy.group.rotation);
          wr.newLeftPanel.position.x = THREE.MathUtils.lerp(-0.24, -0.105, t);
          wr.newRightPanel.position.x = THREE.MathUtils.lerp(0.24, 0.105, t);
          guy.rightArm.rotation.x = 0.65 + Math.sin(st * 4.2) * 0.22 * (1 - t);
          guy.leftArm.rotation.x = 0.55 + Math.cos(st * 3.8) * 0.2 * (1 - t);
        }
      } else if (this.storyStep === 4 && pCut && npcCut) {
        // Walk near Kitchen & expressive dialogue
        const wpct = THREE.MathUtils.clamp(st / 1.8, 0, 1);
        const sh = this.viceData.safeHousePos;
        pCut.x = THREE.MathUtils.lerp(sh.x + 1.0, sh.x + 1.85, wpct);
        pCut.z = THREE.MathUtils.lerp(sh.z - 5.2, sh.z - 6.3, wpct);
        pCut.rig.group.position.set(pCut.x, pCut.y, pCut.z);
        const sw = wpct < 1 ? Math.sin(st * 6.8) * 0.42 : 0;
        pCut.rig.leftLeg.rotation.x = sw;
        pCut.rig.rightLeg.rotation.x = -sw;
        pCut.rig.leftArm.rotation.x = 0.35 + Math.sin(st * 3.0) * 0.24;
        npcCut.rig.leftArm.rotation.x = 0.2 + Math.cos(st * 2.5) * 0.22;
        npcCut.rig.headGroup.rotation.y = Math.sin(st * 1.5) * 0.12;
      } else if (this.storyStep === 5 && pCut && npcCut) {
        // Cozy evening chat gestures in living room
        pCut.rig.leftArm.rotation.x = 0.25 + Math.sin(st * 2.2) * 0.2;
        pCut.rig.headGroup.rotation.y = Math.sin(st * 1.3) * 0.1;
        npcCut.rig.leftArm.rotation.x = 0.3 + Math.cos(st * 2.6) * 0.22;
        npcCut.rig.headGroup.rotation.y = Math.sin(st * 1.6) * 0.12;
      } else if (this.storyStep === 6 && this.nightSleepRig) {
        // Gentle subtle breathing motion while sleeping together
        this.nightSleepRig.scale.y = 1 + Math.sin(st * 1.8) * 0.006;
      } else if (this.storyStep === 7) {
        // Rising golden morning sun over river & Vice City horizon
        const t = THREE.MathUtils.clamp(st / Math.max(1, this.storyStepDuration), 0, 1);
        this.viceData.sunriseSun.position.y = THREE.MathUtils.lerp(4, 44, t);
        this.sunLight.intensity = THREE.MathUtils.lerp(1.3, 2.2, t);
      } else if (this.storyStep === 8 && this.morningRig) {
        updateMorningBedroomCutscene(this.morningRig, st);
      }

      if (this.storyStep >= 2 && this.storyStepDuration > 0 && this.storyTimer >= this.storyStepDuration) {
        if (this.storyStep < 8) {
          this.applyStoryStage(this.storyStep + 1);
          this.emitHud();
        } else {
          this.exitStory(false);
        }
      }
    }

    if (this.suiteGatherActive && this.suiteGatherPartner && this.viceData) {
      this.suiteGatherTimer += dt;
      const st = this.suiteGatherTimer;
      const venue = this.getSuiteGatherVenue();
      const pCut = this.getPlayer();
      const part = this.suiteGatherPartner;

      if (venue && this.suiteGatherStage === 'sofa_chat' && pCut) {
        pCut.rig.headGroup.rotation.y = -0.22 + Math.sin(st * 1.4) * 0.08;
        pCut.rig.leftArm.rotation.x = 0.35 + Math.sin(st * 2.1) * 0.14;
        part.rig.headGroup.rotation.y = 0.22 + Math.cos(st * 1.5) * 0.08;
        part.rig.rightArm.rotation.x = 0.3 + Math.cos(st * 2.3) * 0.14;
      } else if (venue && (this.suiteGatherStage === 'player_shower' || this.suiteGatherStage === 'partner_shower')) {
        if (venue.showerFx) {
          venue.showerFx.drops.forEach((d, idx) => {
            const cycle = (st * 2.8 + idx * 0.13) % 1;
            d.position.y = venue.showerStand.y + 2.2 - cycle * 1.95;
          });
        }
        if (this.suiteShowerRig) {
          this.suiteShowerRig.leftArm.rotation.x = -0.42 + Math.sin(st * 4.2) * 0.18;
          this.suiteShowerRig.rightArm.rotation.x = -0.42 + Math.cos(st * 4.2) * 0.18;
        }
      } else if (venue && this.suiteGatherStage === 'bed_lean' && pCut) {
        pCut.rig.headGroup.rotation.y = -0.28 + Math.sin(st * 1.2) * 0.08;
        part.rig.headGroup.rotation.y = 0.28 + Math.cos(st * 1.3) * 0.08;
      }

      if (this.suiteGatherDuration > 0 && st >= this.suiteGatherDuration) {
        this.advanceSuiteGatherStage();
      }
    }

    const player = this.getPlayer();
    if (this.maternityActive && this.maternityRig) {
      this.maternityTimer += dt;
      updateMaternityHospitalCutscene(this.maternityRig, this.maternityTimer);
      if (this.maternityTimer >= 15.0) this.exitMaternityCutscene(false);
    }
    if (player && this.homeActivity) {
      this.updateHomeActivity(player, dt);
    }
    if (player && player.alive && !this.storyActive && !this.suiteGatherActive && !this.maternityActive && !this.homeActivity && !this.activeModal && !this.phoneOpen) {
      this.updatePlayer(player, dt);
      // Gentle immunity-assisted recovery when healthy & rested
      if (this.mapConfig.id === 'vice_city' && !this.isMultiplayer && this.immunityPct >= 60 && this.injuryPct > 0 && this.timeSinceDamage > 12) {
        this.injuryPct = Math.max(0, this.injuryPct - dt * 0.25);
      }
    }

    // Vice City Living Traffic, Citizen AI, Day/Night Weather, Hotel Elevator/Shower FX, Auto-Save
    if (this.mapConfig.id === 'vice_city' && !this.isMultiplayer && player && player.alive) {
      this.updateDayNightAndWeather(player, dt);
      this.updateViceCitySimulation(player, dt);
      if (this.viceData) {
        const targetCarY = this.viceData.hotelFloorYs[Math.max(0, this.hotelElevatorFloor - 1)] ?? this.viceData.hotelFloorYs[0];
        this.viceData.hotelElevatorCar.position.y = THREE.MathUtils.damp(
          this.viceData.hotelElevatorCar.position.y,
          targetCarY,
          5.5,
          dt,
        );
        if (this.hotelShowerActiveSuite) {
          this.hotelShowerTimer += dt;
          const shSuite = this.viceData.hotelSuites.find((s) => s.roomNo === this.hotelShowerActiveSuite);
          if (shSuite) {
            const relBase = shSuite.floorY - this.viceData.hotelCenter.y + 0.18;
            shSuite.showerFx.drops.forEach((d, idx) => {
              const cycle = (this.hotelShowerTimer * 2.8 + idx * 0.15) % 1;
              d.position.y = relBase + 2.15 - cycle * 1.85;
            });
            if (this.hotelShowerTimer >= 4.5) {
              shSuite.showerFx.activeGlow.visible = false;
              shSuite.showerFx.drops.forEach((d) => (d.visible = false));
              this.energyPct = Math.min(100, this.energyPct + 25);
              this.immunityPct = Math.min(100, this.immunityPct + 12);
              this.hotelShowerActiveSuite = null;
              this.showNote('হোটেল স্যুইটে শাওয়ার সম্পন্ন — এনার্জি ও সতেজতা বেড়েছে!');
            }
          }
        }
      }
      this.viceSaveTimer += dt;
      if (this.viceSaveTimer >= 5.0) {
        this.viceSaveTimer = 0;
        this.persistViceSave();
      }
    }

    for (const c of this.combatants) {
      if (!c.alive || c.isPlayer) continue;
      this.updateBot(c, dt);
    }

    for (const c of this.combatants) {
      if (!c.alive) continue;
      if (
        c.isPlayer &&
        (this.storyActive || this.suiteGatherActive || this.maternityActive || Boolean(this.homeActivity))
      ) {
        continue;
      }
      c.fireCooldown = Math.max(0, c.fireCooldown - dt);

      if (c.reloadTimer > 0) {
        c.reloadTimer -= dt;
        if (c.reloadTimer <= 0) {
          const def = WEAPONS[c.weaponId];
          const needed = def.magSize - c.mag[c.weaponId];
          const take = Math.min(needed, c.reserve[c.weaponId]);
          c.mag[c.weaponId] += take;
          c.reserve[c.weaponId] -= take;
        }
      }

      if (c.healTimer > 0) {
        c.healTimer -= dt;
        if (c.healTimer <= 0 && c.healKind) {
          if (c.healKind === 'bandage' && c.bandages > 0) {
            c.bandages -= 1;
            c.hp = Math.min(c.maxHp, c.hp + 25);
          } else if (c.healKind === 'medkit' && c.medkits > 0) {
            c.medkits -= 1;
            c.hp = Math.min(c.maxHp, c.hp + 75);
          }
          c.isBleeding = false;
          c.bleedRate = 0;
          c.healKind = null;
          if (c.isPlayer) {
            this.audio.playHealComplete();
            this.showNote('রক্তপাত বন্ধ হয়েছে ও স্বাস্থ্য পুনরুদ্ধার হয়েছে');
          }
        }
      }

      if (c.isBleeding) {
        c.hp = Math.max(0, c.hp - c.bleedRate * dt);
        if (c.isPlayer) this.timeSinceDamage = 0;
        if (c.hp <= 0) {
          this.eliminate(c, null, 'ব্লিডিং', false);
          continue;
        }
      }

      const distZone = Math.hypot(c.x - this.zoneCenterX, c.z - this.zoneCenterZ);
      const inStormNow = distZone > this.zoneRadius;
      if (inStormNow) {
        c.hp = Math.max(0, c.hp - currentPhaseCfg.dps * dt);
        if (c.isPlayer) {
          this.timeSinceDamage = 0;
          this.damageVignette = Math.max(this.damageVignette, 0.35);
        }
        if (c.hp <= 0) {
          this.eliminate(c, null, 'স্টর্ম জোন', false);
          continue;
        }
      }

      // Gradual passive Health Regeneration after avoiding damage for 4.5s (capped by deep injury in Vice City!)
      if (c.isPlayer) {
        this.timeSinceDamage += dt;
        const injuryCap =
          this.mapConfig.id === 'vice_city' && !this.isMultiplayer
            ? Math.max(32, c.maxHp - this.injuryPct * 0.55)
            : c.maxHp;
        if (!c.isBleeding && !inStormNow && this.timeSinceDamage >= 4.5 && c.hp < injuryCap) {
          c.hp = Math.min(injuryCap, c.hp + 2.5 * dt);
        }
      }

      if (c.inVehicleId === null && (Math.abs(c.knockVx ?? 0) > 0.08 || Math.abs(c.knockVz ?? 0) > 0.08)) {
        const kp = this.pushOutOfObstacles(c.x + (c.knockVx ?? 0) * dt, c.z + (c.knockVz ?? 0) * dt, 0.68, c.y);
        c.x = kp.x;
        c.z = kp.z;
        c.knockVx = THREE.MathUtils.damp(c.knockVx ?? 0, 0, 7.5, dt);
        c.knockVz = THREE.MathUtils.damp(c.knockVz ?? 0, 0, 7.5, dt);
      }
      c.staggerPitch = THREE.MathUtils.damp(c.staggerPitch ?? 0, 0, 9.5, dt);
      c.staggerRoll = THREE.MathUtils.damp(c.staggerRoll ?? 0, 0, 9.5, dt);

      const spd = Math.hypot(c.vx, c.vz);
      const isEmptyHand = c.isPlayer && this.mapConfig.id === 'vice_city' && !this.isMultiplayer && this.weaponHolstered;
      if (spd > 0.4 && c.inVehicleId === null) {
        c.walkCycle += dt * spd * 1.4;
        const strideAmp = spd > 8.2 ? 0.68 : 0.52;
        const swing = Math.sin(c.walkCycle) * strideAmp;
        c.rig.leftLeg.rotation.x = swing;
        c.rig.rightLeg.rotation.x = -swing;
        if (isEmptyHand) {
          c.rig.leftArm.rotation.x = -swing * 0.72;
          c.rig.rightArm.rotation.x = swing * 0.72;
        }
        // Natural forward lean + lateral strafe tilt + bullet stagger blend
        const rightX = Math.cos(c.yaw);
        const rightZ = -Math.sin(c.yaw);
        const strafeVel = c.vx * rightX + c.vz * rightZ;
        const leanFwd = Math.min(0.11, spd * 0.0115);
        const strafeRoll = THREE.MathUtils.clamp(-strafeVel * 0.011, -0.075, 0.075);
        c.rig.group.rotation.x = THREE.MathUtils.damp(c.rig.group.rotation.x, leanFwd + (c.staggerPitch ?? 0), 10, dt);
        c.rig.group.rotation.z = THREE.MathUtils.damp(c.rig.group.rotation.z, strafeRoll + (c.staggerRoll ?? 0), 10, dt);
        c.rig.headGroup.rotation.x = -leanFwd * 0.65;
        c.rig.headGroup.rotation.y = THREE.MathUtils.damp(c.rig.headGroup.rotation.y, 0, 8, dt);
      } else {
        c.rig.leftLeg.rotation.x = THREE.MathUtils.damp(c.rig.leftLeg.rotation.x, 0, 10, dt);
        c.rig.rightLeg.rotation.x = THREE.MathUtils.damp(c.rig.rightLeg.rotation.x, 0, 10, dt);
        const idleBreath = Math.sin(this.elapsedMatch * 2.1 + c.id) * 0.025;
        if (isEmptyHand) {
          c.rig.leftArm.rotation.x = THREE.MathUtils.damp(c.rig.leftArm.rotation.x, 0.04 + idleBreath, 10, dt);
          c.rig.rightArm.rotation.x = THREE.MathUtils.damp(c.rig.rightArm.rotation.x, -0.04 - idleBreath, 10, dt);
        }
        c.rig.group.rotation.x = THREE.MathUtils.damp(c.rig.group.rotation.x, c.staggerPitch ?? 0, 10, dt);
        c.rig.group.rotation.z = THREE.MathUtils.damp(c.rig.group.rotation.z, c.staggerRoll ?? 0, 10, dt);
        c.rig.headGroup.rotation.x = THREE.MathUtils.damp(c.rig.headGroup.rotation.x, idleBreath * 0.45, 8, dt);
        c.rig.headGroup.rotation.y = THREE.MathUtils.damp(c.rig.headGroup.rotation.y, Math.sin(this.elapsedMatch * 0.9 + c.id) * 0.05, 6, dt);
      }

      if (c.inVehicleId === null) {
        const surfY = Math.max(this.mapConfig.waterY - 0.55, getSurfaceHeightAt(c.x, c.z, c.y, this.mapConfig));
        if (c.isPlayer) {
          // Stepping off a high rooftop immediately starts gravity drop (no floating!)
          if (c.grounded && c.y - surfY > 1.25) {
            c.grounded = false;
            c.vy = 0;
            this.playerFallPeakY = c.y;
          }
          if (!c.grounded || c.vy > 0) {
            this.playerFallPeakY = Math.max(this.playerFallPeakY, c.y);
            c.vy -= 24 * dt;
            c.y += c.vy * dt;
            if (c.y <= surfY) {
              const dropHeight = this.playerFallPeakY - surfY;
              c.y = surfY;
              c.vy = 0;
              c.grounded = true;
              this.playerFallPeakY = surfY;
              if (dropHeight >= 1.1 && dropHeight < 4.5) {
                this.audio.playJumpLand(this.getPlayerSurface(c));
              }
              // Lethal rooftop fall damage!
              if (dropHeight >= 8.6) {
                c.hp = 0;
                this.audio.playDamageTaken();
                this.damageVignette = 1;
                this.showNote('ছাদ থেকে পড়ে মৃত্যু হয়েছে!');
                this.eliminate(c, null, 'ছাদ থেকে পড়ে মৃত্যু', false);
                continue;
              } else if (dropHeight >= 4.5) {
                const fDmg = Math.round((dropHeight - 3.2) * 11);
                c.hp = Math.max(0, c.hp - fDmg);
                this.timeSinceDamage = 0;
                this.damageVignette = Math.min(1, this.damageVignette + 0.6);
                this.audio.playDamageTaken();
                this.showNote(`উঁচু থেকে পড়ায় -${fDmg} HP!`);
                if (c.hp <= 0) {
                  this.eliminate(c, null, 'পতনজনিত আঘাত', false);
                  continue;
                }
              }
            }
          } else {
            c.y = surfY;
            c.vy = 0;
            this.playerFallPeakY = surfY;
          }
        } else {
          c.y = surfY;
          c.vy = 0;
          c.grounded = true;
        }
        const targetScaleY = c.crouching ? 0.78 : 1.0;
        c.rig.group.scale.y = THREE.MathUtils.damp(c.rig.group.scale.y, targetScaleY, 12, dt);
        c.rig.group.position.set(c.x, c.y, c.z);
        c.rig.group.rotation.y = c.yaw;
      }
      c.rig.vestMesh.visible = c.armor > 0;
      c.rig.helmetMesh.visible = c.helmet > 0;
    }

    this.updateProjectiles(dt);

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      s.vy -= 14 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
      }
    }

    for (let i = this.pings.length - 1; i >= 0; i--) {
      const pg = this.pings[i];
      pg.mesh.children[1].rotation.y += dt * 2.2;
      if (this.elapsedMatch > pg.expiresAt) {
        this.scene.remove(pg.mesh);
        this.pings.splice(i, 1);
      }
    }

    if (this.waterMesh) {
      this.waterMesh.position.y = this.mapConfig.waterY + Math.sin(this.elapsedMatch * 1.1) * 0.12;
    }
    if (this.waterTexture) {
      this.waterTexture.offset.x = (this.elapsedMatch * 0.025) % 1;
      this.waterTexture.offset.y = (this.elapsedMatch * 0.015) % 1;
    }
    // Smoothly animate swinging building doors & opening almirah double doors
    for (const d of this.doors) {
      const target = d.open ? d.openAngle : 0;
      d.angle = THREE.MathUtils.damp(d.angle, target, 10, dt);
      d.hinge.rotation.y = d.angle;
    }
    for (const f of this.furniture) {
      if (f.kind === 'almirah' && f.leftDoor && f.rightDoor) {
        const target = f.opened ? 1.85 : 0;
        f.doorAngle = THREE.MathUtils.damp(f.doorAngle, target, 8, dt);
        f.leftDoor.rotation.y = -f.doorAngle;
        f.rightDoor.rotation.y = f.doorAngle;
      }
    }
    updateWorldAnimations(this.elapsedMatch);

    const pNow = this.getPlayer();
    if (pNow) {
      this.sunLight.position.set(pNow.x + 125, 165, pNow.z + 92);
      this.sunLight.target.position.set(pNow.x, 0, pNow.z);

      const drv = pNow.inVehicleId !== null ? this.vehicles.find((vh) => vh.id === pNow.inVehicleId) : null;
      const spdRatio = drv ? Math.abs(drv.speed) / 32 : Math.hypot(pNow.vx, pNow.vz) / 14;
      const ambientOn = pNow.alive && !this.paused && !this.storyActive && !this.maternityActive && !this.suiteGatherActive;
      this.audio.updateAmbience(ambientOn, {
        indoors: this.isInsideBuilding(pNow.x, pNow.z, pNow.y),
        rainIntensity: this.rainIntensity,
        inWater: isPointInWater(pNow.x, pNow.z, this.mapConfig),
        speedRatio: spdRatio,
      });

      // Continuous distance-attenuated police / ambulance sirens
      let nearestSirenDist = Infinity;
      let nearestIsAmbulance = false;
      for (const v of this.vehicles) {
        if (v.hp <= 0) continue;
        const sirenWantedPolice = v.kind === 'police_car' && (this.wantedStars > 0 || v.driverId === pNow.id);
        const sirenRescueAmb =
          v.kind === 'ambulance' &&
          ((this.ambulanceActive && this.rescueAmbulanceId === v.id) || v.driverId === pNow.id);
        if (!sirenWantedPolice && !sirenRescueAmb) continue;
        const d = v.driverId === pNow.id ? 26 : Math.hypot(v.x - pNow.x, v.z - pNow.z);
        if (d < nearestSirenDist) {
          nearestSirenDist = d;
          nearestIsAmbulance = v.kind === 'ambulance';
        }
      }
      if (ambientOn && nearestSirenDist < 120) {
        this.audio.updateSiren(true, nearestSirenDist / 120, nearestIsAmbulance);
      } else {
        this.audio.updateSiren(false, 1, false);
      }
    }

    this.updateCamera(dt);
  }

  private updatePlayer(p: Combatant, dt: number): void {
    const tSens = this.settings.touchSensitivity;
    const ySign = this.settings.invertY ? -1 : 1;
    if (this.touch.lookDx !== 0 || this.touch.lookDy !== 0) {
      p.yaw -= this.touch.lookDx * 0.005 * tSens;
      p.pitch = THREE.MathUtils.clamp(p.pitch - this.touch.lookDy * 0.004 * tSens * ySign, -0.58, 0.55);
      this.touch.lookDx = 0;
      this.touch.lookDy = 0;
    }

    if (p.inVehicleId !== null) {
      const v = this.vehicles.find((vh) => vh.id === p.inVehicleId);
      if (!v) {
        p.inVehicleId = null;
        return;
      }
      const fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0)
        - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0)
        - this.touch.moveZ;
      const steerIn = (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0)
        - (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
        - this.touch.moveX;

      const isBoat = v.kind === 'boat';
      const isHeli = v.kind === 'helicopter';
      const isPlane = v.kind === 'plane';

      // Spin helicopter rotors or plane propeller when driven
      if (v.rotors) {
        for (const r of v.rotors) {
          if (r.axis === 'y') r.obj.rotation.y += r.speed * dt;
          else if (r.axis === 'x') r.obj.rotation.x += r.speed * dt;
          else r.obj.rotation.z += r.speed * dt;
        }
      }

      const prevSpd = v.prevSpeed ?? v.speed;
      if (v.hp > 0 && v.fuel > 0 && Math.abs(fwd) > 0.05) {
        const maxFwd = isPlane ? 46 : isHeli ? 32 : isBoat ? 28 : isPointInWater(v.x, v.z, this.mapConfig) ? 10 : 32;
        const accel = isPlane ? 24 : isHeli ? 20 : 22;
        v.speed = THREE.MathUtils.clamp(v.speed + fwd * accel * dt, isPlane ? -6 : -11, maxFwd);
        v.fuel = Math.max(0, v.fuel - dt * 0.45);
      } else {
        v.speed = THREE.MathUtils.damp(v.speed, 0, isPlane ? 0.85 : v.hp <= 0 ? 4.2 : 2.2, dt);
      }
      const accelDelta = (v.speed - prevSpd) / Math.max(dt, 0.001);
      v.prevSpeed = v.speed;

      v.steer = THREE.MathUtils.damp(v.steer, steerIn * 0.45 * this.settings.vehicleSensitivity, 7, dt);
      if (isHeli || Math.abs(v.speed) > 0.4) {
        const dirSign = v.speed >= -0.2 ? 1 : -1;
        const turnFactor = isHeli ? 0.9 : Math.min(1, Math.abs(v.speed) / 8);
        v.yaw += v.steer * dirSign * turnFactor * dt * 2.8;
      }

      const prevX = v.x;
      const prevZ = v.z;
      let nx = v.x - Math.sin(v.yaw) * v.speed * dt + (v.knockVx ?? 0) * dt;
      let nz = v.z - Math.cos(v.yaw) * v.speed * dt + (v.knockVz ?? 0) * dt;
      v.knockVx = THREE.MathUtils.damp(v.knockVx ?? 0, 0, 5.5, dt);
      v.knockVz = THREE.MathUtils.damp(v.knockVz ?? 0, 0, 5.5, dt);

      if (isBoat) {
        // Boats stay smoothly on the water channel
        const groundAtNext = groundHeightAt(nx, nz, this.mapConfig);
        if (groundAtNext > this.mapConfig.waterY + 0.35 && v.speed > 0) {
          nx = v.x;
          nz = v.z;
          v.speed *= 0.25;
        }
        v.x = nx;
        v.z = nz;
        v.y = this.mapConfig.waterY + 0.16 + Math.sin(this.elapsedMatch * 2.2) * 0.08;
        this.resolveVehicleCollisions(v, p, true);
      } else if (isHeli || isPlane) {
        // Flight vertical controls (Space / Shift / HUD ascend vs KeyC / HUD descend)
        const upKey = this.keys.has('Space') || this.keys.has('ShiftLeft') || this.flyVerticalInput === 1 ? 1 : 0;
        const dnKey = this.keys.has('KeyC') || this.flyVerticalInput === -1 ? 1 : 0;
        const vCmd = upKey - dnKey;
        const airRadius = this.getVehicleRadius(v.kind);
        const half = this.mapConfig.playableHalf + 24;
        const clampedX = THREE.MathUtils.clamp(nx, -half, half);
        const clampedZ = THREE.MathUtils.clamp(nz, -half, half);

        // Real building/wall horizontal collision when flying below roof height!
        const pushedAir = this.pushOutOfObstacles(clampedX, clampedZ, airRadius, v.y + 0.6);
        const airHitDist = Math.hypot(pushedAir.x - clampedX, pushedAir.z - clampedZ);
        if (airHitDist > 0.14) {
          const hitSpeed = Math.abs(v.speed);
          if (hitSpeed > 5.5) {
            const crashDmg = Math.min(42, Math.round((hitSpeed - 4.0) * 1.65));
            v.hp = Math.max(0, v.hp - crashDmg * 1.2);
            p.hp = Math.max(0, p.hp - Math.round(crashDmg * 0.75));
            this.injuryPct = Math.min(100, this.injuryPct + Math.round(crashDmg * 0.4));
            this.timeSinceDamage = 0;
            this.damageVignette = Math.min(1, this.damageVignette + 0.72);
            this.audio.playDamageTaken();
            this.spawnSparks(pushedAir.x, v.y + 1.2, pushedAir.z, 10);
            this.spawnCrashSmoke(pushedAir.x, v.y + 1.4, pushedAir.z, 3);
            this.showNote(`${isHeli ? 'হেলিকপ্টার' : 'প্লেন'} বিল্ডিংয়ে ধাক্কা! -${Math.round(crashDmg * 0.75)} HP`);
            if (p.hp <= 0) {
              this.eliminate(p, null, 'বিমান দুর্ঘটনা', false);
              return;
            }
          }
          // Rebound slightly away from the wall
          v.speed *= -0.18;
        }
        v.x = pushedAir.x;
        v.z = pushedAir.z;

        // Roof & terrain landing surface check (can land on skyscrapers / bank / home roof!)
        const gY = this.getAircraftLandingY(v.x, v.z, v.y);
        if (isHeli) {
          v.vy = THREE.MathUtils.damp(v.vy, vCmd * 13, 6, dt);
        } else {
          const canClimb = Math.abs(v.speed) > 10;
          const targetVy = vCmd > 0 ? (canClimb ? 12 : 0) : vCmd < 0 ? -12 : v.y > gY + 1 && Math.abs(v.speed) < 9 ? -5 : 0;
          v.vy = THREE.MathUtils.damp(v.vy, targetVy, 5, dt);
        }
        v.y = Math.min(95, Math.max(gY, v.y + v.vy * dt));
        if (v.y <= gY + 0.05 && v.vy < 0) v.vy = 0;

        this.resolveVehicleCollisions(v, p, true);
        v.rig.group.rotation.x = THREE.MathUtils.damp(v.rig.group.rotation.x, v.vy * 0.022 - (isHeli ? v.speed * 0.008 : 0), 6, dt);
        v.rig.group.rotation.z = THREE.MathUtils.damp(v.rig.group.rotation.z, -v.steer * 0.35, 6, dt);
      } else {
        const vehRadius = this.getVehicleRadius(v.kind) * 0.88;
        const pushed = this.pushOutOfObstacles(nx, nz, vehRadius, v.y);
        const impactDist = Math.hypot(pushed.x - nx, pushed.z - nz);
        if (impactDist > 0.14) {
          const impactSpeed = Math.abs(v.speed);
          if (impactSpeed > 7.5) {
            const crashDmg = Math.min(36, Math.round((impactSpeed - 6.0) * 1.45));
            v.hp = Math.max(0, v.hp - crashDmg * 1.3);
            p.hp = Math.max(0, p.hp - crashDmg);
            this.injuryPct = Math.min(100, this.injuryPct + Math.round(crashDmg * 0.45));
            this.timeSinceDamage = 0;
            this.damageVignette = Math.min(1, this.damageVignette + 0.65);
            this.audio.playDamageTaken();
            this.spawnSparks(v.x - Math.sin(v.yaw) * 2.1, v.y + 1.1, v.z - Math.cos(v.yaw) * 2.1, 8);
            this.spawnCrashSmoke(v.x - Math.sin(v.yaw) * 1.8, v.y + 1.2, v.z - Math.cos(v.yaw) * 1.8, 2);
            this.showNote(`বিল্ডিংয়ে ধাক্কা! -${crashDmg} HP`);
            if (p.hp <= 0) {
              this.eliminate(p, null, 'গাড়ি দুর্ঘটনা', false);
              return;
            }
          }
          v.speed *= -0.18;
        }
        v.x = pushed.x;
        v.z = pushed.z;
        v.y = Math.max(this.mapConfig.waterY - 0.35, getSurfaceHeightAt(v.x, v.z, v.y, this.mapConfig));
        this.resolveVehicleCollisions(v, p, true);
        this.resolveVehicleVsPeople(v, p);

        // Realistic chassis squat/dive + cornering body roll + working red brake lights
        const braking = fwd < -0.1 && v.speed > -0.5;
        this.setVehicleBrakeLights(v, braking || v.speed < -0.6);
        if ((braking && v.speed > 9.5) || (Math.abs(v.steer) > 0.34 && Math.abs(v.speed) > 15.5)) {
          this.audio.playTireScreech(Math.min(1, Math.abs(v.speed) / 24));
        }
        const pitchTarget = THREE.MathUtils.clamp(-accelDelta * 0.0022, -0.055, 0.055);
        const rollTarget = THREE.MathUtils.clamp(-v.steer * Math.min(1, Math.abs(v.speed) / 14) * 0.14, -0.09, 0.09);
        v.rig.group.rotation.x = THREE.MathUtils.damp(v.rig.group.rotation.x, pitchTarget, 8, dt);
        v.rig.group.rotation.z = THREE.MathUtils.damp(v.rig.group.rotation.z, rollTarget, 8, dt);
      }

      if (v.hp < 55) {
        v.smokeTimer = (v.smokeTimer ?? 0) - dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = v.hp < 25 ? 0.18 : 0.42;
          this.spawnCrashSmoke(v.x - Math.sin(v.yaw) * 1.5, v.y + 1.35, v.z - Math.cos(v.yaw) * 1.5, 1);
        }
      }
      if (v.kind === 'police_car' || v.kind === 'ambulance') this.flashEmergencySiren(v);

      v.rig.group.position.set(v.x, v.y, v.z);
      v.rig.group.rotation.y = v.yaw;
      v.rig.wheels.forEach((w, idx) => {
        w.rotation.x -= v.speed * dt * 1.4;
        if (idx < 2) w.rotation.y = v.steer;
      });

      this.distanceTraveled += Math.hypot(v.x - prevX, v.z - prevZ);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.yaw = v.yaw;
      this.audio.updateVehicleEngine(v.hp > 0, Math.abs(v.speed) / (isPlane ? 46 : 29));
      return;
    }

    this.audio.updateVehicleEngine(false, 0);

    let mx = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0)
      - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0)
      + this.touch.moveX;
    let mz = (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0)
      - (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0)
      + this.touch.moveZ;

    const rawLen = Math.hypot(mx, mz);
    if (rawLen < 0.08) {
      mx = 0;
      mz = 0;
    } else if (rawLen > 1) {
      mx /= rawLen;
      mz /= rawLen;
    }

    // Handle Jump impulse
    if ((this.keys.has('Space') || this.touch.jumpQueued) && p.grounded) {
      p.vy = 9.2;
      p.grounded = false;
      this.touch.crouch = false;
      this.touch.jumpQueued = false;
    } else if (this.touch.jumpQueued) {
      this.touch.jumpQueued = false;
    }

    p.crouching = (this.keys.has('KeyC') || this.touch.crouch) && p.grounded;
    const isAds = this.rightMouseDown || this.touch.ads;
    const inWater = isPointInWater(p.x, p.z, this.mapConfig);
    const fullPushForward = this.touch.moveZ < -0.82;
    const wantSprint = (this.keys.has('ShiftLeft') || this.touch.sprint || fullPushForward || (this.settings.autoSprint && mz < -0.5)) && !isAds && !p.crouching && mz < -0.15;
    this.playerSprinting = wantSprint;
    // Allow locked sprint to keep pushing forward smoothly when no joystick input is held
    if (this.touch.sprint && rawLen < 0.08 && !isAds && !p.crouching) {
      mz = -1;
      this.playerSprinting = true;
    }
    const baseSpeed = isAds ? 4.5 : p.crouching ? 4.1 : this.playerSprinting ? 10.2 : 7.3;
    const speed = baseSpeed * (p.healTimer > 0 ? 0.58 : 1) * (inWater ? 0.6 : 1);

    const sinY = Math.sin(p.yaw);
    const cosY = Math.cos(p.yaw);
    const targetVx = (mx * cosY + mz * sinY) * speed;
    const targetVz = (-mx * sinY + mz * cosY) * speed;
    p.vx = THREE.MathUtils.damp(p.vx, targetVx, 14, dt);
    p.vz = THREE.MathUtils.damp(p.vz, targetVz, 14, dt);

    const prevX = p.x;
    const prevZ = p.z;
    const moved = this.pushOutOfObstacles(p.x + p.vx * dt, p.z + p.vz * dt, 0.68, p.y);
    p.x = moved.x;
    p.z = moved.z;
    const stepMoved = Math.hypot(p.x - prevX, p.z - prevZ);
    this.distanceTraveled += stepMoved;
    if (p.grounded && stepMoved > 0.008) {
      this.footstepDistAccum += stepMoved;
      const stride = p.crouching ? 1.15 : this.playerSprinting ? 1.65 : 1.38;
      if (this.footstepDistAccum >= stride) {
        this.footstepDistAccum = 0;
        this.audio.playFootstep(this.getPlayerSurface(p), this.playerSprinting, p.crouching);
      }
    } else if (!p.grounded) {
      this.footstepDistAccum = 0;
    }

    if (this.mouseDown || this.touch.firing) {
      const pitch = p.pitch + this.recoilPitchOffset;
      const yaw = p.yaw + this.recoilYawOffset;
      const cosP = Math.cos(pitch);
      this.fireWeapon(p, -Math.sin(yaw) * cosP, Math.sin(pitch), -Math.cos(yaw) * cosP);
    }
  }

  private updateBot(bot: Combatant, dt: number): void {
    let nearestEnemy: Combatant | null = null;
    let nearestDist = 96;
    for (const other of this.combatants) {
      if (!other.alive || other.teamId === bot.teamId) continue;
      const d = Math.hypot(other.x - bot.x, other.z - bot.z);
      if (d < nearestDist) {
        nearestDist = d;
        nearestEnemy = other;
      }
    }

    if (bot.hp < 50 && bot.healTimer <= 0 && (!nearestEnemy || nearestDist > 26)) {
      if (bot.medkits > 0) {
        bot.healKind = 'medkit';
        bot.healTimer = 3.0;
      } else if (bot.bandages > 0) {
        bot.healKind = 'bandage';
        bot.healTimer = 1.8;
      }
    }

    const distZone = Math.hypot(bot.x - this.zoneCenterX, bot.z - this.zoneCenterZ);
    bot.aiTimer -= dt;

    // --- Autonomous Enemy AI Vehicle Driving & Bridge Routing ---
    if (bot.inVehicleId !== null) {
      const v = this.vehicles.find((vh) => vh.id === bot.inVehicleId);
      if (!v || v.fuel <= 1) {
        bot.inVehicleId = null;
        bot.rig.group.visible = true;
      } else if ((nearestEnemy && nearestDist < 48) || (distZone < this.zoneRadius * 0.42 && !this.zoneShrinking)) {
        // Dismount to fight on foot when close to an enemy or safely inside zone
        v.driverId = null;
        v.speed *= 0.2;
        bot.inVehicleId = null;
        bot.x = v.x + 2.4;
        bot.z = v.z;
        bot.y = getSurfaceHeightAt(bot.x, bot.z, v.y, this.mapConfig);
        bot.rig.group.visible = true;
      } else {
        // Route over the grand arch bridge if crossing the river
        let goalX = this.zoneCenterX;
        let goalZ = this.zoneCenterZ;
        if (this.mapConfig.riverEnabled) {
          const rzBot = riverCenterZ(bot.x, this.mapConfig);
          const rzGoal = riverCenterZ(goalX, this.mapConfig);
          const oppositeSides = (bot.z - rzBot) * (goalZ - rzGoal) < 0;
          if (oppositeSides) {
            const bridges = getActiveBridgeDefs();
            let nearestBx = 0;
            let bestBDist = Infinity;
            for (const b of bridges) {
              const d = Math.abs(bot.x - b.x);
              if (d < bestBDist) {
                bestBDist = d;
                nearestBx = b.x;
              }
            }
            if (Math.abs(bot.x - nearestBx) > 10) {
              goalX = nearestBx;
              goalZ = riverCenterZ(nearestBx, this.mapConfig) + (bot.z > rzBot ? 34 : -34);
            }
          }
        }
        const dx = goalX - v.x;
        const dz = goalZ - v.z;
        const targetYaw = Math.atan2(-dx, -dz);
        let diff = targetYaw - v.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        v.steer = THREE.MathUtils.clamp(diff * 0.9, -0.45, 0.45);
        v.speed = THREE.MathUtils.clamp(v.speed + 14 * dt, 0, 19);
        v.yaw += v.steer * Math.min(1, v.speed / 7) * dt * 2.5;
        v.fuel = Math.max(0, v.fuel - dt * 0.7);
        const nx = v.x - Math.sin(v.yaw) * v.speed * dt;
        const nz = v.z - Math.cos(v.yaw) * v.speed * dt;
        const pushed = this.pushOutOfObstacles(nx, nz, this.getVehicleRadius(v.kind) * 0.88, v.y);
        if (Math.hypot(pushed.x - nx, pushed.z - nz) > 0.15) {
          v.yaw += 0.85 * dt;
          v.speed *= 0.45;
        }
        v.x = pushed.x;
        v.z = pushed.z;
        v.y = Math.max(this.mapConfig.waterY - 0.35, getSurfaceHeightAt(v.x, v.z, v.y, this.mapConfig));
        const pl = this.getPlayer();
        if (pl) {
          this.resolveVehicleCollisions(v, pl, false);
          this.resolveVehicleVsPeople(v, pl);
        }
        v.rig.group.position.set(v.x, v.y, v.z);
        v.rig.group.rotation.y = v.yaw;
        v.rig.wheels.forEach((w, idx) => {
          w.rotation.x -= v.speed * dt * 1.4;
          if (idx < 2) w.rotation.y = v.steer;
        });
        bot.x = v.x;
        bot.y = v.y;
        bot.z = v.z;
        bot.yaw = v.yaw;
        return;
      }
    }

    // Bots far from safe zone autonomously seek a nearby parked vehicle!
    let seekingVehicle = false;
    if (!bot.isAlly && distZone > this.zoneRadius * 0.68 && (!nearestEnemy || nearestDist > 42)) {
      let bestVeh: Vehicle | null = null;
      let bestD = 72;
      for (const v of this.vehicles) {
        if (v.driverId !== null || v.fuel < 15) continue;
        const d = Math.hypot(v.x - bot.x, v.z - bot.z);
        if (d < bestD) {
          bestD = d;
          bestVeh = v;
        }
      }
      if (bestVeh) {
        if (bestD < 4.2) {
          bestVeh.driverId = bot.id;
          bot.inVehicleId = bestVeh.id;
          bot.rig.group.visible = false;
          return;
        }
        bot.aiGoalX = bestVeh.x;
        bot.aiGoalZ = bestVeh.z;
        seekingVehicle = true;
      }
    }

    if (!seekingVehicle && distZone > this.zoneRadius * 0.85) {
      bot.aiGoalX = this.zoneCenterX + (Math.random() - 0.5) * 18;
      bot.aiGoalZ = this.zoneCenterZ + (Math.random() - 0.5) * 18;
    } else if (!seekingVehicle && bot.isAlly) {
      const p = this.getPlayer();
      if (p && p.alive && Math.hypot(p.x - bot.x, p.z - bot.z) > 14) {
        bot.aiGoalX = p.x + (Math.random() - 0.5) * 8;
        bot.aiGoalZ = p.z + (Math.random() - 0.5) * 8;
      }
    } else if (!seekingVehicle && bot.aiTimer <= 0) {
      bot.aiTimer = 2.4 + Math.random() * 2.6;
      bot.aiStrafeDir = Math.random() > 0.5 ? 1 : -1;
      const angle = Math.random() * Math.PI * 2;
      const r = Math.random() * Math.max(12, this.zoneRadius * 0.72);
      bot.aiGoalX = this.zoneCenterX + Math.cos(angle) * r;
      bot.aiGoalZ = this.zoneCenterZ + Math.sin(angle) * r;
    }

    let moveX = 0;
    let moveZ = 0;
    if (nearestEnemy && !seekingVehicle) {
      const dx = nearestEnemy.x - bot.x;
      const dz = nearestEnemy.z - bot.z;
      const targetYaw = Math.atan2(-dx, -dz);
      bot.yaw = THREE.MathUtils.damp(bot.yaw, targetYaw, 6, dt);
      if (nearestDist > 16 && nearestDist < 55) {
        moveX = (-dz / nearestDist) * bot.aiStrafeDir * 0.7 + (dx / nearestDist) * 0.25;
        moveZ = (dx / nearestDist) * bot.aiStrafeDir * 0.7 + (dz / nearestDist) * 0.25;
      } else if (nearestDist >= 55) {
        moveX = dx / nearestDist;
        moveZ = dz / nearestDist;
      }
      if (bot.fireCooldown <= 0 && bot.reloadTimer <= 0 && Math.random() < bot.aiSkill * dt * 3.8) {
        const dy = (nearestEnemy.y + 1.25) - (bot.y + 1.35);
        const len = Math.hypot(dx, dy, dz) || 1;
        const err = (1 - bot.aiSkill) * 0.14;
        this.fireWeapon(
          bot,
          dx / len + (Math.random() - 0.5) * err,
          dy / len + (Math.random() - 0.5) * err * 0.5,
          dz / len + (Math.random() - 0.5) * err,
        );
      }
    } else {
      const dx = bot.aiGoalX - bot.x;
      const dz = bot.aiGoalZ - bot.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.5) {
        moveX = dx / d;
        moveZ = dz / d;
        bot.yaw = Math.atan2(-moveX, -moveZ);
      }
    }

    const spd = (seekingVehicle ? 6.4 : 4.9) * (bot.healTimer > 0 ? 0.5 : 1);
    bot.vx = moveX * spd;
    bot.vz = moveZ * spd;
    const pushed = this.pushOutOfObstacles(bot.x + bot.vx * dt, bot.z + bot.vz * dt, 0.7, bot.y);
    bot.x = pushed.x;
    bot.z = pushed.z;
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      const def = WEAPONS[pr.weaponId];
      pr.life -= dt;
      pr.vy -= def.bulletDrop * dt;

      const nx = pr.x + pr.vx * dt;
      const ny = pr.y + pr.vy * dt;
      const nz = pr.z + pr.vz * dt;

      let remove = pr.life <= 0;
      if (!remove && ny <= groundHeightAt(nx, nz, this.mapConfig)) {
        this.spawnSparks(nx, groundHeightAt(nx, nz, this.mapConfig) + 0.1, nz, 3);
        remove = true;
      }
      if (!remove) {
        for (const ob of this.obstacles) {
          if (nx >= ob.minX && nx <= ob.maxX && nz >= ob.minZ && nz <= ob.maxZ && ny <= ob.topY) {
            this.spawnSparks(nx, ny, nz, 4);
            remove = true;
            break;
          }
        }
      }
      if (!remove) {
        for (const c of this.combatants) {
          if (!c.alive || c.id === pr.ownerId || c.teamId === pr.ownerTeam) continue;
          const hitRadius = c.inVehicleId !== null ? 1.85 : 0.78;
          if (Math.hypot(nx - c.x, nz - c.z) < hitRadius && ny >= c.y && ny <= c.y + 2.05) {
            const isHeadshot = ny >= c.y + 1.48;
            const attacker = this.combatants.find((a) => a.id === pr.ownerId) ?? null;
            const pSpd = Math.hypot(pr.vx, pr.vz) || 1;
            this.applyDamage(c, attacker, pr.weaponId, isHeadshot, pr.vx / pSpd, pr.vz / pSpd);
            this.spawnSparks(nx, ny, nz, 5);
            remove = true;
            break;
          }
        }
      }
      if (!remove && this.mapConfig.id === 'vice_city' && pr.ownerId === 1) {
        for (const npc of this.ambientNpcs) {
          if (!npc.alive) continue;
          if (Math.hypot(nx - npc.x, nz - npc.z) < 0.78 && ny >= npc.y && ny <= npc.y + 2.08) {
            const isHeadshot = ny >= npc.y + 1.48;
            const tierMult = (this.ownedWeaponTiers[pr.weaponId] ?? 1) === 3 ? 1.35 : (this.ownedWeaponTiers[pr.weaponId] ?? 1) === 2 ? 1.15 : 1.0;
            npc.hp -= (isHeadshot ? 85 : 38) * tierMult;
            npc.alerted = true;
            const nSpd = Math.hypot(pr.vx, pr.vz) || 1;
            const kick = isHeadshot ? 5.2 : 3.2;
            npc.knockVx = (npc.knockVx ?? 0) + (pr.vx / nSpd) * kick;
            npc.knockVz = (npc.knockVz ?? 0) + (pr.vz / nSpd) * kick;
            npc.staggerTimer = 0.36;
            npc.staggerPitch = isHeadshot ? -0.44 : -0.26;
            this.hitFlash = 1;
            this.headshotHit = isHeadshot;
            this.audio.playHitMarker(isHeadshot, false);
            this.spawnSparks(nx, ny, nz, 5);
            this.wantedStars = Math.min(4, Math.max(this.wantedStars, npc.role === 'police' ? 3 : 2));
            this.wantedCooldownPct = 0;
            this.policeSeenTimer = 0;
            // Nearby witness NPC pulls out a phone & calls emergency services
            const witness = this.ambientNpcs.find(
              (w) => w.alive && w.id !== npc.id && w.role === 'citizen' && Math.hypot(w.x - npc.x, w.z - npc.z) < 28,
            );
            if (witness && !witness.callingPhone) {
              witness.callingPhone = true;
              witness.callTimer = 4.0;
              this.showNote(`${witness.name} ফোন করে পুলিশ ও অ্যাম্বুলেন্সে খবর দিচ্ছে!`);
            }
            if (npc.role === 'citizen' || npc.role === 'vendor') {
              if (npc.hp > 0) {
                npc.hostile = true;
                npc.chaseTimer = Math.max(npc.chaseTimer ?? 0, 60);
                this.dispatchAmbulanceTo(npc.x, npc.z);
              }
            }
            if (npc.hp <= 0) {
              npc.alive = false;
              npc.rig.group.rotation.x = -Math.PI * 0.46;
              npc.rig.group.position.y = npc.y + 0.22;
              this.kills += 1;
              if (npc.role === 'citizen' || npc.role === 'vendor') {
                this.dispatchAmbulanceTo(npc.x, npc.z);
              }
              this.killFeed.unshift({
                id: this.nextId++,
                killer: 'আপনি',
                victim: npc.name,
                weapon: def.name,
                isHeadshot,
                isPlayerInvolved: true,
              });
              if (this.killFeed.length > 5) this.killFeed.pop();
            }
            remove = true;
            break;
          }
        }
      }
      if (!remove && this.isMultiplayer && pr.ownerId === 1) {
        for (const [rid, av] of this.remoteAvatars.entries()) {
          if (!av.alive || av.team === this.localTeam) continue;
          const hitRadius = av.inVehicle ? 1.9 : 0.92;
          if (Math.hypot(nx - av.x, nz - av.z) < hitRadius && ny >= av.y && ny <= av.y + 2.15) {
            const isHeadshot = ny >= av.y + 1.5;
            this.mp?.sendHit(rid, pr.weaponId, isHeadshot);
            this.hitFlash = 1;
            this.headshotHit = isHeadshot;
            this.audio.playHitMarker(isHeadshot, false);
            this.spawnSparks(nx, ny, nz, 6);
            remove = true;
            break;
          }
        }
      }
      if (remove) {
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      } else {
        pr.x = nx;
        pr.y = ny;
        pr.z = nz;
        pr.mesh.position.set(nx, ny, nz);
      }
    }
  }

  private updateViceCitySimulation(player: Combatant, dt: number): void {
    // 1. Swimming Oxygen & Drowning
    const inDeepWater =
      player.inVehicleId === null &&
      isPointInWater(player.x, player.z, this.mapConfig) &&
      player.y <= this.mapConfig.waterY + 0.35;
    if (inDeepWater) {
      this.oxygenPct = Math.max(0, this.oxygenPct - 8.5 * dt);
      if (this.oxygenPct <= 0) {
        player.hp = Math.max(0, player.hp - 12 * dt);
        this.timeSinceDamage = 0;
        this.damageVignette = Math.max(this.damageVignette, 0.55);
        if (player.hp <= 0) {
          this.showNote('পানিতে ডুবে মৃত্যু হয়েছে!');
          this.eliminate(player, null, 'পানিতে ডুবে মৃত্যু', false);
          return;
        }
      }
    } else {
      this.oxygenPct = Math.min(100, this.oxygenPct + 24 * dt);
    }

    // 2. Two-Way AI Traffic Fleet with real lane following, obstacle braking, traffic jams & knockback
    this.aiTrafficHornCooldown = Math.max(0, this.aiTrafficHornCooldown - dt);
    const wps = this.viceData?.trafficWaypoints ?? [];
    for (const v of this.vehicles) {
      if (v.driverId !== null) continue;
      // Apply knockback sliding even on parked or wrecked vehicles!
      this.stepVehicleKnockback(v, dt);

      if (v.hp < 55) {
        v.smokeTimer = (v.smokeTimer ?? 0) - dt;
        if (v.smokeTimer <= 0) {
          v.smokeTimer = v.hp < 25 ? 0.25 : 0.55;
          this.spawnCrashSmoke(v.x - Math.sin(v.yaw) * 1.4, v.y + 1.3, v.z - Math.cos(v.yaw) * 1.4, 1);
        }
      }

      if (!v.aiTraffic || v.hp <= 0 || wps.length === 0) {
        if (v.hp <= 0 || Math.abs(v.speed) < 0.5) this.setVehicleBrakeLights(v, false);
        continue;
      }

      if (v.kind === 'police_car' || v.kind === 'ambulance') this.flashEmergencySiren(v);

      const loopBase = (v.trafficLoop ?? 0) === 1 && wps.length >= 8 ? 4 : 0;
      const loopLen = wps.length >= 8 ? 4 : wps.length;
      const wpIdx = (v.trafficWpIndex ?? 0) % loopLen;
      const wp = wps[loopBase + wpIdx];
      const dx = wp.x - v.x;
      const dz = wp.z - v.z;
      const d = Math.hypot(dx, dz);
      if (d < 8.5) {
        v.trafficWpIndex = (wpIdx + 1) % loopLen;
      }

      // Forward obstacle sensor (creates authentic bumper-to-bumper traffic jams!)
      const fx = -Math.sin(v.yaw);
      const fz = -Math.cos(v.yaw);
      const rx = -fz;
      const rz = fx;
      let targetSpeed = v.cruiseSpeed ?? 10.5;
      let braking = false;

      if ((v.jamTimer ?? 0) > 0) {
        v.jamTimer = Math.max(0, (v.jamTimer ?? 0) - dt);
        targetSpeed = 0;
        braking = true;
      } else {
        for (const other of this.vehicles) {
          if (other.id === v.id || Math.abs(other.y - v.y) > 2.8) continue;
          const ox = other.x - v.x;
          const oz = other.z - v.z;
          const ahead = ox * fx + oz * fz;
          if (ahead < 0.5 || ahead > 15.0) continue;
          const lateral = Math.abs(ox * rx + oz * rz);
          const laneClearance = this.getVehicleRadius(other.kind) + 1.15;
          if (lateral < laneClearance) {
            const minGap = this.getVehicleRadius(v.kind) + this.getVehicleRadius(other.kind) + 2.4;
            if (ahead <= minGap) {
              targetSpeed = 0;
              braking = true;
            } else {
              const t = (ahead - minGap) / Math.max(1, 15.0 - minGap);
              const followCap = Math.max(0, Math.min(targetSpeed, Math.max(other.speed, 0) * 0.9 + t * targetSpeed * 0.7));
              if (followCap < targetSpeed - 0.6) braking = true;
              targetSpeed = Math.min(targetSpeed, followCap);
            }
          }
        }
        // Also brake cleanly for the player standing on foot in the road
        if (player.inVehicleId === null && Math.abs(player.y - v.y) < 2.2) {
          const px = player.x - v.x;
          const pz = player.z - v.z;
          const aheadP = px * fx + pz * fz;
          const latP = Math.abs(px * rx + pz * rz);
          if (aheadP > 0.5 && aheadP < 12.0 && latP < 2.4) {
            targetSpeed = aheadP < 5.5 ? 0 : Math.min(targetSpeed, 2.5);
            braking = true;
            if (aheadP < 6.0 && this.aiTrafficHornCooldown <= 0 && Math.hypot(px, pz) < 42) {
              this.aiTrafficHornCooldown = 3.8;
              this.audio.playCarHorn(v.kind, Math.min(1, Math.hypot(px, pz) / 55));
            }
          }
        }
      }

      const targetYaw = Math.atan2(-dx, -dz);
      let diff = targetYaw - v.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      v.steer = THREE.MathUtils.clamp(diff * 0.85, -0.45, 0.45);
      // Police cruisers shift into faster pursuit speed when wantedStars > 0
      if (v.kind === 'police_car' && this.wantedStars > 0 && !braking) {
        targetSpeed = Math.max(targetSpeed, 14.5 + this.wantedStars * 1.1);
      }
      // Smooth braking into traffic jams vs gentle acceleration once lane clears
      if (Math.abs(diff) > 0.6) targetSpeed = Math.min(targetSpeed, 6.2);
      v.speed = THREE.MathUtils.damp(v.speed, targetSpeed, braking ? 5.8 : 2.6, dt);
      if (v.speed < 0.15) v.speed = 0;

      if (v.speed > 0.2) {
        v.yaw += v.steer * Math.min(1, v.speed / 5) * dt * 2.4;
        const nx = v.x - Math.sin(v.yaw) * v.speed * dt;
        const nz = v.z - Math.cos(v.yaw) * v.speed * dt;
        const pushed = this.pushOutOfObstacles(nx, nz, this.getVehicleRadius(v.kind) * 0.85, v.y);
        if (Math.hypot(pushed.x - nx, pushed.z - nz) > 0.12) {
          v.speed *= 0.35;
          braking = true;
        }
        v.x = pushed.x;
        v.z = pushed.z;
        v.y = Math.max(this.mapConfig.waterY - 0.35, getSurfaceHeightAt(v.x, v.z, v.y, this.mapConfig));
      }

      this.resolveVehicleCollisions(v, player, false);
      this.setVehicleBrakeLights(v, braking || v.speed < 0.35);
      v.rig.group.position.set(v.x, v.y, v.z);
      v.rig.group.rotation.y = v.yaw;
      v.rig.wheels.forEach((w, idx) => {
        w.rotation.x -= v.speed * dt * 1.4;
        if (idx < 2) w.rotation.y = v.steer;
      });
    }

    // 3. Dynamic Police Spawn when Wanted Stars > 0
    if (this.wantedStars > 0 && this.viceData) {
      this.policeSpawnTimer -= dt;
      const activePolice = this.ambientNpcs.filter((n) => n.alive && n.role === 'police').length;
      const targetPolice = Math.min(7, 2 + this.wantedStars * 2);
      if (this.policeSpawnTimer <= 0 && activePolice < targetPolice) {
        this.policeSpawnTimer = 4.5;
        // Pick closest police station > 25m away
        const st =
          this.viceData.policeStations.find((s) => Math.hypot(s.x - player.x, s.z - player.z) > 25) ??
          this.viceData.policeStations[0];
        if (st) {
          const rig = createRealisticHumanMesh(0x1d4d82, false, {
            gender: 'male',
            armed: true,
            showPack: false,
            hatStyle: 'police_cap',
            uniformHex: 0x1d4d82,
            pantsHex: 0x162438,
            skinHex: '#cfa07c',
            hairHex: 0x1a1513,
          });
          const sy = groundHeightAt(st.x, st.z + 10, this.mapConfig);
          rig.group.position.set(st.x, sy, st.z + 10);
          this.scene.add(rig.group);
          this.ambientNpcs.push({
            id: 5000 + this.nextId++,
            rig,
            name: 'পুলিশ অফিসার',
            gender: 'male',
            role: 'police',
            skinHex: '#cfa07c',
            hairHex: 0x1a1513,
            x: st.x,
            y: sy,
            z: st.z + 10,
            yaw: 0,
            goalX: player.x,
            goalZ: player.z,
            hp: 105,
            alive: true,
            alerted: true,
            fireCooldown: 1.0,
            walkCycle: 0,
            waitTimer: 0,
          });
        }
      }
    }

    // 3B. Dispatched Ambulance Rescue AI (flashing red/blue bar + drives straight to player!)
    if (this.ambulanceActive && this.rescueAmbulanceId !== null) {
      const amb = this.vehicles.find((v) => v.id === this.rescueAmbulanceId);
      if (!amb || amb.driverId !== null) {
        this.ambulanceActive = false;
        this.rescueAmbulanceId = null;
      } else {
        const dx = player.x - amb.x;
        const dz = player.z - amb.z;
        const dist = Math.hypot(dx, dz);
        this.flashEmergencySiren(amb);
        if (dist > 8.5) {
          const targetYaw = Math.atan2(-dx, -dz);
          let diff = targetYaw - amb.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          amb.steer = THREE.MathUtils.clamp(diff * 0.9, -0.5, 0.5);
          // Steer gently around blocking cars instead of ghosting through traffic!
          const afx = -Math.sin(amb.yaw);
          const afz = -Math.cos(amb.yaw);
          const arx = -afz;
          const arz = afx;
          let ambSpd = 13.5;
          for (const other of this.vehicles) {
            if (other.id === amb.id || Math.abs(other.y - amb.y) > 2.8) continue;
            const ox = other.x - amb.x;
            const oz = other.z - amb.z;
            const ahead = ox * afx + oz * afz;
            const lat = ox * arx + oz * arz;
            if (ahead > 0.5 && ahead < 11.0 && Math.abs(lat) < 3.6) {
              amb.steer = THREE.MathUtils.clamp(amb.steer + (lat >= 0 ? -0.42 : 0.42), -0.55, 0.55);
              if (ahead < 6.0) ambSpd = 5.5;
            }
          }
          amb.speed = THREE.MathUtils.damp(amb.speed, ambSpd, 4.2, dt);
          amb.yaw += amb.steer * dt * 2.5;
          const nx = amb.x - Math.sin(amb.yaw) * amb.speed * dt;
          const nz = amb.z - Math.cos(amb.yaw) * amb.speed * dt;
          const pushed = this.pushOutOfObstacles(nx, nz, this.getVehicleRadius('ambulance') * 0.85, amb.y);
          amb.x = pushed.x;
          amb.z = pushed.z;
          amb.y = Math.max(this.mapConfig.waterY, getSurfaceHeightAt(amb.x, amb.z, amb.y, this.mapConfig));
          this.resolveVehicleCollisions(amb, player, false);
          this.setVehicleBrakeLights(amb, ambSpd < 7.0);
          amb.rig.group.position.set(amb.x, amb.y, amb.z);
          amb.rig.group.rotation.y = amb.yaw;
          amb.rig.wheels.forEach((w, idx) => {
            w.rotation.x -= amb.speed * dt * 1.4;
            if (idx < 2) w.rotation.y = amb.steer;
          });
        } else {
          this.ambulanceActive = false;
          this.rescueAmbulanceId = null;
          amb.speed = 0;
          if (player.hp < player.maxHp || this.injuryPct > 0) {
            player.hp = Math.min(player.maxHp, player.hp + 45);
            player.isBleeding = false;
            this.injuryPct = Math.max(0, this.injuryPct - 30);
            this.audio.playHealComplete();
            this.showNote('অ্যাম্বুলেন্স পৌঁছেছে! প্রাথমিক চিকিৎসা দেওয়া হয়েছে (সম্পূর্ণ চিকিৎসার জন্য হাসপাতালে যান)।');
          } else {
            this.showNote('অ্যাম্বুলেন্স আপনার কাছে পৌঁছে গেছে! চাইলে (F) চেপে চালাতেও পারেন।');
          }
        }
      }
    }

    // 4. Update Ambient NPCs, Vendors, Bank Guards, Police, Hospital Bots & Witness Calls
    let anyPoliceClose = false;
    let maxChaseSec = 0;
    let chaserLabel: string | null = null;
    let anyDoorBlocked = false;
    const playerInsideClosed = this.isInsideBuilding(player.x, player.z, player.y);
    const shelter = this.getPlayerShelterState(player);
    for (const npc of this.ambientNpcs) {
      if (!npc.alive) continue;
      if (this.storyActive && this.storyPartner?.id === npc.id) continue;

      let npcMoved = false;
      let npcBangingDoor = false;
      npc.fireCooldown = Math.max(0, npc.fireCooldown - dt);
      npc.punchCooldown = Math.max(0, (npc.punchCooldown ?? 0) - dt);
      npc.staggerTimer = Math.max(0, (npc.staggerTimer ?? 0) - dt);
      npc.staggerPitch = THREE.MathUtils.damp(npc.staggerPitch ?? 0, 0, 9.0, dt);
      if (Math.abs(npc.knockVx ?? 0) > 0.08 || Math.abs(npc.knockVz ?? 0) > 0.08) {
        const kp = this.pushOutOfObstacles(npc.x + (npc.knockVx ?? 0) * dt, npc.z + (npc.knockVz ?? 0) * dt, 0.55, npc.y);
        npc.x = kp.x;
        npc.z = kp.z;
        npc.knockVx = THREE.MathUtils.damp(npc.knockVx ?? 0, 0, 7.5, dt);
        npc.knockVz = THREE.MathUtils.damp(npc.knockVz ?? 0, 0, 7.5, dt);
      }
      const distPlayer = Math.hypot(player.x - npc.x, player.z - npc.z);

      if (npc.callingPhone) {
        npc.callTimer = (npc.callTimer ?? 0) - dt;
        npc.rig.rightArm.rotation.x = 1.65;
        if ((npc.callTimer ?? 0) <= 0) {
          npc.callingPhone = false;
          npc.rig.rightArm.rotation.x = 0;
        }
      }

      if ((npc.role === 'guard' || npc.role === 'police') && (npc.alerted || this.wantedStars > 0)) {
        if (distPlayer < 62) anyPoliceClose = true;
        // Realism Fix: Police stop shooting blindly into the sky (plane/heli > 14m high) or through closed building walls!
        const playerAirborneHigh = player.y - npc.y > 14;
        const npcInsideSame = this.isInsideBuilding(npc.x, npc.z, npc.y);
        const occludedInBuilding = playerInsideClosed && !npcInsideSame;

        if (distPlayer < 75 && !playerAirborneHigh) {
          const dx = player.x - npc.x;
          const dz = player.z - npc.z;
          npc.yaw = Math.atan2(-dx, -dz);
          if (distPlayer > 14 && !occludedInBuilding) {
            const spd = npc.role === 'police' ? 5.8 : 4.8;
            const ux = dx / distPlayer;
            const uz = dz / distPlayer;
            const tryX = npc.x + ux * spd * dt;
            const tryZ = npc.z + uz * spd * dt;
            let pushed = this.pushOutOfObstacles(tryX, tryZ, 0.6, npc.y);
            // Smart corner-detour steering if blocked straight ahead by a building wall
            if (Math.hypot(pushed.x - tryX, pushed.z - tryZ) > 0.08) {
              const sideSign = npc.id % 2 === 0 ? 1 : -1;
              const detX = npc.x + (-uz * sideSign + ux * 0.45) * spd * dt;
              const detZ = npc.z + (ux * sideSign + uz * 0.45) * spd * dt;
              pushed = this.pushOutOfObstacles(detX, detZ, 0.6, npc.y);
            }
            npc.x = pushed.x;
            npc.z = pushed.z;
            npc.walkCycle += dt * spd * 1.4;
          }
          if (npc.fireCooldown <= 0 && distPlayer < 50 && !occludedInBuilding && !playerAirborneHigh) {
            npc.fireCooldown = 1.15 + Math.random() * 0.65;
            const dy = player.y + 1.2 - (npc.y + 1.35);
            const len = Math.hypot(dx, dy, dz) || 1;
            const spread = 0.085;
            const sx = dx / len + (Math.random() - 0.5) * spread;
            const sy = dy / len + (Math.random() - 0.5) * spread * 0.5;
            const sz = dz / len + (Math.random() - 0.5) * spread;
            const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMatEnemy);
            mesh.position.set(npc.x, npc.y + 1.38, npc.z);
            _vecB.set(npc.x + sx, npc.y + 1.38 + sy, npc.z + sz);
            mesh.lookAt(_vecB);
            this.scene.add(mesh);
            this.projectiles.push({
              mesh,
              x: npc.x,
              y: npc.y + 1.38,
              z: npc.z,
              vx: sx * 155,
              vy: sy * 155,
              vz: sz * 155,
              life: 0.9,
              ownerId: -npc.id,
              ownerTeam: 99,
              weaponId: 'mp5',
            });
            this.audio.playGunshot('mp5', THREE.MathUtils.clamp(distPlayer / 130, 0, 1));
          }
        }
      } else if (npc.hostile && (npc.role === 'citizen' || npc.role === 'vendor')) {
        // 3-minute (180s) persistent pickpocket chase with closed-door protection!
        if (npc.chaseTimer !== undefined) {
          npc.chaseTimer -= dt;
          if (npc.chaseTimer <= 0) {
            npc.chaseTimer = 0;
            npc.hostile = false;
            npc.alerted = false;
            npc.rig.rightArm.rotation.x = 0;
            this.showNote(`${npc.name} ৩ মিনিট পর ক্লান্ত হয়ে ধাওয়া ছেড়ে দিয়েছে!`);
            continue;
          }
          if (npc.chaseTimer > maxChaseSec) {
            maxChaseSec = npc.chaseTimer;
            chaserLabel = npc.name;
          }
        }

        const npcInside = this.isInsideBuilding(npc.x, npc.z, npc.y);
        if (shelter.locked && !npcInside) {
          // Player locked all doors! Chaser waits outside nearest entrance & bangs on door without clipping inside!
          anyDoorBlocked = true;
          const front = shelter.frontWaitPos ?? { x: player.x, z: player.z };
          const back = shelter.backWaitPos;
          const doorSpot =
            back && Math.hypot(npc.x - back.x, npc.z - back.z) < Math.hypot(npc.x - front.x, npc.z - front.z)
              ? back
              : front;
          const tdx = doorSpot.x - npc.x;
          const tdz = doorSpot.z - npc.z;
          const dDoor = Math.hypot(tdx, tdz);
          npc.yaw = Math.atan2(-tdx, -tdz);
          if (dDoor > 1.7) {
            const spd = 5.3;
            const ux = tdx / dDoor;
            const uz = tdz / dDoor;
            const tryX = npc.x + ux * spd * dt;
            const tryZ = npc.z + uz * spd * dt;
            let pushed = this.pushOutOfObstacles(tryX, tryZ, 0.55, npc.y);
            if (Math.hypot(pushed.x - tryX, pushed.z - tryZ) > 0.08) {
              const sideSign = npc.id % 2 === 0 ? 1 : -1;
              pushed = this.pushOutOfObstacles(
                npc.x + (-uz * sideSign + ux * 0.45) * spd * dt,
                npc.z + (ux * sideSign + uz * 0.45) * spd * dt,
                0.55,
                npc.y,
              );
            }
            npc.x = pushed.x;
            npc.z = pushed.z;
            npc.walkCycle += dt * spd * 1.5;
            npcMoved = true;
          } else {
            npcBangingDoor = true;
            npc.doorBangCooldown = (npc.doorBangCooldown ?? 2.0) - dt;
            if (npc.doorBangCooldown <= 0) {
              npc.doorBangCooldown = 6.5 + Math.random() * 2.5;
              npc.rig.rightArm.rotation.x = -1.35;
              this.audio.playReloadClick();
              this.showNote(`${npc.name} বন্ধ দরজায় ধাক্কা দিচ্ছে: "দরজা খোল!"`);
            } else if (npc.doorBangCooldown < 5.5) {
              npc.rig.rightArm.rotation.x = THREE.MathUtils.damp(npc.rig.rightArm.rotation.x, 0, 8, dt);
            }
          }
        } else {
          // Outdoors OR door was left open -> pursue persistently (even upstairs inside open home!)
          let targetX = player.x;
          let targetZ = player.z;
          if (shelter.building === 'house' && !shelter.locked && !npcInside && shelter.openDoorPos) {
            targetX = shelter.openDoorPos.x;
            targetZ = shelter.openDoorPos.z;
          } else if (
            shelter.building === 'house' &&
            npcInside &&
            this.viceData &&
            player.y > this.viceData.safeHousePos.y + 2.4 &&
            npc.y < this.viceData.safeHousePos.y + 2.0
          ) {
            // Walk to bottom of Duplex stairs (-68 + 8.9, 80 + 6.4) to climb upstairs!
            targetX = -68 + 8.9;
            targetZ = 80 + 6.4;
          }
          const dx = targetX - npc.x;
          const dz = targetZ - npc.z;
          const distTarget = Math.hypot(dx, dz) || 1;
          npc.yaw = Math.atan2(-(player.x - npc.x), -(player.z - npc.z));
          if (distPlayer > 1.75) {
            const spd = 5.3;
            const ux = dx / distTarget;
            const uz = dz / distTarget;
            const tryX = npc.x + ux * spd * dt;
            const tryZ = npc.z + uz * spd * dt;
            let pushed = this.pushOutOfObstacles(tryX, tryZ, 0.55, npc.y);
            if (Math.hypot(pushed.x - tryX, pushed.z - tryZ) > 0.08) {
              const sideSign = npc.id % 2 === 0 ? 1 : -1;
              pushed = this.pushOutOfObstacles(
                npc.x + (-uz * sideSign + ux * 0.45) * spd * dt,
                npc.z + (ux * sideSign + uz * 0.45) * spd * dt,
                0.55,
                npc.y,
              );
            }
            npc.x = pushed.x;
            npc.z = pushed.z;
            npc.walkCycle += dt * spd * 1.5;
            npcMoved = true;
          }
          if (distPlayer <= 1.95 && Math.abs(player.y - npc.y) < 1.8 && (npc.punchCooldown ?? 0) <= 0) {
            npc.punchCooldown = 1.25;
            player.hp = Math.max(0, player.hp - 8);
            this.injuryPct = Math.min(85, this.injuryPct + 3.5);
            this.damageVignette = Math.min(1, this.damageVignette + 0.42);
            this.timeSinceDamage = 0;
            this.showNote(`${npc.name} আপনাকে ধরে ঘুষি মেরেছে! (ইনজুরি বেড়েছে)`);
            if (player.hp <= 0) this.eliminate(player, null, npc.name, false);
          }
        }
      } else if (npc.role === 'citizen') {
        // Smart pedestrian vehicle dodge (sidestep away from fast oncoming cars!)
        let dodgeX = 0;
        let dodgeZ = 0;
        for (const v of this.vehicles) {
          if (Math.abs(v.speed) < 4.5 || Math.abs(v.y - npc.y) > 2.2) continue;
          const vx = npc.x - v.x;
          const vz = npc.z - v.z;
          const vd = Math.hypot(vx, vz);
          if (vd > 0.1 && vd < 8.5) {
            const vfx = -Math.sin(v.yaw);
            const vfz = -Math.cos(v.yaw);
            const inFront = vx * vfx + vz * vfz;
            if (inFront > 0) {
              const side = (vx * -vfz + vz * vfx) >= 0 ? 1 : -1;
              dodgeX += -vfz * side * 3.8;
              dodgeZ += vfx * side * 3.8;
              npc.waitTimer = 0;
            }
          }
        }

        // Gentle crowd separation so citizens never stack into one blob
        let sepX = 0;
        let sepZ = 0;
        for (const other of this.ambientNpcs) {
          if (other.id === npc.id || !other.alive || Math.abs(other.y - npc.y) > 1.8) continue;
          const sx = npc.x - other.x;
          const sz = npc.z - other.z;
          const sd = Math.hypot(sx, sz);
          if (sd > 0.01 && sd < 1.35) {
            const push = (1.35 - sd) * 1.4;
            sepX += (sx / sd) * push;
            sepZ += (sz / sd) * push;
          }
        }

        // Structured sidewalk roaming vs startled gunfire flee!
        if (npc.alerted && distPlayer > 52) {
          npc.alerted = false;
        }
        if (npc.waitTimer > 0 && dodgeX === 0 && dodgeZ === 0) {
          npc.waitTimer -= dt;
        } else {
          const dx = npc.goalX - npc.x;
          const dz = npc.goalZ - npc.z;
          const d = Math.hypot(dx, dz);
          if (d < 2.2) {
            if (npc.alerted) {
              const awayX = distPlayer > 0.1 ? (npc.x - player.x) / distPlayer : 1;
              const awayZ = distPlayer > 0.1 ? (npc.z - player.z) / distPlayer : 0;
              npc.goalX = npc.x + awayX * 30;
              npc.goalZ = npc.z + awayZ * 30;
            } else {
              npc.waitTimer = 1.4 + Math.random() * 2.8;
              // Prefer strolling along realistic sidewalk corridors instead of highway centers!
              const sidewalkCorridors: Array<[number, number]> = [
                [-20.5, 52 + (Math.random() - 0.5) * 80],
                [-3.5, 76 + (Math.random() - 0.5) * 58],
                [83.5, 82 + (Math.random() - 0.5) * 52],
                [100.5, 78 + (Math.random() - 0.5) * 58],
                [(Math.random() - 0.5) * 120, 52.5],
                [(Math.random() - 0.5) * 120, 113.5],
                [-124 + (Math.random() - 0.5) * 24, 44 + (Math.random() - 0.5) * 24],
                [-162 + (Math.random() - 0.5) * 18, 10 + (Math.random() - 0.5) * 12],
              ];
              const pick = sidewalkCorridors[Math.floor(Math.random() * sidewalkCorridors.length)];
              npc.goalX = pick[0];
              npc.goalZ = pick[1];
            }
          } else {
            const spd = npc.alerted ? 6.0 : 2.1;
            const mx = (dx / d) * spd + dodgeX + sepX;
            const mz = (dz / d) * spd + dodgeZ + sepZ;
            const mLen = Math.hypot(mx, mz) || 1;
            const moveSpd = Math.min(npc.alerted ? 6.2 : 3.2, mLen);
            const dirX = mx / mLen;
            const dirZ = mz / mLen;
            npc.yaw = Math.atan2(-dirX, -dirZ);
            const pushed = this.pushOutOfObstacles(npc.x + dirX * moveSpd * dt, npc.z + dirZ * moveSpd * dt, 0.55, npc.y);
            // If blocked by a wall while calmly walking, pick a fresh goal
            if (Math.hypot(pushed.x - (npc.x + dirX * moveSpd * dt), pushed.z - (npc.z + dirZ * moveSpd * dt)) > 0.08 && !npc.alerted) {
              npc.goalX = npc.x + (Math.random() - 0.5) * 20;
              npc.goalZ = npc.z + (Math.random() - 0.5) * 20;
            }
            npc.x = pushed.x;
            npc.z = pushed.z;
            npc.walkCycle += dt * moveSpd * 1.6;
          }
        }
      }

      if (npc.role === 'doctor' || npc.role === 'nurse') {
        // Gentle idle head/body turn toward nearby player instead of freezing stiff
        if (distPlayer < 9) {
          npc.yaw = Math.atan2(-(player.x - npc.x), -(player.z - npc.z));
        }
      } else if (npc.role !== 'patient') {
        npc.y = Math.max(this.mapConfig.waterY, getSurfaceHeightAt(npc.x, npc.z, npc.y, this.mapConfig));
      }
      npc.rig.group.position.set(npc.x, npc.y, npc.z);
      npc.rig.group.rotation.y = npc.yaw;
      const moving =
        (npc.role === 'citizen' && !npc.hostile && npc.waitTimer <= 0) ||
        (npc.hostile && npcMoved) ||
        ((npc.role === 'guard' || npc.role === 'police') && npc.alerted && distPlayer > 14);
      const swing = moving ? Math.sin(npc.walkCycle) * (npc.alerted || npc.hostile ? 0.68 : 0.48) : 0;
      const npcLean = moving ? (npc.alerted || npc.hostile ? 0.075 : 0.035) : 0;
      npc.rig.group.rotation.x = THREE.MathUtils.damp(
        npc.rig.group.rotation.x,
        npcLean + (npc.staggerPitch ?? 0),
        10,
        dt,
      );
      npc.rig.leftLeg.rotation.x = swing;
      npc.rig.rightLeg.rotation.x = -swing;
      if (!moving) {
        npc.rig.headGroup.rotation.y = THREE.MathUtils.damp(
          npc.rig.headGroup.rotation.y,
          Math.sin(this.elapsedMatch * 0.95 + npc.id) * 0.07,
          6,
          dt,
        );
      }
      if (!npc.callingPhone && npc.role !== 'guard' && npc.role !== 'police') {
        if (npcBangingDoor) {
          npc.rig.leftArm.rotation.x = THREE.MathUtils.damp(npc.rig.leftArm.rotation.x, 0, 8, dt);
        } else if (npc.role === 'citizen' && npc.alerted) {
          // Panicked raised-arms flee gesture!
          npc.rig.leftArm.rotation.x = -1.9 + Math.sin(npc.walkCycle * 1.5) * 0.25;
          npc.rig.rightArm.rotation.x = -1.9 - Math.sin(npc.walkCycle * 1.5) * 0.25;
        } else {
          npc.rig.leftArm.rotation.x = -swing * 0.72;
          npc.rig.rightArm.rotation.x = swing * 0.72;
        }
      }
    }
    this.pickpocketChaseSec = Math.ceil(maxChaseSec);
    this.pickpocketChaserName = chaserLabel;
    this.pickpocketDoorBlocked = anyDoorBlocked;

    // 4b. Update Invited Phone Companion (Travel -> Knock -> Relocate Call -> Enter!)
    if (this.invitedNpc && this.invitedNpc.alive && this.viceData && !this.suiteGatherActive) {
      const inv = this.invitedNpc;
      const c = this.companionInvite;
      const dest = this.getCompanionDestinationCoords(c.targetKind, c.targetSuiteNo);
      if (dest) {
        const dxW = dest.waitPos.x - inv.x;
        const dzW = dest.waitPos.z - inv.z;
        const distWait = Math.hypot(dxW, dzW);
        c.distanceM = Math.round(distWait);

        if (c.phase === 'traveling') {
          if (distWait > 1.35) {
            const spd = 6.2;
            const ux = dxW / distWait;
            const uz = dzW / distWait;
            inv.yaw = Math.atan2(-ux, -uz);
            const tryX = inv.x + ux * spd * dt;
            const tryZ = inv.z + uz * spd * dt;
            if (c.targetKind === 'hotel_suite') {
              // Inside hotel hallway/elevator approach, steer cleanly along XZ and match suite floorY near hotel
              const hc = this.viceData.hotelCenter;
              if (Math.hypot(inv.x - hc.x, inv.z - hc.z) < 18) {
                inv.x = tryX;
                inv.z = tryZ;
                inv.y = THREE.MathUtils.damp(inv.y, dest.waitPos.y, 4.5, dt);
              } else {
                const pushed = this.pushOutOfObstacles(tryX, tryZ, 0.5, inv.y);
                inv.x = pushed.x;
                inv.z = pushed.z;
                inv.y = groundHeightAt(inv.x, inv.z, this.mapConfig);
              }
            } else {
              let pushed = this.pushOutOfObstacles(tryX, tryZ, 0.5, inv.y);
              if (Math.hypot(pushed.x - tryX, pushed.z - tryZ) > 0.08) {
                pushed = this.pushOutOfObstacles(inv.x + (-uz + ux * 0.4) * spd * dt, inv.z + (ux + uz * 0.4) * spd * dt, 0.5, inv.y);
              }
              inv.x = pushed.x;
              inv.z = pushed.z;
              inv.y = Math.max(this.mapConfig.waterY, getSurfaceHeightAt(inv.x, inv.z, inv.y, this.mapConfig));
            }
            inv.walkCycle += dt * spd * 1.5;
            const sw = Math.sin(inv.walkCycle) * 0.5;
            inv.rig.leftLeg.rotation.x = sw;
            inv.rig.rightLeg.rotation.x = -sw;
            inv.rig.leftArm.rotation.x = -sw * 0.65;
            inv.rig.rightArm.rotation.x = sw * 0.65;
          } else {
            inv.x = dest.waitPos.x;
            inv.y = dest.waitPos.y;
            inv.z = dest.waitPos.z;
            inv.rig.leftLeg.rotation.x = 0;
            inv.rig.rightLeg.rotation.x = 0;
            inv.rig.leftArm.rotation.x = 0;
            inv.rig.rightArm.rotation.x = 0;

            const door = dest.doorId !== null ? this.doors.find((d) => d.id === dest.doorId) : undefined;
            const playerNear = this.isPlayerAtCompanionDest(player, c.targetKind, c.targetSuiteNo);
            if (playerNear) {
              if (door && door.open) {
                this.letInvitedCompanionInside();
              } else {
                c.phase = 'knocking';
                this.inviteKnockCooldown = 0.2;
                this.pushCompanionChat('her', `আমি ${dest.label}-এর বাইরে এসে নক করছি — দরজাটা খুলে দাও!`);
                this.showNote(`${c.companionName} ${dest.label}-এ নক করছে! দরজা খুলে দিন।`);
              }
            } else {
              c.phase = 'knocking_old';
              this.inviteOldWaitTimer = 4.0;
              this.audio.playDoorKnock();
              inv.rig.rightArm.rotation.x = -1.25;
              this.pushCompanionChat('her', `আমি ${dest.label}-এর দরজায় এসে নক করছি... কেউ কি ভেতরে আছো?`);
              this.showNote(`${c.companionName} ${dest.label}-এ নক করছে, কিন্তু আপনাকে পায়নি!`);
            }
          }
        } else if (c.phase === 'knocking') {
          inv.yaw = Math.atan2(-(dest.insidePos.x - inv.x), -(dest.insidePos.z - inv.z));
          const door = dest.doorId !== null ? this.doors.find((d) => d.id === dest.doorId) : undefined;
          if (door && door.open) {
            this.letInvitedCompanionInside();
          } else {
            this.inviteKnockCooldown -= dt;
            if (this.inviteKnockCooldown <= 0) {
              this.inviteKnockCooldown = 5.2;
              this.audio.playDoorKnock();
              inv.rig.rightArm.rotation.x = -1.25;
              this.showNote(`${c.companionName} বাইরে দরজায় নক করছে!`);
            } else {
              inv.rig.rightArm.rotation.x = THREE.MathUtils.damp(inv.rig.rightArm.rotation.x, 0, 6, dt);
            }
            // If player walked far away while she was knocking, switch to calling!
            if (!this.isPlayerAtCompanionDest(player, c.targetKind, c.targetSuiteNo)) {
              c.phase = 'knocking_old';
              this.inviteOldWaitTimer = 2.0;
            }
          }
        } else if (c.phase === 'knocking_old') {
          inv.rig.rightArm.rotation.x = THREE.MathUtils.damp(inv.rig.rightArm.rotation.x, 0, 6, dt);
          if (this.isPlayerAtCompanionDest(player, c.targetKind, c.targetSuiteNo)) {
            c.phase = 'knocking';
            this.inviteKnockCooldown = 0.2;
          } else {
            this.inviteOldWaitTimer -= dt;
            if (this.inviteOldWaitTimer <= 0) {
              c.phase = 'calling_relocate';
              inv.rig.rightArm.rotation.x = 1.65;
              this.audio.playPhoneRing();
              this.pushCompanionChat(
                'her',
                `বাসায় এসে নক করে তোমাকে পেলাম না! ফোন করছি—তুমি এখন কোথায়? তোমার নতুন লোকেশন পাঠাও, আমি চলে আসছি!`,
              );
              this.showNote(`${c.companionName} ফোন করছে: "কোথায় আছো?" — ফোনে গিয়ে বর্তমান লোকেশন দিন!`);
              this.emitHud();
            }
          }
        } else if (c.phase === 'calling_relocate') {
          inv.rig.rightArm.rotation.x = 1.65;
          if (this.isPlayerAtCompanionDest(player, c.targetKind, c.targetSuiteNo)) {
            c.phase = 'knocking';
            inv.rig.rightArm.rotation.x = 0;
          }
        } else if (c.phase === 'inside') {
          inv.yaw = Math.atan2(-(player.x - inv.x), -(player.z - inv.z));
          inv.rig.leftLeg.rotation.x = 0;
          inv.rig.rightLeg.rotation.x = 0;
          inv.rig.leftArm.rotation.x = 0;
          inv.rig.rightArm.rotation.x = 0;
        }
        inv.rig.group.position.set(inv.x, inv.y, inv.z);
        inv.rig.group.rotation.y = inv.yaw;
      }
    }

    // 5. Police Evasion & Hiding Cooldown (both exterior house doors or booked hotel suite closed!)
    if (this.wantedStars > 0) {
      const shDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseDoorId);
      const shBackDoor = this.doors.find((d) => d.id === this.viceData?.safeHouseBackDoorId);
      const bookedSuite = this.bookedHotelRoom
        ? this.viceData?.hotelSuites.find((s) => s.roomNo === this.bookedHotelRoom)
        : undefined;
      const suiteDoor = bookedSuite ? this.doors.find((d) => d.id === bookedSuite.doorId) : undefined;
      const inClosedHouse = Boolean(
        this.isInsideBuilding(player.x, player.z, player.y) &&
        shDoor && !shDoor.open &&
        (!shBackDoor || !shBackDoor.open),
      );
      const inClosedSuite = Boolean(
        bookedSuite &&
        suiteDoor && !suiteDoor.open &&
        Math.abs(player.x - bookedSuite.centerX) < 5.0 &&
        Math.abs(player.z - bookedSuite.centerZ) < 4.6 &&
        Math.abs(player.y - bookedSuite.floorY) < 2.2,
      );
      const hiddenSafe = inClosedHouse || inClosedSuite;
      if (hiddenSafe || !anyPoliceClose) {
        this.policeSeenTimer += dt;
        if (this.policeSeenTimer > 1.8) {
          this.wantedCooldownPct = Math.min(100, this.wantedCooldownPct + (hiddenSafe ? 22 : 12) * dt);
          if (this.wantedCooldownPct >= 100) {
            this.wantedStars = 0;
            this.wantedCooldownPct = 0;
            for (const n of this.ambientNpcs) n.alerted = false;
            this.showNote('পুলিশের চোখ ফাঁকি দিয়েছেন — আপনি এখন নিরাপদ!');
          }
        }
      } else {
        this.policeSeenTimer = 0;
        this.wantedCooldownPct = Math.max(0, this.wantedCooldownPct - 15 * dt);
      }
    }
  }

  private updateCamera(dt: number): void {
    const p = this.getPlayer();
    if (!p) return;

    if (this.homeActivity && this.viceData) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 52, 6, dt);
      this.camera.updateProjectionMatrix();
      if (this.homeActivity === 'sleeping') {
        const bed = this.viceData.safeHouseBedPos;
        _camPos.set(bed.x + 3.2, bed.y + 2.35, bed.z + 3.0);
        _camTarget.set(bed.x, bed.y + 0.9, bed.z);
      } else if (this.homeActivity === 'cooking') {
        const ck = this.viceData.safeHouseCookPos;
        const sway = Math.sin(this.homeActivityTimer * 1.1) * 0.45;
        _camPos.set(ck.x + 2.2 + sway, ck.y + 2.05, ck.z + 2.2);
        _camTarget.set(ck.x, ck.y + 1.35, ck.z - 1.35);
      } else if (this.homeActivity === 'walking_to_dine') {
        _camPos.set(p.x + 2.2, p.y + 2.6, p.z + 3.2);
        _camTarget.set(p.x, p.y + 1.2, p.z - 0.8);
      } else if (this.homeActivity === 'eating') {
        const dn = this.viceData.safeHouseDiningPos;
        _camPos.set(dn.x + 2.9, dn.y + 2.2, dn.z + 2.2);
        _camTarget.set(dn.x, dn.y + 1.1, dn.z - 1.0);
      } else {
        const sh = this.viceData.safeHouseShowerPos;
        _camPos.set(sh.x + 2.5, sh.y + 2.0, sh.z + 2.6);
        _camTarget.set(sh.x, sh.y + 1.25, sh.z - 0.25);
      }
      this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
      this.camera.lookAt(_camTarget);
      return;
    }

    if (this.maternityActive && this.maternityRig && this.viceData) {
      const { originX: ox, originY: oy, originZ: oz } = this.maternityRig;
      const mt = this.maternityTimer;
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 50, 6, dt);
      this.camera.updateProjectionMatrix();
      if (mt < 4.5) {
        _camPos.set(ox + 6.5, oy + 3.6, oz + 20.5);
        _camTarget.set(ox - 4.2, oy + 1.5, oz + 14.0);
      } else if (mt < 9.5) {
        _camPos.set(ox + 4.8, oy + 2.6, oz + 9.2 - (mt - 4.5) * 1.1);
        _camTarget.set(ox - 0.8, oy + 1.25, oz + 8.5 - (mt - 4.5) * 1.4);
      } else {
        _camPos.set(ox + 0.1, oy + 1.85, oz + 6.1);
        _camTarget.set(ox + 0.2, oy + 1.28, oz + 2.6);
      }
      this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
      this.camera.lookAt(_camTarget);
      return;
    }

    if (this.suiteGatherActive && this.suiteGatherPartner && this.viceData) {
      const venue = this.getSuiteGatherVenue();
      if (venue) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 48, 6, dt);
        this.camera.updateProjectionMatrix();
        const stg = this.suiteGatherStage;
        if (stg === 'sofa_chat') {
          _camPos.set(venue.sofaCam.x, venue.sofaCam.y, venue.sofaCam.z);
          _camTarget.set(venue.sofaLook.x, venue.sofaLook.y, venue.sofaLook.z);
        } else if (stg === 'player_shower' || stg === 'partner_shower') {
          _camPos.set(venue.showerCam.x, venue.showerCam.y, venue.showerCam.z);
          _camTarget.set(venue.showerLook.x, venue.showerLook.y, venue.showerLook.z);
        } else if (stg === 'wardrobe_change') {
          _camPos.set(venue.wardrobeCam.x, venue.wardrobeCam.y, venue.wardrobeCam.z);
          _camTarget.set(venue.wardrobeLook.x, venue.wardrobeLook.y, venue.wardrobeLook.z);
        } else {
          _camPos.set(venue.bedCam.x, venue.bedCam.y, venue.bedCam.z);
          _camTarget.set(venue.bedLook.x, venue.bedLook.y, venue.bedLook.z);
        }
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5.5 * dt));
        this.camera.lookAt(_camTarget);
      }
      return;
    }

    if (this.storyActive && this.storyPartner && this.viceData) {
      const st = this.storyTimer;
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.storyStep === 7 ? 56 : 47, 6, dt);
      this.camera.updateProjectionMatrix();
      if (this.storyStep === 8) {
        // Morning-after sunlit bedroom: wide medium two-shot showing hero in boxers pulling pants/shirt on & partner yawning, covering chest, then lifting chador cleanly
        const bed = this.viceData.safeHouseBedPos;
        const p8 = THREE.MathUtils.clamp(st / 10.0, 0, 1);
        _camPos.set(bed.x + 0.34 - p8 * 0.14, bed.y + 1.62 - p8 * 0.04, bed.z + 2.75 - p8 * 0.45);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(bed.x + 0.36 - p8 * 0.16, bed.y + 1.24, bed.z - 0.12);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 7) {
        // Outside Sunrise Video Pan overlooking Safe House, river & glowing rising sun!
        const sh = this.viceData.safeHousePos;
        const pan = THREE.MathUtils.clamp(st / Math.max(1, this.storyStepDuration), 0, 1);
        _camPos.set(sh.x - 16 + pan * 12, sh.y + 8.5, sh.z + 18 - pan * 6);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-4 * dt));
        const sun = this.viceData.sunriseSun.position;
        _camTarget.set(sun.x * 0.45, Math.max(8, sun.y * 0.72), sun.z);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 6) {
        // Night sleeping side-by-side inside the double bed with drifting overhead camera
        const bed = this.viceData.safeHouseBedPos;
        const p6 = THREE.MathUtils.clamp(st / 4.6, 0, 1);
        _camPos.set(bed.x + 0.9 - p6 * 0.5, bed.y + 2.55 - p6 * 0.25, bed.z + 2.55);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(bed.x, bed.y + 0.9, bed.z - 0.15);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 5) {
        // Cozy evening dining & sofa chat with smooth orbit arc
        const sh = this.viceData.safeHousePos;
        const p5 = THREE.MathUtils.clamp(st / 4.6, 0, 1);
        _camPos.set(sh.x - 4.4 + p5 * 1.1, sh.y + 2.05, sh.z + 1.2 - p5 * 0.7);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(sh.x - 1.1, sh.y + 1.22, sh.z - 4.25);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 4) {
        // Kitchen & fridge tracking shot
        const sh = this.viceData.safeHousePos;
        const p4 = THREE.MathUtils.clamp(st / 4.4, 0, 1);
        _camPos.set(sh.x - 0.4 + p4 * 0.9, sh.y + 1.9, sh.z - 2.2 - p4 * 0.4);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(sh.x + 2.5, sh.y + 1.28, sh.z - 6.3);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 3) {
        // Continuous medium-close camera framing hero's bare front chest/back/waist, face, hanger & open Almirah + watching partner!
        const wp = this.viceData.safeHouseWardrobePos;
        const p3 = THREE.MathUtils.clamp(st / 8.4, 0, 1);
        _camPos.set(
          wp.x - 2.35 - Math.sin(p3 * Math.PI) * 0.45,
          wp.y + 1.78 + Math.cos(p3 * Math.PI) * 0.08,
          wp.z + 2.85 - p3 * 0.45,
        );
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(wp.x - 0.85 + p3 * 0.45, wp.y + 1.38, wp.z - 0.2);
        this.camera.lookAt(_camTarget);
      } else if (this.storyStep === 2) {
        // Safe House arrival tracking walk across living room
        const sh = this.viceData.safeHousePos;
        const p2 = THREE.MathUtils.clamp(st / 4.2, 0, 1);
        _camPos.set(sh.x - 4.3 + p2 * 0.8, sh.y + 2.1, sh.z + 1.6 - p2 * 0.9);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        _camTarget.set(sh.x - 0.6, sh.y + 1.25, sh.z - 3.0);
        this.camera.lookAt(_camTarget);
      } else {
        // Street drama medium two-shot camera with smooth gentle orbit
        const npc = this.storyPartner;
        const midX = (p.x + npc.x) * 0.5;
        const midZ = (p.z + npc.z) * 0.5;
        const ang = Math.atan2(npc.z - p.z, npc.x - p.x) + Math.PI * 0.5 + Math.sin(st * 0.35) * 0.16;
        _camPos.set(midX + Math.cos(ang) * 3.1, p.y + 1.65, midZ + Math.sin(ang) * 3.1);
        this.camera.position.lerp(_camPos, 1 - Math.exp(-6 * dt));
        _camTarget.set(midX, p.y + 1.42, midZ);
        this.camera.lookAt(_camTarget);
      }
      return;
    }

    const indoors = this.isInsideBuilding(p.x, p.z, p.y);
    const isAds = p.inVehicleId === null && (this.rightMouseDown || this.touch.ads);
    const inVeh = p.inVehicleId !== null;
    const veh = inVeh ? this.vehicles.find((v) => v.id === p.inVehicleId) : null;
    const isAir = veh && (veh.kind === 'helicopter' || veh.kind === 'plane');
    const vehSpeedRatio = veh ? Math.min(1, Math.abs(veh.speed) / 29) : 0;

    const targetFov = isAds ? 40 : isAir ? 70 + vehSpeedRatio * 8 : inVeh ? 66 + vehSpeedRatio * 10 : indoors ? 68 : 62;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 9, dt);
    this.camera.updateProjectionMatrix();

    const yaw = p.yaw + this.recoilYawOffset;
    const pitch = p.pitch + this.recoilPitchOffset;
    // Pull camera slightly tighter inside buildings so roof/walls never block view
    const camDist = isAds ? 2.2 : isAir ? 15.0 : inVeh ? 9.5 : indoors ? 2.6 : 5.4;
    const shoulder = isAds ? 0.6 : inVeh ? 0 : indoors ? 0.52 : 0.88;
    const heightOff = isAds ? 1.8 : isAir ? 6.2 : inVeh ? 4.3 : indoors ? 1.85 : 2.35;

    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const targetX = p.x + cosY * shoulder;
    const targetZ = p.z - sinY * shoulder;
    const targetY = p.y + (inVeh ? 1.8 : p.crouching ? 1.05 : 1.55);

    _camPos.set(
      targetX + sinY * Math.cos(pitch) * camDist,
      targetY + heightOff * 0.45 - Math.sin(pitch) * camDist * 0.65,
      targetZ + cosY * Math.cos(pitch) * camDist,
    );
    const terrainAtCam = groundHeightAt(_camPos.x, _camPos.z, this.mapConfig) + 0.85;
    if (_camPos.y < terrainAtCam) _camPos.y = terrainAtCam;

    this.camera.position.lerp(_camPos, 1 - Math.exp(-12 * dt));
    _camTarget.set(targetX - sinY * 18, targetY + Math.sin(pitch) * 14, targetZ - cosY * 18);
    this.camera.lookAt(_camTarget);
  }

  private emitHud(): void {
    const p = this.getPlayer();
    if (!p) return;

    const currentPhaseCfg = ZONE_PHASES[Math.min(this.zonePhase, ZONE_PHASES.length - 1)];
    const alive = this.combatants.filter((c) => c.alive);
    const squadAlive = alive.filter((c) => c.teamId === 0).length;
    const distZone = Math.hypot(p.x - this.zoneCenterX, p.z - this.zoneCenterZ);
    const distNext = Math.max(0, Math.round(Math.hypot(p.x - this.nextZoneCenterX, p.z - this.nextZoneCenterZ) - this.nextZoneRadius));
    const inVeh = p.inVehicleId !== null;
    const veh = inVeh ? this.vehicles.find((v) => v.id === p.inVehicleId) : null;
    const nearVeh = !inVeh && Boolean(this.findNearestVehicle(p.x, p.z, 6.4));

    let nearLootLabel: string | null = null;
    let nearInteractLabel: string | null = null;
    let nearCompanionName: string | null = null;

    let canPickpocket = false;
    if (!inVeh && !this.storyActive && !this.maternityActive && this.mapConfig.id === 'vice_city' && this.viceData) {
      for (const cn of this.viceData.cashNodes) {
        if (!cn.taken && Math.hypot(p.x - cn.x, p.z - cn.z) < 3.4) {
          nearLootLabel = `টাকা লুট (${formatTaka(cn.amount)})`;
          break;
        }
      }
      if (!nearLootLabel && Math.hypot(p.x - this.viceData.bankOfficerPos.x, p.z - this.viceData.bankOfficerPos.z) < 4.0) {
        nearInteractLabel = this.bankAccount.opened ? 'ব্যাংক কাউন্টার (জমা/তথ্য)' : 'ব্যাংক অফিসার (অ্যাকাউন্ট খুলুন)';
      }
      if (!nearLootLabel && !nearInteractLabel) {
        for (const atm of this.viceData.atmPoints) {
          if (Math.hypot(p.x - atm.x, p.z - atm.z) < 3.4) {
            nearInteractLabel = atm.label;
            break;
          }
        }
      }
      if (!nearLootLabel && !nearInteractLabel && Math.abs(p.y - this.viceData.safeHouseSafePos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseSafePos.x, p.z - this.viceData.safeHouseSafePos.z) < 3.4) {
        nearInteractLabel = 'বেডরুমের সিন্দুক (টাকা জমা/উত্তোলন)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.abs(p.y - this.viceData.safeHouseBedPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseBedPos.x, p.z - this.viceData.safeHouseBedPos.z) < 3.2) {
        nearInteractLabel = 'বেডে ঘুমান (এনার্জি +১০০%, ইমিউনিটি +১০%)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.abs(p.y - this.viceData.safeHouseCookPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseCookPos.x, p.z - this.viceData.safeHouseCookPos.z) < 3.2) {
        nearInteractLabel = 'রান্না করুন (শেষে ডাইনিংয়ে অটো খাওয়া)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.abs(p.y - this.viceData.safeHouseShowerPos.y) < 2.2 && Math.hypot(p.x - this.viceData.safeHouseShowerPos.x, p.z - this.viceData.safeHouseShowerPos.z) < 2.8) {
        nearInteractLabel = 'শাওয়ার নিন (ফ্রেশনেস ও ইমিউনিটি +১৫%)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.hypot(p.x - this.viceData.mobileShopPos.x, p.z - this.viceData.mobileShopPos.z) < 4.2) {
        nearInteractLabel = 'মোবাইল শপ (ফোন কিনুন)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.hypot(p.x - this.viceData.gunShopPos.x, p.z - this.viceData.gunShopPos.z) < 4.2) {
        nearInteractLabel = 'আর্মারি ও গান শপ (অস্ত্র ও গুলি)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.hypot(p.x - this.viceData.hospitalReceptionPos.x, p.z - this.viceData.hospitalReceptionPos.z) < 4.5) {
        nearInteractLabel = 'হাসপাতাল রিসেপশন (চিকিৎসা ও সিন)';
      }
      if (!nearLootLabel && !nearInteractLabel && Math.abs(p.y - this.viceData.hotelReceptionPos.y) < 2.2 && Math.hypot(p.x - this.viceData.hotelReceptionPos.x, p.z - this.viceData.hotelReceptionPos.z) < 4.2) {
        nearInteractLabel = '৫-স্টার হোটেল রিসেপশন (রুম বুক করুন)';
      }
      if (!nearLootLabel && !nearInteractLabel && this.getCurrentHotelFloor(p.x, p.y, p.z) !== null && Math.hypot(p.x - this.viceData.hotelElevatorPos.x, p.z - this.viceData.hotelElevatorPos.z) < 3.1) {
        nearInteractLabel = 'হোটেল লিফট (১ম–৫ম তলা)';
      }
      if (!nearLootLabel && !nearInteractLabel && this.bookedHotelRoom) {
        const bSuite = this.viceData.hotelSuites.find((s) => s.roomNo === this.bookedHotelRoom);
        if (bSuite && Math.abs(p.y - bSuite.floorY) < 2.2) {
          if (Math.hypot(p.x - bSuite.tvPos.x, p.z - bSuite.tvPos.z) < 2.6) {
            nearInteractLabel = `স্মার্ট টিভি অন/অফ (রুম ${bSuite.roomNo})`;
          } else if (Math.hypot(p.x - bSuite.showerPos.x, p.z - bSuite.showerPos.z) < 2.4) {
            nearInteractLabel = `সাওয়ার চালু করুন (রুম ${bSuite.roomNo})`;
          } else if (Math.hypot(p.x - bSuite.bedPos.x, p.z - bSuite.bedPos.z) < 2.8) {
            nearInteractLabel = `বিছানায় বিশ্রাম (রুম ${bSuite.roomNo})`;
          }
        }
      }
      if (!nearLootLabel && !nearInteractLabel) {
        const comp = this.findNearestCompanion(p.x, p.z, 3.8);
        if (comp) {
          nearCompanionName = comp.name;
          const rem = Math.max(0, Math.ceil((this.storyCooldownUntil - Date.now()) / 1000));
          nearInteractLabel = rem > 0 ? `${comp.name} (অপেক্ষা ${Math.floor(rem / 60)}:${(rem % 60).toString().padStart(2, '0')})` : `কথা বলুন — ${comp.name}`;
        }
      }
      if (!nearLootLabel && !nearInteractLabel) {
        const nearMale = this.ambientNpcs.find(
          (n) => n.alive && n.role === 'citizen' && n.gender === 'male' && Math.hypot(p.x - n.x, p.z - n.z) < 2.9,
        );
        if (nearMale) {
          canPickpocket = true;
          nearInteractLabel = `পকেট মারুন (${nearMale.name})`;
        }
      }
    }

    if (!nearLootLabel && !inVeh && this.airdrop && this.airdrop.landed && !this.airdrop.looted) {
      if (Math.hypot(p.x - this.airdrop.x, p.z - this.airdrop.z) < 4.8) {
        nearLootLabel = 'এয়ারড্রপ (+৫০ HP ও M24)';
      }
    }
    if (!nearLootLabel && !nearInteractLabel && !inVeh) {
      const nf = this.findNearestFurniture(p.x, p.y, p.z, 3.6);
      if (nf) nearInteractLabel = nf.label;
      else {
        const nd = this.findNearestDoor(p.x, p.y, p.z, 3.8);
        if (nd) nearInteractLabel = nd.open ? 'দরজা বন্ধ করুন' : 'দরজা খুলুন';
      }
    }
    if (!nearLootLabel && !nearInteractLabel && !inVeh) {
      const nl = this.findNearestLoot(p.x, p.z, 4.2);
      if (nl) nearLootLabel = nl.label;
    }

    const minimapEntities: MinimapEntity[] = [];
    for (const c of alive) {
      minimapEntities.push({ x: c.x, z: c.z, yaw: c.yaw, kind: c.isPlayer ? 'player' : c.isAlly ? 'ally' : 'enemy' });
    }
    this.remoteAvatars.forEach((av) => {
      if (!av.alive) return;
      minimapEntities.push({ x: av.x, z: av.z, yaw: av.yaw, kind: av.team === this.localTeam ? 'ally' : 'enemy' });
    });
    for (const v of this.vehicles) {
      minimapEntities.push({ x: v.x, z: v.z, kind: v.kind === 'ambulance' ? 'ambulance' : 'vehicle' });
    }
    const viceMarkers: ViceMarker[] = [];
    if (this.mapConfig.id === 'vice_city' && this.viceData) {
      const addM = (id: string, label: string, kind: ViceMarker['kind'], x: number, z: number) => {
        minimapEntities.push({ x, z, kind });
        viceMarkers.push({ id, label, kind, x, z });
      };
      addM('hospital', 'ভাইস সিটি হাসপাতাল', 'hospital', this.viceData.hospitalCenter.x, this.viceData.hospitalCenter.z);
      addM('bank', 'কেন্দ্রীয় ব্যাংক', 'bank', this.viceData.bankCenter.x, this.viceData.bankCenter.z);
      addM('mobile_shop', 'মোবাইল শপ', 'mobile_shop', this.viceData.mobileShopPos.x, this.viceData.mobileShopPos.z);
      addM('gun_shop', 'গান শপ (আর্মারি)', 'gun_shop', this.viceData.gunShopPos.x, this.viceData.gunShopPos.z);
      addM('safehouse', 'নিজের বাড়ি', 'safehouse', this.viceData.safeHousePos.x, this.viceData.safeHousePos.z);
      addM('hotel', '৫-স্টার হোটেল', 'hotel', this.viceData.hotelCenter.x, this.viceData.hotelCenter.z);
      this.viceData.atmPoints.forEach((a, idx) => {
        addM(`atm_${idx}`, a.label, 'atm', a.x, a.z);
      });
    }
    if (this.airdrop && !this.airdrop.looted) minimapEntities.push({ x: this.airdrop.x, z: this.airdrop.z, kind: 'airdrop' });
    for (const pg of this.pings) minimapEntities.push({ x: pg.x, z: pg.z, kind: 'ping', pingType: pg.type });

    const width = this.container.clientWidth || 1;
    const height = this.container.clientHeight || 1;
    const projectedPings: ProjectedPing[] = this.pings.map((pg) => {
      _vecC.set(pg.x, pg.y, pg.z);
      _vecC.project(this.camera);
      return {
        id: pg.id,
        type: pg.type,
        label: pg.label,
        distance: Math.round(Math.hypot(pg.x - p.x, pg.z - p.z)),
        screenX: (_vecC.x * 0.5 + 0.5) * width,
        screenY: (-_vecC.y * 0.5 + 0.5) * height,
        visible: _vecC.z >= -1 && _vecC.z <= 1,
      };
    });

    const def = WEAPONS[p.weaponId];
    const isAds = this.rightMouseDown || this.touch.ads;
    const spreadVisual = (def.spreadBase + (Math.hypot(p.vx, p.vz) > 2 ? def.spreadMove : 0)) * (isAds ? 0.5 : 1) + this.recoilPitchOffset * 0.8;

    this.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      mapId: this.mapConfig.id,
      mapName: this.mapConfig.name,
      worldRadius: this.mapConfig.worldRadius,
      botCount: this.botCount,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      armor: Math.round(p.armor),
      armorLevel: p.armorLevel,
      helmet: Math.round(p.helmet),
      helmetLevel: p.helmetLevel,
      isBleeding: p.isBleeding,
      bleedRate: p.bleedRate,
      isHealing: p.healTimer > 0,
      healProgress: p.healKind ? 1 - p.healTimer / (p.healKind === 'bandage' ? 1.8 : 3.0) : 0,
      healKind: p.healKind,
      bandages: p.bandages,
      medkits: p.medkits,
      weaponId: p.weaponId,
      weaponName: def.name,
      ammoInMag: p.mag[p.weaponId],
      magSize: def.magSize,
      reserveAmmo: p.reserve[p.weaponId],
      isReloading: p.reloadTimer > 0,
      reloadProgress: p.reloadTimer > 0 ? 1 - p.reloadTimer / def.reloadTime : 0,
      isAds,
      isCrouching: p.crouching,
      isSprinting: this.playerSprinting,
      isGrounded: p.grounded,
      inVehicle: inVeh,
      vehicleSpeedKmh: veh ? Math.round(Math.abs(veh.speed) * 3.6) : 0,
      vehicleFuel: veh ? Math.round(veh.fuel) : 0,
      vehicleHp: veh ? Math.round(veh.hp) : 0,
      nearVehicle: nearVeh,
      nearLootLabel,
      nearInteractLabel,
      inWater: isPointInWater(p.x, p.z, this.mapConfig),
      insideBuilding: this.isInsideBuilding(p.x, p.z, p.y),
      aliveCount: alive.length,
      squadAliveCount: squadAlive,
      kills: this.kills,
      zonePhase: this.zonePhase + 1,
      zoneTimer: Math.max(0, Math.round(this.zoneTimer)),
      zoneShrinking: this.zoneShrinking,
      distanceToSafeZone: distNext,
      inStorm: distZone > this.zoneRadius,
      stormDps: currentPhaseCfg.dps,
      airdropTimer: Math.max(0, Math.round(this.airdropTimer)),
      airdropActive: Boolean(this.airdrop && !this.airdrop.looted),
      headingDeg: Math.round((((-p.yaw * 180) / Math.PI) % 360 + 360) % 360),
      pttActive: this.pttActive,
      muted: this.audio.isMuted(),
      spreadVisual,
      hitFlash: this.hitFlash,
      killFlash: this.killFlash,
      headshotHit: this.headshotHit,
      damageVignette: this.damageVignette,
      pointerLocked: this.pointerLocked,
      playerX: p.x,
      playerZ: p.z,
      playerYaw: p.yaw,
      zoneCenterX: this.zoneCenterX,
      zoneCenterZ: this.zoneCenterZ,
      zoneRadius: this.zoneRadius,
      nextZoneCenterX: this.nextZoneCenterX,
      nextZoneCenterZ: this.nextZoneCenterZ,
      nextZoneRadius: this.nextZoneRadius,
      minimapEntities,
      projectedPings,
      killFeed: [...this.killFeed],
      summary: this.summary,
      statusNote: this.statusNote,
      isMultiplayer: this.isMultiplayer,
      localTeam: this.localTeam,
      teamBlueScore: this.teamBlueScore,
      teamRedScore: this.teamRedScore,
      targetKills: this.mpTargetKills,
      respawnTimer: this.respawnTimer,
      isViceCity: this.mapConfig.id === 'vice_city' && !this.isMultiplayer,
      carriedCash: this.carriedCash,
      depositedCash: this.depositedCash,
      targetCash: this.targetCash,
      wantedStars: this.wantedStars,
      wantedCooldownPct: Math.round(this.wantedCooldownPct),
      oxygenPct: Math.round(this.oxygenPct),
      vehicleKind: veh?.kind,
      vehicleLabel:
        veh?.kind === 'helicopter'
          ? 'হেলিকপ্টার'
          : veh?.kind === 'plane'
            ? 'এয়ারপ্লেন'
            : veh?.kind === 'boat'
              ? 'স্পিডবোট'
              : veh?.kind === 'police_car'
                ? 'পুলিশ কার'
                : veh?.kind === 'ambulance'
                  ? 'অ্যাম্বুলেন্স'
                  : veh?.kind === 'sport'
                    ? 'স্পোর্টস কার'
                    : veh?.kind === 'sedan'
                      ? 'সিটি কার'
                      : '৪x৪ জিপ',
      taskCompleted: this.taskCompleted,
      nearCompanionName,
      storyActive: this.storyActive,
      storyStep: this.storyStep,
      storyTotalSteps: 9,
      storySpeaker: this.storyActive && this.storyPartner ? this.getStoryDialogues(this.storyPartner.name)[this.storyStep]?.speaker : undefined,
      storyLine: this.storyActive && this.storyPartner ? this.getStoryDialogues(this.storyPartner.name)[this.storyStep]?.line : undefined,
      storyTimeLabel: this.storyActive && this.storyPartner ? this.getStoryDialogues(this.storyPartner.name)[this.storyStep]?.timeLabel : undefined,
      storyAutoMode: this.storyActive && this.storyStep >= 2,
      storyProgressPct:
        this.storyActive && this.storyStep >= 2 && this.storyStepDuration > 0
          ? Math.min(100, Math.round((this.storyTimer / this.storyStepDuration) * 100))
          : 0,
      weaponHolstered: this.weaponHolstered,
      injuryPct: Math.round(this.injuryPct),
      frustrationPct: Math.round(this.frustrationPct),
      energyPct: Math.round(this.energyPct),
      pocketCap: this.pocketCap,
      walletLevel: this.walletLevel,
      safeCash: Math.round(this.safeCash),
      bankOpened: this.bankAccount.opened,
      bankName: this.bankAccount.accountName,
      bankAccountNumber: this.bankAccount.accountNumber,
      bankBalance: Math.round(this.bankAccount.balance),
      bankCardLast4: this.bankAccount.cardLast4,
      bankTransactions: this.bankAccount.transactions,
      ownedPhoneTier: this.ownedPhoneTier,
      ownedWeaponTiers: { ...this.ownedWeaponTiers },
      weaponReserveMap: { ...p.reserve },
      storyCooldownSec: Math.max(0, Math.ceil((this.storyCooldownUntil - Date.now()) / 1000)),
      activeModal: this.activeModal,
      phoneOpen: this.phoneOpen,
      ambulanceActive: this.ambulanceActive,
      maternityCutsceneActive: this.maternityActive,
      maternityProgressPct: this.maternityActive ? Math.min(100, Math.round((this.maternityTimer / 15.0) * 100)) : 0,
      maternitySpeaker: this.maternityActive
        ? this.maternityTimer < 4.5
          ? 'জরুরি অ্যাম্বুলেন্স'
          : this.maternityTimer < 9.5
            ? 'ডা. তানভীর ও নার্স'
            : 'নার্স সুমাইয়া'
        : undefined,
      maternityLine: this.maternityActive
        ? this.maternityTimer < 4.5
          ? 'সাইরেন বাজিয়ে গর্ভবতী রোগীকে নিয়ে অ্যাম্বুলেন্স হাসপাতালের জরুরি গেটে পৌঁছেছে।'
          : this.maternityTimer < 9.5
            ? 'রিসেপশন ও ডাক্তার-নার্স মিলে দ্রুত স্ট্রেচারে করে রোগীকে অপারেশন থিয়েটারে নিয়ে যাচ্ছেন।'
            : 'আলহামদুলিল্লাহ! সাদা চাদরে মোড়ানো সুস্থ নবজাতককে নিয়ে ডাক্তার ও নার্স হাসিমুখে বেরিয়ে এলেন।'
        : undefined,
      viceMarkers,
      canPickpocket,
      hospitalBillCost: this.getHospitalBillCost(),
      immunityPct: Math.round(this.immunityPct),
      homeActivity: this.homeActivity,
      homeActivityLabel:
        this.homeActivity === 'sleeping'
          ? this.homeActivityTimer < 3.2
            ? 'বেডরুমে ঘুমাচ্ছেন... বিশ্রাম চলছে'
            : 'সকাল হয়েছে! ঘুম থেকে উঠছেন...'
          : this.homeActivity === 'cooking'
            ? 'কিচেনে তাজা খাবার রান্না হচ্ছে...'
            : this.homeActivity === 'walking_to_dine'
              ? 'খাবার তৈরি! ডাইনিং রুমে যাচ্ছেন...'
              : this.homeActivity === 'eating'
                ? 'ডাইনিং রুমে বসে খাবার খাচ্ছেন (+হেলথ ও ইমিউনিটি)...'
                : this.homeActivity === 'showering'
                  ? 'বাথরুমে শাওয়ার নিচ্ছেন... ফ্রেশ হচ্ছেন!'
                  : undefined,
      homeActivityProgressPct:
        this.homeActivity === 'sleeping'
          ? Math.min(100, Math.round((this.homeActivityTimer / 4.5) * 100))
          : this.homeActivity === 'cooking'
            ? Math.min(100, Math.round((this.homeActivityTimer / 5.0) * 100))
            : this.homeActivity === 'walking_to_dine'
              ? Math.min(100, Math.round((this.homeActivityTimer / 2.2) * 100))
              : this.homeActivity === 'eating'
                ? Math.min(100, Math.round((this.homeActivityTimer / 4.5) * 100))
                : this.homeActivity === 'showering'
                  ? Math.min(100, Math.round((this.homeActivityTimer / 4.0) * 100))
                  : 0,
      bookedHotelRoom: this.bookedHotelRoom,
      currentHotelFloor: this.getCurrentHotelFloor(p.x, p.y, p.z),
      hotelSuites: this.viceData?.hotelSuites.map((s) => ({
        roomNo: s.roomNo,
        floor: s.floor,
        tier: s.tier,
        price: s.price,
        label: s.label,
      })),
      pickpocketChaseSec: this.pickpocketChaseSec,
      pickpocketChaserName: this.pickpocketChaserName,
      pickpocketDoorBlocked: this.pickpocketDoorBlocked,
      companionInvite: {
        ...this.companionInvite,
        chat: [...this.companionInvite.chat],
        lastCompanionIds: [...this.companionInvite.lastCompanionIds],
      },
      suiteGather: this.suiteGatherActive
        ? (() => {
            const dlg = this.getSuiteGatherDialogue();
            const venue = this.getSuiteGatherVenue();
            return {
              active: true,
              stage: this.suiteGatherStage,
              locationLabel: venue?.locationLabel ?? 'স্যুইট',
              partnerName: this.suiteGatherPartner?.name ?? 'সঙ্গিনী',
              speaker: dlg.speaker,
              line: dlg.line,
              firstShower: this.suiteGatherFirstShower,
              playerShowered: this.suiteGatherPlayerShowered,
              partnerShowered: this.suiteGatherPartnerShowered,
              selectedOutfitIdx: this.suiteGatherOutfitIdx,
              progressPct:
                this.suiteGatherDuration > 0
                  ? Math.min(100, Math.round((this.suiteGatherTimer / this.suiteGatherDuration) * 100))
                  : 0,
              stageDuration: this.suiteGatherDuration,
            };
          })()
        : undefined,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, this.clock.getDelta());

    if (!this.paused) {
      this.stepSimulation(dt);
      this.renderer.render(this.scene, this.camera);
      if (!this.firstFrameReported) {
        this.firstFrameReported = true;
        this.reportLoad(100, 'প্রস্তুত! লবিতে প্রবেশ করা হচ্ছে...');
      }
      this.hudThrottle += dt;
      if (this.hudThrottle >= 0.06) {
        this.hudThrottle = 0;
        this.emitHud();
      }
    }

    if (this.isSoftwareGl) this.afterDraw(this.tick);
    else this.frameId = requestAnimationFrame(this.tick);
  };

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.paused) return;
    this.keys.add(e.code);
    if (this.phase !== 'playing') return;
    if (this.storyActive) {
      if (this.storyStep < 2 && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) {
        e.preventDefault();
        this.advanceStory();
      } else if (e.code === 'Escape') {
        this.exitStory();
      }
      return;
    }
    this.audio.unlock();
    if (e.code === 'Digit1') this.selectWeapon('ak47');
    else if (e.code === 'Digit2') this.selectWeapon('mp5');
    else if (e.code === 'Digit3') this.selectWeapon('m24');
    else if (e.code === 'Digit4') this.selectWeapon('m870');
    else if (e.code === 'KeyR') this.triggerReload();
    else if (e.code === 'KeyF') this.triggerVehicleToggle();
    else if (e.code === 'KeyE') this.triggerLoot();
    else if (e.code === 'KeyP') this.triggerPing('enemy');
    else if (e.code === 'KeyH') {
      const p = this.getPlayer();
      if (p?.inVehicleId !== null && p?.inVehicleId !== undefined) this.triggerVehicleHorn();
      else this.triggerHeal('bandage');
    }
    else if (e.code === 'KeyJ') this.triggerHeal('medkit');
    else if (e.code === 'KeyG') this.toggleHolster();
    else if (e.code === 'KeyM' && this.mapConfig.id === 'vice_city') this.setPhoneOpen(!this.phoneOpen);
    else if (e.code === 'KeyC') this.toggleCrouch();
    else if (e.code === 'Space') this.triggerJump();
    else if (e.code === 'KeyV') this.setPtt(true);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyV') this.setPtt(false);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    const p = this.getPlayer();
    if (!p || !p.alive || this.phase !== 'playing' || this.paused) return;
    const isAds = this.rightMouseDown || this.touch.ads;
    const sens = isAds ? this.settings.adsSensitivity : this.settings.cameraSensitivity;
    const ySign = this.settings.invertY ? -1 : 1;

    if (this.pointerLocked) {
      p.yaw -= e.movementX * 0.0026 * sens;
      p.pitch = THREE.MathUtils.clamp(p.pitch - e.movementY * 0.0021 * sens * ySign, -0.58, 0.55);
    } else if (this.isDraggingLook) {
      const rawDx = e.clientX - this.lastDragX;
      const rawDy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      const dx = this.rotatedViewport ? rawDy : rawDx;
      const dy = this.rotatedViewport ? -rawDx : rawDy;
      p.yaw -= dx * 0.0038 * sens;
      p.pitch = THREE.MathUtils.clamp(p.pitch - dy * 0.003 * sens * ySign, -0.58, 0.55);
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.phase !== 'playing' || this.paused) return;
    this.audio.unlock();
    if (e.button === 0) {
      this.mouseDown = true;
      this.isDraggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    } else if (e.button === 2) {
      this.rightMouseDown = true;
    } else if (e.button === 1) {
      e.preventDefault();
      this.triggerPing('enemy');
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDown = false;
      this.isDraggingLook = false;
    } else if (e.button === 2) {
      this.rightMouseDown = false;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing') e.preventDefault();
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private handleWebglContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLost();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    dom.addEventListener('mousedown', this.handleMouseDown);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    dom.addEventListener('webglcontextlost', this.handleWebglContextLost);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    dom.removeEventListener('mousedown', this.handleMouseDown);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    dom.removeEventListener('webglcontextlost', this.handleWebglContextLost);

    this.audio.dispose();
    this.tracerGeo.dispose();
    this.tracerMatPlayer.dispose();
    this.tracerMatEnemy.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.rainGeo?.dispose();
    this.rainMat?.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) this.container.removeChild(dom);
  }
}
