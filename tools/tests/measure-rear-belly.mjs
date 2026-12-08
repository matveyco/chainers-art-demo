// The bear's belly sore counts only while it rears (mobs.js WEAK_ON_REAR): standing, a shot at belly height
// is a body hit from every side; in the slam wind-up (rear 1, the art hand-off's pose) the reared belly faces
// the player and a level shot at chest height scores weak.
// Run: node --import ./tools/tests/lib/register.mjs tools/tests/measure-rear-belly.mjs
import { makeMobs } from './lib/fake-world.mjs';

const { mobs } = await makeMobs();
const mob = mobs.spawn('bear', 0, 0, { yaw: 0, scale: 1 });
mob.spawnT = 0;
mob.model.setLocalScale(mob.sc, mob.sc, mob.sc);
const scan = (label) => {
  const counts = {};
  // a grid of level rays from 8 m in front of the bear (it faces +Z), 1 m to 2.6 m high
  for (let y = 0.6; y <= 2.6; y += 0.05) {
    for (let x = -0.6; x <= 0.6; x += 0.05) {
      const hit = mobs.rayHit(x, y, 8, 0, 0, -1, 20, 0);
      const zone = hit ? hit.zone : 'miss';
      counts[zone] = (counts[zone] || 0) + 1;
    }
  }
  console.log(label.padEnd(10), JSON.stringify(counts));
  return counts;
};
const pose = (rear) => {
  mob.rear = rear;
  mob.state = rear > 0 ? 'windup' : 'chase';
  mob.atk = rear > 0 ? mob.def.attacks[0] : null;
  for (let i = 0; i < 40; i++) mobs._pose(mob, 1 / 60);
  // new frame: the hit volumes re-read their nodes' transforms
  mobs.stamp++;
};
pose(0);
const standing = scan('standing');
pose(1);
const reared = scan('reared');
const ok = !standing.weak && reared.weak > 0;
console.log(ok ? 'OK' : 'FAIL');
process.exit(ok ? 0 : 1);
