// The shape of the land, for everything that has to stand, roll, drip or cast a shadow on it. Flat until a map says otherwise.
import { Vector3 as V3, Quaternion as Q } from 'three';
const UP = new V3(0, 1, 0), n = new V3();
export const ground = {
  view: null, map: null,                                              // see src/forest.js
  at: (x, z) => ground.map ? ground.map.height(x, z) : 0, // height of the ground
  normal: (x, z, out) => ground.map ? ground.map.normal(x, z, out) : out.set(0, 1, 0),
  tilt: (x, z, out) => ground.map ? out.setFromUnitVectors(UP, ground.map.normal(x, z, n)) : out.identity(), // turns a flat thing to lie on the slope
};
