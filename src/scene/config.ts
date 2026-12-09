import { Vector3 } from 'three'

/** Portrait screens get a tighter, taller composition (decided once at load). */
export const PORTRAIT = typeof window !== 'undefined' && window.innerWidth / window.innerHeight < 0.85

/** Door stands in the shallows, deep right. Opening is measured from its base (pos.y). */
export const DOOR = {
  pos: PORTRAIT ? new Vector3(2.3, 0, -12.5) : new Vector3(6, 0, -12.5),
  width: 2.9,
  height: 4.3,
  get center() {
    return new Vector3(this.pos.x, this.pos.y + this.height * 0.5, this.pos.z)
  },
}

export const BALLOONS = PORTRAIT
  ? [
      { char: '4', home: [-1.3, 1.35, 0.2] as [number, number, number] },
      { char: '0', home: [-0.05, 1.6, -0.1] as [number, number, number] },
      { char: '4', home: [1.2, 1.3, 0.25] as [number, number, number] },
    ]
  : [
      { char: '4', home: [-2.7, 1.55, 0.2] as [number, number, number] },
      { char: '0', home: [-1.15, 1.75, -0.1] as [number, number, number] },
      { char: '4', home: [0.4, 1.5, 0.25] as [number, number, number] },
    ]

export const BALLOON_SCALE = PORTRAIT ? 2.35 : 2.6

export const CAMERA = PORTRAIT
  ? { pos: new Vector3(0.3, 3.6, 8.2), target: new Vector3(0.6, 1.3, -6), fov: 62 }
  : { pos: new Vector3(0, 2.0, 7.2), target: new Vector3(1.1, 1.6, -6), fov: 40 }
