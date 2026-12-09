import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { live, now, store } from '../store'
import { CAMERA, DOOR } from './config'

const look = CAMERA.target.clone()
const goal = new THREE.Vector3()
const lookGoal = new THREE.Vector3()
const through = new THREE.Vector3()
const deep = new THREE.Vector3()
let leaveFrom: THREE.Vector3 | null = null

/** Gentle mouse parallax; on "Take me home", dolly through the door. */
export function CameraRig() {
  useFrame(({ camera, pointer, size }, dt) => {
    const { phase, reduced } = store.get()
    // keep the balloons and the door in frame on narrow screens
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / size.height
    const needed = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(31)) / aspect))
    const fov = THREE.MathUtils.clamp(Math.max(CAMERA.fov, needed), CAMERA.fov, 70)
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    // intro: start close on the balloons, pull back to reveal the door
    const ik = reduced ? 1 : THREE.MathUtils.clamp((now() - live.introAt) / 2.6, 0, 1)
    const reveal = (1 - ik) * (1 - ik) * (1 - ik)
    if (phase === 'leaving') {
      // walk all the way through the door: ease in, commit, and be inside the light when the page turns
      const k = Math.min(1, (now() - live.leaveAt) / 2.3)
      const e = k * k * k * (k * (k * 6 - 15) + 10)
      if (!leaveFrom) leaveFrom = camera.position.clone()
      through.copy(DOOR.center).setZ(DOOR.pos.z + 0.7) // stop at the threshold: the light fills the frame
      deep.copy(DOOR.center).setZ(DOOR.pos.z - 20)
      goal.lerpVectors(leaveFrom, through, e)
      lookGoal.copy(look).lerp(deep, Math.min(1, e * 2.2))
      camera.position.copy(goal)
      look.copy(lookGoal)
    } else {
      const amt = reduced ? 0.15 : 0.55
      goal.set(CAMERA.pos.x - 1.2 * reveal + pointer.x * amt, CAMERA.pos.y - 0.3 * reveal + pointer.y * amt * 0.5, CAMERA.pos.z - 2.6 * reveal)
      if (ik < 1) camera.position.copy(goal)
      camera.position.x = THREE.MathUtils.damp(camera.position.x, goal.x, 2, dt)
      camera.position.y = THREE.MathUtils.damp(camera.position.y, goal.y, 2, dt)
      camera.position.z = THREE.MathUtils.damp(camera.position.z, goal.z, 2, dt)
      look.lerp(CAMERA.target, 0.05)
    }
    camera.lookAt(look)
  })
  return null
}
