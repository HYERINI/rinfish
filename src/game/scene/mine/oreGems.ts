import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Matrix4, Quaternion, Raycaster, ShaderMaterial, Vector3, type Object3D } from 'three'
import type { OreId } from '../../data/meadowItems'
import { ORES } from '../../data/mine'
import { restBox } from '../modelBounds'

/**
 * 광석마다 결정의 생김새. shape: prism = 끝이 뾰족한 육각기둥 (보석), needle = 가는 바늘 다발, nugget = 울퉁불퉁한 덩이 (금속), block = 각진 덩어리.
 * count: 광맥 하나에 박히는 수, size: [가장 작은 것, 가장 큰 것] (m), base: 빛이 없어도 보이는 밝기, spec: 번쩍임 세기, shine: 번쩍임이 좁은 정도,
 * glow: 속에서 비쳐 나오는 빛 (보석), rim: 가장자리가 밝아지는 세기
 */
type GemLook = { shape: 'prism' | 'needle' | 'nugget' | 'block'; count: number; size: [number, number]; base: number; spec: number; shine: number; glow: number; rim: number }

export const GEM_LOOK: Record<Exclude<OreId, 'stone'>, GemLook> = {
  copper: { shape: 'nugget', count: 11, size: [0.13, 0.24], base: 0.42, spec: 0.5, shine: 22, glow: 0.04, rim: 0.2 },
  iron: { shape: 'block', count: 10, size: [0.16, 0.3], base: 0.38, spec: 0.8, shine: 46, glow: 0, rim: 0.2 },
  silver: { shape: 'needle', count: 18, size: [0.35, 0.8], base: 0.5, spec: 0.9, shine: 60, glow: 0.05, rim: 0.3 },
  gold: { shape: 'nugget', count: 12, size: [0.14, 0.27], base: 0.44, spec: 0.9, shine: 34, glow: 0.06, rim: 0.22 },
  ruby: { shape: 'prism', count: 11, size: [0.45, 1.05], base: 0.34, spec: 0.8, shine: 70, glow: 0.2, rim: 0.45 },
}

const UP = new Vector3(0, 1, 0)

/** 결정 하나 (밑이 원점, +y 로 선다). rnd: 0~1 수를 주는 함수 */
function crystal(look: GemLook, size: number, rnd: () => number): BufferGeometry[] {
  if (look.shape === 'prism' || look.shape === 'needle') {
    const r = look.shape === 'prism' ? size * (0.16 + rnd() * 0.06) : 0.035 + rnd() * 0.025
    const tip = look.shape === 'prism' ? r * 1.7 : r * 3
    const body = new CylinderGeometry(r, r * 1.15, size, 6, 1, true).translate(0, size / 2, 0)
    const cap = new ConeGeometry(r, tip, 6).translate(0, size + tip / 2, 0)
    return [body, cap]
  }
  if (look.shape === 'nugget') {
    const g = new IcosahedronGeometry(size, 0)
    // 꼭짓점을 조금씩 밀어 울퉁불퉁하게 (같은 자리의 꼭짓점은 같이 민다)
    const p = g.getAttribute('position')
    const moved = new Map<string, number>()
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
      let k = moved.get(key)
      if (k === undefined) moved.set(key, (k = 0.72 + rnd() * 0.5))
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k)
    }
    return [g.translate(0, size * 0.35, 0)]
  }
  const g = new BoxGeometry(size * (0.8 + rnd() * 0.6), size * (0.7 + rnd() * 0.7), size * (0.8 + rnd() * 0.6))
  return [g.rotateY(rnd() * Math.PI).rotateZ((rnd() - 0.5) * 0.9).translate(0, size * 0.3, 0)]
}

/**
 * 광맥 바위(model) 표면에 결정을 박아 한 덩어리 형상으로 만든다 (광맥 하나 = 드로우 콜 1번).
 * 바위 모양을 모르고 자리를 정하면 결정이 허공에 뜨거나 묻힌다: 바위 둘레에서 가운데로 광선을 쏴 실제 표면과 그 면의 방향을 얻는다.
 * 돌려주는 형상은 MineModel 이 놓는 것과 같은 좌표다 (높이를 height 로 맞추고, 가운데를 원점에, 바닥을 y = 0 에). aShade = 결정마다 조금씩 다른 밝기.
 * 광선이 하나도 안 맞으면 null
 */
export function gemCluster(model: Object3D, height: number, ore: Exclude<OreId, 'stone'>, seed: number): BufferGeometry | null {
  const look = GEM_LOOK[ore]
  let s = seed * 7919 + 101
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  model.updateMatrixWorld(true)
  const box = restBox(model)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  if (!(size.y > 0)) return null
  const scale = height / size.y
  const reach = size.length()
  const ray = new Raycaster()
  const dir = new Vector3()
  const origin = new Vector3()
  const normal = new Vector3()
  const lean = new Vector3()
  const q = new Quaternion()
  const m = new Matrix4()
  const one = new Vector3(1, 1, 1)
  const at = new Vector3()
  const parts: { g: BufferGeometry; shade: number }[] = []
  for (let tries = 0; parts.length < look.count * 2 && tries < look.count * 6; tries++) {
    // 위쪽 반구에서 (옆구리부터 꼭대기까지) 가운데로 쏜다
    const a = rnd() * Math.PI * 2
    const y = 0.12 + rnd() * 0.88
    const h = Math.sqrt(1 - y * y)
    dir.set(Math.cos(a) * h, y, Math.sin(a) * h)
    origin.copy(center).addScaledVector(dir, reach)
    ray.set(origin, dir.clone().negate())
    const hit = ray.intersectObject(model, true)[0]
    if (!hit?.face) continue
    normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld)
    // 면 방향과 바깥 방향을 섞어 세운다 (면에 수직으로만 세우면 옆면의 결정이 누워 버린다)
    lean.copy(normal).lerp(dir, 0.45).lerp(UP, 0.2).normalize()
    q.setFromUnitVectors(UP, lean)
    const len = look.size[0] + rnd() * (look.size[1] - look.size[0])
    // MineModel 과 같은 자리로 옮기고, 밑동이 바위에 묻히게 조금 넣는다
    at.set((hit.point.x - center.x) * scale, (hit.point.y - box.min.y) * scale, (hit.point.z - center.z) * scale).addScaledVector(lean, -len * 0.18)
    m.compose(at, q, one)
    const shade = 0.82 + rnd() * 0.36
    for (const g of crystal(look, len, rnd)) parts.push({ g: (g.index ? g.toNonIndexed() : g).applyMatrix4(m), shade })
  }
  if (parts.length === 0) return null
  const total = parts.reduce((n, p) => n + p.g.getAttribute('position').count, 0)
  const pos = new Float32Array(total * 3)
  const shade = new Float32Array(total)
  let o = 0
  for (const p of parts) {
    const src = p.g.getAttribute('position')
    pos.set(src.array as Float32Array, o * 3)
    shade.fill(p.shade, o, o + src.count)
    o += src.count
    p.g.dispose()
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new BufferAttribute(pos, 3))
  out.setAttribute('aShade', new BufferAttribute(shade, 1))
  out.computeBoundingSphere()
  return out
}

/** 결정 시계 (모든 결정이 같이 쓴다): 번쩍임이 천천히 움직인다 */
export const gemTime = { value: 0 }

const materials = new Map<string, ShaderMaterial>()

/**
 * 결정 재질 (광석마다 하나). 장면의 빛을 쓰지 않고 셰이더에서 직접 셈한다 (어두운 아래층에서도 은은하게 빛나 광맥을 찾을 수 있다):
 * - 면마다 각진 법선 (화면 미분) → 깎인 면이 또렷하다
 * - 위를 보는 면이 밝고, 가장자리(비스듬히 보이는 면)가 밝아진다 (프레넬)
 * - 천천히 도는 가상의 빛이 면에 반사되면 하얗게 번쩍인다 (움직이면 면이 차례로 반짝인다)
 * - 보석은 속에서 빛이 비쳐 나온다 (glow)
 */
export function gemMaterial(ore: Exclude<OreId, 'stone'>): ShaderMaterial {
  let mat = materials.get(ore)
  if (mat) return mat
  const look = GEM_LOOK[ore]
  mat = new ShaderMaterial({
    uniforms: { uTime: gemTime, uColor: { value: new Color(ORES[ore].color) } },
    defines: { BASE: look.base.toFixed(3), SPEC: look.spec.toFixed(3), SHINE: look.shine.toFixed(1), GLOW: look.glow.toFixed(3), RIM: look.rim.toFixed(3) },
    vertexShader: /* glsl */ `
      attribute float aShade;
      varying vec3 vAt;
      varying float vShade;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vAt = world.xyz;
        vShade = aShade;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      varying vec3 vAt;
      varying float vShade;
      void main() {
        vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
        vec3 v = normalize(cameraPosition - vAt);
        float top = 0.5 + 0.5 * n.y;
        float rim = pow(1.0 - max(dot(n, v), 0.0), 2.5);
        // 천천히 도는 빛 둘: 면마다 다른 때에 번쩍인다
        vec3 l1 = normalize(vec3(sin(uTime * 0.7), 0.8, cos(uTime * 0.7)));
        vec3 l2 = normalize(vec3(cos(uTime * 0.45 + 2.0), 0.5, sin(uTime * 0.45 + 2.0)));
        float spec = pow(max(dot(reflect(-l1, n), v), 0.0), SHINE) + 0.6 * pow(max(dot(reflect(-l2, n), v), 0.0), SHINE);
        // 색이 하얗게 뜨지 않게 밝기를 1 아래로 둔다 (톤 매핑도 하지 않는다: 하면 진한 빨강·노랑이 옅어진다)
        vec3 col = uColor * (BASE + 0.32 * top) * vShade;
        col += uColor * rim * RIM;
        col += uColor * GLOW * (0.8 + 0.2 * sin(uTime * 1.6 + vAt.x * 3.0 + vAt.y * 2.0));
        col += vec3(1.0, 0.97, 0.9) * spec * SPEC;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  })
  materials.set(ore, mat)
  return mat
}
