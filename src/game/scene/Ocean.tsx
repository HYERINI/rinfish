import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, Color, ShaderMaterial, Vector2, type Mesh } from 'three'
import { MEADOW_RECT } from '../data/meadow'
import { ISLAND_RADIUS, WATER_Y } from '../data/zones'
import { SEA_GRID, seaAxis, snapSea } from '../logic/seaGrid'
import { WAVES } from '../logic/waves'
import { skyNow } from './skyNow'

/**
 * 바다가 보이는 범위: 섬(원점)과 초원(x 90..290)을 다 덮는다 (x -90..360, z -180..160).
 * 격자는 카메라를 따라다니고(logic/seaGrid.ts), 이 범위 밖으로 나간 꼭짓점은 셰이더가 범위 끝에 붙인다
 */
const SEA = { width: 450, depth: 340, centerX: 135, centerZ: -10 }
/** 판 가장자리에서 이만큼(m) 안쪽부터 하늘색·투명으로 흐려져 판 끝이 하늘에 선으로 보이지 않는다 */
const EDGE_FADE = 40

// logic/waves.ts 의 waveHeight 와 같은 식을 GLSL 로 만든다 (찌가 물결을 따라가도록)
const waveGlsl = WAVES.map((w) => {
  const len = Math.hypot(w.dirX, w.dirZ)
  const dx = (w.dirX / len).toFixed(4)
  const dz = (w.dirZ / len).toFixed(4)
  const k = ((2 * Math.PI) / w.length).toFixed(4)
  // 높이와, 기울기(법선 계산용)를 함께 더한다
  return `
    phase = ${k} * (${dx} * p.x + ${dz} * p.y) + ${w.speed.toFixed(4)} * uTime;
    h += ${w.amp.toFixed(4)} * sin(phase);
    slope += ${w.amp.toFixed(4)} * ${k} * cos(phase) * vec2(${dx}, ${dz});`
}).join('')

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform vec2 uSeaCenter;
  uniform vec2 uSeaHalf;
  uniform vec2 uWaveFade;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    // 격자가 카메라를 따라다니므로 물결은 세계 좌표로 계산한다. 바다 범위 밖 꼭짓점은 범위 끝에 붙인다
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.xz = clamp(world.xz, uSeaCenter - uSeaHalf, uSeaCenter + uSeaHalf);
    vec2 p = world.xz;
    float h = 0.0;
    float phase;
    vec2 slope = vec2(0.0);
    ${waveGlsl}
    // 먼 바다는 칸이 성겨서 물결을 그릴 수 없다. 칸이 성겨지기 전에 물결을 평평하게 줄인다
    float keep = 1.0 - smoothstep(uWaveFade.x, uWaveFade.y, distance(p, cameraPosition.xz));
    world.y += h * keep;
    vNormal = normalize(vec3(-slope.x * keep, 1.0, -slope.y * keep));
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uSky;
  uniform vec3 uFoam;
  uniform vec3 uSunDir;
  uniform float uShore;
  uniform vec2 uMeadowCenter;
  uniform vec2 uMeadowHalf;
  uniform vec2 uSeaCenter;
  uniform vec2 uSeaHalf;
  uniform float uEdgeFade;
  varying vec3 vWorld;
  varying vec3 vNormal;

  void main() {
    // 잔물결: 화면에 보이는 반짝임용으로 법선만 살짝 흔든다
    vec2 q = vWorld.xz;
    // 방향이 서로 엇갈린 잔물결을 겹쳐 바둑판무늬가 생기지 않게 하고, 멀리서는 줄인다
    vec2 ripple = vec2(0.0);
    ripple += vec2(0.83, 0.56) * sin(dot(q, vec2(0.83, 0.56)) * 1.9 + uTime * 2.1);
    ripple += vec2(-0.39, 0.92) * sin(dot(q, vec2(-0.39, 0.92)) * 2.7 - uTime * 1.7);
    ripple += vec2(0.97, -0.24) * sin(dot(q, vec2(0.97, -0.24)) * 3.6 + uTime * 2.6);
    ripple += vec2(-0.71, -0.70) * sin(dot(q, vec2(-0.71, -0.70)) * 1.3 + uTime * 1.2);
    float near = 1.0 - smoothstep(20.0, 90.0, length(cameraPosition - vWorld));
    ripple *= 0.07 * near;
    vec3 n = normalize(vNormal + vec3(ripple.x, 0.0, ripple.y));
    vec3 viewDir = normalize(cameraPosition - vWorld);

    // 가장 가까운 땅(섬 원·초원 사각형)의 가장자리까지 거리. 멀어질수록 얕은 청록 → 깊은 파랑
    float island = length(vWorld.xz) - uShore;
    vec2 q2 = abs(vWorld.xz - uMeadowCenter) - uMeadowHalf;
    float meadow = length(max(q2, 0.0)) + min(max(q2.x, q2.y), 0.0);
    float edge = min(island, meadow);
    float shallow = 1.0 - smoothstep(0.0, 14.0, edge);
    vec3 color = mix(uDeep, uShallow, shallow);

    // 비스듬히 볼수록 하늘이 비친다
    float fresnel = pow(1.0 - max(dot(n, viewDir), 0.0), 3.0);
    color = mix(color, uSky, fresnel * 0.6);

    // 햇빛 반짝임
    vec3 halfDir = normalize(uSunDir + viewDir);
    float spec = pow(max(dot(n, halfDir), 0.0), 160.0);
    color += vec3(1.0) * spec * 1.4;

    // 해안선 거품: 땅 가장자리에서 밀려왔다 빠지는 흰 띠
    float wobble = sin(atan(vWorld.z, vWorld.x) * 14.0 + uTime * 1.5) * 0.25 + sin(uTime * 1.2) * 0.3;
    float foam = 1.0 - smoothstep(0.0, 1.0, edge - wobble);
    foam *= step(0.0, edge + 0.3);
    color = mix(color, uFoam, foam * 0.85);

    float alpha = mix(0.93, 0.62, shallow);
    alpha = max(alpha, foam);

    // 먼 바다는 하늘색으로 흐려져 수평선이 자연스럽게 보인다
    float far = smoothstep(70.0, 150.0, length(cameraPosition.xz - vWorld.xz));
    // 판 가장자리 가까이는 카메라가 가까워도 하늘색으로 흐려지고 투명해진다 (톤 매핑을 안 거치는 배경색과 끝에서 딱 맞게)
    vec2 toEdge = uSeaHalf - abs(vWorld.xz - uSeaCenter);
    float rim = 1.0 - smoothstep(0.0, uEdgeFade, min(toEdge.x, toEdge.y));
    color = mix(color, uSky, max(far, rim));
    alpha *= 1.0 - rim;

    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** 물결치는 바다. 섬 둘레는 얕고 밝게, 멀리는 깊고 어둡게 보인다 */
export function Ocean() {
  const geometry = useMemo(() => {
    // 가로·세로 줄을 같은 간격표(가까이는 촘촘, 멀리는 성김)로 그은 격자. 바닥(xz)에 눕혀 만든다
    const axis = seaAxis()
    const n = axis.length
    const positions = new Float32Array(n * n * 3)
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        positions[(j * n + i) * 3] = axis[i]
        positions[(j * n + i) * 3 + 2] = axis[j]
      }
    }
    const indices: number[] = []
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i
        indices.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(positions, 3))
    g.setIndex(indices)
    return g
  }, [])

  const material = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        uniforms: {
          uTime: { value: 0 },
          uDeep: { value: new Color('#0b5ea8') },
          uShallow: { value: new Color('#36c9cf') },
          // 하늘과 해 방향은 낮과 밤을 따라 MeadowLighting 이 고치는 객체를 그대로 쓴다
          uSky: { value: skyNow.sea },
          uFoam: { value: new Color('#ffffff') },
          uSunDir: { value: skyNow.sunDir },
          uShore: { value: ISLAND_RADIUS },
          uMeadowCenter: { value: new Vector2((MEADOW_RECT.x0 + MEADOW_RECT.x1) / 2, (MEADOW_RECT.z0 + MEADOW_RECT.z1) / 2) },
          uMeadowHalf: { value: new Vector2((MEADOW_RECT.x1 - MEADOW_RECT.x0) / 2, (MEADOW_RECT.z1 - MEADOW_RECT.z0) / 2) },
          uSeaCenter: { value: new Vector2(SEA.centerX, SEA.centerZ) },
          uSeaHalf: { value: new Vector2(SEA.width / 2, SEA.depth / 2) },
          uEdgeFade: { value: EDGE_FADE },
          uWaveFade: { value: new Vector2(SEA_GRID.waveFadeStart, SEA_GRID.waveFadeEnd) },
        },
      }),
    [],
  )

  const mesh = useRef<Mesh>(null)
  useFrame(({ clock, camera }) => {
    material.uniforms.uTime.value = clock.elapsedTime
    // 격자를 카메라 밑으로 옮긴다. 격자 간격으로만 옮겨서 꼭짓점이 늘 같은 자리에서 물결을 잰다
    mesh.current?.position.set(snapSea(camera.position.x), WATER_Y, snapSea(camera.position.z))
  })

  // renderOrder: 물속 물고기 그림자(0)를 먼저 그리고 물을 위에 덮는다
  // frustumCulled: 격자가 늘 카메라를 둘러싸고 있어 가려 낼 일이 없다
  return <mesh ref={mesh} geometry={geometry} material={material} position={[0, WATER_Y, 0]} renderOrder={1} frustumCulled={false} />
}
