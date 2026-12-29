import { Camera } from "../core/camera";
import type { BodyShape, DeformedSurface, MouldId, Vec3 } from "../core/types";
import { Box3, Matrix4, Vector2, Vector3, Vector4 } from "../core/vector";
import { Cores } from "./cores";
import { Debris } from "./debris";
import { Room, TO_KEY } from "./environment";
import type { Liquids } from "../liquid";
import { thicknessOf } from "../liquid/kinds";
import { Puddle } from "../liquid/puddle";
import { Skin } from "./skin";
import { LIQUIDS, MEDIA, juiceIndex, mediumIndex, type Flavour } from "./flavours";
import { NONE, isOnDirect3D, nameOf, strengthAfter, strengthOf } from "./gpu";
import { Hole, type HoleVisual } from "./hole";
import type { GrinderVisual } from "./grinder";
import { Herd } from "./herd";
import { alike } from "./alike";
import { areaOf } from "./area";
import { grainOf, intoGrain, mediumUniforms } from "./media";
import { LightMaps, type Bounds, type LightDetail } from "./lightmaps";
import { Pool } from "./pool";
import { lathe } from "./forms";
import { FLOATS, Gpu, HALF_PAIRS, List, Shape, Target, Texture, type Program, type Shader, type Uniforms } from "./gl";
import { SCREEN, ScreenPass, screenShader, shader } from "./passes";
import { Guide, Pane, PaneSize } from "./window";
import { Seams } from "../geometry/seams";
import { TimeStone, type StoneVisual } from "./timestone";
import { Tools, type ToolVisual } from "./tools";
import mediumChunk from "./shaders/medium.glsl?raw";
import coreChunk from "./shaders/core.glsl?raw";
import pocketsChunk from "./shaders/pockets.glsl?raw";
import opticsChunk from "./shaders/optics.glsl?raw";
import tableOnlyChunk from "./shaders/table.glsl?raw";
import puddleChunk from "./shaders/puddle.glsl?raw";
import tableVertex from "./shaders/table.vert.glsl?raw";
import tableFragment from "./shaders/table.frag.glsl?raw";
import mirrorVertex from "./shaders/mirror.vert.glsl?raw";
import mirrorFragment from "./shaders/mirror.frag.glsl?raw";
import surfaceVertex from "./shaders/surface.vert.glsl?raw";
import surfaceFragment from "./shaders/surface.frag.glsl?raw";
import jellyFragment from "./shaders/jelly.frag.glsl?raw";
import liquidFragment from "./shaders/liquid.frag.glsl?raw";
import backdropFragment from "./shaders/backdrop.frag.glsl?raw";
import facesFragment from "./shaders/faces.frag.glsl?raw";
import solidVertex from "./shaders/solid.vert.glsl?raw";
import solidFragment from "./shaders/solid.frag.glsl?raw";
import pictureChunk from "./shaders/picture.glsl?raw";
import toolsFragment from "./shaders/tools.frag.glsl?raw";
import enlargeFragment from "./shaders/enlarge.frag.glsl?raw";
import bloomDownFragment from "./shaders/bloomdown.frag.glsl?raw";
import bloomUpFragment from "./shaders/bloomup.frag.glsl?raw";
import mirrorBlurFragment from "./shaders/mirrorblur.frag.glsl?raw";
import focusFragment from "./shaders/focus.frag.glsl?raw";
import lensFragment from "./shaders/lens.frag.glsl?raw";
import gradeFragment from "./shaders/grade.frag.glsl?raw";
import antialiasFragment from "./shaders/antialias.frag.glsl?raw";

const tableChunk = `${opticsChunk}\n${tableOnlyChunk}`;

/** From best looking to fastest. */
export type Quality = "high" | "medium" | "low";

/** What a jelly is made of. */
export interface Look {
  readonly flavour: Flavour;
  /** The liquid in its pocket, if it has one. That can have run out. */
  readonly filling?: Flavour | null;
  /** Whether it is, or was, a jelly with liquid inside, which is clearer than others. */
  readonly clear?: boolean;
  /** What it was made in, which tells where the middle of a fruit is. */
  readonly mould?: MouldId;
}

export interface Stage {
  readonly camera: Camera;
  /**
   * Call it once before the first picture. Waits until the browser has compiled what that needs, without holding up the page,
   * and draws it once where nobody sees it. The rest is what may never be needed. Where compiling takes long it is left to `complete`.
   */
  start(): Promise<void>;
  /** Does what `start` has left out. Call it when somebody can play. */
  complete(): Promise<void>;
  /** Whether everything has been drawn once, so that nothing stalls any more. */
  readonly isComplete: boolean;
  /** Whether there is a GPU. Without one `render` does nothing. It comes back by itself, with everything on the table, or never. */
  readonly isAlive: boolean;
  /** Whether the browser has given a lost GPU back, and everything is being drawn again. */
  readonly isComing: boolean;
  /** What the driver said about programs that it could not make. */
  readonly failures: readonly string[];
  /** The name of the GPU. */
  readonly gpu: string;
  /** Whether the full jelly was too much for the GPU, so that it stays with the simple one. Some are lost when they first draw it. */
  readonly isPlain: boolean;
  /** Whether that was why the GPU was lost the last time. */
  readonly isBlamed: boolean;
  /** Whether pictures can be late because programs are still being compiled, which will be over soon. */
  readonly isSettling: boolean;
  /** Without a GPU the processor draws everything, the page as well. */
  readonly hasGpu: boolean;
  /** The quality to begin with. Known for good after `start`. */
  readonly begin: Quality;
  /**
   * Draws no more than half as many pixels from now on, whatever the quality, because the GPU cannot do more. On Direct3D the
   * simple jelly comes first, and a better quality takes both back.
   */
  spare(): void;
  resize(width: number, height: number, pixelRatio: number): void;
  addBody(id: number, shape: BodyShape, surface: DeformedSurface, look: Look): void;
  /** surface buffers changed; upload them */
  updateBody(id: number): void;
  removeBody(id: number): void;
  setTool(tool: ToolVisual): void;
  setHole(hole: HoleVisual | null): void;
  setGrinder(grinder: GrinderVisual | null): void;
  setStone(stone: StoneVisual | null): void;
  /** Takes effect at once. */
  setQuality(quality: Quality): void;
  /** small jelly crumbs and juice drops, purely visual */
  splash(point: Vec3, direction: Vec3, amount: number, flavour: Flavour): void;
  /** what is in jelly, on its way down and on the table; it can change until the next picture */
  setLiquids(liquids: Liquids): void;
  /** clears wet marks and crumbs */
  clearDebris(): void;
  /** Crumbs and drops fly back the way they came, and wet marks dry. Negative seconds run forwards again. */
  rewindDebris(seconds: number): void;
  render(dt: number): void;
}

/** What a quality spends. Nothing here may be baked into a shader, or switching would stall while it compiles. */
interface Detail extends LightDetail {
  /** Jelly that fills the screen costs about 2 ms per million pixels on an M6. */
  maxPixels: number;
  /** Above 1 the browser scales the canvas down, which smooths glossy edges. */
  minPixelRatio: number;
  /** Runs of jelly seen behind each other. */
  layers: number;
  bloomLevels: number;
  /** Size of the mirrored picture relative to the screen. */
  mirror: number;
}

/** So many milliseconds after `createStage` it no longer waits for programs that the first picture does not need. */
const SOON = 1500;
/** If the GPU is lost within so many milliseconds after the change to the full jelly, or again within `AGAIN`, that was the reason. */
const BLAME = 5000, AGAIN = 180_000;
/** Between two looks at whether a program is there. */
const LOOK = 15;

const DETAIL: Record<Quality, Detail> = {
  high: { maxPixels: 4.2e6, minPixelRatio: 1.5, layers: 3, bloomLevels: 5, mirror: 0.5, map: 1024, photons: 640, softPhotons: 160 },
  medium: { maxPixels: 2.3e6, minPixelRatio: 1.25, layers: 3, bloomLevels: 5, mirror: 0.5, map: 768, photons: 448, softPhotons: 128 },
  low: { maxPixels: 1.2e6, minPixelRatio: 1, layers: 2, bloomLevels: 4, mirror: 0.4, map: 512, photons: 288, softPhotons: 96 },
};
const NOTHING_IN_FRONT = 100;
/** Higher than anything whose height is not known. */
const HIGHEST = 50;
/** No picture has fewer pixels, or nothing can be made out. Windows shows large screens, where so few would be a mess. */
const FEWEST = 1.5e5, FEWEST_ON_WINDOWS = 6e5;
/** Windows takes the GPU away from whoever keeps it busy for two seconds. So there the full jelly comes in so many parts. */
const BANDS = 4;
/**
 * Before it is shown for the first time, it is drawn in so many strips, and each has so many milliseconds. One that needs more
 * is drawn again, so many times in all, because the page can have been busy with something else.
 */
const STRIPS = 24, LONGEST_STRIP = 80, DOUBTS = 3;
/** Milliseconds until a kind that was too slow is tried again. Doubles each time. */
const LATER = 30_000;
/** Drops and crumbs are tiny, so at true strength they would look like water. Liquids are strong already. */
const DROP = 6, LIQUID_DROP = 1.2;
/** Jelly that stands beside other jelly shows it as it was in the last picture, so a few more settle it. */
const SETTLING = 4;
/** Changes below these cannot be seen: a tool or the machine, the matrix of the camera, the focus. */
const TOOL_TOLERANCE = 5e-5, CAMERA_TOLERANCE = 5e-5, FOCUS_TOLERANCE = 2e-3;
/** The window in which the picture has its full size reaches this many pixels past the jelly and the tools. */
const WINDOW_MARGIN = 28;
/** It grows by this much at most to hold the puddles. What does not fit has half the size, like the table. */
const WORTH = 1.3;
/** Pixels at its border that are there for the sake of others: smoothing an edge reads this far. */
const WINDOW_BORDER = 18;
/** How far mirrorblur.frag reaches, as a part of the height. */
const MIRROR_BLUR = 0.027;
/** Wet marks dry this much faster than time is turned back. */
const DRYING_BACK = 4;
/** Jelly that moves less than this counts as still, like in the timeline of the app. */
const STILL = 5e-4;
const VERTICAL_FOV = 28;
/** At the default distance this much table must fit across, whatever the aspect. */
const MIN_HORIZONTAL_TANGENT = 0.225;

interface Body {
  position: Float32Array;
  normal: Float32Array;
  bounds: Box3;
  /** Its bounds when it was last seen moving. */
  still: Box3;
  isFruit: boolean;
}

interface Layer {
  front: Target;
  back: Target;
  /** Depths of both, see faces.frag.glsl. */
  faces: Target;
  /** This layer shaded over everything behind it. */
  color: Target;
  /** Where on screen the first three are. The colour of the first layer is there too, the others are whole. */
  pane: Pane;
  /** One for each of the `KINDS`. */
  shades: readonly ScreenPass[];
  /** The same with less in it, for as long as the browser compiles that. */
  plain: ScreenPass;
  /** The simple one with pockets in it. */
  hollow: ScreenPass;
}

/**
 * Which jelly a program can shade. Everywhere but in Direct3D there is only the last kind, which can do all. There the
 * compiler needs a third of the time for the first one, which is all that a jelly without liquid needs.
 */
const KINDS: readonly { readonly pockets: boolean; readonly fruit: boolean }[] =
  [{ pockets: false, fruit: false }, { pockets: true, fruit: false }, { pockets: false, fruit: true }, { pockets: true, fruit: true }];
/** Those that are compiled in any case. Liquid in a fruit is rare, so that one waits until somebody makes one. */
const USUAL = [0, 1, 2] as const;

/** What two areas of the screen share. */
function common(a: Vector4, b: Vector4): Vector4 {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  return new Vector4(x, y, Math.max(0, Math.min(a.x + a.z, b.x + b.z) - x), Math.max(0, Math.min(a.y + a.w, b.y + b.w) - y));
}

function tableShape(): Shape {
  const { position, normal, index } = lathe([[0, -0.39], [8.96, -0.39], [9, -0.35], [9, -0.05], [8.98, -0.015], [8.94, 0], [0, 0]], 160);
  return new Shape(index!.length, { position: new List(position, 3, true), normal: new List(normal, 3, true) }, new List(Uint16Array.from(index!), 1, true));
}

/** `isPlain` tells that the full jelly has been too much here before. */
export function createStage(canvas: HTMLCanvasElement, isPlain = false): Stage {
  const gpu = new Gpu(canvas), { gl } = gpu;
  const camera = new Camera(VERTICAL_FOV, 1, 0.2, 60);
  const name = nameOf(gl), isDirect3D = isOnDirect3D(name, navigator.userAgent), fewest = isDirect3D ? FEWEST_ON_WINDOWS : FEWEST;
  let strength = strengthOf(name), mostPixels = strength.mostPixels;
  const room = new Room(gpu, strength === NONE ? 0.5 : 1);
  // The processor would need seconds for each picture of the full one.
  isPlain ||= strength === NONE;
  camera.position.set(0, 2.75, 6.5);
  camera.lookAt(0, 0.55, 0);

  const cores = new Cores();
  const liquidMedia = LIQUIDS.map(mediumIndex);
  const pool = new Pool(gpu, liquidMedia);
  /** Where the thing is that is being drawn. */
  const modelMatrix = { value: new Matrix4() };
  const lights = new LightMaps(gpu, cores, pool, modelMatrix);
  const tools = new Tools(modelMatrix);
  const debris = new Debris();
  const flow = new Skin(liquidMedia);
  let liquids: Liquids | null = null;
  /** The state of the liquid, and of its puddles, in the last picture. */
  let shownLiquid = -1, shownPuddle = -1;
  const seams = new Seams();
  const bodies = new Map<number, Body>();
  const herd = new Herd();
  const jelly: readonly Shape[] = [debris.shape, flow.shape, herd.jelly.shape];

  const nothing = new Texture(1, 1, { format: FLOATS }).fill(new Float32Array([0, 0, 0, NOTHING_IN_FRONT]));
  const nothingBehind = new Texture(1, 1, { format: FLOATS }).fill(new Float32Array([0, 0, 0, -NOTHING_IN_FRONT]));

  const shared = {
    uStone: { value: room.stone.texture },
    uKeyMap: { value: lights.key.texture },
    uAmbientMap: { value: lights.ambient.texture },
    uWetMap: { value: lights.wet.texture },
    uEnvironment: { value: room.cube.texture },
    uSoftEnvironment: { value: room.soft.texture },
    uRegion: { value: lights.region },
    uLightNear: { value: lights.near.texture },
    uLightDepth: { value: lights.depth.texture },
    uToKey: { value: TO_KEY },
    ...mediumUniforms,
    uTexture: { value: MEDIA.map((f) => new Vector4(f.haze, f.bubbles, f.anisotropy, LIQUIDS.includes(f) ? LIQUID_DROP : DROP)) },
    uEye: { value: new Vector3() },
    uForward: { value: new Vector3() },
    uRayX: { value: new Vector3() },
    uRayY: { value: new Vector3() },
    uClip: { value: new Vector2(camera.near, camera.far) },
    viewMatrix: { value: camera.view },
    projectionMatrix: { value: camera.projection },
    uFocusZ: { value: 7 },
    uFocusShift: { value: 0 },
    uAperture: { value: 0.022 },
    uViewProjection: { value: new Matrix4() },
    uOpaqueDepth: { value: null as Texture | null },
    uFrontNormal: { value: null as Texture | null },
    uMirror: { value: null as Texture | null },
    uMirrorSoft: { value: null as Texture | null },
    uTargetSize: { value: new Vector2() },
    uAspect: { value: 1 },
    uToolPresent: { value: false },
    uGlowAt: { value: [new Vector3(), new Vector3()] },
    uGlow: { value: [new Vector3(), new Vector3()] },
    uGlowing: { value: false },
    uPull: { value: new Vector4() },
    uPower: { value: 0 },
  } satisfies Uniforms;

  const dryTable = shader({ vertex: tableVertex, fragment: `${tableChunk}\n${tableFragment}`, uniforms: shared });
  const wetTable = shader({
    vertex: tableVertex, fragment: `${tableChunk}\n${puddleChunk}\n${tableFragment}`, uniforms: { ...shared, ...pool.uniforms }, defines: { PUDDLE: 1 },
  });
  const table = tableShape();
  const backdrop = screenShader(backdropFragment, shared);
  /** Tools at full size on an empty ground, with the depth of tools and table. */
  const solids = new Target(1, 1, { depth: "read" });
  const hiding = shader({ vertex: solidVertex, fragment: solidFragment, uniforms: shared });
  const overlay = screenShader(toolsFragment, { uSource: { value: solids.texture } }, {}, [], "covers");
  /** Everything but the jelly. Whatever covers it and stands in focus is drawn into `solids` first. */
  const behind = new Target(1, 1, { filter: "copies", depth: "read" });
  const mirrorShader = shader({
    vertex: mirrorVertex, fragment: `${tableChunk}\n${mediumChunk}\n${pocketsChunk}\n${mirrorFragment}`, uniforms: shared, blocks: [cores.block], side: "back",
  });
  const peelUniforms = { ...shared, uTargetSize: { value: new Vector2() }, uCorner: { value: new Vector2() }, uPreviousSize: { value: new Vector2() }, uPreviousCorner: { value: new Vector2() }, uPrevious: { value: null as Texture | null }, uPreviousRest: { value: null as Texture | null } };
  const surface = (defines: Record<string, number>, side: "front" | "back") =>
    shader({ vertex: surfaceVertex, fragment: surfaceFragment, uniforms: peelUniforms, defines, side });
  const firstFront = surface({ FRONT: 1 }, "front");
  const nextFront = surface({ FRONT: 1, BEHIND: 1 }, "front");
  const nextBack = surface({ BEHIND: 1 }, "back");

  const uReach = { value: new Vector2(1, 1) };
  /** Where the picture of the first layer lies on screen, and the one before it. */
  const pane = new Pane(), lastPane = new Pane();
  /** The same area at half size, for the layers behind. */
  const innerPane = new Pane();
  const paneSize = new PaneSize();
  const screenSize = new Vector2(1, 1), innerSize = new Vector2(1, 1);
  /** For the rays of the first layer, and for those of the layers behind it. */
  const guides = [new Guide(pane), new Guide(innerPane)] as const;
  const everywhere = new Vector4(1, 1, 0, 0);
  const uSourceFrame = { value: everywhere };
  const uWindow = { value: new Vector4(0, 0, 1, 1) };
  const uBehind = { value: behind.texture };
  const faces = new ScreenPass(facesFragment, { uFront: { value: null }, uBack: { value: null } });
  const bloom = Array.from({ length: DETAIL.high.bloomLevels }, () => new Target(1, 1));
  const bloomDown = new ScreenPass(bloomDownFragment, { uSource: { value: null }, uFirst: { value: false } });
  const bloomUp = new ScreenPass(bloomUpFragment, { uSource: { value: null } }, {}, [], "adds");
  const mirrorBlur = new ScreenPass(mirrorBlurFragment, { uSource: { value: null } });
  const focusPass = new ScreenPass(`${pictureChunk}\n${focusFragment}`, { ...shared, uSource: { value: null }, uBehind, uWindow, uFrame: { value: pane.toPane } });
  const lens = new ScreenPass(lensFragment, { uSource: { value: null } });
  const grade = new ScreenPass(gradeFragment, { ...shared, uSourceFrame, uSource: { value: null }, uSoft: { value: null }, uBloom: { value: bloom[0]!.texture }, uWideBloom: { value: bloom[1]!.texture }, uBloomGain: { value: 1 } });
  const enlarge = new ScreenPass(enlargeFragment, { uReach, uSource: { value: null } }, { BEYOND: 1 });
  const antialias = new ScreenPass(antialiasFragment, { ...shared, uReach, uSource: { value: null }, uSourceFrame: { value: pane.toPane } }, { BEYOND: 1 });

  const mirror = new Target(1, 1, { depth: "hides" });
  const mirrorSoft = new Target(1, 1);
  const focused = new Target(1, 1);
  const soft = new Target(1, 1);
  const graded = new Target(1, 1);
  const gradedBehind = new Target(1, 1);
  shared.uMirror.value = mirror.texture;
  shared.uMirrorSoft.value = mirrorSoft.texture;
  mirrorBlur.uniforms.uSource!.value = mirror.texture;
  lens.uniforms.uSource!.value = focused.texture;

  const jellyShader = [tableChunk, mediumChunk, pocketsChunk, coreChunk, jellyFragment].join("\n");
  let lastPicture = new Target(1, 1);
  const system: Record<string, number> = isDirect3D ? { DIRECT3D: 1 } : {};
  const layers: Layer[] = Array.from({ length: DETAIL.high.layers }, (_, i) => {
    const uniforms = {
      ...shared,
      uFrontNormal: { value: null }, uFrontRest: { value: null }, uBackNormal: { value: null }, uBackRest: { value: null },
      uFaces: { value: null }, uNextFront: { value: nothing }, uNextBack: { value: nothingBehind }, uPicture: { value: null }, uScene: { value: null },
      ...guides[Math.min(i, 1)]!.uniforms,
      uScreen: { value: i === 0 ? screenSize : innerSize }, uCorner: { value: (i === 0 ? pane : innerPane).corner },
      uTargetCorner: { value: i === 0 ? pane.corner : new Vector2() },
      uLiquidLater: { value: i === 0 },
    };
    return {
    front: new Target(1, 1, { depth: "hides", count: 2 }),
    back: new Target(1, 1, { depth: "hides", count: 2 }),
    faces: new Target(1, 1, { format: HALF_PAIRS }),
    color: new Target(1, 1, i === 0 ? {} : { filter: "copies" }),
    pane: i === 0 ? pane : innerPane,
    shades: isDirect3D
      ? KINDS.map(({ pockets, fruit }) => new ScreenPass(jellyShader, uniforms, { ...system, ...(!pockets && { SOLID: 1 }), ...(!fruit && { PEELED: 1 }) }, [cores.block, cores.shares]))
      : [new ScreenPass(jellyShader, uniforms, {}, [cores.block, cores.shares])],
    plain: new ScreenPass(jellyShader, uniforms, { PLAIN: 1, ...system }, [cores.block, cores.shares]),
    hollow: new ScreenPass(jellyShader, uniforms, { PLAIN: 1, HOLLOW: 1, ...system }, [cores.block, cores.shares]),
    };
  });
  layers.forEach((layer) => {
    const u = layer.plain.uniforms;
    u.uFrontNormal!.value = layer.front.textures[0];
    u.uFrontRest!.value = layer.front.textures[1];
    u.uBackNormal!.value = layer.back.textures[0];
    u.uBackRest!.value = layer.back.textures[1];
    u.uFaces!.value = layer.faces.texture;
  });
  shared.uFrontNormal.value = layers[0]!.front.textures[0]!;
  const [liquidDims, liquidAdds] = [true, false].map((dims) =>
    new ScreenPass([tableChunk, puddleChunk, liquidFragment].join("\n"), {
      ...shared, ...pool.uniforms, uDims: { value: dims }, uToPane: { value: pane.toPane }, uScene: { value: null },
      uFrontRest: { value: layers[0]!.front.textures[1] }, uBackNormal: { value: layers[0]!.back.textures[0] },
    }, {}, [], dims ? "dims" : "adds")) as [ScreenPass, ScreenPass];

  const hole = new Hole(shared);
  const stone = new TimeStone(shared);

  let bodiesMoved = true;
  let focus: number | null = null;
  let grinder: GrinderVisual | null = null;
  /** Seconds that the wet marks dry on top of the time that passes. */
  let drying = 0;
  let toolsMoved = true;
  /** The tool and the machine when they last moved, and the view of the last picture. */
  let shownTool: ToolVisual = { type: "none" };
  let shownGrinder: GrinderVisual | null = null;
  let shownView: number[] = [], shownFocus: number[] = [];
  /** Pictures still to draw until nothing changes any more. */
  let pending = SETTLING;
  let wasAnimated = false;

  let detail = DETAIL.high;
  let layersInUse: readonly Layer[] = layers;
  let bloomInUse: readonly Target[] = bloom;
  let wanted: Parameters<Stage["resize"]> | null = null;

  function setQuality(quality: Quality): void {
    if (isDirect3D && DETAIL[quality].maxPixels > detail.maxPixels) {
      isSpared = false;
      mostPixels = strength.mostPixels;
    }
    detail = DETAIL[quality];
    if (liquids) liquids.coarse = isCoarse();
    shownLiquid = -1;
    lights.setDetail(detail);
    layersInUse = layers.slice(0, detail.layers);
    layersInUse.forEach(({ plain: { uniforms } }, i) => {
      const next = layersInUse[i + 1];
      uniforms.uScene!.value = (next ? next.color : behind).texture;
      uniforms.uNextFront!.value = next ? next.front.textures[0] : nothing;
      uniforms.uNextBack!.value = next ? next.back.textures[0] : nothingBehind;
    });
    bloomInUse = bloom.slice(0, detail.bloomLevels);
    grade.uniforms.uBloomGain!.value = bloom.length / detail.bloomLevels;
    if (wanted) resize(...wanted);
    toolsMoved = true;
  }

  /** Whether the surface of liquid is simpler as well. */
  const isCoarse = () => detail === DETAIL.low;

  const pixelRatioOf = ({ minPixelRatio, maxPixels }: Detail, width: number, height: number, wantedRatio: number) =>
    Math.min(Math.max(wantedRatio, minPixelRatio), Math.sqrt(Math.min(maxPixels, mostPixels) / (width * height)));

  /**
   * Fits the canvas to the page. A canvas that changes its size waits until the GPU has done all it was asked for,
   * which freezes the page when the GPU is late, and only then is the quality lowered. So the canvas always has the
   * size of the best quality. Lower ones draw in its lower left corner, and the browser enlarges that corner.
   */
  function showOn(width: number, height: number, w: number, h: number): void {
    const best = pixelRatioOf(DETAIL.high, width, height, wanted![2]);
    const wide = Math.max(w, Math.round(width * best)), high = Math.max(h, Math.round(height * best));
    if (canvas.width !== wide || canvas.height !== high) Object.assign(canvas, { width: wide, height: high });
    // One more pixel to the right and above, since the browser blends neighbours when it enlarges.
    const right = Math.min(w + 1, wide), top = Math.min(h + 1, high);
    gpu.screen = { x: 0, y: 0, width: right, height: top };
    uReach.value.set(right / w, top / h);
    Object.assign(canvas.style, {
      width: `${width}px`,
      height: `${height}px`,
      transformOrigin: "0 100%",
      transform: w < wide ? `scale(${wide / w}, ${high / h})` : "",
      clipPath: w < wide ? `inset(${100 * (1 - h / high)}% ${100 * (1 - w / wide)}% 0 0)` : "",
    });
  }

  function resize(width: number, height: number, wantedRatio: number): void {
    wanted = [width, height, wantedRatio];
    pending = SETTLING;
    const pixelRatio = pixelRatioOf(detail, width, height, wantedRatio);
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    showOn(width, height, w, h);
    camera.frame(Math.max(Math.tan((VERTICAL_FOV * Math.PI) / 360), (MIN_HORIZONTAL_TANGENT * h) / w), w / h);
    shared.uTargetSize.value.set(Math.ceil(w / 2), Math.ceil(h / 2));
    shared.uAspect.value = w / h;
    screenSize.set(w, h);

    const innerScale = 0.5;
    const iw = Math.ceil(w * innerScale), ih = Math.ceil(h * innerScale);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    innerSize.set(iw, ih);
    solids.setSize(w, h);
    for (const target of [behind, gradedBehind, ...layers.slice(1).map((l) => l.color)]) target.setSize(iw, ih);
    for (const target of [focused, soft]) target.setSize(hw, hh);
    mirror.setSize(Math.ceil(w * detail.mirror), Math.ceil(h * detail.mirror));
    mirrorSoft.setSize(Math.ceil(mirror.width / 2), Math.ceil(mirror.height / 2));
    bloom.forEach((target, i) => target.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
  }

  function drawJelly(shader: Shader): void {
    for (const shape of jelly) gpu.draw(shader, shape);
  }

  /** As they are, or as the table mirrors them. */
  function drawTools(isMirrored = false): void {
    tools.things.draw(gpu, camera, shared.uGlowAt.value, shared.uGlow.value, isMirrored);
  }

  function measure(body: Body): void {
    const { position, bounds } = body;
    const stride = 3 * Math.max(1, Math.floor(position.length / 3 / 1500));
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < position.length; i += stride) {
      const x = position[i]!, y = position[i + 1]!, z = position[i + 2]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    bounds.min.set(x0, y0, z0);
    bounds.max.set(x1, y1, z1);
  }

  const near = (a: Vector3, b: Vector3) => Math.abs(a.x - b.x) < STILL && Math.abs(a.y - b.y) < STILL && Math.abs(a.z - b.z) < STILL;

  function jellyMoves(): boolean {
    let moves = false;
    for (const { bounds, still } of bodies.values()) {
      if (near(bounds.min, still.min) && near(bounds.max, still.max)) continue;
      still.copy(bounds);
      moves = true;
    }
    return moves;
  }

  function sceneBounds(): Bounds {
    const all = new Box3();
    for (const body of bodies.values()) all.union(body.bounds);
    return all.isEmpty() ? new Box3(new Vector3(-1, 0, -1), new Vector3(1, 1, 1)) : all;
  }

  function updateCamera(bounds: Bounds): void {
    const { uEye, uForward, uRayX, uRayY, uViewProjection, uFocusZ, uFocusShift } = shared;
    uEye.value.copy(camera.position);
    uForward.value.copy(camera.forward);
    uRayX.value.copy(camera.right).multiplyScalar(camera.tangent * camera.aspect);
    uRayY.value.copy(camera.up).multiplyScalar(camera.tangent);
    uViewProjection.value.multiplyMatrices(camera.projection, camera.view);

    const centre = bounds.min.clone().add(bounds.max).multiplyScalar(0.5);
    const size = Math.min(bounds.max.clone().sub(bounds.min).length(), 3);
    uFocusZ.value = Math.max(centre.sub(uEye.value).dot(uForward.value), 1);
    const wanted = uFocusZ.value - 0.22 * size;
    focus = focus === null ? wanted : focus + (wanted - focus) * 0.12;
    uFocusShift.value = focus - uFocusZ.value;
  }

  function updateGlow(jellyCentre: Vector3): void {
    if (hole.visual) shared.uGlowAt.value[0]!.set(...hole.visual.center);
    if (stone.visual) shared.uGlowAt.value[1]!.set(...stone.visual.position);
    hole.glow(shared.uGlow.value[0]!);
    stone.glow(shared.uGlow.value[1]!);
    shared.uGlowing.value = hole.visual !== null || stone.visual !== null;
    shared.uPower.value = stone.power;
    shared.uPull.value.set(jellyCentre.x, jellyCentre.z, (-(stone.visual?.turn ?? 0) * 0.075) % 1, stone.power);
  }

  /** Where everything is that stands on the table or above it. */
  function* things(): Iterable<Box3> {
    yield* jellies();
    yield* tools.boxes();
  }

  function* jellies(): Iterable<Box3> {
    for (const { bounds } of bodies.values()) yield bounds;
    if (!debris.bounds.isEmpty()) yield debris.bounds;
    if (!flow.bounds.isEmpty()) yield flow.bounds;
  }

  function guideRays(): void {
    const { x, y } = screenSize, jellyArea = areaOf(jellies(), shared.uViewProjection.value, x, y, WINDOW_MARGIN);
    for (const guide of guides) guide.point(shared.uViewProjection.value, jellyArea, screenSize, lastPane, innerPane);
  }

  function drawMirror(): void {
    gpu.clear(mirror, 0);
    drawJelly(mirrorShader);
    if (tools.present) drawTools(true);
    const { width, height } = mirrorSoft;
    // The tools count where they stand and not where they are mirrored, and always did. So less of their reflection is soft.
    const boxes = [...jellies()].map(({ min, max }) => new Box3(new Vector3(min.x, -max.y, min.z), new Vector3(max.x, -min.y, max.z))).concat(tools.boxes());
    gpu.clear(mirrorSoft, 0);
    mirrorBlur.draw(gpu, mirrorSoft, areaOf(boxes, shared.uViewProjection.value, width, height, Math.ceil(MIRROR_BLUR * height) + 4));
  }

  function drawBehind(): void {
    // The hole and the stone look up depths too.
    const exact = tools.present || hole.visual !== null || stone.visual !== null;
    if (exact) {
      gpu.clear(solids, 0);
      gpu.draw(hiding, table);
      if (tools.present) drawTools();
    }
    shared.uOpaqueDepth.value = null;
    gpu.clear(behind, 1);
    gpu.draw(backdrop, SCREEN);
    gpu.draw(pool.present ? wetTable : dryTable, table);
    if (tools.present) gpu.draw(overlay, SCREEN);
    gpu.shrink(behind);
    shared.uOpaqueDepth.value = (exact ? solids : behind).depth;
  }

  /** The part of the screen that needs its full size, or null for all of it. */
  function findWindow(): Vector4 | null {
    // Bent light and sparks can be anywhere.
    if (hole.visual || stone.visual) return null;
    const areaWith = (boxes: Iterable<Box3>) => areaOf(boxes, shared.uViewProjection.value, screenSize.x, screenSize.y, WINDOW_MARGIN);
    const area = areaWith(things());
    if (!area || !pool.present) return area;
    const wide = areaWith([...things(), pool.bounds]);
    return wide && wide.z * wide.w < WORTH * area.z * area.w ? wide : area;
  }

  /** `previous` lies in the pane `before`. */
  function peel(layer: Layer, target: Target, previous: Target | null, before: Pane, shader: Shader, empty: number): void {
    const { uPrevious, uPreviousRest, uTargetSize, uCorner, uPreviousSize, uPreviousCorner } = peelUniforms;
    uPrevious.value = previous ? previous.textures[0]! : null;
    uPreviousRest.value = previous ? previous.textures[1]! : null;
    uTargetSize.value.copy(layer.pane.screen);
    uCorner.value.copy(layer.pane.corner);
    uPreviousSize.value.copy(before.screen);
    uPreviousCorner.value.copy(before.corner);
    layer.pane.open(target);
    gpu.clear(target, empty);
    drawJelly(shader);
  }

  function placePanes(area: Vector4 | null): void {
    lastPane.copy(pane);
    // Beside a tool the jelly takes so long to shade that a pane saves nothing that can be measured.
    const corner = paneSize.fit(tools.present ? null : area, screenSize);
    pane.place(screenSize, corner, paneSize.size);
    innerPane.place(innerSize, corner, paneSize.size, 0.5);
  }

  function drawFaces({ front, back, faces: target, pane: layerPane }: Layer): void {
    faces.uniforms.uFront!.value = front.textures[0];
    faces.uniforms.uBack!.value = back.textures[0];
    layerPane.open(target);
    faces.draw(gpu, target);
  }

  function drawLayers(area: Vector4 | null): void {
    let previous: Target | null = null, before = pane;
    for (const layer of layersInUse) {
      peel(layer, layer.front, previous, before, previous ? nextFront : firstFront, NOTHING_IN_FRONT);
      peel(layer, layer.back, layer.front, layer.pane, nextBack, -NOTHING_IN_FRONT);
      previous = layer.back;
      before = layer.pane;
      drawFaces(layer);
    }
    [lastPicture, layers[0]!.color] = [layers[0]!.color, lastPicture];
    pane.open(layers[0]!.color);
    const kind = kindNow(), isFull = !isPlain && !isSpared && ready.has(kind);
    void bring(kind);
    if ((isDirect3D || isPlain) && !isFull && !cores.isEmpty) void bringHollow();
    for (const layer of layersInUse.toReversed()) {
      layer.plain.uniforms.uPicture!.value = lastPicture.texture;
      const pass = isFull ? layer.shades[kind]! : hollow === "ready" && !cores.isEmpty ? layer.hollow : layer.plain, part = layer === layers[0] && area ? pane.inside(area) : null;
      if (isFull && isDirect3D) drawInParts(pass, layer.color, part, layer === layers[0] ? BANDS : 1);
      else pass.draw(gpu, layer.color, part);
      if (layer !== layers[0]) gpu.shrink(layer.color);
    }
  }

  /** The simplest kind that has all that is on the table. */
  function kindNow(): number {
    if (!isDirect3D) return 0;
    const pockets = !cores.isEmpty, fruit = [...bodies.values()].some((body) => body.isFruit);
    return KINDS.findIndex((kind) => kind.pockets === pockets && kind.fruit === fruit);
  }

  /** Draws in bands from below, each on its way to the GPU before the next one. */
  function drawInParts(pass: ScreenPass, target: Target, area: Vector4 | null, count: number): void {
    const { x, y, z, w } = area ?? new Vector4(0, 0, target.width, target.height), rows = Math.max(1, Math.ceil(w / count));
    for (let from = 0; from < w; from += rows) {
      pass.draw(gpu, target, new Vector4(x, y + from, z, Math.min(rows, w - from)));
      gl.flush();
    }
  }

  /** Draws puddles and loose liquid over the jelly, `area` being the part of the screen that is drawn at all. */
  function drawLiquid(area: Vector4 | null): void {
    const boxes = [pool.bounds, flow.bounds].filter((box) => !box.isEmpty());
    if (boxes.length === 0) return;
    const { x, y } = screenSize, wet = areaOf(boxes, shared.uViewProjection.value, x, y, 2);
    const part = wet && pane.inside(area ? common(wet, area) : wet);
    for (const pass of [liquidDims, liquidAdds]) {
      pass.uniforms.uScene!.value = layers[0]!.plain.uniforms.uScene!.value;
      pass.draw(gpu, layers[0]!.color, part);
    }
  }

  function develop(area: Vector4 | null): void {
    const picture = layers[0]!.color.texture;
    const { x: width, y: height } = screenSize;
    const { x, y, z, w } = area ?? new Vector4(0, 0, width, height);
    // The reads at the border blend with what is beyond it, but beyond the screen there is nothing.
    uWindow.value.set(
      x === 0 ? -1 : (x + 4) / width, y === 0 ? -1 : (y + 4) / height,
      x + z === width ? 2 : (x + z - 4) / width, y + w === height ? 2 : (y + w - 4) / height,
    );
    focusPass.uniforms.uSource!.value = picture;
    focusPass.draw(gpu, focused);
    lens.draw(gpu, soft);
    bloomInUse.forEach((target, i) => {
      bloomDown.uniforms.uSource!.value = (i === 0 ? focused : bloom[i - 1]!).texture;
      bloomDown.uniforms.uFirst!.value = i === 0;
      bloomDown.draw(gpu, target);
    });
    for (let i = bloomInUse.length - 1; i > 1; i--) {
      bloomUp.uniforms.uSource!.value = bloom[i]!.texture;
      bloomUp.draw(gpu, bloom[i - 1]!);
    }
    grade.uniforms.uSoft!.value = soft.texture;
    if (area) {
      grade.uniforms.uSource!.value = behind.texture;
      uSourceFrame.value = everywhere;
      grade.draw(gpu, gradedBehind);
      enlarge.uniforms.uSource!.value = gradedBehind.texture;
      const { x, y, z, w } = inset(area), { width: wide, height: high } = canvas;
      // The antialiased window goes over the middle.
      for (const [left, low, right, top] of [[0, 0, wide, y], [0, y + w, wide, high], [0, y, x, y + w], [x + z, y, wide, y + w]] as const)
        if (right > left && top > low) enlarge.draw(gpu, null, new Vector4(left, low, right - left, top - low));
    }
    grade.uniforms.uSource!.value = picture;
    uSourceFrame.value = pane.toPane;
    pane.open(graded);
    grade.draw(gpu, graded, area && pane.inside(area));
    antialias.uniforms.uSource!.value = graded.texture;
    antialias.draw(gpu, null, area && beyond(inset(area)));
  }

  /** The window without its border, except where that is the border of the screen. */
  function inset({ x, y, z, w }: Vector4): Vector4 {
    const left = x === 0 ? 0 : x + WINDOW_BORDER, low = y === 0 ? 0 : y + WINDOW_BORDER;
    const right = x + z === screenSize.x ? x + z : x + z - WINDOW_BORDER, high = y + w === screenSize.y ? y + w : y + w - WINDOW_BORDER;
    return new Vector4(left, low, Math.max(right - left, 0), Math.max(high - low, 0));
  }

  /** Where the area ends with the picture, the pixels beyond it belong to it as well. */
  function beyond(area: Vector4): Vector4 {
    if (area.x + area.z === screenSize.x) area.z++;
    if (area.y + area.w === screenSize.y) area.w++;
    return area;
  }

  function removeBody(id: number): void {
    const body = bodies.get(id);
    if (!body) return;
    herd.remove(id);
    bodies.delete(id);
    seams.remove(id);
    cores.remove(id);
    bodiesMoved = true;
  }

  /** Whether the picture would differ from the last one, apart from the film on the table. */
  function looksDifferent(moved: boolean, swaying: boolean): boolean {
    // Those two never rest.
    const animated = hole.visual !== null || stone.visual !== null;
    const view = shared.uViewProjection.value.elements, focusNow = [shared.uFocusZ.value, shared.uFocusShift.value];
    const same = !moved && !swaying && !animated && !wasAnimated && alike(view, shownView, CAMERA_TOLERANCE) && alike(focusNow, shownFocus, FOCUS_TOLERANCE);
    wasAnimated = animated;
    if (same) return false;
    shownView = [...view];
    shownFocus = focusNow;
    return true;
  }

  /** Returns whether anything on its way down has changed, and whether a puddle has. Those cast no shadow, nor does a level. */
  function showLiquid(): [falls: boolean, pours: boolean] {
    const { version, film, pool: puddle, thermostat, coarse } = liquids!, start = thermostat ? performance.now() : 0;
    shownLiquid = version;
    cores.update((id) => liquids!.viewOf(id));
    const pours = puddle.version !== shownPuddle;
    shownPuddle = puddle.version;
    if (pours) pool.show(puddle.chart);
    const falls = film ? flow.place(film) : flow.show(liquids!.drops, bodies.values(), coarse);
    if (!film) thermostat?.drew(performance.now() - start);
    return [falls, pours];
  }

  function render(dt: number): void {
    if (!isAlive) return;
    if (isComplete || isTrying) return picture(dt);
    // Programs that are not there yet would hold up everything.
    const before = { liquids, hole: hole.visual, stone: stone.visual, grinder };
    liquids = hole.visual = stone.visual = grinder = null;
    tools.set({ type: "none" });
    picture(dt);
    ({ liquids, grinder } = before);
    hole.visual = before.hole;
    stone.visual = before.stone;
    tools.set(shownTool);
  }

  function picture(dt: number): void {
    const flows = liquids !== null && liquids.version !== shownLiquid;
    debris.update(Math.min(dt, 0.05), jellyMoves() || flows);
    const [falls, pours] = flows ? showLiquid() : [false, false];
    const moved = [falls, bodiesMoved, toolsMoved, debris.changed].includes(true);
    toolsMoved = debris.changed = false;
    tools.setGrinder(grinder, dt);
    if (bodiesMoved) {
      for (const id of seams.update()) herd.changeGap(id);
      herd.update();
      bodiesMoved = false;
    }
    const bounds = sceneBounds();
    shared.uToolPresent.value = tools.present;
    updateCamera(bounds);
    const jellyCentre = bounds.min.clone().add(bounds.max).multiplyScalar(0.5);
    updateGlow(jellyCentre);
    if (moved) {
      const lit = new Box3(bounds.min, bounds.max);
      tools.grinder.extend(lit);
      // The bounds are taken from a part of the vertices. Of a tool in the hand the height is not known.
      const top = tools.inHand ? HIGHEST : Math.max(lit.max.y + 0.05, debris.top, flow.bounds.max.y);
      lights.cast(jelly, tools.things, lit, top);
    }
    const dried = lights.dry(jelly, moved || pours, dt, dt + drying);
    drying = 0;
    if (looksDifferent(moved, flows)) pending = SETTLING;
    else if (dried) pending = Math.max(pending, 1);
    if (pending === 0) return;
    pending--;

    shared.uWetMap.value = lights.wet.texture;
    drawMirror();
    drawBehind();
    const area = findWindow();
    placePanes(area);
    guideRays();
    drawLayers(area);
    drawLiquid(area);
    hole.draw(gpu, layers[0]!.color, dt);
    stone.draw(gpu, layers[0]!.color, jellyCentre);
    develop(area);
  }

  /** Draws what the first picture needs once, where nobody sees it. */
  function drawPlain(): void {
    without(() => render(0));
  }

  /** The same for all that comes later: the tools, the machines, liquid. */
  function drawRest(): void {
    without(() => {
      isTrying = true;
      hole.visual = { center: [0, 1, 0], radius: 0.3, feeding: 1 };
      stone.visual = { position: [0, 1, 1], turn: 0, power: 1 };
      grinder = { position: [0, 0, 0], turn: 0, load: 0, presence: 1 };
      tools.showAll();
      const drop = new Puddle(LIQUIDS.map(({ id }) => thicknessOf(id)));
      drop.add(0, 0, 0, 0.01, 0.1);
      drop.show();
      pool.show(drop.chart);
      render(0);
      isTrying = false;
    });
  }

  /** Draws something without what the game has on the table, and puts that back. */
  function without(drawing: () => void): void {
    const before = { liquids, hole: hole.visual, stone: stone.visual, grinder, tool: shownTool };
    liquids = null;
    pending = SETTLING;
    drawing();
    hole.visual = before.hole;
    stone.visual = before.stone;
    grinder = before.grinder;
    tools.set(before.tool);
    lights.clearWet();
    pool.show(null);
    focus = null;
    bodiesMoved = toolsMoved = true;
    pending = SETTLING;
    liquids = before.liquids;
    shownLiquid = shownPuddle = -1;
  }

  /** The first use of a shader waits until it is compiled. So all are sent off before anything is drawn. */
  function send(drawing: () => void): void {
    gpu.isSending = isAlive = true;
    drawing();
    gpu.isSending = isAlive = false;
    gl.flush();
  }

  /** The programs that were sent, those of the first picture first. */
  const programs = () => [...gpu.programs];
  /** Those of the first picture, and those with the rest but the full jelly, which takes longest by far. */
  let needed: Program[] = [], others: Program[] = [], sent = 0;
  let isAlive = false, isComplete = false, isTrying = false;
  /** Whether Direct3D has all that it needs for the usual jellies. */
  let isSettled = false;
  /** Whether somebody can play. Before that nobody asks for more than the first picture needs. */
  let isOpen = false;
  /** Whether pictures with the full jelly came too late at this quality. */
  let isSpared = false;
  /** The program of the simple jelly with pockets. */
  let hollow: "unknown" | "asked" | "ready" = "unknown";
  /** Kinds of the full jelly that can be shown, those that somebody has asked for, and how many of these are on their way. */
  const ready = new Set<number>(), asked = new Set<number>();
  let coming = 0, later = LATER;
  /** Grows when the GPU is lost, so that whoever waited for the one before stops. */
  let life = 0;

  function sendAll(): void {
    sent = performance.now();
    send(() => {
      room.bake();
      drawPlain();
    });
    needed = programs();
  }

  /** Whoever asks for a program that is not there yet holds up the GPU for all pages, and Chrome ends it after some seconds of that. */
  async function until(list: readonly Program[], patience = Infinity): Promise<boolean> {
    const now = life;
    while (!list.every((one) => one.isReady())) {
      if (now !== life || gl.isContextLost() || performance.now() - sent > patience) return false;
      await new Promise((done) => setTimeout(done, LOOK));
    }
    return now === life && !gl.isContextLost();
  }

  /** Waits until the GPU has done all that it was asked for. Returns how many milliseconds that took, or null when it is lost. */
  async function settled(): Promise<number | null> {
    const began = performance.now(), now = life;
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    if (!done) return null;
    while (gl.getSyncParameter(done, gl.SYNC_STATUS) === gl.UNSIGNALED) {
      if (now !== life || gl.isContextLost()) return null;
      await new Promise((then) => setTimeout(then));
    }
    gl.deleteSync(done);
    return now === life && !gl.isContextLost() ? performance.now() - began : null;
  }

  /** How long the GPU takes for the room, which is the first thing that it draws. */
  async function bake(): Promise<boolean> {
    if (isDirect3D && strength !== NONE) {
      // The driver translates the programs once more when they are first used, which says nothing about the GPU.
      room.bake();
      if ((await settled()) === null) return false;
    }
    const began = performance.now();
    room.bake();
    if ((await settled()) === null) return false;
    strength = strengthAfter(strength, performance.now() - began, isDirect3D);
    if (strength.mostPixels < mostPixels) mostPixels = strength.mostPixels;
    return true;
  }

  async function start(): Promise<void> {
    if (!(await until(needed)) || !(await bake())) return;
    isAlive = true;
    drawPlain();
    if (performance.now() - sent < SOON) await finish(SOON);
  }

  /** The programs of the tools need the room as the tools mirror it, so they come last. */
  async function finish(patience = Infinity): Promise<void> {
    if (patience === Infinity) isOpen = true;
    if (!isAlive) return;
    if (others.length === 0) {
      tools.things.light = room.prefilter();
      send(drawRest);
      others = programs();
      if (!isPlain && !isDirect3D) send(() => layers[0]!.shades[0]!.draw(gpu, layers[0]!.color));
      isAlive = true;
    }
    if (!isComplete && (await until(others, patience))) {
      drawRest();
      isComplete = true;
    }
    if (isDirect3D || isPlain) return void (patience === Infinity && (await bringUsual()));
    if (ready.size === 0 && (await until(programs(), patience))) {
      show(0);
      drawPlain();
    }
  }

  /** Sends off a program for the jelly and waits for it. */
  function compiled(pass: ScreenPass): Promise<boolean> {
    const before = programs();
    send(() => pass.draw(gpu, layers[0]!.color));
    isAlive = true;
    return until(programs().filter((one) => !before.includes(one)));
  }

  /** Where the full jelly comes soon and stays, nobody would see this one, so nobody asks for it. */
  async function bringHollow(): Promise<void> {
    if (!isOpen || !isComplete || hollow !== "unknown") return;
    hollow = "asked";
    if (!(await compiled(layers[0]!.hollow))) return;
    hollow = "ready";
    pending = SETTLING;
  }

  function show(kind: number): void {
    ready.add(kind);
    fullSince = performance.now();
    pending = SETTLING;
  }

  /** One after the other, because the page needs the processor too. The first jelly is solid. */
  async function bringUsual(): Promise<void> {
    const now = life, [first, ...rest] = USUAL;
    await bring(first);
    await bringHollow();
    for (const kind of rest) await bring(kind);
    if (now === life) isSettled = true;
  }

  /** Compiles a kind of the full jelly for Direct3D and tries it out. Until then the simple one is shown. */
  async function bring(kind: number): Promise<void> {
    if (!isDirect3D || !isOpen || !isComplete || isPlain || isSpared || asked.has(kind)) return;
    const now = life, pass = layers[0]!.shades[kind]!, failed = failures.length;
    asked.add(kind);
    coming++;
    const isFast = (await compiled(pass)) && (await tryOut(pass));
    if (now !== life) return;
    coming--;
    // It turns out when a program is first used that the driver cannot make it.
    if (failures.length > failed) return void (isPlain = true);
    if (isFast) return show(kind);
    // Something else may have kept the GPU busy.
    setTimeout(() => now === life && asked.delete(kind), later);
    later *= 2;
  }

  /**
   * Draws the jelly that is on the table where nobody sees it, in strips. So a GPU that is too slow shows that without being
   * lost. The first strip does not count, since a driver translates the program once more when it is first used.
   */
  async function tryOut(pass: ScreenPass): Promise<boolean> {
    const target = new Target(1, 1);
    pane.open(target);
    const { width, height } = target, rows = Math.ceil(height / STRIPS);
    let slow = 0;
    trying++;
    for (let i = -1; i < STRIPS && slow < DOUBTS; ) {
      pass.draw(gpu, target, new Vector4(0, i < 0 ? height >> 1 : i * rows, width, i < 0 ? 1 : rows));
      const time = await settled();
      if (time === null) break;
      // A hidden page is not told in time.
      if (i < 0 || time < LONGEST_STRIP || document.hidden) i++, (slow = 0);
      else slow++;
    }
    trying = Math.max(0, trying - 1);
    target.dispose();
    return slow < DOUBTS;
  }

  let fullSince = -Infinity, lostAt = -Infinity, isBlamed = false;
  /** How many kinds are being tried out. */
  let trying = 0;
  const lose = (): void => {
    const now = performance.now();
    isBlamed = trying > 0 || (!isPlain && ready.size > 0 && (now - fullSince < BLAME || now - lostAt < AGAIN));
    isPlain ||= isBlamed;
    lostAt = now;
    life++;
    isAlive = isComplete = isSettled = false;
    hollow = "unknown";
    ready.clear();
    asked.clear();
    coming = trying = 0;
    others = [];
  };
  // Whatever is used is made again. Only what was drawn once has to be drawn again.
  const restore = (): void => {
    sendAll();
    void start().then(() => finish());
  };
  canvas.addEventListener("webglcontextlost", lose);
  canvas.addEventListener("webglcontextrestored", restore);

  const failures: string[] = [];
  gpu.onFailure = (says) => {
    failures.push(says);
    console.error("A program did not link:", says);
  };

  setQuality(strength.begin);
  sendAll();

  return {
    camera,
    start,
    complete: () => finish(),
    get isComplete() {
      return isComplete;
    },
    get isAlive() {
      return isAlive;
    },
    get isComing() {
      return !isAlive && !gl.isContextLost();
    },
    failures,
    gpu: name,
    hasGpu: strength !== NONE,
    get isPlain() {
      return isPlain;
    },
    get isBlamed() {
      return isBlamed;
    },
    get isSettling() {
      return isDirect3D && (!isSettled || coming > 0);
    },
    get begin() {
      return strength.begin;
    },
    spare() {
      pending = SETTLING;
      if (isDirect3D && !isPlain && !isSpared) return void (isSpared = true);
      mostPixels = Math.min(mostPixels, Math.max(fewest, Math.min(mostPixels, screenSize.x * screenSize.y) / 2));
      if (wanted) resize(...wanted);
    },
    resize,
    addBody(id, shape, deformed, { flavour, filling, mould, clear }) {
      removeBody(id);
      const { kind, indices } = shape.surface;
      const whole = grainOf(flavour.pattern, mould);
      // The pocket is only known in straight coordinates.
      const grain = clear ? { ...whole, taper: 0 } : whole;
      const rest = intoGrain(shape.surface.rest, grain);
      const base = 1 + 4 * mediumIndex(flavour) + (filling && mould ? 128 * cores.add(id, mould, grain, filling) : 0);
      const code = Float32Array.from(kind, (k) => (clear ? -1 : 1) * (base + k));
      shownLiquid = -1;
      const gap = seams.add(id, shape, deformed);
      herd.add(id, { position: deformed.position, normal: deformed.normal, rest, code, gap, indices });
      const body = { position: deformed.position, normal: deformed.normal, bounds: new Box3(), still: new Box3(), isFruit: !!flavour.pattern?.fruit };
      measure(body);
      bodies.set(id, body);
      bodiesMoved = true;
    },
    updateBody(id) {
      const body = bodies.get(id);
      if (!body) return;
      herd.move(id);
      measure(body);
      bodiesMoved = true;
    },
    removeBody,
    setTool(tool) {
      if (alike(tool, shownTool, TOOL_TOLERANCE)) return;
      shownTool = structuredClone(tool);
      tools.set(tool);
      toolsMoved = true;
    },
    setHole: (visual) => void (hole.visual = visual),
    setGrinder(visual) {
      // It shakes while it works.
      if (alike(visual, shownGrinder, TOOL_TOLERANCE) && !visual?.load) return;
      shownGrinder = structuredClone(visual);
      grinder = visual;
      toolsMoved = true;
    },
    setStone: (visual) => void (stone.visual = visual),
    setQuality,
    splash: (point, direction, amount, flavour) => debris.spawn(point, direction, amount, juiceIndex(flavour)),
    setLiquids(all) {
      liquids = all;
      all.coarse = isCoarse();
      shownLiquid = shownPuddle = -1;
    },
    clearDebris() {
      debris.clear();
      lights.clearWet();
      pending = SETTLING;
    },
    rewindDebris(seconds) {
      debris.rewind(seconds);
      drying += DRYING_BACK * Math.max(seconds, 0);
    },
    render,
  };
}
