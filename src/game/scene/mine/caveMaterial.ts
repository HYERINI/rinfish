import { Color, MeshBasicMaterial, Vector4, type Material, type MeshStandardMaterial, type Texture, type WebGLProgramParametersWithUniforms } from 'three'
import { CAVE_LIGHT } from '../../data/mine'

/** 한 번에 셈하는 빛의 최대 수 (내 불빛 + 사다리 등불 + 횃불 받침) */
export const CAVE_MAX_LIGHTS = 8

/**
 * 아래층의 빛 (모든 동굴 재질이 같이 읽는다). lights: 빛마다 (x, y, z, 닿는 거리), count: 켜진 빛 수.
 * scene/mine/Mine.tsx 의 LowerRoom 이 매 프레임 채운다
 */
export const caveLights = {
  lights: { value: Array.from({ length: CAVE_MAX_LIGHTS }, () => new Vector4(0, 0, 0, 1)) },
  count: { value: 0 },
}

/** 횃불 빛 색 (따뜻한 주황) */
const WARM = 'vec3(1.0, 0.78, 0.5)'

/**
 * 재질 셰이더에 동굴 빛 셈을 끼운다. 장면의 빛(해·등불)은 쓰지 않는 재질(MeshBasicMaterial)에 붙여서,
 * 낮이든 밤이든 횃불이 닿는 곳만 밝고 나머지는 캄캄하게 한다. 빛(PointLight)을 장면에 더하지 않으므로 다른 재질은 다시 컴파일되지 않는다.
 * 면이 빛을 마주 볼수록 밝다 (면 방향은 화면 미분으로 구한다 = 각진 면 그대로)
 */
function patch(this: Material, shader: WebGLProgramParametersWithUniforms) {
  shader.uniforms.uCaveLights = caveLights.lights
  shader.uniforms.uCaveCount = caveLights.count
  shader.uniforms.uCaveGlow = { value: (this.userData.caveGlow as number | undefined) ?? 0 }
  shader.vertexShader = `varying vec3 vCavePos;\n${shader.vertexShader}`.replace(
    '#include <project_vertex>',
    /* glsl */ `#include <project_vertex>
    vCavePos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
  )
  shader.fragmentShader = /* glsl */ `uniform vec4 uCaveLights[${CAVE_MAX_LIGHTS}];
uniform int uCaveCount;
uniform float uCaveGlow;
varying vec3 vCavePos;
${shader.fragmentShader}`.replace(
    '#include <opaque_fragment>',
    /* glsl */ `#include <opaque_fragment>
    {
      vec3 caveN = normalize(cross(dFdx(vCavePos), dFdy(vCavePos)));
      vec3 caveLit = vec3(${CAVE_LIGHT.ambient.toFixed(3)});
      for (int i = 0; i < ${CAVE_MAX_LIGHTS}; i++) {
        if (i >= uCaveCount) break;
        vec3 toLight = uCaveLights[i].xyz - vCavePos;
        float fade = clamp(1.0 - length(toLight) / uCaveLights[i].w, 0.0, 1.0);
        float facing = 0.4 + 0.6 * max(dot(caveN, normalize(toLight)), 0.0);
        caveLit += ${WARM} * fade * fade * facing * 1.35;
      }
      gl_FragColor.rgb *= max(caveLit, vec3(uCaveGlow));
    }`,
  )
}

/** 동굴 재질: 색(과 그림)만 있고 동굴 빛으로만 밝아진다. glow: 빛이 없어도 이만큼은 보인다 (결정이 어둠 속에서 희미하게 반짝인다) */
export function caveMaterial(color: string | Color, map: Texture | null = null, glow = 0): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ color, map, fog: false })
  m.userData.caveGlow = glow
  m.onBeforeCompile = patch
  m.customProgramCacheKey = () => 'cave'
  return m
}

/** 모델의 재질을 같은 색·그림의 동굴 재질로 바꾼다 (스스로 빛나던 재질은 어둠 속에서 희미하게 보인다) */
export function toCave(source: Material): Material {
  const m = source as MeshStandardMaterial
  const cave = caveMaterial(m.color ?? new Color('#ffffff'), m.map ?? null, (m.emissiveIntensity ?? 0) > 0.5 ? 0.3 : 0)
  cave.name = m.name
  cave.side = m.side
  return cave
}
