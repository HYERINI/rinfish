import { AdditiveBlending, Color, DoubleSide, ShaderMaterial } from 'three'

/** 궤적 띠: 굵기(m), 멀어도 이만큼은 보이게 하는 굵기(거리 1m 당 m. 0.0025 면 1080p 에서 3픽셀쯤), 보이는 시간(초) */
export const TRACER = { width: 0.035, perMeter: 0.0025, life: 0.14, tail: 0.85 }
/**
 * 카메라 바로 앞에서는 띠가 화면을 덮는다 (3.5cm 띠가 눈앞 30cm 에 있으면 조준선을 다 가린다. 조준하면 총구가 눈앞이라 늘 그렇다).
 * maxPerMeter: 가까울수록 가늘게 해서 화면에서 이 굵기(거리 1m 당 m. 0.006 이면 7픽셀쯤)를 넘지 않게, fadeFrom..fadeTo: 이 거리(m) 안쪽은 옅게
 */
export const TRACER_NEAR = { maxPerMeter: 0.006, fadeFrom: 0.8, fadeTo: 4 }

/**
 * 궤적 띠 재질. 궤적 하나 = 인스턴스 하나 (시작점 aStart, 끝점 aEnd, 쏜 시각 aBorn). 네모(x: 0=꼬리 1=머리, y: -1..1=폭) 를 정점 셰이더가 띠로 편다.
 * - 선(굵기 1픽셀 고정) 대신 띠라 멀리서도 보인다: 띠를 늘 카메라 쪽으로 눕히고, 멀수록 굵게 해서 화면에서 일정 굵기 아래로 안 내려간다
 * - 뚝 사라지지 않는다: 나이(uTime - aBorn)에 따라 옅어지고, 꼬리가 머리 쪽으로 따라붙는다 (총알이 날아간 듯)
 * - 빛이라 더하기 혼합, 깊이는 검사만 하고 쓰지 않는다. 다 된 궤적은 화면 밖 한 점으로 접어 픽셀을 하나도 칠하지 않는다
 */
export function createTracerMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new Color(0xffe9a8) },
    },
    defines: {
      LIFE: TRACER.life.toFixed(4),
      TAIL: TRACER.tail.toFixed(4),
      WIDTH: TRACER.width.toFixed(4),
      PER_METER: TRACER.perMeter.toFixed(5),
      MAX_PER_METER: TRACER_NEAR.maxPerMeter.toFixed(5),
      FADE_FROM: TRACER_NEAR.fadeFrom.toFixed(3),
      FADE_TO: TRACER_NEAR.fadeTo.toFixed(3),
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aStart;
      attribute vec3 aEnd;
      attribute float aBorn;
      uniform float uTime;
      varying float vSide;
      varying float vAlong;
      varying float vFade;
      varying float vNear;
      void main() {
        vNear = 0.0;
        float age = (uTime - aBorn) / LIFE;
        vSide = position.y;
        vAlong = position.x;
        vFade = 1.0 - age;
        if (age < 0.0 || age >= 1.0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        // 카메라 기준 자리에서 계산한다 (카메라가 원점, 보는 쪽이 -z)
        vec3 a = (modelViewMatrix * vec4(aStart, 1.0)).xyz;
        vec3 b = (modelViewMatrix * vec4(aEnd, 1.0)).xyz;
        vec3 c = mix(a, b, mix(age * TAIL, 1.0, position.x));
        // 궤적 방향과 시선(카메라 → 이 점) 둘 다에 수직인 쪽으로 폭을 편다: 띠가 늘 카메라를 본다
        vec3 side = cross(b - a, c);
        float len = length(side);
        side = len > 1e-6 ? side / len : vec3(1.0, 0.0, 0.0);
        // 굵기: 멀면 최소 굵기를 지키고, 가까우면 화면을 덮지 않게 줄인다
        float dist = max(0.0, -c.z);
        float width = max(PER_METER * dist, min(WIDTH, MAX_PER_METER * dist));
        vNear = smoothstep(FADE_FROM, FADE_TO, dist);
        c += side * position.y * width * 0.5;
        gl_Position = projectionMatrix * vec4(c, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vSide;
      varying float vAlong;
      varying float vFade;
      varying float vNear;
      void main() {
        // 가운데가 밝고 가장자리로 갈수록 옅다. 머리 쪽이 꼬리보다 밝다
        float edge = 1.0 - abs(vSide);
        float alpha = vFade * vNear * smoothstep(0.0, 0.7, edge) * mix(0.3, 1.0, vAlong);
        gl_FragColor = vec4(uColor, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}
