var KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  crouch: ['KeyC'],
  dash: ['KeyQ'],
  reload: ['KeyR'],
  use: ['KeyE'],
  melee: ['KeyV', 'KeyF'],
  grenade: ['KeyG'],
  heal: ['KeyH'],
  order: ['KeyT'],
  ping: ['KeyZ'],
  slot1: ['Digit1'],
  slot2: ['Digit2'],
  slot3: ['Digit3'],
  swap: ['KeyX'],
  map: ['Tab'],
  pause: ['Escape', 'KeyP'],
  fire: ['Mouse0'],
  aim: ['Mouse2'],
  mid: ['Mouse1'],
};
var CODE_TO_ACTION = {};
for (const [action, codes] of Object.entries(KEY_BINDINGS)) {
  for (const code of codes) {
    CODE_TO_ACTION[code] = action;
  }
}
class InputManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.down = {};
    this.hit = {};
    this.up = {};
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
    this.locked = false;
    this.enabled = true;
    this.sens = 1;
    this.onLock = null;
    this.bot = null;
    const setKey = (action, isDown) => {
      if (action) {
        if (isDown && !this.down[action]) {
          this.hit[action] = true;
        }
        if (!isDown && this.down[action]) {
          this.up[action] = true;
        }
        this.down[action] = isDown;
      }
    };
    window.addEventListener('keydown', (ev) => {
      const action = CODE_TO_ACTION[ev.code];
      if (action) {
        if (ev.code === 'Tab' || ev.code === 'Space' || (this.locked && ev.code !== 'Escape')) {
          ev.preventDefault();
        }
        !ev.repeat && ((ev.target && /INPUT|TEXTAREA/.test(ev.target.tagName)) || setKey(action, true));
      }
    });
    window.addEventListener('keyup', (ev) => setKey(CODE_TO_ACTION[ev.code], false));
    canvas.addEventListener('mousedown', (ev) => {
      if (this.locked) {
        setKey(CODE_TO_ACTION['Mouse' + ev.button], true);
        ev.preventDefault();
      }
    });
    window.addEventListener('mouseup', (ev) => setKey(CODE_TO_ACTION['Mouse' + ev.button], false));
    canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
    window.addEventListener('mousemove', (ev) => {
      if (this.locked) {
        this.dx += ev.movementX || 0;
        this.dy += ev.movementY || 0;
      }
    });
    window.addEventListener(
      'wheel',
      (ev) => {
        if (this.locked) {
          this.wheel += Math.sign(ev.deltaY);
        }
      },
      {
        passive: true,
      },
    );
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) {
        for (const action in this.down) {
          if (this.down[action]) {
            this.down[action] = false;
            this.up[action] = true;
          }
        }
      }
      if (this.onLock) {
        this.onLock(this.locked);
      }
    });
    window.addEventListener('blur', () => {
      for (const action in this.down) {
        this.down[action] = false;
      }
    });
  }
  lock() {
    if (this.locked || this.bot) {
      return;
    }
    const lockPlain = () => {
      try {
        const request = this.canvas.requestPointerLock();
        if (request && request.catch) {
          request.catch(() => {});
        }
      } catch {}
    };
    try {
      const request = this.canvas.requestPointerLock({
        unadjustedMovement: true,
      });
      if (request && request.catch) {
        request.catch(lockPlain);
      }
    } catch {
      lockPlain();
    }
  }
  unlock() {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }
  get live() {
    return this.enabled && (this.locked || !!this.bot);
  }
  held(action) {
    return this.live && !!this.down[action];
  }
  pressed(action) {
    return this.live && !!this.hit[action];
  }
  released(action) {
    return !!this.up[action];
  }
  tapped(action) {
    return !!this.hit[action];
  }
  endFrame() {
    this.hit = {};
    this.up = {};
    this.dx = 0;
    this.dy = 0;
    this.wheel = 0;
  }
  set(action, isDown) {
    if (isDown && !this.down[action]) {
      this.hit[action] = true;
    }
    if (!isDown && this.down[action]) {
      this.up[action] = true;
    }
    this.down[action] = isDown;
  }
  tap(action) {
    this.hit[action] = true;
  }
}
var KEY_LABELS = {
  use: 'E',
  reload: 'R',
  dash: 'Q',
  melee: 'V',
  grenade: 'G',
  heal: 'H',
  order: 'T',
  map: 'Tab',
  jump: 'Space',
  sprint: 'Shift',
  crouch: 'C',
  swap: 'X',
};
export { KEY_LABELS, InputManager };
