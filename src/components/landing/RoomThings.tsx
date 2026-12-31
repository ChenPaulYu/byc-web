/**
 * RoomThings — small answers from the things in the baked room: a key goes down, a book comes out,
 * a photograph flutters, a lamp goes on, each with its own sound.
 *
 * roomParts.ts knows where each thing is, partMotion.ts moves it, thingSounds.ts cuts its recording.
 * What the live scene already answers (cup, flute, flag, speakers, light switch) only gets its motion
 * and sound here; the click goes on to it. Used by BakedRoom.tsx.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { getChannelDisplayLevels, loadRoomSound, playRoomSound } from './audio';
import { pointerCursor } from './CameraDirector';
import type { PartTable } from './partMotion';
import { PARTS, type PartKind } from './roomParts';
import type { Lamp, RoomPictures } from './roomPictures';
import { THINGS, TUNES } from './thingSounds';

const FOLEY = '/sounds/things.m4a', MUSIC = '/sounds/tunes.m4a';

const recent = new Map<number[][], number>();
function sound(takes: number[][], gain: number, rate = 1, delay = 0, file = FOLEY) {
  let i = Math.floor(Math.random() * takes.length);
  if (takes.length > 1 && i === recent.get(takes)) i = (i + 1) % takes.length;
  recent.set(takes, i);
  const [start, length] = takes[i];
  const play = () => playRoomSound(file, { start, length, gain, rate });
  if (delay) window.setTimeout(play, delay * 1000); else play();
  return length / rate;
}
const about = (rate: number, spread = 0.05) => rate * (1 - spread + Math.random() * spread * 2);

/** The flute's notes as they were recorded, and phrases over them; -1 is a rest. In C minor, like the loop. */
const PHRASES = [[0, 2, 4, 2], [4, 3, 2, 0], [5, 4, 2, 1, 0], [0, 1, 2, 4], [2, 4, 5, -1, 4], [4, 5, 4, 2, 0]];
/** Half a beat of the loop at 78 to the minute. */
const EIGHTH = 60 / 78 / 2;
let phrase = Math.floor(Math.random() * PHRASES.length);
function playFlute() {
  phrase = (phrase + 1 + Math.floor(Math.random() * (PHRASES.length - 1))) % PHRASES.length;
  PHRASES[phrase].forEach((note, i, all) => {
    if (note < 0) return;
    const [start, length] = TUNES.flute[note], last = i === all.length - 1;
    window.setTimeout(() => playRoomSound(MUSIC, { start, length: last ? length : Math.min(length, EIGHTH * 1.25), gain: 0.5, rate: 1 }), i * EIGHTH * 1000);
  });
}

const swing = (t: number, rate: number, fade: number) => Math.sin(t * rate) * Math.exp(-t * fade);
const rise = (t: number, up: number, hold: number, down: number) => {
  const soft = (x: number) => x * x * (3 - 2 * x);
  if (t < up) return soft(t / up);
  if (t < up + hold) return 1;
  return t < up + hold + down ? 1 - soft((t - up - hold) / down) : 0;
};

/** How each kind of thing moves, `t` seconds after it was touched, and for how long. */
const shift = new THREE.Vector3(), turn = new THREE.Euler();
const MOVES: Partial<Record<PartKind, { seconds: number; move: (t: number, seconds: number) => void }>> = {
  key: { seconds: 0.2, move: t => { shift.y = -0.05 * rise(t, 0.035, 0.04, 0.12); } },
  mouse: { seconds: 0.24, move: t => { turn.x = -0.035 * rise(t, 0.05, 0.05, 0.13); } },
  cup: { seconds: 1.5, move: t => { turn.z = 0.075 * swing(t, 15, 2.6); turn.x = 0.05 * swing(t + 0.1, 13, 2.6); } },
  book: { seconds: 1.05, move: t => { const out = rise(t, 0.3, 0.34, 0.34); shift.z = 0.7 * out; turn.x = 0.34 * out; } }, // tipped out by its top, as one takes a book
  // Hung by the upper edge, before a wall: they only ever swing out from it.
  paper: { seconds: 1.4, move: t => { turn.x = -0.62 * Math.abs(Math.sin(t * 7.5)) * Math.exp(-t * 3.4); turn.z = 0.03 * swing(t, 11, 3); } },
  flag: { seconds: 1.8, move: t => { turn.x = -0.2 * Math.abs(Math.sin(t * 5.2)) * Math.exp(-t * 2.2); turn.y = -0.16 * Math.abs(Math.sin(t * 4.1)) * Math.exp(-t * 2.2); } },
  bag: { seconds: 2.6, move: t => { turn.z = 0.13 * swing(t, 5.4, 1.5); turn.x = -0.05 * Math.abs(swing(t, 4.2, 1.8)); } },
  switch: { seconds: 0.25, move: t => { turn.x = 0.07 * rise(t, 0.03, 0.1, 0.1); } },
  lever: { seconds: 1.7, move: t => { turn.z = 0.55 * rise(Math.max(0, t - 0.95), 0.14, 0.12, 0.2); } },
  trumpet: { seconds: 2.9, move: (t, seconds) => { // lifted while it plays
    const up = rise(t, 0.22, seconds - 0.7, 0.45);
    shift.y = 0.75 * up;
    turn.x = 0.13 * up + 0.012 * Math.sin(t * 34) * up;
    turn.z = 0.05 * Math.sin(t * 4) * up;
  } },
};
const HALF_CONE = 0.075;

const indices = (kind: PartKind) => PARTS.flatMap((part, i) => part.kind === kind ? [i] : []);
const KEYS = indices('key'), BOOKS = indices('book'), CONES = indices('cone');
const frame = (list: number[], pad = 0) => {
  const box = new THREE.Box3();
  for (const i of list) { box.expandByPoint(new THREE.Vector3(...PARTS[i].box[0])); box.expandByPoint(new THREE.Vector3(...PARTS[i].box[1])); }
  return box.expandByScalar(pad);
};
const nearest = (list: number[], { x, y, z }: THREE.Vector3) => list.reduce((best, i) => {
  const away = (k: number) => { const [lo, hi] = PARTS[k].box; return Math.hypot(...[x, y, z].map((v, a) => v - (lo[a] + hi[a]) / 2)); };
  return away(i) < away(best) ? i : best;
}, list[0]);

type Click = (event: ThreeEvent<MouseEvent>) => void;
/** Never drawn, but still hit. */
const Grip: React.FC<{ name: string; box: THREE.Box3; onClick: Click; onPointerEnter?: () => void }> = ({ name, box, onClick, onPointerEnter }) => {
  const [size, centre] = useMemo(() => [box.getSize(new THREE.Vector3()), box.getCenter(new THREE.Vector3())], [box]);
  return <mesh name={name} visible={false} position={centre} {...pointerCursor} onPointerEnter={onPointerEnter} onClick={onClick}><boxGeometry args={[size.x, size.y, size.z]} /></mesh>;
};

const LAMP_BOX: Record<Lamp, THREE.Box3> = {
  desk: new THREE.Box3(new THREE.Vector3(14.9, -1.6, -5), new THREE.Vector3(19.1, 8.6, -0.9)),
  globe: new THREE.Box3(new THREE.Vector3(17.8, -6.5, 34.2), new THREE.Vector3(21, -3.3, 37.4)),
};

interface Props {
  pictures: RoomPictures;
  parts: PartTable;
  reducedMotion: boolean;
  wasADrag: (event: { clientX: number; clientY: number }) => boolean;
}

export const RoomThings: React.FC<Props> = ({ pictures, parts, reducedMotion, wasADrag }) => {
  const moving = useRef(new Map<number, { at: number; seconds: number }>());
  const cones = useRef({ level: 0, thump: 0, still: true });

  useEffect(() => {
    // After the room and its music, so that the first tap already has its sound.
    const timer = window.setTimeout(() => { for (const file of [FOLEY, MUSIC]) loadRoomSound(file).catch(() => {}); }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  const stir = (index: number, seconds?: number) => {
    const move = MOVES[PARTS[index].kind];
    if (move) moving.current.set(index, { at: 0, seconds: seconds ?? move.seconds });
  };
  /** `through`: the live scene has an answer of its own to this click. */
  const on = (act: Click, through = false): Click => event => {
    if (wasADrag(event.nativeEvent)) return;
    if (!through) event.stopPropagation();
    act(event);
  };
  const first = (kind: PartKind) => indices(kind)[0];

  useFrame((_, delta) => {
    const step = Math.min(delta, 0.05);
    pictures.tick(step);
    for (const [index, motion] of moving.current) {
      motion.at += step;
      shift.set(0, 0, 0);
      turn.set(0, 0, 0);
      const over = motion.at >= motion.seconds;
      if (!over && !reducedMotion) MOVES[PARTS[index].kind]!.move(motion.at, motion.seconds);
      parts.set(index, shift, turn);
      if (over) moving.current.delete(index);
    }
    // The speakers' cones breathe with whatever is playing.
    const pulse = cones.current, [pad, bed] = getChannelDisplayLevels();
    pulse.thump *= Math.exp(-12 * step);
    const wish = reducedMotion ? 0 : Math.min(1, Math.max(pad, bed) ** 1.5 + pulse.thump);
    pulse.level += (wish - pulse.level) * (1 - Math.exp(-(wish > pulse.level ? 40 : 14) * step));
    if (pulse.level < 0.002 && pulse.still) return;
    pulse.still = pulse.level < 0.002;
    CONES.forEach(index => {
      const side = Math.sign(PARTS[index].pivot[0]); // both are turned towards the chair
      shift.set(-side * 0.41, 0, 0.91).multiplyScalar(HALF_CONE * pulse.level);
      parts.set(index, shift, turn.set(0, 0, 0));
    });
  });

  const boxes = useMemo(() => ({
    keys: frame(KEYS, 0.06), lower: frame(BOOKS.filter(i => PARTS[i].pivot[1] < 12), 0.05), upper: frame(BOOKS.filter(i => PARTS[i].pivot[1] > 12), 0.05),
    papers: indices('paper').map(index => ({ index, box: frame([index], 0.04) })), cones: CONES.map(index => ({ index, box: frame([index], 0.25) })),
    cup: frame(indices('cup'), 0.1), mouse: frame(indices('mouse'), 0.1), flag: frame(indices('flag'), 0.1), trumpet: frame(indices('trumpet'), 0.35),
    bag: frame(indices('bag'), 0.1), switch: frame(indices('switch'), 0.3),
    door: new THREE.Box3(new THREE.Vector3(3, -18, 38.8), new THREE.Vector3(13, 10, 39.4)),
    flute: new THREE.Box3(new THREE.Vector3(4.5, -2.05, 0.3), new THREE.Vector3(6.95, -1.1, 5.3)),
  }), []);
  const pullBook = (event: ThreeEvent<MouseEvent>) => {
    const shelf = BOOKS.filter(i => (PARTS[i].pivot[1] > 12) === (event.point.y > 12));
    const index = shelf.reduce((best, i) => Math.abs(PARTS[i].pivot[0] - event.point.x) < Math.abs(PARTS[best].pivot[0] - event.point.x) ? i : best, shelf[0]);
    stir(index);
    sound(THINGS.bookOut, 0.6, about(1));
    sound(THINGS.bookIn, 0.7, about(1), 0.88);
  };

  return (
    <>
      <Grip name="thing-keys" box={boxes.keys} onClick={on(event => { stir(nearest(KEYS, event.point)); sound(THINGS.keys, 0.6, about(1, 0.08)); })} />
      <Grip name="thing-mouse" box={boxes.mouse} onClick={on(() => { stir(first('mouse')); sound(THINGS.mouse, 0.55, about(1)); })} />
      <Grip name="thing-cup" box={boxes.cup} onClick={on(() => { stir(first('cup')); sound(THINGS.drink, 0.7, about(1, 0.03)); }, true)} />
      <Grip name="thing-flute" box={boxes.flute} onClick={on(playFlute, true)} />
      {boxes.cones.map(({ index, box }) => (
        <Grip key={index} name={`thing-cone-${index}`} box={box} onClick={on(() => { cones.current.thump = 1.6; sound(THINGS.thump, 0.8, about(0.95)); }, true)} />
      ))}
      <Grip name="thing-books-lower" box={boxes.lower} onClick={on(pullBook)} />
      <Grip name="thing-books-upper" box={boxes.upper} onClick={on(pullBook)} />
      {boxes.papers.map(({ index, box }) => (
        <Grip key={index} name={`thing-paper-${index}`} box={box} onClick={on(() => { stir(index); sound(THINGS.paper, 0.6, about(1, 0.1)); })} />
      ))}
      <Grip name="thing-flag" box={boxes.flag} onClick={on(() => { stir(first('flag')); sound(THINGS.flag, 0.6, about(0.95)); }, true)} />
      <Grip name="thing-trumpet" box={boxes.trumpet} onClick={on(() => {
        if (moving.current.has(first('trumpet'))) return; // one breath at a time
        stir(first('trumpet'), sound(TUNES.trumpet, 0.6, 1, 0.12, MUSIC) + 0.5);
      })} />
      <Grip name="thing-bag" box={boxes.bag} onClick={on(() => { stir(first('bag')); sound(THINGS.bag, 0.8, about(1)); })} />
      <Grip name="thing-door" box={boxes.door} onClick={on(() => {
        if (moving.current.has(first('lever'))) return;
        stir(first('lever'));
        sound(THINGS.knock, 0.75, about(1, 0.03));
        sound(THINGS.wall, 0.35, 0.72, 0.98);
      })} />
      <Grip name="thing-switch" box={boxes.switch} onClick={on(() => { stir(first('switch')); sound(THINGS.wall, 0.7, about(1)); }, true)} />
      {(['desk', 'globe'] as const).map(lamp => (
        <Grip key={lamp} name={`thing-lamp-${lamp}`} box={LAMP_BOX[lamp]} onPointerEnter={() => { pictures.loadLamp(lamp).catch(() => {}); }}
          onClick={on(() => { const lit = pictures.turnLamp(lamp); sound(THINGS.lamp, 0.6, lit ? about(1.04, 0.02) : about(0.94, 0.02)); })} />
      ))}
    </>
  );
};
