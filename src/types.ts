export type ExhibitId =
  | 'tokyo'
  | 'dragon'
  | 'nefertiti'
  | 'helmet'
  | 'amber'
  | 'robot';

export type ViewMode = 'hologram' | 'orbit';

export interface HeadPose {
  /** Normalized mirrored head offset: -1..+1 horizontal */
  x: number;
  /** Normalized vertical offset: -1..+1 (up is positive) */
  y: number;
  /** Relative distance factor: 1.0 = neutral, <1 = closer, >1 = farther */
  z: number;
  detected: boolean;
}

export interface HandGestureDelta {
  handsDetected: number;
  pinchingHands: number;
  mode: 'idle' | 'grab-rotate' | 'two-hand-zoom' | 'swipe-next' | 'swipe-prev';
  rotYawDelta: number;
  rotPitchDelta: number;
  scaleDelta: number;
  /** -1 = previous exhibit, +1 = next exhibit, 0 = none */
  swipeDir: -1 | 0 | 1;
  rawMirroredHands: Array<{
    pinching: boolean;
    landmarks: Array<{ x: number; y: number }>;
  }>;
}

export interface HoloTrackerState {
  cameraActive: boolean;
  faceReady: boolean;
  handReady: boolean;
  handsEnabled: boolean;
  head: HeadPose;
  hand: HandGestureDelta;
  facePreview: {
    x: number;
    y: number;
    leftEye: { x: number; y: number };
    rightEye: { x: number; y: number };
  } | null;
  statusText: string;
  error: string | null;
}

export interface ExhibitInfo {
  id: ExhibitId;
  icon: string;
  shortLabel: string;
  title: string;
  era: string;
  tagline: string;
  description: string;
  credit: string;
  modelUrl: string;
  /** Initial Y rotation in radians so the best angle faces the viewer */
  initialYaw: number;
  /** Target normalized height/extent in meters */
  targetSize: number;
  /** Vertical offset relative to pedestal center */
  yOffset: number;
  /** Preferred animation clip name or index */
  animIndex?: number;
}

export const EXHIBITS: ExhibitInfo[] = [
  {
    id: 'tokyo',
    icon: '🏮',
    shortLabel: 'Littlest Tokyo',
    title: 'LITTLEST TOKYO',
    era: 'ANIMATED MINIATURE DIORAMA',
    tagline: 'Moving Tram, Spinning Windmill & Stacked Backstreets',
    description:
      'A high-detail animated miniature street block streamed directly from CDN. Lean left, right, or closer to peek down the alleys!',
    credit: 'Model: Glen Fox (CC BY 4.0) via jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/LittlestTokyo.glb',
    initialYaw: -0.55,
    targetSize: 2.35,
    yOffset: 0.05,
    animIndex: 0,
  },
  {
    id: 'dragon',
    icon: '🐉',
    shortLabel: 'Jade Dragon',
    title: 'CRYSTAL JADE DRAGON',
    era: 'KHRONOS PBR GLASS SCULPTURE',
    tagline: 'Translucent Refractive Jade & Ornate Museum Drape',
    description:
      'Photorealistic volumetric attenuation & refractive crystal sculpture. Watch the gallery light bend through the dragon as you sway your head.',
    credit: 'Model: KhronosGroup glTF Sample Assets via jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/DragonAttenuation/glTF-Binary/DragonAttenuation.glb',
    initialYaw: 0.25,
    targetSize: 2.25,
    yOffset: -0.08,
  },
  {
    id: 'nefertiti',
    icon: '👑',
    shortLabel: 'Nefertiti',
    title: 'QUEEN NEFERTITI',
    era: 'NEW KINGDOM EGYPT • 1345 BC',
    tagline: 'High-Resolution Museum Sculpture Scan',
    description:
      'Iconic royal limestone bust of Queen Nefertiti. Move your head around the pedestal to study the sculptural profile under gallery spotlights.',
    credit: 'Model: Three.js Examples Archive via jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Nefertiti/Nefertiti.glb',
    initialYaw: 0.0,
    targetSize: 2.15,
    yOffset: -0.05,
  },
  {
    id: 'helmet',
    icon: '🪖',
    shortLabel: 'Sci-Fi Helmet',
    title: 'BATTLE-SCARRED HELMET',
    era: 'PBR METALLIC ARTIFACT',
    tagline: 'Photorealistic Scratched Alloy & Glowing Visor',
    description:
      'High-resolution PBR normal, metallic, roughness, and emissive maps illuminated by studio HDR gallery reflections.',
    credit: 'Model: KhronosGroup (theblueturtle_) via jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb',
    initialYaw: 0.0,
    targetSize: 1.95,
    yOffset: 0.05,
  },
  {
    id: 'amber',
    icon: '🦟',
    shortLabel: 'Jurassic Amber',
    title: 'MOSQUITO IN AMBER',
    era: 'PREHISTORIC FOSSIL INCLUSION',
    tagline: 'Ancient Insect Preserved in Refractive Golden Resin',
    description:
      'Lean in close with head tracking to inspect the prehistoric insect suspended inside glowing translucent amber resin!',
    credit: 'Model: KhronosGroup glTF Sample Assets via jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/KhronosGroup/glTF-Sample-Assets@main/Models/MosquitoInAmber/glTF/MosquitoInAmber.gltf',
    initialYaw: 0.15,
    targetSize: 1.95,
    yOffset: 0.05,
  },
  {
    id: 'robot',
    icon: '🤖',
    shortLabel: 'Mech Automaton',
    title: 'EXPRESSIVE AUTOMATON',
    era: 'ANIMATED ROBOTICS WING',
    tagline: 'Skeletal-Animated Interactive Mech',
    description:
      'Fully rigged articulated automaton performing live museum animations. Pinch to spin or wave your open hand to swap exhibits!',
    credit: 'Model: Tomás Laulhé (CC0) via Three.js / jsDelivr CDN',
    modelUrl:
      'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/RobotExpressive/RobotExpressive.glb',
    initialYaw: 0.0,
    targetSize: 2.15,
    yOffset: -0.08,
    animIndex: 2,
  },
];
