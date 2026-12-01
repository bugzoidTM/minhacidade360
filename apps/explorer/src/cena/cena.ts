/**
 * Cena 3D da cidade (F1B-03 a F1B-07). Carregada SOB DEMANDA (import dinâmico): quem cai no modo leve nunca baixa o
 * Cesium.
 *
 * Do God's Eye View (vendor/, sem alteração):
 *  - `createApplicationViewer`: o visualizador com o céu estrelado, a atmosfera, o limite de afastamento e o ritmo de
 *    quadros do original;
 *  - o diretor de cenas (`validateSceneDocument`, `buildPlaybackQueue`, `playSceneQueue`, `resolveCameraMove`,
 *    `sampleCameraMove`): voo até a empresa, abertura e tour da cidade são DOCUMENTOS DE CENA do formato do GEV,
 *    validados e tocados pelo executor dele; aqui fica só o adaptador que mexe na câmera do Cesium.
 * Nosso: mapa-base vetorial do recorte próprio, limite do IBGE, marcadores das empresas e a seleção.
 */
import 'cesium/Build/Cesium/Widgets/widgets.css';
import * as Cesium from 'cesium';
import { createApplicationViewer } from '@gev/render/cesium/applicationViewer.js';
import {
  SCENE_DOCUMENT_VERSION,
  buildPlaybackQueue,
  playSceneQueue,
  resolveCameraMove,
  resolveCameraPose,
  sampleCameraMove,
  validateSceneDocument,
  type Pose,
  type Scene,
  type Shot,
} from '@gev/director/playback.js';
import type { Cidade, Limite, Pin } from '../api';
import { COR_DA_CATEGORIA, COR_SEM_CATEGORIA } from '../config';
import type { Visao } from '../link';
import type { ClasseLinha, ClasseTriangulo, Lnglat, Lote, Malha } from './malha';
import { cenaDeVoo, cenaDoTour, distanciaKm, esperar, poseOlhandoPara } from './roteiro';

export interface EventosCena {
  aoSelecionar: (slug: string | null) => void;
  aoTomarControle?: () => void;
  aoErro: (erro: unknown) => void;
  aoPrimeiroQuadro?: () => void;
}

interface Marcador {
  pin: Pin;
  ponto: Cesium.PointPrimitive;
  feixe: Cesium.Polyline;
}

const ALTURA_MARCADOR = 45;
const rad = Cesium.Math.toRadians;
const graus = Cesium.Math.toDegrees;

export class CenaCidade {
  readonly viewer: Cesium.Viewer;
  private readonly pontos: Cesium.PointPrimitiveCollection;
  private readonly feixes: Cesium.PolylineCollection;
  private readonly rotulos: Cesium.LabelCollection;
  private readonly rotulo: Cesium.Label;
  private readonly marcadores = new Map<string, Marcador>();
  private readonly ocultas = new Set<string>();
  private readonly mapaBase: Cesium.Primitive[] = [];
  private selecionado: string | null = null;
  private sobre: string | null = null;
  private reproducao: AbortController | null = null;
  private handler: Cesium.ScreenSpaceEventHandler;
  private quadros = 0;
  private inicioQuadros = performance.now();
  private fpsMedido = 0;
  /** *Ms = desde a criação da cena; desdeNavegacao* = desde o início do carregamento da página. */
  readonly metricas = {
    cenaCriadaMs: 0,
    primeiroQuadroMs: 0,
    desdeNavegacaoPrimeiroQuadroMs: 0,
    ladrilhosProntosMs: 0,
    mapaBaseMs: 0,
    /** Ruas, quadras e prédios desenhados (geometria montada nos workers do Cesium). */
    desdeNavegacaoMapaBaseVisivelMs: 0,
  };

  constructor(
    container: HTMLElement,
    creditos: HTMLElement,
    private readonly cidade: Cidade,
    private readonly testeDaCidade: boolean,
    private readonly eventos: EventosCena,
    private readonly reduzirMovimento: boolean,
  ) {
    const t0 = performance.now();
    this.viewer = createApplicationViewer({
      container,
      creditContainer: creditos,
      showRenderLoopErrors: false,
    });
    const { scene } = this.viewer;
    // O original desliga o globo (ele usa os prédios fotorrealistas do Google). Aqui o globo é o chão: Natural Earth II
    // embutida no CesiumJS + nosso mapa vetorial. Nada de Esri, ion ou terreno de terceiros (elipsoide).
    scene.globe.show = true;
    scene.globe.baseColor = Cesium.Color.fromCssColorString('#07101d');
    scene.globe.showGroundAtmosphere = true;
    scene.globe.depthTestAgainstTerrain = false;
    this.viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
    void Cesium.TileMapServiceImageryProvider.fromUrl(
      Cesium.buildModuleUrl('Assets/Textures/NaturalEarthII'),
    ).then((provider) => {
      if (this.viewer.isDestroyed()) return;
      const camada = this.viewer.imageryLayers.addImageryProvider(provider);
      // De perto a textura do planeta é borrada: escurece conforme a câmera desce (o chão vira o mapa vetorial).
      scene.preRender.addEventListener(() => {
        const h = this.viewer.camera.positionCartographic.height;
        camada.brightness = Cesium.Math.clamp((h - 15_000) / 400_000, 0.12, 1);
        camada.saturation = Cesium.Math.clamp((h - 15_000) / 400_000, 0.2, 1);
      });
    });
    const bloom = scene.postProcessStages.bloom;
    bloom.enabled = true;
    bloom.uniforms.glowOnly = false;
    bloom.uniforms.contrast = 119;
    bloom.uniforms.brightness = -0.35;
    bloom.uniforms.delta = 1;
    bloom.uniforms.sigma = 2.2;
    bloom.uniforms.stepSize = 1;

    this.feixes = scene.primitives.add(new Cesium.PolylineCollection());
    this.pontos = scene.primitives.add(new Cesium.PointPrimitiveCollection());
    this.rotulos = scene.primitives.add(new Cesium.LabelCollection());
    this.rotulo = this.rotulos.add({
      show: false,
      position: Cesium.Cartesian3.ZERO,
      font: '600 15px system-ui, sans-serif',
      fillColor: Cesium.Color.WHITE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString('rgba(5,12,24,0.86)'),
      backgroundPadding: new Cesium.Cartesian2(8, 5),
      verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
      horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
      pixelOffset: new Cesium.Cartesian2(0, -16),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });

    scene.renderError.addEventListener((_s, erro) => this.eventos.aoErro(erro));
    let primeiro = true;
    scene.postRender.addEventListener(() => {
      this.quadros++;
      const agora = performance.now();
      if (primeiro) {
        primeiro = false;
        this.metricas.primeiroQuadroMs = Math.round(agora - t0);
        this.metricas.desdeNavegacaoPrimeiroQuadroMs = Math.round(agora);
        this.eventos.aoPrimeiroQuadro?.();
      }
      if (!this.metricas.ladrilhosProntosMs && scene.globe.tilesLoaded)
        this.metricas.ladrilhosProntosMs = Math.round(agora - t0);
      if (
        !this.metricas.desdeNavegacaoMapaBaseVisivelMs &&
        this.lotesDesenhados >= 2 &&
        this.mapaBase.every((p) => p.ready)
      )
        this.metricas.desdeNavegacaoMapaBaseVisivelMs = Math.round(agora);
      if (agora - this.inicioQuadros >= 1000) {
        this.fpsMedido = (this.quadros * 1000) / (agora - this.inicioQuadros);
        this.quadros = 0;
        this.inicioQuadros = agora;
      }
    });

    this.handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((e: { position: Cesium.Cartesian2 }) => {
      const slug = this.empresaEm(e.position);
      this.selecionar(slug);
      this.eventos.aoSelecionar(slug);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    this.handler.setInputAction((e: { endPosition: Cesium.Cartesian2 }) => {
      const slug = this.empresaEm(e.endPosition);
      if (slug === this.sobre) return;
      this.sobre = slug;
      scene.canvas.style.cursor = slug ? 'pointer' : '';
      this.atualizarRotulo();
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    // A pessoa pega a câmera ⇒ o voo/tour para (como "assumir o mapa" no original).
    for (const tipo of [
      Cesium.ScreenSpaceEventType.LEFT_DOWN,
      Cesium.ScreenSpaceEventType.RIGHT_DOWN,
      Cesium.ScreenSpaceEventType.MIDDLE_DOWN,
      Cesium.ScreenSpaceEventType.WHEEL,
      Cesium.ScreenSpaceEventType.PINCH_START,
    ])
      this.handler.setInputAction(() => this.pararReproducao(true), tipo);

    this.metricas.cenaCriadaMs = Math.round(performance.now() - t0);
  }

  get fps() {
    return Math.round(this.fpsMedido * 10) / 10;
  }

  private empresaEm(pos: Cesium.Cartesian2): string | null {
    const p = this.viewer.scene.pick(pos) as { id?: { tipo?: string; slug?: string } } | undefined;
    return p?.id?.tipo === 'empresa' && p.id.slug ? p.id.slug : null;
  }

  /* ----------------------------------------------------------------- limite, mapa-base e empresas */

  desenharLimite(limite: Limite) {
    const g = limite.geometry;
    const poligonos = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as Lnglat[][][];
    const linhas = this.viewer.scene.primitives.add(
      new Cesium.PolylineCollection(),
    ) as Cesium.PolylineCollection;
    const paredes: Cesium.GeometryInstance[] = [];
    for (const poligono of poligonos) {
      const anel = poligono[0];
      if (!anel || anel.length < 4) continue;
      linhas.add({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights(
          anel.flatMap(([lo, la]) => [lo, la, 8]),
        ),
        width: 4,
        material: Cesium.Material.fromType('PolylineGlow', {
          color: Cesium.Color.fromCssColorString('#4fe3ff'),
          glowPower: 0.25,
        }),
      });
      paredes.push(
        new Cesium.GeometryInstance({
          geometry: new Cesium.WallGeometry({
            positions: Cesium.Cartesian3.fromDegreesArray(anel.flat()),
            maximumHeights: anel.map(() => 260),
            minimumHeights: anel.map(() => 0),
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(
              Cesium.Color.fromCssColorString('#4fe3ff').withAlpha(0.13),
            ),
          },
        }),
      );
    }
    if (paredes.length)
      this.viewer.scene.primitives.add(
        new Cesium.Primitive({
          geometryInstances: paredes,
          appearance: new Cesium.PerInstanceColorAppearance({ translucent: true, flat: true }),
        }),
      );
  }

  /** Quantas levas do mapa-base (visão ampla + detalhe) já foram entregues à cena. */
  private lotesDesenhados = 0;

  /**
   * Desenha uma leva do mapa-base: as malhas chegam prontas do worker (vértices no globo + índices), então cada classe
   * vira UM primitivo — o Cesium só junta e envia à placa de vídeo, sem montar milhares de geometrias no aparelho.
   */
  desenharLote(lote: Lote) {
    const t0 = performance.now();
    const cor = (css: string, a: number) =>
      Cesium.ColorGeometryInstanceAttribute.fromColor(
        Cesium.Color.fromCssColorString(css).withAlpha(a),
      );
    const adicionar = (p: Cesium.Primitive) =>
      this.mapaBase.push(this.viewer.scene.primitives.add(p));
    const geometria = (m: Malha, tipo: Cesium.PrimitiveType) =>
      new Cesium.Geometry({
        attributes: {
          position: new Cesium.GeometryAttribute({
            componentDatatype: Cesium.ComponentDatatype.DOUBLE,
            componentsPerAttribute: 3,
            values: m.posicoes,
          }),
          ...(m.normais
            ? {
                normal: new Cesium.GeometryAttribute({
                  componentDatatype: Cesium.ComponentDatatype.FLOAT,
                  componentsPerAttribute: 3,
                  values: m.normais,
                }),
              }
            : {}),
        } as Cesium.GeometryAttributes,
        indices: m.indices,
        primitiveType: tipo,
        boundingSphere: Cesium.BoundingSphere.fromVertices(Array.from(m.posicoes)),
      });
    const ESTILO_LINHA: Record<ClasseLinha, [string, number]> = {
      'via-local': ['#3b7aa3', 0.85],
      'via-caminho': ['#2c536b', 0.7],
    };
    const ESTILO_TRI: Record<ClasseTriangulo, [string, number]> = {
      'area-agua': ['#1b4d7a', 0.9],
      'area-verde': ['#1c4a36', 0.55],
      'area-urbana': ['#16212f', 0.6],
      'area-comercial': ['#2a2342', 0.65],
      predio: ['#9cc9ea', 0.62],
      'predio-estimado': ['#9cc9ea', 0.42],
    };
    for (const [classe, m] of Object.entries(lote.triangulos) as [ClasseTriangulo, Malha][]) {
      const predio = classe.startsWith('predio');
      adicionar(
        new Cesium.Primitive({
          geometryInstances: new Cesium.GeometryInstance({
            geometry: geometria(m, Cesium.PrimitiveType.TRIANGLES),
            attributes: { color: cor(...ESTILO_TRI[classe]) },
          }),
          appearance: new Cesium.PerInstanceColorAppearance({
            flat: !predio,
            translucent: true,
            closed: false,
            faceForward: true,
          }),
          allowPicking: false,
          // Geometria já pronta (não é "descrição" que os workers do Cesium saibam criar): junção síncrona.
          asynchronous: false,
        }),
      );
    }
    for (const [classe, m] of Object.entries(lote.linhas) as [ClasseLinha, Malha][])
      adicionar(
        new Cesium.Primitive({
          geometryInstances: new Cesium.GeometryInstance({
            geometry: geometria(m, Cesium.PrimitiveType.LINES),
            attributes: { color: cor(...ESTILO_LINHA[classe]) },
          }),
          appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }),
          allowPicking: false,
          asynchronous: false,
        }),
      );
    // Vias principais: linha larga (largura em pixels), poucas centenas.
    if (lote.viasPrincipais.length)
      adicionar(
        new Cesium.Primitive({
          geometryInstances: lote.viasPrincipais.map((v) => {
            const alturas: number[] = [];
            for (let i = 0; i < v.length; i += 2) alturas.push(v[i]!, v[i + 1]!, 2);
            return new Cesium.GeometryInstance({
              geometry: new Cesium.PolylineGeometry({
                positions: Cesium.Cartesian3.fromDegreesArrayHeights(alturas),
                width: 2.6,
                vertexFormat: Cesium.PolylineColorAppearance.VERTEX_FORMAT,
              }),
              attributes: { color: cor('#58c9e6', 0.95) },
            });
          }),
          appearance: new Cesium.PolylineColorAppearance(),
          allowPicking: false,
        }),
      );
    // Marcadores por cima de tudo: os primitivos novos foram para o fim da lista.
    for (const c of [this.feixes, this.pontos, this.rotulos])
      this.viewer.scene.primitives.raiseToTop(c);
    this.lotesDesenhados++;
    this.metricas.mapaBaseMs += Math.round(performance.now() - t0);
  }

  mostrarMapaBase(sim: boolean) {
    for (const p of this.mapaBase) p.show = sim;
  }

  desenharEmpresas(pins: Pin[]) {
    for (const pin of pins) {
      const css = COR_DA_CATEGORIA[pin.category ?? ''] ?? COR_SEM_CATEGORIA;
      const c = Cesium.Color.fromCssColorString(css);
      const aproximada = pin.precision === 'aproximada';
      const ponto = this.pontos.add({
        id: { tipo: 'empresa', slug: pin.slug },
        position: Cesium.Cartesian3.fromDegrees(pin.lng, pin.lat, ALTURA_MARCADOR),
        pixelSize: 11,
        color: aproximada ? c.withAlpha(0.35) : c,
        outlineColor: aproximada ? c : Cesium.Color.fromCssColorString('#04101c'),
        outlineWidth: 2,
        scaleByDistance: new Cesium.NearFarScalar(400, 1.5, 25_000, 0.55),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      const feixe = this.feixes.add({
        positions: Cesium.Cartesian3.fromDegreesArrayHeights([
          pin.lng,
          pin.lat,
          0,
          pin.lng,
          pin.lat,
          ALTURA_MARCADOR,
        ]),
        width: 1.5,
        material: Cesium.Material.fromType('Color', { color: c.withAlpha(0.55) }),
      });
      this.marcadores.set(pin.slug, { pin, ponto, feixe });
    }
  }

  definirCategoriasOcultas(ocultas: Iterable<string>) {
    this.ocultas.clear();
    for (const s of ocultas) this.ocultas.add(s);
    for (const { pin, ponto, feixe } of this.marcadores.values()) {
      const vis = !this.ocultas.has(pin.category ?? '-');
      ponto.show = vis;
      feixe.show = vis;
    }
    if (this.selecionado && !this.marcadores.get(this.selecionado)?.ponto.show)
      this.selecionar(null);
    this.atualizarRotulo();
  }

  selecionar(slug: string | null) {
    const antes = this.selecionado ? this.marcadores.get(this.selecionado) : undefined;
    if (antes) {
      antes.ponto.pixelSize = 11;
      antes.feixe.width = 1.5;
    }
    this.selecionado = slug && this.marcadores.has(slug) ? slug : null;
    const agora = this.selecionado ? this.marcadores.get(this.selecionado) : undefined;
    if (agora) {
      agora.ponto.pixelSize = 19;
      agora.feixe.width = 3;
    }
    this.atualizarRotulo();
  }

  private atualizarRotulo() {
    const slug = this.sobre ?? this.selecionado;
    const m = slug ? this.marcadores.get(slug) : undefined;
    if (!m || !m.ponto.show) {
      this.rotulo.show = false;
      return;
    }
    this.rotulo.text = this.testeDaCidade ? `${m.pin.name} · DADO DE TESTE` : m.pin.name;
    this.rotulo.position = Cesium.Cartesian3.fromDegrees(m.pin.lng, m.pin.lat, ALTURA_MARCADOR);
    this.rotulo.show = true;
  }

  /* ----------------------------------------------------------------- câmera */

  private ultimaPose: Pose = { lat: 0, lon: 0, alt: 1e7, heading: 0, pitch: -90, roll: 0 };

  /** Pose atual. Durante a transição 2D↔3D o Cesium não informa rumo/inclinação: vale a última pose válida. */
  poseAtual(): Pose {
    const c = this.viewer.camera;
    const g = c.positionCartographic;
    if (this.viewer.scene.mode === Cesium.SceneMode.MORPHING || !Number.isFinite(c.heading) || !g)
      return { ...this.ultimaPose };
    this.ultimaPose = {
      lat: graus(g.latitude),
      lon: graus(g.longitude),
      alt: g.height,
      heading: (graus(c.heading) + 360) % 360,
      pitch: graus(c.pitch),
      roll: 0,
    };
    return { ...this.ultimaPose };
  }

  aplicarPose(p: Pose) {
    this.viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, p.alt),
      orientation: { heading: rad(p.heading), pitch: rad(p.pitch), roll: 0 },
    });
  }

  /**
   * Visão geral da cidade: o foco no centro, de cima e inclinado. A altura acompanha a extensão das empresas (em graus,
   * a maior distância até o foco): 4,2 km numa cidade compacta, mais alto quando as empresas se espalham.
   */
  visaoGeral(foco: Lnglat, extensaoGraus = 0): Pose {
    const alt = Math.min(400_000, Math.max(4200, extensaoGraus * 111_320 * 2.4));
    return poseOlhandoPara(foco, { alt, heading: 12, pitch: -48 });
  }

  private modoPedido: '3d' | '2d' = '3d';

  get modo(): '3d' | '2d' {
    const m = this.viewer.scene.mode;
    if (m === Cesium.SceneMode.MORPHING) return this.modoPedido;
    return m === Cesium.SceneMode.SCENE2D ? '2d' : '3d';
  }

  alternarModo(modo: '3d' | '2d') {
    if (modo === this.modo) return;
    this.pararReproducao();
    this.modoPedido = modo;
    const { scene, camera } = this.viewer;
    // O Cesium termina a transição mostrando o planeta inteiro: guardamos o ponto do centro da tela e a distância
    // até ele, e reenquadramos a cidade ao fim.
    const meio = new Cesium.Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2);
    const alvo = camera.pickEllipsoid(meio);
    const centro = alvo ? Cesium.Cartographic.fromCartesian(alvo) : null;
    // Em 2D a posição da câmera está nas coordenadas projetadas: a "altura" dela já é a distância útil.
    const distancia =
      alvo && scene.mode === Cesium.SceneMode.SCENE3D
        ? Cesium.Cartesian3.distance(camera.positionWC, alvo)
        : this.poseAtual().alt;
    const remover = scene.morphComplete.addEventListener(() => {
      remover();
      if (!centro) return;
      const ponto: Lnglat = [graus(centro.longitude), graus(centro.latitude)];
      if (modo === '2d')
        camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(ponto[0], ponto[1], Math.max(600, distancia)),
        });
      else
        this.aplicarPose(
          poseOlhandoPara(ponto, { alt: Math.max(300, distancia * 0.74), heading: 0, pitch: -48 }),
        );
    });
    const duracao = this.reduzirMovimento ? 0 : 1.2;
    if (modo === '2d') scene.morphTo2D(duracao);
    else scene.morphTo3D(duracao);
  }

  visaoAtual(empresa: string | null): Visao {
    const p = this.poseAtual();
    return {
      lat: p.lat,
      lon: p.lon,
      alt: Math.max(10, p.alt),
      heading: Number.isFinite(p.heading) ? p.heading : 0,
      pitch: Math.min(0, Math.max(-90, Number.isFinite(p.pitch) ? p.pitch : -90)),
      modo: this.modo,
      ocultas: [...this.ocultas],
      empresa,
    };
  }

  /* ----------------------------------------------------------------- diretor (God's Eye View) */

  get reproduzindo() {
    return this.reproducao !== null;
  }

  pararReproducao(pelaPessoa = false) {
    if (!this.reproducao) return;
    this.reproducao.abort();
    this.reproducao = null;
    this.viewer.camera.cancelFlight();
    if (pelaPessoa) this.eventos.aoTomarControle?.();
  }

  /** Toca um documento de cena do formato do God's Eye View com o executor dele. */
  async tocar(cena: Scene, aoTomada?: (shot: Shot) => void) {
    this.pararReproducao();
    const controle = new AbortController();
    this.reproducao = controle;
    validateSceneDocument({ version: SCENE_DOCUMENT_VERSION, scenes: [cena] });
    const fila = buildPlaybackQueue([cena], cena.id, { single: true });
    const nada = () => undefined;
    try {
      return await playSceneQueue(fila, {
        token: {
          get cancelled() {
            return controle.signal.aborted;
          },
          signal: controle.signal,
        },
        adapter: {
          selectShot: ({ shot }) => aoTomada?.(shot),
          applyVisual: nada,
          applyLayers: nada,
          travel: ({ scene, shot }) => this.viajar(scene, shot, controle.signal),
          settle: nada,
          hold: ({ shot }) => esperar((shot.holdSec ?? 0) * 1000, controle.signal),
          completeShot: nada,
          releaseScene: () => true,
        },
      });
    } finally {
      if (this.reproducao === controle) this.reproducao = null;
    }
  }

  private viajar(cena: Scene, shot: Shot, signal: AbortSignal): Promise<void> {
    const mov = resolveCameraMove(cena, shot);
    const destino = mov?.to ?? resolveCameraPose(cena, shot.camera);
    if (this.reduzirMovimento || !mov || mov.durationSec <= 0) {
      this.aplicarPose(destino);
      return Promise.resolve();
    }
    // Longe (abertura vinda do planeta): o voo em arco do Cesium. Dentro da cidade: a curva do diretor do GEV.
    if (distanciaKm(mov.from, mov.to) > 30) {
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true });
        this.viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(destino.lon, destino.lat, destino.alt),
          orientation: { heading: rad(destino.heading), pitch: rad(destino.pitch), roll: 0 },
          duration: mov.durationSec,
          complete: () => resolve(),
          cancel: () => resolve(),
        });
      });
    }
    return new Promise((resolve) => {
      const inicio = performance.now();
      const passo = () => {
        if (signal.aborted) return resolve();
        const t = Math.min(1, (performance.now() - inicio) / (mov.durationSec * 1000));
        this.aplicarPose(sampleCameraMove(mov, t));
        if (t < 1) requestAnimationFrame(passo);
        else resolve();
      };
      requestAnimationFrame(passo);
    });
  }

  /** Voa da posição atual até a pose (documento de cena de um só plano). */
  voarPara(para: Pose, duracao = 2.5) {
    return this.tocar(cenaDeVoo(this.poseAtual(), para, duracao));
  }

  voarAteEmpresa(slug: string) {
    const m = this.marcadores.get(slug);
    if (!m) return Promise.resolve();
    const atual = this.poseAtual();
    return this.voarPara(
      poseOlhandoPara([m.pin.lng, m.pin.lat], {
        alt: 300,
        heading: atual.heading || 0,
        pitch: -35,
      }),
      2.6,
    );
  }

  tour(visaoGeral: Pose, aoTomada: (slug: string | null) => void) {
    const pins = [...this.marcadores.values()].filter((m) => m.ponto.show).map((m) => m.pin);
    return this.tocar(cenaDoTour(visaoGeral, pins), (shot) =>
      aoTomada(this.marcadores.has(shot.id) ? shot.id : null),
    );
  }

  get quantidade() {
    return {
      marcadores: this.marcadores.size,
      visiveis: [...this.marcadores.values()].filter((m) => m.ponto.show).length,
    };
  }

  get nomeDaCidade() {
    return this.cidade.name;
  }

  destruir() {
    this.pararReproducao();
    this.handler.destroy();
    if (!this.viewer.isDestroyed()) this.viewer.destroy();
  }
}
