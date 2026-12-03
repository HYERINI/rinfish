import { useEffect, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { Vector3, type Group, type Object3D, type PerspectiveCamera } from 'three'
import { CAMERA_ZOOM, MOVE, PLAYER_BODY } from '../data/balance'
import { AIM_VIEW, isGun } from '../data/guns'
import { aimFov, isFirstPerson } from '../logic/view'
import { firstAimRay, solveFirst, solveThird, thirdAimRay } from '../logic/aimAnchor'
import { aimPoint } from './guns/aimPoint'
import { CHARACTER_BASE_HEIGHT } from '../data/characters'
import { COOK_SCENE } from '../data/cooking'
import { REPAIR_PLANS, type RepairPlan } from '../data/repair'
import { BOAT_ARRIVE, BOAT_FLOOR, BOAT_SEAT_SHAPE } from '../data/boat'
import { BENCH_SEAT, WATER_Y } from '../data/zones'
import { MEADOW_RECT, toMeadowLocal } from '../data/meadow'
import { ROOMS, WALL_H } from '../../meadow/vendor/world.js'
import { fitDistance, indoorCeiling, underCeiling } from '../logic/cameraFit'
import { boatDestination, boatPose, boatProgress } from '../logic/boatRoute'
import { waveHeight } from '../logic/waves'
import { shortestAngleDelta, yawForFacing } from '../logic/cameraYaw'
import { clampToLand } from '../logic/land'
import { readMoveInput } from '../input/move'
import { isSprintHeld, takeActionPresses } from '../input/usePlayerActionKeys'
import { takeDrag } from '../input/pointer'
import { isPointerLocked } from '../input/pointerLock'
import { MOUSE_LOOK } from '../data/settings'
import { applyMouseLook, clampPitch } from '../logic/mouseLook'
import { useSettingsStore } from '../stores/settingsStore'
import { castPowerFromHold } from '../logic/cast'
import type { FishingState } from '../logic/fishingSession'
import { fishingLook, gunArm, swingArm } from '../logic/characterPose'
import { swingProgress } from '../logic/melee'
import { meleeRig } from '../hunt/meleeRig'
import { MINE_ENTRANCE, isUnderground } from '../data/mine'
import { pickProgress } from '../logic/mining'
import { mineRig } from '../mine/mineRig'
import { gunRig, takeKick } from '../guns/gunRig'
import { cameraShoulder } from '../logic/gun'
import { isGrounded, moveSpeed, nextAction, shouldFaceCamera, shownTool } from '../logic/playerMotion'
import { cameraView, followCamera, inMeadowView, orbitOffset, type CameraFollow } from '../logic/cameraFollow'
import { NO_MOVE } from '../logic/joystick'
import { DEFAULT_LOOK } from '../data/characterParts'
import { useFishingStore } from '../stores/fishingStore'
import { useProgressStore } from '../stores/progressStore'
import { usePlaceStore } from '../stores/placeStore'
import { useSessionStore } from '../stores/sessionStore'
import { canSavePlace, normalizePlace, placeMoved, type Place } from '../logic/place'
import { BENCH_SEAT_SHAPE } from './facilities/benchShape'
import { fishingFx } from './fishing/fishingFx'
import { BoatModel } from './boat/BoatModel'
import { ChewChatter } from './ChewChatter'
import { FoodInHand } from './FoodInHand'
import { playerGround } from './playerGround'
import { PlayerModel, type PlayerModelHandle } from './PlayerModel'
import { GunModel } from './tools/GunModel'
import { KnifeModel } from './tools/KnifeModel'
import { PickaxeModel } from './tools/PickaxeModel'

/** 다른 컴포넌트(낚싯줄·같이 하기 등)가 읽는 플레이어 정보. Player가 매 프레임 갱신한다 */
export const playerRig = {
  position: new Vector3(0, 1, 15),
  rodTip: new Vector3(0, 2, 15),
  /** 바라보는 각도, 수평 속도, 벤치에 앉아 있나, 낚싯대 각도·보이나 (같이 하기로 보낸다) */
  facing: 0,
  speed: 0,
  resting: false,
  rodAngle: 0.5,
  rodShown: true,
  /** 카메라가 플레이어 주위를 도는 각도 (미니맵이 이 방향을 위로 그린다) */
  yaw: 0,
  /** 발바닥에서 눈까지 (m, 키에 따라. 총 광선이 카메라 ~ 눈 사이를 건너뛴다) */
  eyeHeight: 1.66,
  /** 지금 1인칭으로 그린다 (scene/guns/FirstPersonView 가 무기를 카메라에 붙인다) */
  firstPerson: false,
}

/** 마우스·드래그 감도 배율: 조준해서 FOV 가 좁을수록 천천히 (은지 sensFov) */
const fovScale = (camera: unknown) => ((camera as PerspectiveCamera).fov ?? AIM_VIEW.baseFov) / AIM_VIEW.baseFov

/** 낚시 시작 시 카메라가 물 쪽으로 돌아가는 속도 */
const FISHING_YAW_SPEED = 4
/** 서 있던 자리를 저장하는 간격(초) */
const PLACE_SAVE_EVERY = 1

/** 낚싯대 기본 각도 (앞으로 살짝 숙임). 음수면 어깨 뒤로 젖혀진다 */
const ROD_REST = 0.5
/** 끝까지 모아 던질 때 뒤로 젖히는 각도 */
const ROD_WINDUP = -1.3
/** 휘두르는 순간: 앞으로 내리치는 시간과 그 뒤 출렁이며 자리 잡는 시간 */
const ROD_WHIP_TIME = 0.14
const ROD_SETTLE_TIME = 0.6

/** 낚시 단계에 맞는 낚싯대 목표 각도 */
function rodAngle(fishing: FishingState | null, now: number): number {
  if (!fishing) return ROD_REST
  switch (fishing.stage) {
    case 'aiming':
      // 누르고 있는 동안 힘이 모일수록 뒤로 젖힌다
      return fishing.holding ? ROD_REST + (ROD_WINDUP - ROD_REST) * castPowerFromHold(fishing.holdTime) : ROD_REST
    case 'waiting': {
      const since = fishingFx.castAt < 0 ? 0 : now - fishingFx.castAt
      if (since < ROD_WHIP_TIME) {
        // 젖힌 자리에서 앞으로 확 내리친다
        return fishingFx.windup + (1.3 - fishingFx.windup) * (since / ROD_WHIP_TIME)
      }
      if (since < ROD_SETTLE_TIME) {
        // 낚싯대 끝이 출렁이다 멈춘다
        const k = (since - ROD_WHIP_TIME) / (ROD_SETTLE_TIME - ROD_WHIP_TIME)
        return 0.7 + 0.6 * (1 - k) * Math.cos(k * Math.PI * 3)
      }
      if (fishing.bite.phase === 'nibble') return 0.78 // 톡톡
      if (fishing.bite.phase === 'bite') return 0.95 // 쑥!
      return 0.7
    }
    case 'fighting': {
      // 텐션이 높을수록 물 쪽으로 휜다. 물고기가 당길 땐 부르르 떤다
      const f = fishing.fight
      const bend = Math.min(f.tension / f.gear.maxTension, 1)
      return ROD_REST + bend * 0.7 + (f.pull.active ? Math.sin(now * 35) * 0.06 : 0)
    }
    case 'done':
      // 낚아 올리면 번쩍 들어 올린다. 줄이 끊기면 사람과 함께 뒤로 벌러덩, 놓치면 축 늘어진다
      if (fishing.result === 'caught') return 0.3
      return fishing.result === 'snapped' ? -1.45 : 1.1
  }
}

/** 휘두르는 동안 칼날을 앞으로 눕히는 각도 (동작 가운데에서 가장 크게) */
const KNIFE_SWING_TILT = 1.1
/** 곡괭이를 내려치는 동안 머리를 앞으로 눕히는 각도 */
const PICK_SWING_TILT = 1.3
/** 눈 높이 (키 대비, 은지 1.65 / 1.8) */
const EYE_RATIO = 0.92
/** 쏜 뒤 이만큼(초) 총을 겨눈 채 카메라 쪽을 본다 */
const GUN_HOLD = 0.6
/** 총을 들어 올리고 내리는 빠르기 */
const GUN_RAISE_SPEED = 12

/** 캡슐 콜라이더 바닥(발바닥) 높이. 모델은 발이 원점이라 이만큼 내린다 */
export const FOOT_Y = -(PLAYER_BODY.halfHeight + PLAYER_BODY.radius)
/**
 * 땅 판정: 몸 가운데에서 공(반지름 GROUND_BALL)을 아래로 밀어 발바닥 아래 GROUND_PROBE 안에 닿는 게 있고 세로 속도가 작으면 땅에 서 있다 (isGrounded).
 * 광선 하나는 상자 모서리에 걸터앉으면 빗나가서 공중 자세에 갇힌다
 */
const GROUND_BALL = 0.35
const GROUND_PROBE = 0.15
/** 수리 연출 카메라로 넘어가고 돌아오는 빠르기 */
const CUTSCENE_CAMERA_SMOOTH = 2.5

/** 조준으로 당겨지던 카메라가 이만큼(m) 안으로 오면 자리를 잡은 것으로 친다 */
const AIM_SETTLED = 0.01

/** 1인칭에서 올려다보는 각도 (rad): 기울기가 클수록 내려다본다. tilt: 조준경으로 들어올 때 맞춘 값 */
function firstTilt(pitch: number, tilt: number): number {
  return Math.max(-AIM_VIEW.firstPitch, Math.min(AIM_VIEW.firstPitch, tilt - pitch))
}

// 매 프레임 new Vector3()를 만들지 않도록 재사용
const moveDir = new Vector3()
const grip = new Vector3()
const lookTarget = new Vector3()
const cutLook = new Vector3()
const camDir = new Vector3()
const muzzleAt = new Vector3()

export function Player() {
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<Group>(null)
  const rod = useRef<Group>(null)
  const rodTip = useRef<Object3D>(null)
  /** 손에 든 칼 (도구 칸 3), 총 (도구 칸 4~7) */
  const knife = useRef<Group>(null)
  const gun = useRef<Group>(null)
  /** 손에 든 곡괭이 (도구 칸 8) */
  const pickaxe = useRef<Group>(null)
  const tool = useSessionStore((s) => s.tool)
  const model = useRef<PlayerModelHandle>(null)
  const boatRef = useRef<Group>(null)
  /** 지난번에 서 있던 자리 (탭을 닫았다 와도 이어서). 처음 그릴 때 한 번만 읽는다 */
  const [start] = useState(() => normalizePlace(usePlaceStore.getState().place, useProgressStore.getState().unlockedZones))
  // 땅 경계는 "이전 자리"를 기준으로 붙잡으므로 처음부터 시작 자리로 둔다
  useState(() => playerRig.position.set(start.x, 1, start.z))
  /** 카메라가 플레이어 주위를 도는 각도 */
  const yaw = useRef(start.yaw)
  /** 카메라 위아래 기울기 (마우스 잠금 중 위아래로 움직여서). 0 = 줌 리그 기본 높이 */
  const pitch = useRef(start.pitch)
  /** 캐릭터가 바라보는 각도 (0 = +z 방향) */
  const facing = useRef(start.facing)
  /** 마지막으로 저장한 자리와 시각 */
  const saved = useRef({ place: start, at: 0 })
  const camera = useThree((s) => s.camera)
  const physics = useRapier()
  const { world, rapier } = physics
  /** 땅 판정용 공 모양 */
  const groundBall = useRef<InstanceType<typeof rapier.Ball> | null>(null)
  /** 카메라가 벽을 뚫지 않게 시선점에서 카메라 쪽으로 쏘는 광선 */
  const camRay = useRef<InstanceType<typeof rapier.Ray> | null>(null)
  /** 마지막으로 움직인 시각 (가까이 당겼을 때 카메라 쪽으로 돌아서기용) */
  const movedAt = useRef(0)
  /**
   * 조준점 지키기 (logic/aimAnchor). scoped: 조준경 때문에 1인칭인가, tilt: 그동안 pitch 에 더하는 올려다보는 각도,
   * aimed·settling: 권총·산탄총 조준을 켜거나 끈 뒤 3인칭 카메라가 자리를 잡는 동안
   */
  const anchor = useRef({ scoped: false, tilt: 0, aimed: false, settling: false })
  /**
   * 카메라: 거리·낮춤·발 높이(점프)·어깨 비킴만 부드럽게 바꾼다 (logic/cameraFollow). 방향(yaw·pitch)은 매 프레임 바로 쓴다.
   * 위치 전체를 늦게 따라가면 가까이 당긴 채 카메라 쪽으로 걸을 때 카메라가 몸을 뚫는다
   */
  const cam = useRef<CameraFollow | null>(null)
  /** 수리 연출 카메라 비율(0 = 보통 카메라, 1 = 연출 자리)과 마지막 연출 카메라 (끝난 뒤 부드럽게 돌아오도록 기억한다) */
  const cut = useRef<{ blend: number; camera: RepairPlan['camera'] | null }>({ blend: 0, camera: null })
  const look = useProgressStore((s) => s.look) ?? DEFAULT_LOOK
  const pickTier = useProgressStore((s) => s.pickTier)
  /** 총을 겨눈 정도 (0 내림 ~ 1 겨눔) */
  const gunRaise = useRef(0)
  /** 먹고 있는 요리 (손에 든 음식과 "아구작 냠냠") */
  const eating = useSessionStore((s) => s.playerAction.eat)
  const food = useRef<Group>(null)

  // 탐험 중 카메라 회전: 마우스가 잠겨 있으면 움직이는 만큼(감도). 아니면(터치 등) 캔버스를 한 손가락으로 끈 만큼 (매 프레임 아래에서)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      // 돌아다닐 때와 벤치에 앉아 쉴 때, 배 탈 때 시점을 돌릴 수 있다
      const mode = useSessionStore.getState().mode
      if ((mode !== 'explore' && mode !== 'rest' && mode !== 'boat') || !isPointerLocked()) return
      const { lookSensitivity, invertY } = useSettingsStore.getState()
      // 조준경으로 당겨 보면 그만큼 천천히 돈다 (은지 sensFov)
      const next = applyMouseLook({ yaw: yaw.current, pitch: pitch.current }, e.movementX, e.movementY, lookSensitivity * fovScale(camera), invertY)
      yaw.current = next.yaw
      pitch.current = next.pitch
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [camera])

  /**
   * 지금 자리 (저장용). 몸의 실제 상태로 정한다: 배 위(키네마틱)·순간이동 직전·바다 위면 없다.
   * 그래서 E 를 누른 뒤 첫 프레임 전에 탭을 닫아도 선착장이, 타는 중 새로고침하면 출발한 선착장이 남는다
   */
  const currentPlace = (): Place | null => {
    const rb = body.current
    if (!rb) return null
    const p = rb.translation()
    const session = useSessionStore.getState()
    if (!canSavePlace(p.x, p.z, rb.isDynamic(), session.teleport !== null)) return null
    // 광산 안(땅속)은 자리에 높이가 없어 저장할 수 없다: 입구 앞을 저장한다 (다시 들어오면 입구 앞에서 시작)
    const [px, pz] = isUnderground(p.y) ? MINE_ENTRANCE.out : [p.x, p.z]
    return { x: px, z: pz, facing: facing.current, yaw: yaw.current, pitch: pitch.current, zoom: session.zoom, meadowZoom: session.meadowZoom, resting: session.mode === 'rest' }
  }
  // 탭을 숨기거나 닫을 때 바로 저장한다 (폰은 백그라운드 탭을 언제든 없앨 수 있다)
  useEffect(() => {
    const flush = () => {
      const place = currentPlace()
      if (place) usePlaceStore.getState().savePlace(place)
    }
    const onVisibility = () => document.hidden && flush()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
    }
  }, [])

  useFrame(({ clock, camera: frameCamera }, delta) => {
    // 서 있던 자리는 1초에 한 번, 움직였을 때만 저장한다
    if (clock.elapsedTime - saved.current.at > PLACE_SAVE_EVERY) {
      saved.current.at = clock.elapsedTime
      const place = currentPlace()
      if (place && placeMoved(saved.current.place, place)) {
        saved.current.place = place
        usePlaceStore.getState().savePlace(place)
      }
    }

    // 쓰러진 뒤 진료소로 옮기기
    const teleport = useSessionStore.getState().teleport
    if (teleport && body.current) {
      // 배 타던 중이면(순간이동이 배를 끝낸다) 물리로 돌린 뒤 옮긴다
      if (body.current.bodyType() !== rapier.RigidBodyType.Dynamic) body.current.setBodyType(rapier.RigidBodyType.Dynamic, true)
      // 높이가 없으면 지상(1), 있으면 그 높이 (광산 안)
      body.current.setTranslation({ x: teleport[0], y: teleport[2] ?? 1, z: teleport[1] }, true)
      body.current.setLinvel({ x: 0, y: 0, z: 0 }, true)
      // 카메라도 바로 옮긴다 (부드럽게 따라가면 광산처럼 높이가 크게 바뀔 때 땅속을 미끄러져 지나간다)
      cam.current = null
      useSessionStore.getState().clearTeleport()
    }

    const rb = body.current
    if (!rb) return
    const mode = useSessionStore.getState().mode
    const spot = useFishingStore.getState().spot

    // 0-a) 배 타기: 몸을 물리에서 빼고(키네마틱) 뱃길을 따라 옮긴다. 도착하면 선착장에 내려 주고 물리로 돌린다
    //      모드가 아니라 배 상태로 본다 (타는 중 방 연결이 끊겨 로비가 떠도 배는 끝까지 가서 내려 준다)
    const ride = useSessionStore.getState().boat
    let boatAt: { x: number; y: number; z: number; heading: number } | null = null
    if (ride) {
      const progress = boatProgress(performance.now() / 1000 - ride.startedAt)
      if (progress >= 1) {
        const to = BOAT_ARRIVE[boatDestination(ride.dir)]
        rb.setBodyType(rapier.RigidBodyType.Dynamic, true)
        rb.setTranslation({ x: to.x, y: 1, z: to.z }, true)
        rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
        playerRig.position.set(to.x, 1, to.z)
        facing.current = to.facing
        useSessionStore.getState().endBoat()
        // 도착하면 바로 저장한다
        const place = currentPlace()
        if (place) {
          saved.current.place = place
          usePlaceStore.getState().savePlace(place)
        }
      } else {
        const pose = boatPose(ride.dir, progress)
        const waterY = WATER_Y + waveHeight(pose.x, pose.z, clock.elapsedTime)
        if (rb.bodyType() !== rapier.RigidBodyType.KinematicPositionBased) {
          // 탄 첫 프레임: 아직 선착장에 서 있는 자리를 저장한다 (타는 중 새로고침하면 여기서 시작)
          const place = currentPlace()
          if (place) {
            saved.current.place = place
            usePlaceStore.getState().savePlace(place)
          }
          rb.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true)
        }
        boatAt = { x: pose.x, y: waterY + BOAT_FLOOR - FOOT_Y, z: pose.z, heading: pose.heading }
        rb.setNextKinematicTranslation({ x: boatAt.x, y: boatAt.y, z: boatAt.z })
      }
    } else if (rb.bodyType() !== rapier.RigidBodyType.Dynamic) {
      // 배 상태가 도착 전에 지워졌으면(판 초기화 등) 물리로 돌린다
      rb.setBodyType(rapier.RigidBodyType.Dynamic, true)
    }

    // 0) 낚시 중엔 카메라를 플레이어 뒤로 돌려 물 쪽(찌가 떨어지는 곳)이 보이게 한다.
    //    탐험으로 돌아오면 이 값에서 이어서 마우스로 자유롭게 돌릴 수 있다
    if (mode === 'fishing' && spot) {
      const target = yawForFacing(spot.facing)
      yaw.current += shortestAngleDelta(yaw.current, target) * (1 - Math.exp(-delta * FISHING_YAW_SPEED))
      // 기울기도 기본 높이로 되돌려 찌가 늘 같은 자리에 보이게
      pitch.current *= Math.exp(-delta * MOUSE_LOOK.pitchResetSpeed)
    }

    // 0-1) 캔버스 드래그(잠금 없는 마우스·한 손가락)로 좌우로 돌리고 위아래로 기울인다. 탐험·쉬기·배 타기가 아닐 때 끈 건 버린다
    const drag = takeDrag()
    if ((mode === 'explore' || mode === 'rest' || mode === 'boat') && !isPointerLocked() && (drag.dx !== 0 || drag.dy !== 0)) {
      const next = applyMouseLook({ yaw: yaw.current, pitch: pitch.current }, drag.dx, drag.dy, MOUSE_LOOK.dragSensitivity * fovScale(camera), useSettingsStore.getState().invertY)
      yaw.current = next.yaw
      pitch.current = next.pitch
    }

    // 0-2) 총 반동: 총구가 들리듯 위를 본다 (기울기가 작을수록 고개를 든다)
    const kick = takeKick()
    if (kick > 0) pitch.current = Math.max(MOUSE_LOOK.minPitch, pitch.current - kick)

    // 1) WASD·조이스틱 → 카메라 기준 이동 방향 (조이스틱은 민 만큼 천천히 걷는다)
    const move = mode === 'explore' ? readMoveInput() : NO_MOVE
    const { forward, right } = move
    let sin = Math.sin(yaw.current)
    let cos = Math.cos(yaw.current)
    moveDir.set(-sin * forward + cos * right, 0, -cos * forward - sin * right)
    if (moveDir.lengthSq() > 0) moveDir.normalize().multiplyScalar(move.scale)

    const velocity = rb.linvel()
    // 애니메이션용: 지난 스텝에 실제로 움직인 수평 속도 (벽에 막히면 0에 가깝다)
    const speed = Math.hypot(velocity.x, velocity.z)

    // 1-1) 동작 상태(감정 표현·점프) 갱신. 땅 판정: 발바닥 바로 아래에 땅이 있고 뛰어오르는 중이 아니다
    const now = clock.elapsedTime
    const sprint = isSprintHeld() || move.sprint
    const t = rb.translation()
    const ball = (groundBall.current ??= new rapier.Ball(GROUND_BALL))
    const hit = world.castShape(t, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -1, z: 0 }, ball, 0, -FOOT_Y - GROUND_BALL + GROUND_PROBE, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, rb)
    const grounded = isGrounded(hit !== null, velocity.y, boatAt !== null)
    playerGround.grounded = grounded
    const session = useSessionStore.getState()
    const prevAction = session.playerAction
    const action = nextAction(
      prevAction,
      { moving: moveDir.lengthSq() > 0, sprint, ...takeActionPresses(), grounded, mode, now },
      (id) => model.current?.emoteLength(id) ?? 1,
    )
    if (action !== prevAction) session.setPlayerAction(action)

    // 속도를 직접 정해 준다. y(중력에 의한 낙하)는 물리 엔진 값을 그대로 두고, 막 뛰어올랐으면 위로 찬다
    const jumped = action.airborne && action.jumpAt !== prevAction.jumpAt
    const vy = jumped ? MOVE.jumpSpeed : velocity.y
    if (action.emote === 'roll') {
      // 구르기 클립은 제자리에서 구른다. 몸을 바라보는 쪽으로 밀어서 앞으로 굴러 나가게 한다
      rb.setLinvel({ x: Math.sin(facing.current) * MOVE.rollSpeed, y: vy, z: Math.cos(facing.current) * MOVE.rollSpeed }, true)
    } else {
      const v = moveSpeed(sprint)
      rb.setLinvel({ x: moveDir.x * v, y: vy, z: moveDir.z * v }, true)
    }

    // 벤치에서 쉬는 동안엔 앉는 자리에 고정하고 바다를 본다
    if (mode === 'rest') {
      const [sx, sz] = BENCH_SEAT.position
      rb.setTranslation({ x: sx, y: rb.translation().y, z: sz }, true)
      rb.setLinvel({ x: 0, y: velocity.y, z: 0 }, true)
    }

    // 2) 땅(섬·초원·선착장) 밖으로 못 나가게 가장자리에서 붙잡는다 (이전 자리가 있던 땅의 경계로). 배 위면 배 자리
    const p = rb.translation()
    let x: number
    let z: number
    let y = p.y
    if (boatAt) {
      x = boatAt.x
      z = boatAt.z
      y = boatAt.y
    } else {
      // 광산 안은 벽이 막는다: 땅 가장자리로 붙잡지 않는다 (용암 굴은 초원 사각형 밖까지 뻗어 있어서, 붙잡으면 방 한가운데서 보이지 않는 벽에 막힌다)
      const held = isUnderground(p.y) ? p : clampToLand(playerRig.position, p)
      x = held.x
      z = held.z
      if (x !== p.x || z !== p.z) rb.setTranslation({ x, y: p.y, z }, true)
    }
    playerRig.position.set(x, y, z)

    // 2-1) 카메라 거리: 초원·무기를 들면 가까이 낮게 (logic/cameraFollow). 휠이 어느 줌을 바꿀지 알려 준다 (바뀔 때만)
    const inMeadow = inMeadowView(x)
    if (inMeadow !== session.inMeadow) session.setInMeadow(inMeadow)
    const camView = cameraView({ inMeadow, mode, tool: session.tool, zoom: session.zoom, meadowZoom: session.meadowZoom, aiming: gunRig.aiming })

    // 3) 바라보는 방향: 낚시 중엔 물 쪽, 아니면 이동 방향
    const gunUp = mode === 'explore' && isGun(session.tool) && gunRig.gun === session.tool && (gunRig.aiming || performance.now() / 1000 - gunRig.firedAt < GUN_HOLD)
    // 1인칭 (V, 또는 조준경 총으로 조준하는 동안): 내 몸을 숨기고 카메라를 눈높이에, 몸은 보는 쪽을 본다
    const firstView = isFirstPerson(session.view, mode, gunRig.optic !== null)
    playerRig.firstPerson = firstView
    playerRig.eyeHeight = CHARACTER_BASE_HEIGHT * look.height * EYE_RATIO
    // 3-0) 조준경을 보려고 1인칭이 되거나 3인칭으로 돌아올 때: 화면 가운데가 닿던 점을 바뀐 카메라로도 보게 yaw·pitch 를 다시 푼다
    //      (3인칭은 어깨 너머에서 내려다보고 1인칭은 눈에서 봐서, 그대로 두면 조준 전에 겨눈 곳과 다른 곳을 본다)
    const an = anchor.current
    const height = CHARACTER_BASE_HEIGHT * look.height
    const eyeAt = { x, y: y + FOOT_Y + playerRig.eyeHeight, z }
    const scoped = firstView && session.view !== 'first'
    if (scoped !== an.scoped) {
      an.scoped = scoped
      const rig = cam.current
      if (scoped && rig) {
        const s = solveFirst(eyeAt, aimPoint(physics, thirdAimRay(x, rig.feetY, z, yaw.current, pitch.current, rig, height)), yaw.current)
        yaw.current = s.yaw
        an.tilt = s.tilt + pitch.current
      } else if (!scoped && firstView) {
        // V 로 1인칭을 골랐다: 보던 높이 그대로
        pitch.current = clampPitch(pitch.current - an.tilt)
        an.tilt = 0
      } else if (!scoped && rig) {
        const s = solveThird(x, rig.feetY, z, aimPoint(physics, firstAimRay(eyeAt, yaw.current, firstTilt(pitch.current, an.tilt))), yaw.current, rig, height)
        yaw.current = s.yaw
        pitch.current = s.pitch
        an.tilt = 0
      } else {
        an.tilt = 0
      }
      sin = Math.sin(yaw.current)
      cos = Math.cos(yaw.current)
    }
    if (boatAt) {
      facing.current = boatAt.heading
    } else if (mode === 'fishing' && spot) {
      const [fx, fz] = spot.facing
      facing.current = Math.atan2(fx, fz)
    } else if (mode === 'rest') {
      facing.current = BENCH_SEAT.facing
    } else if (mode === 'cutscene' && session.cooking) {
      // 요리 연출 중엔 가게를 바라본다
      facing.current = Math.atan2(COOK_SCENE.site[0] - x, COOK_SCENE.site[1] - z)
    } else if (mode === 'cutscene' && session.cutscene && session.cutscene.zoneId !== 'beach') {
      // 연출 중엔 고치는 곳을 바라보며 구경한다
      const [sx, sz] = REPAIR_PLANS[session.cutscene.zoneId].site
      facing.current = Math.atan2(sx - x, sz - z)
    } else if (mode === 'explore' && swingProgress(meleeRig.swing, now) >= 0) {
      // 휘두르는 동안엔 휘두른 쪽(그때 카메라가 보던 쪽)을 본다
      facing.current = meleeRig.yaw + Math.PI
    } else if (mode === 'explore' && pickProgress(mineRig.swing, now) >= 0) {
      // 곡괭이질하는 동안엔 광맥 쪽을 본다
      facing.current = mineRig.facing
    } else if (gunUp || (firstView && mode === 'explore')) {
      // 총을 겨누는 동안(조준·막 쏨)엔 카메라가 보는 쪽 (총알이 나가는 쪽)
      facing.current = yaw.current + Math.PI
    } else if (moveDir.lengthSq() > 0) {
      facing.current = Math.atan2(moveDir.x, moveDir.z)
    }
    // 가까이 당긴 채 멈춰 있으면 얼굴이 보이게 카메라 쪽으로 천천히 돌아선다 (카메라는 그대로)
    // 곡괭이질하는 동안과 곡괭이를 들고 광맥 앞에 선 동안은 멈춘 것으로 치지 않는다 (칠 때마다 광맥 ↔ 카메라 쪽으로 돌아서지 않게)
    const mining = pickProgress(mineRig.swing, now) >= 0 || (session.tool === 'pickaxe' && (session.nearby?.kind === 'ore' || session.nearby?.kind === 'mineWall'))
    if (mode !== 'explore' || moveDir.lengthSq() > 0 || mining) movedAt.current = now
    if (shouldFaceCamera(mode, camView.distance, now - movedAt.current, action)) {
      facing.current += shortestAngleDelta(facing.current, yaw.current) * (1 - Math.exp(-delta * CAMERA_ZOOM.faceTurnSpeed))
    }
    if (visual.current) {
      visual.current.rotation.y = facing.current
      visual.current.visible = !firstView
    }
    if (boatRef.current) boatRef.current.visible = boatAt !== null
    playerRig.facing = facing.current
    playerRig.yaw = yaw.current
    playerRig.speed = speed
    playerRig.resting = mode === 'rest' || boatAt !== null

    // 4) 낚싯대 각도: 젖혔다가 휘두르고, 줄다리기 땐 텐션만큼 휜다
    const fishing = useFishingStore.getState().state
    if (rod.current) {
      const target = rodAngle(fishing, clock.elapsedTime)
      // 휘두르는 순간은 빠르게, 그 밖에는 부드럽게 따라간다
      const swinging = fishing?.stage === 'waiting' && clock.elapsedTime - fishingFx.castAt < ROD_WHIP_TIME
      rod.current.rotation.x = swinging ? target : rod.current.rotation.x + (target - rod.current.rotation.x) * (1 - Math.exp(-delta * 12))
      if (fishing?.stage === 'aiming') fishingFx.windup = rod.current.rotation.x

      // 5) 캐릭터 애니메이션: 팔 높이는 낚싯대 각도를 따라가고, 낚싯대는 손에 붙인다
      // 낚시 중이 아니면 서 있거나 걸을 때만 보인다 (앉기·감정 표현·점프 중엔 몸을 뚫고, 가까운 줌에선 화면을 가린다)
      // 배 위에서 큰 지도를 봐도 앉은 채로 낚싯대를 숨긴다. 도구 칸에서 다른 도구를 들면 그 도구만 보인다
      const held = shownTool(boatAt ? 'boat' : mode, camView.distance, action, session.tool)
      rod.current.visible = held === 'rod'
      if (knife.current) knife.current.visible = held === 'knife'
      if (gun.current) gun.current.visible = isGun(held)
      if (pickaxe.current) pickaxe.current.visible = held === 'pickaxe'
      playerRig.rodAngle = rod.current.rotation.x
      playerRig.rodShown = rod.current.visible
      const m = model.current
      if (m && visual.current) {
        // 골반은 벤치·배 가로대에 붙인다(앉기·일어나기 중엔 진행만큼). 몸이 앉는 자리에 고정되므로 모델 기준 좌표가 곧 벤치 기준 좌표다
        // 캐릭터는 동작 상태와 속도로만 그린다 (다른 사람 캐릭터도 같은 값으로 그릴 수 있게)
        const seated = mode === 'rest' || boatAt !== null
        m.update(delta, now, fishingLook(fishing), action, speed, rod.current.rotation.x, seated, boatAt ? BOAT_SEAT_SHAPE : BENCH_SEAT_SHAPE)
        const swingAt = swingProgress(meleeRig.swing, now)
        if (swingAt >= 0 && meleeRig.swing) m.swing(swingArm(meleeRig.swing.kind, swingAt))
        // 곡괭이질은 칼 베기 팔 동작을 (data/mine PICK 시간으로)
        const pickAt = pickProgress(mineRig.swing, now)
        if (pickAt >= 0) m.swing(swingArm('knife', pickAt))
        // 총을 겨누면 오른팔을 앞으로 든다 (총은 손에 붙어 함께 올라간다)
        gunRaise.current += (Number(gunUp && isGun(held)) - gunRaise.current) * (1 - Math.exp(-delta * GUN_RAISE_SPEED))
        if (gunRaise.current > 1e-3) m.swing(gunArm(gunRaise.current))
        visual.current.updateWorldMatrix(true, false)
        m.gripPosition(grip)
        rod.current.position.copy(visual.current.worldToLocal(grip))
        // 칼도 같은 손에, 낚싯대처럼 앞으로 살짝 숙여 든다. 휘두르는 동안엔 칼날을 앞으로 눕힌다
        if (knife.current) {
          knife.current.position.copy(rod.current.position)
          knife.current.rotation.x = rod.current.rotation.x + (swingAt >= 0 ? KNIFE_SWING_TILT * Math.sin(Math.PI * swingAt) : 0)
        }
        // 곡괭이도 같은 손에. 내려치는 동안 머리를 앞으로 눕힌다
        if (pickaxe.current) {
          pickaxe.current.position.copy(rod.current.position)
          pickaxe.current.rotation.x = rod.current.rotation.x + (pickAt >= 0 ? PICK_SWING_TILT * Math.sin(Math.PI * pickAt) : 0)
        }
        // 총도 같은 손에 (총열이 앞을 본다). 총구 자리를 쏘기(궤적·불꽃)에 알려 준다
        gunRig.muzzle = null
        if (gun.current) {
          gun.current.position.copy(rod.current.position)
          const muzzle = gun.current.visible ? (gun.current.children[0]?.userData.muzzle as Object3D | undefined) : undefined
          if (muzzle) gunRig.muzzle = muzzle.getWorldPosition(muzzleAt)
        }
        // 먹는 음식도 같은 손에 든다
        if (food.current) food.current.position.copy(grip)
      }
    }
    rodTip.current?.getWorldPosition(playerRig.rodTip)

    // 5-1) 조준하면 FOV 를 좁힌다 (배율 조준경은 그 배율만큼). 놓으면 돌아온다
    const fovTo = gunRig.aiming && gunRig.gun ? aimFov(gunRig.gun, gunRig.optic) : AIM_VIEW.baseFov
    const lens = frameCamera as PerspectiveCamera
    if (Math.abs(lens.fov - fovTo) > 0.01) {
      lens.fov += (fovTo - lens.fov) * Math.min(1, delta * AIM_VIEW.fovSpeed)
      lens.updateProjectionMatrix()
    }

    // 5-2) 1인칭: 눈높이에서 보는 쪽을 본다 (기울기가 클수록 내려다본다. 3인칭과 같은 손맛)
    if (firstView) {
      const e = firstTilt(pitch.current, an.tilt)
      an.settling = false
      an.aimed = gunRig.aiming
      camera.position.set(x, y + FOOT_Y + playerRig.eyeHeight, z)
      lookTarget.set(x - sin * Math.cos(e), camera.position.y + Math.sin(e), z - cos * Math.cos(e))
      camera.lookAt(lookTarget)
      return
    }

    // 6) 3인칭 카메라: 가까이 당길수록 얼굴 높이로 내려와 얼굴을 본다. 초원·무기를 들면 가까이 낮게 (cameraView).
    //    수평 위치는 플레이어에 바로 붙이고, 방향(마우스로 돌린 yaw·pitch)도 바로 쓴다. 거리·낮춤·발 높이(점프)·어깨만 부드럽게 따라간다.
    //    총을 들면 오른쪽 어깨 너머로 비키고(조준점이 몸에 겹치지 않게), 조준하면 가까이(1.9m) 당긴다 (은지 AIM_DIST·SHOULDER)
    //    조준을 켜거나 끄면 카메라가 당겨지거나 물러나는 동안 조준선이 같은 점에 머물게 한다 (그대로 두면 당겨지면서 위를 본다)
    const gunHeld = mode === 'explore' && isGun(session.tool)
    if (gunHeld && gunRig.aiming !== an.aimed) an.settling = true
    if (!gunHeld) an.settling = false
    an.aimed = gunRig.aiming
    const before = an.settling && cam.current ? aimPoint(physics, thirdAimRay(x, cam.current.feetY, z, yaw.current, pitch.current, cam.current, height)) : null
    const c = (cam.current = followCamera(cam.current, { distance: camView.distance, low: camView.low, feetY: y + FOOT_Y, shoulder: cameraShoulder(mode, session.tool) }, delta))
    if (before) {
      const s = solveThird(x, c.feetY, z, before, yaw.current, c, height)
      yaw.current = s.yaw
      pitch.current = s.pitch
      sin = Math.sin(yaw.current)
      cos = Math.cos(yaw.current)
      if (Math.abs(c.distance - camView.distance) < AIM_SETTLED) an.settling = false
    }
    const orbit = orbitOffset(yaw.current, pitch.current, c.distance, c.low, CHARACTER_BASE_HEIGHT * look.height)
    camera.position.set(x + orbit.x, c.feetY + orbit.y, z + orbit.z)
    lookTarget.set(x, c.feetY + orbit.lookAtY, z)
    if (c.shoulder > 1e-3) {
      const sx = cos * c.shoulder
      const sz = -sin * c.shoulder
      camera.position.set(camera.position.x + sx, camera.position.y, camera.position.z + sz)
      lookTarget.x += sx
      lookTarget.z += sz
    }

    // 6-1) 초원(은지 집·마을)에선 카메라가 천장·벽을 뚫지 않게: 실내면 천장 아래로 낮추고,
    //      시선점에서 카메라 쪽 광선이 고정 충돌체(벽·건물)에 닿으면 그 앞으로 당긴다 (내 몸·감지 상자는 빼고)
    if (x >= MEADOW_RECT.x0 && x <= MEADOW_RECT.x1 && z >= MEADOW_RECT.z0 && z <= MEADOW_RECT.z1) {
      const [lx, lz] = toMeadowLocal(x, z)
      camera.position.setY(underCeiling(camera.position.y, indoorCeiling(ROOMS, lx, lz, WALL_H)))
      camDir.subVectors(camera.position, lookTarget)
      const dist = camDir.length()
      if (dist > 1e-3) {
        camDir.divideScalar(dist)
        const ray = (camRay.current ??= new rapier.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }))
        ray.origin = { x: lookTarget.x, y: lookTarget.y, z: lookTarget.z }
        ray.dir = { x: camDir.x, y: camDir.y, z: camDir.z }
        const wall = world.castRay(ray, dist, true, rapier.QueryFilterFlags.ONLY_FIXED | rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, rb)
        const fit = fitDistance(dist, wall ? wall.timeOfImpact : null)
        if (fit < dist) camera.position.copy(lookTarget).addScaledVector(camDir, fit)
      }
    }

    // 7) 수리 연출 중엔 연출 자리를 비추는 카메라로 옮겨 가고, 끝나면 부드럽게 돌아온다
    const cs = session.cutscene
    const cutZone = mode === 'cutscene' && cs && cs.zoneId !== 'beach' ? cs.zoneId : null
    const cooking = mode === 'cutscene' && session.cooking !== null
    if (cutZone) cut.current.camera = REPAIR_PLANS[cutZone].camera
    else if (cooking) cut.current.camera = COOK_SCENE.camera
    cut.current.blend += (Number(cutZone !== null || cooking) - cut.current.blend) * (1 - Math.exp(-delta * CUTSCENE_CAMERA_SMOOTH))
    const shot = cut.current.camera
    if (shot && cut.current.blend > 1e-3) {
      const b = cut.current.blend
      camera.position.lerp(cutLook.fromArray(shot.position), b)
      lookTarget.lerp(cutLook.fromArray(shot.lookAt), b)
    }
    camera.lookAt(lookTarget)
  })

  return (
    // dynamic 물체지만 회전은 막아서 넘어지지 않게 한다
    <RigidBody ref={body} colliders={false} position={[start.x, 2, start.z]} enabledRotations={[false, false, false]}>
      <CapsuleCollider args={[PLAYER_BODY.halfHeight, PLAYER_BODY.radius]} />
      <group ref={visual}>
        {/* 타고 가는 배. 원점이 물 높이라 발(FOOT_Y)에서 배 바닥만큼 내린다 */}
        <group ref={boatRef} position={[0, FOOT_Y - BOAT_FLOOR, 0]} visible={false}>
          <BoatModel />
        </group>
        <group position={[0, FOOT_Y, 0]}>
          <PlayerModel ref={model} look={look} />
        </group>
        {/* 낚싯대: 그룹을 x축으로 기울이면 앞(+z)으로 숙여진다. 위치는 매 프레임 손으로 옮긴다 (모델을 받기 전엔 이 자리) */}
        <group ref={rod} position={[-0.35, 0.1, 0.2]}>
          {/* 손잡이가 주먹 아래로 조금 나오게 */}
          <mesh position={[0, 0.85, 0]} castShadow>
            <cylinderGeometry args={[0.015, 0.035, 2.3]} />
            <meshStandardMaterial color="#6d4c41" />
          </mesh>
          <object3D ref={rodTip} position={[0, 2, 0]} />
        </group>
        <group ref={knife} visible={false}>
          <KnifeModel />
        </group>
        <group ref={pickaxe} visible={false}>
          <PickaxeModel tier={pickTier} />
        </group>
        {isGun(tool) && (
          <group ref={gun} visible={false}>
            <GunModel id={tool} />
          </group>
        )}
        {eating && (
          <>
            <group ref={food}>
              <FoodInHand dish={eating} />
            </group>
            <ChewChatter />
          </>
        )}
      </group>
    </RigidBody>
  )
}
