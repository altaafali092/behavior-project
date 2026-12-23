function mean(values) {
    if (!values.length) return 0;
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stdDev(values) {
    if (values.length < 2) return 0;
    const avg = mean(values);
    const variance = values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance);
}

function clamp(num, min, max) {
    return Math.min(Math.max(num, min), max);
}

function round(num) {
    return Number.isFinite(num) ? Math.round(num * 10000) / 10000 : 0;
}

const IGNORED_KEYS = new Set([
    'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab',
    'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
]);

export class BehaviorCollector {
    constructor() {
        this.reset();
        this.onKeyDown = this.handleKeyDown.bind(this);
        this.onKeyUp = this.handleKeyUp.bind(this);
        this.onMouseMove = this.handleMouseMove.bind(this);
        this.onMouseDown = this.handleMouseDown.bind(this);
        this.onMouseUp = this.handleMouseUp.bind(this);
        this.onScroll = this.handleScroll.bind(this);
        this.onPaste = this.handlePaste.bind(this);
    }

    reset() {
        this.keyDownTimes = new Map();
        this.lastKeyUpTime = null;
        this.dwellTimes = [];
        this.flightTimes = [];
        this.totalKeys = 0;
        this.totalTransitions = 0;
        this.rolloverCount = 0;
        this.backspaceCount = 0;

        // Position-indexed timing sequence for the password input (timings only, never characters)
        this.pwdStack = [];
        this.pwdOpenKeys = new Map();
        this.passwordPasted = false;

        this.lastMouse = null;
        this.firstMouse = null;
        this.lastMouseDownTime = null;
        this.mouseSpeeds = [];
        this.mousePathLength = 0;
        this.clickDurations = [];

        this.lastScroll = null;
        this.scrollSpeeds = [];
    }

    start() {
        window.addEventListener('keydown', this.onKeyDown, true);
        window.addEventListener('keyup', this.onKeyUp, true);
        window.addEventListener('mousemove', this.onMouseMove, { passive: true });
        window.addEventListener('mousedown', this.onMouseDown, true);
        window.addEventListener('mouseup', this.onMouseUp, true);
        window.addEventListener('scroll', this.onScroll, { passive: true });
        document.addEventListener('paste', this.onPaste, true);
    }

    stop() {
        window.removeEventListener('keydown', this.onKeyDown, true);
        window.removeEventListener('keyup', this.onKeyUp, true);
        window.removeEventListener('mousemove', this.onMouseMove);
        window.removeEventListener('mousedown', this.onMouseDown, true);
        window.removeEventListener('mouseup', this.onMouseUp, true);
        window.removeEventListener('scroll', this.onScroll);
        document.removeEventListener('paste', this.onPaste, true);
    }

    handlePaste(e) {
        if (e.target instanceof HTMLInputElement && e.target.type === 'password') {
            this.passwordPasted = true;
        }
    }

    handleKeyDown(e) {
        if (e.repeat) return;
        const now = performance.now();

        if (this.totalKeys > 0) {
            this.totalTransitions += 1;
            if (this.keyDownTimes.size > 0) {
                this.rolloverCount += 1; // Pressed next key before releasing previous key
            } else if (this.lastKeyUpTime !== null) {
                const flight = now - this.lastKeyUpTime;
                if (flight >= 0 && flight <= 2000) {
                    this.flightTimes.push(flight);
                }
            }
        }

        this.totalKeys += 1;
        if (e.key === 'Backspace' || e.key === 'Delete') {
            this.backspaceCount += 1;
        }

        // Track password field rhythm separately so email-to-password pauses don't distort it
        if (e.target instanceof HTMLInputElement && e.target.type === 'password') {
            if (e.target.value.length === 0 && this.pwdStack.length > 0 && e.key !== 'Backspace') {
                this.pwdStack = [];
                this.pwdOpenKeys.clear();
            }

            if (e.key === 'Backspace') {
                this.pwdStack.pop();
            } else if (!IGNORED_KEYS.has(e.key) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                const entry = { down: now, up: null };
                this.pwdStack.push(entry);
                this.pwdOpenKeys.set(e.code, entry);
            }
        }

        this.keyDownTimes.set(e.code, now);
    }

    handleKeyUp(e) {
        const now = performance.now();
        const start = this.keyDownTimes.get(e.code);

        if (start !== undefined) {
            const dwell = now - start;
            if (dwell >= 0 && dwell <= 1000) {
                this.dwellTimes.push(dwell);
            }
            this.keyDownTimes.delete(e.code);
        }

        const pwdEntry = this.pwdOpenKeys.get(e.code);
        if (pwdEntry) {
            pwdEntry.up = now;
            this.pwdOpenKeys.delete(e.code);
        }

        this.lastKeyUpTime = now;
    }

    handleMouseDown() {
        this.lastMouseDownTime = performance.now();
    }

    handleMouseUp() {
        if (this.lastMouseDownTime === null) return;
        const duration = performance.now() - this.lastMouseDownTime;
        if (duration >= 0 && duration <= 1000) {
            this.clickDurations.push(duration);
        }
        this.lastMouseDownTime = null;
    }

    handleMouseMove(e) {
        const now = performance.now();
        const point = { x: e.clientX, y: e.clientY, t: now };

        if (!this.firstMouse) {
            this.firstMouse = point;
            this.lastMouse = point;
            return;
        }

        const dt = now - this.lastMouse.t;
        if (dt < 16) return;

        if (dt <= 500) {
            const dist = Math.hypot(point.x - this.lastMouse.x, point.y - this.lastMouse.y);
            this.mousePathLength += dist;
            this.mouseSpeeds.push(dist / dt);
        }

        this.lastMouse = point;
    }

    handleScroll() {
        const now = performance.now();
        const y = window.scrollY;

        if (!this.lastScroll) {
            this.lastScroll = { y, t: now };
            return;
        }

        const dt = now - this.lastScroll.t;
        if (dt < 16) return;

        if (dt <= 500) {
            this.scrollSpeeds.push(Math.abs(y - this.lastScroll.y) / dt);
        }

        this.lastScroll = { y, t: now };
    }

    buildPasswordSequences() {
        if (this.pwdStack.length < 2) {
            return { pwd_hold: [], pwd_dd: [], pwd_ud: [] };
        }

        const completedDwells = this.pwdStack
            .filter((k) => k.up !== null)
            .map((k) => clamp(k.up - k.down, 0, 1500));
        const fallbackDwell = median(completedDwells);

        const pwd_hold = this.pwdStack.map((k) =>
            round(k.up !== null ? clamp(k.up - k.down, 0, 1500) : fallbackDwell)
        );

        const pwd_dd = [];
        const pwd_ud = [];
        for (let i = 1; i < this.pwdStack.length; i++) {
            const prev = this.pwdStack[i - 1];
            const curr = this.pwdStack[i];
            pwd_dd.push(round(clamp(curr.down - prev.down, 0, 2000)));
            pwd_ud.push(round(prev.up !== null ? clamp(curr.down - prev.up, -400, 2000) : 0));
        }

        return { pwd_hold, pwd_dd, pwd_ud };
    }

    getPayload() {
        let straightness = 0;
        if (this.firstMouse && this.lastMouse && this.mousePathLength > 0) {
            const net = Math.hypot(
                this.lastMouse.x - this.firstMouse.x,
                this.lastMouse.y - this.firstMouse.y
            );
            straightness = Math.min(1, net / this.mousePathLength);
        }

        const isMobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);

        return {
            device_type: isMobile ? 'mobile' : 'desktop',
            password_pasted: this.passwordPasted,
            features: {
                avg_dwell_time: round(mean(this.dwellTimes)),
                median_dwell_time: round(median(this.dwellTimes)),
                std_dwell_time: round(stdDev(this.dwellTimes)),
                avg_flight_time: round(mean(this.flightTimes)),
                std_flight_time: round(stdDev(this.flightTimes)),
                rollover_rate: round(this.totalTransitions > 0 ? this.rolloverCount / this.totalTransitions : 0),
                backspace_rate: round(this.totalKeys > 0 ? this.backspaceCount / this.totalKeys : 0),
                click_duration: round(median(this.clickDurations)),
                avg_mouse_speed: round(mean(this.mouseSpeeds)),
                mouse_straightness: round(straightness),
                avg_scroll_speed: round(mean(this.scrollSpeeds)),
            },
            sequences: this.buildPasswordSequences(),
        };
    }
}