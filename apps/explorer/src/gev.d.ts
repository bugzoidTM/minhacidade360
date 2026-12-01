/**
 * Tipos (nossos) dos módulos do God's Eye View que o Explorer usa. O código copiado é JavaScript sem tipos e fica em
 * vendor/gods-eye-view (alias `@gev`); estas declarações descrevem só a parte da API que chamamos.
 */
declare module '@gev/render/cesium/applicationViewer.js' {
  import type { Viewer } from 'cesium';
  export function createApplicationViewer(options: {
    container: HTMLElement;
    creditContainer: HTMLElement;
    showRenderLoopErrors?: boolean;
    msaa?: number;
  }): Viewer;
  export function zoomOutLimit(fovy: number): number;
}

declare module '@gev/director/playback.js' {
  export interface Pose {
    lat: number;
    lon: number;
    alt: number;
    heading: number;
    pitch: number;
    roll: number;
  }
  export interface CameraMove {
    from: Pose;
    to: Pose;
    easing: 'linear' | 'cubic-in-out';
    durationSec: number;
  }
  export interface Shot {
    id: string;
    title?: string;
    durationSec?: number;
    holdSec?: number;
    camera: { anchorId: string; heading?: number; pitch?: number; roll?: number };
    move?: {
      from: { anchorId: string; heading?: number; pitch?: number; roll?: number };
      easing: 'linear' | 'cubic-in-out';
    };
  }
  export interface Scene {
    id: string;
    title?: string;
    anchors: {
      id: string;
      title?: string;
      lat: number;
      lon: number;
      alt: number;
      altitudeReference: 'ellipsoid';
    }[];
    shots: Shot[];
  }
  export interface SceneProject {
    version: number;
    scenes: Scene[];
  }
  export interface QueueItem {
    scene: Scene;
    shot: Shot;
  }
  export interface PhaseContext {
    scene: Scene;
    shot: Shot;
    index: number;
    total: number;
    token: { cancelled?: boolean; signal?: AbortSignal };
  }
  export type PhaseFn = (ctx: PhaseContext) => unknown;
  export interface PlaybackAdapter {
    selectShot: PhaseFn;
    applyVisual: PhaseFn;
    applyLayers: PhaseFn;
    travel: PhaseFn;
    settle: PhaseFn;
    hold: PhaseFn;
    completeShot: PhaseFn;
    releaseScene: (scene: Scene, token?: unknown) => unknown;
    complete?: () => unknown;
  }
  export const SCENE_DOCUMENT_VERSION: number;
  export function validateSceneDocument<T>(project: T): T;
  export function buildPlaybackQueue(
    scenes: Scene[],
    startSceneId: string,
    options?: { single?: boolean },
  ): QueueItem[];
  export function playSceneQueue(
    queue: QueueItem[],
    options: {
      token: { cancelled?: boolean; signal?: AbortSignal };
      adapter: PlaybackAdapter;
      releaseOnFinish?: boolean;
    },
  ): Promise<{ status: 'completed' | 'cancelled'; completedShots: number }>;
  export function resolveCameraPose(scene: Scene, camera: Shot['camera']): Pose;
  export function resolveCameraMove(scene: Scene, shot: Shot): CameraMove | null;
  export function sampleCameraMove(move: CameraMove, progress: number): Pose;
}

declare module '@gev/share/wire.js' {
  export const WIRE_VARINT: number;
  export const WIRE_LEN: number;
  export class ShareWireError extends Error {
    reason: string;
  }
  export function encodeBase64Url(bytes: Uint8Array): string;
  export function decodeBase64Url(text: string): Uint8Array;
  export function crc8(bytes: Uint8Array): number;
  export class WireWriter {
    uintField(field: number, value: number): this;
    sintField(field: number, value: number): this;
    textField(field: number, text: string): this;
    finish(): Uint8Array;
  }
  export class WireReader {
    constructor(bytes: Uint8Array, start?: number, end?: number);
    readonly done: boolean;
    varint(): number;
    svarint(): number;
    tag(): { field: number; wireType: number };
    lengthDelimited(): WireReader;
    rest(): Uint8Array;
    skip(wireType: number): void;
  }
  export function asciiText(bytes: Uint8Array): string;
}

/** Versão do build do Explorer (vite.config.ts → define): muda a cada build e renova o cache do service worker. */
declare const __VERSAO_DO_BUILD__: string;
