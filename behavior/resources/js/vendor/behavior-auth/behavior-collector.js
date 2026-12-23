function mean(values) {
    if (!values.length) return 0;
    return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function stdDev(values) {
    if (values.length < 2) return 0;
    const avg = mean(values);
    const variance = values.reduce((sum, v) => sum + (v - avg) ** 2, 0) / (values.length - 1);
    return Math.sqrt(variance);
}

function round(num) {
    return Number.isFinite(num) ? Math.round(num * 10000) / 10000 : 0;
}

export class BehaviorCollector {
    constructor() {
        this.reset();
        this.onKeyDown = this.handleKeyDown.bind(this);
        this.onKeyUp = this.handleKeyUp.bind(this);
        this.onMouseMove = this.handleMouseMove.bind(this);
        this.onScroll = this.handleScroll.bind(this);
    }

    reset() {
        this.keyDownTimes = new Map();
        this.lastKeyUpTime = null;
        this.dwellTimes = [];
        this.flightTimes = [];
        this.totalKeys = 0;
        this.backspaceCount = 0;

        this.lastMouse = null;
        this.firstMouse = null;
        this.mouseSpeeds = [];
        this.mousePathLength = 0;

        this.lastScroll = null;
        this.scrollSpeeds = [];
    }

    start() {
        window.addEventListener('keydown', this.onKeyDown, true);
        window.addEventListener('keyup', this.onKeyUp, true);
        window.addEventListener('mousemove', this.onMouseMove, { passive: true });
        window.addEventListener('scroll', this.onScroll, { passive: true });
    }

    stop() {
        window.removeEventListener('keydown', this.onKeyDown, true);
        window.removeEventListener('keyup', this.onKeyUp, true);
        window.removeEventListener('mousemove', this.onMouseMove);
        window.removeEventListener('scroll', this.onScroll);
    }

    handleKeyDown(e) {
        if (e.repeat) return;
        const now = performance.now();

        this.totalKeys += 1;
        if (e.key === 'Backspace' || e.key === 'Delete') {
            this.backspaceCount += 1;
        }

        if (this.lastKeyUpTime !== null) {
            const flight = now - this.lastKeyUpTime;
            if (flight >= 0 && flight <= 2000) {
                this.flightTimes.push(flight);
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
            this.keyDownTimes.delete(e.code); // Never keep key identifiers around
        }

        this.lastKeyUpTime = now;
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
        if (dt < 16) return; // throttle to ~60fps

        if (dt <= 500) {
            const dist = Math.hypot(point.x - this.lastMouse.x, point.y - this.lastMouse.y);
            this.mousePathLength += dist;
            this.mouseSpeeds.push(dist / dt); // px per ms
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
            const dy = Math.abs(y - this.lastScroll.y);
            this.scrollSpeeds.push(dy / dt);
        }

        this.lastScroll = { y, t: now };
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
            features: {
                avg_dwell_time: round(mean(this.dwellTimes)),
                std_dwell_time: round(stdDev(this.dwellTimes)),
                avg_flight_time: round(mean(this.flightTimes)),
                std_flight_time: round(stdDev(this.flightTimes)),
                backspace_rate: round(this.totalKeys > 0 ? this.backspaceCount / this.totalKeys : 0),
                avg_mouse_speed: round(mean(this.mouseSpeeds)),
                mouse_straightness: round(straightness),
                avg_scroll_speed: round(mean(this.scrollSpeeds)),
            },
        };
    }
}