import { BufferAttribute, BufferGeometry, ShaderMaterial } from 'three'

/** 웅덩이 둘레를 나누는 조각 수 */
const SEGMENTS = 36

/**
 * 웅덩이 가장자리까지의 거리 (각도 a, 웅덩이마다 다른 모양). 동그라미가 아니라 울퉁불퉁하다.
 * 반지름의 0.94~1.10배: 데는 범위(반지름 - LAVA.edge)보다 늘 바깥이라, 용암으로 보이지 않는 곳에서 데는 일은 없다
 */
export function lavaEdge(r: number, a: number, seed: number): number {
  return r * (1.02 + 0.05 * Math.sin(3 * a + seed) + 0.03 * Math.sin(7 * a + seed * 2.3))
}

/** 용암 면: 가운데 점 + 울퉁불퉁한 둘레. aRim = 가운데 0 → 가장자리 1 (가장자리는 식어서 어둡다) */
export function lavaSurface(r: number, seed: number): BufferGeometry {
  const pos = new Float32Array((SEGMENTS + 1) * 3)
  const rim = new Float32Array(SEGMENTS + 1)
  const index: number[] = []
  for (let i = 0; i < SEGMENTS; i++) {
    const a = (i / SEGMENTS) * Math.PI * 2
    const d = lavaEdge(r, a, seed)
    pos.set([Math.cos(a) * d, 0, Math.sin(a) * d], (i + 1) * 3)
    rim[i + 1] = 1
    // 위(+y)를 보게 감는다
    index.push(0, 1 + ((i + 1) % SEGMENTS), 1 + i)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('aRim', new BufferAttribute(rim, 1))
  g.setIndex(index)
  return g
}

/**
 * 웅덩이를 두른 굳은 바위 턱: 안쪽 둘레(용암과 맞닿는다) → 솟은 등성이 → 바깥 둘레(바닥에 닿는다).
 * 너비와 높이가 조각마다 달라 깨진 바위처럼 보인다
 */
export function lavaRim(r: number, seed: number): BufferGeometry {
  const pos = new Float32Array(SEGMENTS * 3 * 3)
  const index: number[] = []
  // 정해진 순서의 수 (볼 때마다 같은 모양)
  let s = Math.floor(seed * 977) + 13
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < SEGMENTS; i++) {
    const a = (i / SEGMENTS) * Math.PI * 2
    const inner = lavaEdge(r, a, seed) - 0.04
    const width = 0.45 + rnd() * 0.5
    const ridge = inner + width * (0.3 + rnd() * 0.25)
    const height = 0.1 + rnd() * 0.16
    const c = Math.cos(a)
    const z = Math.sin(a)
    pos.set([c * inner, 0.03, z * inner, c * ridge, height, z * ridge, c * (inner + width), 0, z * (inner + width)], i * 9)
    const a0 = i * 3
    const b0 = ((i + 1) % SEGMENTS) * 3
    index.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1, a0 + 1, b0 + 1, a0 + 2, a0 + 2, b0 + 1, b0 + 2)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setIndex(index)
  return g
}

/** 용암 시계 (모든 웅덩이가 같이 쓴다). 용암 굴에 있는 동안 매 프레임 올린다 */
export const lavaTime = { value: 0 }

let material: ShaderMaterial | null = null

/**
 * 끓는 용암 재질 (하나를 모든 웅덩이가 같이 쓴다). 그림 없이 셰이더에서 무늬를 만든다:
 * - 세계 좌표 (x, z) 의 잡음(fbm)을 다른 잡음으로 밀어(도메인 워프) 천천히 흐르는 무늬를 만든다
 * - 잡음이 높은 곳은 검게 굳은 껍질, 낮은 곳은 그 사이로 보이는 주황·노랑 용암 (갈라진 틈)
 * - 가장자리(aRim)는 식어서 껍질이 더 많다
 * 스스로 빛나는 것이라 동굴 빛 셈을 안 탄다
 */
export function lavaMaterial(): ShaderMaterial {
  material ??= new ShaderMaterial({
    uniforms: { uTime: lavaTime },
    vertexShader: /* glsl */ `
      attribute float aRim;
      varying vec2 vAt;
      varying float vRim;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vAt = world.xz;
        vRim = aRim;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vAt;
      varying float vRim;
      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(17.1, 9.3);
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 p = vAt * 0.6;
        float t = uTime * 0.07;
        // 흐름: 잡음으로 자리를 민다
        vec2 flow = vec2(fbm(p + vec2(t, -t * 0.7)), fbm(p + vec2(5.2 - t * 0.8, 1.3 + t)));
        float n = fbm(p * 1.5 + flow * 2.2);
        // 가장자리로 갈수록 껍질이 많다
        n += smoothstep(0.55, 1.0, vRim) * 0.16;
        float crust = smoothstep(0.50, 0.60, n);
        float hot = smoothstep(0.44, 0.30, n);
        vec3 lava = mix(vec3(1.0, 0.30, 0.04), vec3(1.0, 0.86, 0.36), hot);
        // 껍질: 거의 검고, 틈 가까이는 붉게 달아 있다
        vec3 shell = mix(vec3(0.42, 0.07, 0.02), vec3(0.07, 0.03, 0.03), smoothstep(0.60, 0.74, n));
        vec3 col = mix(lava, shell, crust);
        col *= 0.92 + 0.08 * sin(uTime * 1.4 + vAt.x * 0.7 + vAt.y * 0.5);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
  return material
}

/** 웅덩이 위로 떠오르는 불티 수 */
export const EMBERS = 70
