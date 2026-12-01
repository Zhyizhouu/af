import type * as THREE from 'three';
import { easeIn, easeOut, type Tw } from './tween';

export interface StampHome {
  x: number;
  z: number;
  ry: number;
}

export interface StampDeps {
  stamp: THREE.Object3D;
  tw: Tw;
  isDead: () => boolean;
  target: { x: number; z: number };
  calendarRy: number;
  home: () => StampHome;
  padTop: number;
  blotterTop: number;
  onPress: () => void;
}

/** Lift, travel to the row, press, return and settle. Stops early once the scene is dead. */
export async function runStamp(d: StampDeps): Promise<void> {
  const { stamp: s, tw } = d;
  const up = d.padTop + 0.9;
  await tw(s.position, { y: up }, 200);
  if (d.isDead()) return;
  void tw(s.rotation, { y: d.calendarRy }, 320);
  await tw(s.position, { x: d.target.x, z: d.target.z }, 340);
  if (d.isDead()) return;
  await tw(s.position, { y: d.blotterTop }, 150, easeIn);
  if (d.isDead()) return;
  d.onPress();
  await tw({ v: 0 }, { v: 1 }, 170);
  if (d.isDead()) return;
  await tw(s.position, { y: up }, 180);
  if (d.isDead()) return;
  const home = d.home();
  void tw(s.rotation, { y: home.ry }, 320);
  await tw(s.position, { x: home.x, z: home.z }, 340);
  if (d.isDead()) return;
  await tw(s.position, { y: d.padTop }, 200, easeOut);
}

export function resetStamp(s: THREE.Object3D, home: StampHome, padTop: number): void {
  s.position.set(home.x, padTop, home.z);
  s.rotation.y = home.ry;
}
