/**
 * The assembly video's script: when each step's parts come in, what the caption says, and where
 * the camera is. Pure, so the timing can be tested without WebGL or a video encoder.
 *
 * The film has three acts. It opens on the finished piece, turning, with its name and size; it
 * then builds the piece step by step, in the order the PDF plan prints, each step's parts flying
 * in to where they belong under a caption saying what to do; and it ends by pulling the piece
 * apart and closing it up again, with a closing card.
 *
 * A piece with props (spec 1.22), such as a tote rack's totes, opens with them in place, builds
 * without them, and once it has closed up again they slide in one after another, so the film ends
 * on the piece in use.
 */
import type { AssemblyStep } from '@/cutlist';

export interface FilmLength {
    id: 'short' | 'standard' | 'long';
    label: string;
    seconds: number;
}

export const FILM_LENGTHS: readonly FilmLength[] = [
    { id: 'short', label: 'About 15 seconds', seconds: 15 },
    { id: 'standard', label: 'About 30 seconds', seconds: 30 },
    { id: 'long', label: 'About 1 minute', seconds: 60 },
];

export interface FilmShape {
    id: 'tall' | 'square' | 'wide';
    label: string;
    width: number;
    height: number;
}

/** Tall for Reels, TikTok and Shorts; square for a feed; wide for YouTube. */
export const FILM_SHAPES: readonly FilmShape[] = [
    { id: 'tall', label: 'Tall 9:16 (Reels, TikTok, Shorts)', width: 1080, height: 1920 },
    { id: 'square', label: 'Square 1:1 (feed post)', width: 1080, height: 1080 },
    { id: 'wide', label: 'Wide 16:9 (YouTube)', width: 1920, height: 1080 },
];

/** A step is never shorter than this, however many there are: the caption has to be read. */
export const MIN_STEP_SECONDS = 1.2;
/** Of each step, the share spent bringing its parts in; the rest holds still to read. */
const ARRIVE_SHARE = 0.55;
/** How far round the piece the camera travels over the whole film, in degrees. */
const ORBIT_DEGREES = 110;

export interface FilmStep {
    /** "Step 3 of 9". */
    counter: string;
    heading: string;
    /** The step's first line, when it says more than the heading. */
    detail: string | null;
    partIds: string[];
    start: number;
    end: number;
}

export interface FilmPlan {
    seconds: number;
    intro: number;
    steps: FilmStep[];
    /** When the closing explode begins. */
    finale: number;
    /** How long the closing explode and its hold take, from `finale`. */
    outro: number;
    /** When the props start sliding in, or null for a piece with none. */
    fill: number | null;
}

/** How long the props take to come in, all of them, and the hold on the piece in use after. */
export const FILL_SECONDS = 2.2;
const FILL_HOLD = 1;

/**
 * Lays the steps out over about `seconds`. The opening and closing take a fixed share, the
 * steps split the rest; a design with many steps runs longer rather than rush its captions.
 * Steps that put nothing in place (the hardware) keep their caption.
 */
export function planFilm(steps: readonly AssemblyStep[], seconds: number, withProps = false): FilmPlan {
    const intro = Math.min(3, seconds * 0.12);
    const outro = Math.min(4, seconds * 0.15);
    const each = Math.max(MIN_STEP_SECONDS, (seconds - intro - outro) / Math.max(1, steps.length));
    const filmSteps = steps.map((step, i) => ({
        counter: `Step ${i + 1} of ${steps.length}`,
        heading: step.heading,
        // A line the plan flags for the maker ("no joint recorded") is not for the audience.
        detail: step.lines.find((l) => !/no joint recorded/i.test(l)) ?? null,
        partIds: step.partIds,
        start: intro + i * each,
        end: intro + (i + 1) * each,
    }));
    const finale = intro + steps.length * each;
    if (!withProps) {
        return { seconds: finale + outro, intro, steps: filmSteps, finale, outro, fill: null };
    }
    // The props come in once the piece has closed up again, then it holds on the piece in use.
    const fill = finale + outro * 0.75;
    return { seconds: fill + FILL_SECONDS + FILL_HOLD, intro, steps: filmSteps, finale, outro, fill };
}

export type Caption =
    { kind: 'title' } | { kind: 'step'; step: FilmStep } | { kind: 'end' } | { kind: 'none' };

export interface FilmPose {
    /**
     * How far each part has come in, 0 (not yet shown) to 1 (in place). Parts missing from the
     * map are in place: the opening and closing show the whole piece.
     */
    arrival: Map<string, number>;
    /** The closing pull-apart: 0 assembled, 1 fully exploded. */
    explode: number;
    /**
     * How far the props have come in, 0 (none shown) to 1 (all in place); the stage staggers
     * them across it. They are in place under the title and out while the piece is built.
     */
    props: number;
    /** The camera's turn round the piece, in degrees from where it starts. */
    orbit: number;
    /**
     * Which frame the camera keeps clear: 0 the top, for the title card; 1 the bottom, for the
     * step captions (or, in the showcase, nothing). It eases between the two from act to act.
     */
    framing: number;
    /** How far the doors and drawers are open, 0 shut to 1 fully open; shut when not given. */
    open?: number;
    caption: Caption;
}

/** Fast out, soft landing. */
export function easeOutCubic(x: number): number {
    const c = Math.min(1, Math.max(0, x));
    return 1 - (1 - c) ** 3;
}

function easeInOut(x: number): number {
    const c = Math.min(1, Math.max(0, x));
    return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
}

/** Where everything is at `t` seconds into the film. */
export function poseAt(plan: FilmPlan, t: number): FilmPose {
    const orbit = (ORBIT_DEGREES * Math.min(t, plan.seconds)) / plan.seconds;
    const framing =
        t < plan.finale ? easeInOut((t - (plan.intro - 0.6)) / 0.8) : 1 - easeInOut((t - plan.finale) / 0.8);
    if (t < plan.intro) {
        return { arrival: new Map(), explode: 0, props: 1, orbit, framing, caption: { kind: 'title' } };
    }
    if (t >= plan.finale) {
        // Out to half exploded and back, then hold on the finished piece.
        const x = (t - plan.finale) / Math.max(plan.outro * 0.7, 1e-6);
        const explode = x >= 1 ? 0 : 0.5 * Math.sin(Math.PI * easeInOut(x));
        const props = plan.fill === null ? 0 : Math.min(1, Math.max(0, (t - plan.fill) / FILL_SECONDS));
        return { arrival: new Map(), explode, props, orbit, framing, caption: { kind: 'end' } };
    }
    const arrival = new Map<string, number>();
    let current = plan.steps[0];
    for (const step of plan.steps) {
        const progress =
            t < step.start ? 0 : easeOutCubic((t - step.start) / ((step.end - step.start) * ARRIVE_SHARE));
        for (const id of step.partIds) arrival.set(id, progress);
        if (t >= step.start) current = step;
    }
    return { arrival, explode: 0, props: 0, orbit, framing, caption: { kind: 'step', step: current } };
}

/** Frames in the film at `fps`. */
export function frameCount(plan: FilmPlan, fps: number): number {
    return Math.max(1, Math.round(plan.seconds * fps));
}

/**
 * What the video shows. `build` is the assembly film above. `showcase` shows off the finished
 * piece (see `planShowcase`). `swatches` holds the finished piece
 * still, from the three-quarter view, and repaints it every second or so in one colour after
 * another, the way a maker shows a client the colours it comes in. Props keep their own colours.
 */
export interface FilmPreset {
    id: 'build' | 'showcase' | 'swatches';
    label: string;
    about: string;
}

export const FILM_PRESETS: readonly FilmPreset[] = [
    {
        id: 'build',
        label: 'Build it, step by step',
        about: 'The piece built step by step, in the order the plan gives, with a caption for each step.',
    },
    {
        id: 'showcase',
        label: 'Showcase the finished piece',
        about: 'The finished piece turning all the way round, then its doors and drawers opening and closing (or, with none, pulling apart and back), with its name and size.',
    },
    {
        id: 'swatches',
        label: 'Colour swatches',
        about: 'The finished piece standing still, painted a new colour about every second. The colours are picked at random each time.',
    },
];

/** How long each colour holds in the swatches film, and how long it takes to change. */
export const SWATCH_SECONDS = 1.1;
export const SWATCH_BLEND = 0.12;

/** How many colours fit in about `seconds`; never fewer than four. */
export function swatchCount(seconds: number): number {
    return Math.max(4, Math.round(seconds / SWATCH_SECONDS));
}

/** `#rrggbb` from hue (degrees), saturation and lightness (0 to 1). */
function hsl(h: number, s: number, l: number): string {
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const channel = (n: number) =>
        Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))))
            .toString(16)
            .padStart(2, '0');
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

interface Paint {
    h: number;
    s: number;
    l: number;
}

/**
 * One random paint: mostly a colour a furniture paint comes in (muted, not neon), now and then a
 * near-black, a warm white or a greige, the neutrals a client asks for most.
 */
function randomPaint(random: () => number): Paint {
    const between = (lo: number, hi: number) => lo + (hi - lo) * random();
    const roll = random();
    if (roll < 0.1) return { h: between(20, 50), s: between(0.03, 0.1), l: between(0.1, 0.16) };
    if (roll < 0.2) return { h: between(35, 55), s: between(0.3, 0.6), l: between(0.9, 0.95) };
    if (roll < 0.28) return { h: between(30, 60), s: between(0.08, 0.16), l: between(0.72, 0.8) };
    return { h: between(0, 360), s: between(0.22, 0.48), l: between(0.24, 0.5) };
}

/** Whether two paints read as different colours at a glance. */
function distinct(a: Paint, b: Paint): boolean {
    const hue = Math.min(Math.abs(a.h - b.h), 360 - Math.abs(a.h - b.h));
    return Math.abs(a.l - b.l) > 0.18 || (hue > 45 && Math.min(a.s, b.s) > 0.2);
}

/**
 * `count` random paints as `#rrggbb`, each clearly different from the one before it and from the
 * one two before, so the film never seems to repeat a colour.
 */
export function randomPaints(count: number, random: () => number = Math.random): string[] {
    const paints: Paint[] = [];
    while (paints.length < count) {
        let next = randomPaint(random);
        for (let tries = 0; tries < 40; tries++) {
            const recent = paints.slice(-2);
            if (recent.every((p) => distinct(p, next))) break;
            next = randomPaint(random);
        }
        paints.push(next);
    }
    return paints.map((p) => hsl(p.h, p.s, p.l));
}

/** Which paint shows at `t` seconds: `from` blending to `to` by `mix` (0 to 1) as it changes. */
export function paintAt(paints: readonly string[], t: number): { from: string; to: string; mix: number } {
    const index = Math.min(paints.length - 1, Math.max(0, Math.floor(t / SWATCH_SECONDS)));
    const into = t - index * SWATCH_SECONDS;
    const from = paints[Math.max(0, index - 1)];
    const to = paints[index];
    const mix = index === 0 ? 1 : Math.min(1, into / SWATCH_BLEND);
    return { from, to, mix };
}

/**
 * The showcase film: the finished piece, props in place, under its title; a slow turn all the way
 * round, framed full, with no captions; then, facing the front, its doors and drawers open, hold
 * and shut (a piece with none pulls half apart and back); and the closing card.
 */
export interface ShowcasePlan {
    seconds: number;
    /** The title card, the camera still. */
    intro: number;
    /** When the turn ends and the act begins. */
    turnEnd: number;
    /** How many times the camera goes round. */
    turns: number;
    /** What the act does. */
    act: 'open' | 'explode';
    /** When the closing card comes in. */
    finale: number;
}

/** How long a door takes to swing open (and shut again). */
export const SHOWCASE_SWING = 1.2;
/** The act never runs longer than this, so a long film turns more rather than hold open. */
const SHOWCASE_ACT_MAX = 8;
/** About how long one turn round the piece takes in a long film. */
const SHOWCASE_TURN_SECONDS = 14;
/** How far the camera drifts toward the front during the act, in degrees. */
const SHOWCASE_DRIFT = 20;

/** Lays the showcase out over `seconds`; `opens` when the piece has doors, drawers or leaves. */
export function planShowcase(seconds: number, opens: boolean): ShowcasePlan {
    const intro = Math.min(3, seconds * 0.15);
    const outro = Math.min(3.5, seconds * 0.18);
    const finale = seconds - outro;
    const middle = finale - intro;
    const act = Math.min(SHOWCASE_ACT_MAX, middle * 0.45);
    const turnEnd = finale - act;
    const turns = Math.max(1, Math.round((turnEnd - intro) / SHOWCASE_TURN_SECONDS));
    return { seconds, intro, turnEnd, turns, act: opens ? 'open' : 'explode', finale };
}

/** Where everything is at `t` seconds into the showcase. */
export function showcasePoseAt(plan: ShowcasePlan, t: number): FilmPose {
    const turn = easeInOut((t - plan.intro) / (plan.turnEnd - plan.intro));
    const drift = SHOWCASE_DRIFT * easeInOut((t - plan.turnEnd) / (plan.seconds - plan.turnEnd));
    const orbit = 360 * plan.turns * turn + drift;
    // Full frame once the title has gone; back to clear of the title for the closing card.
    const framing =
        t < plan.finale ? easeInOut((t - (plan.intro - 0.6)) / 0.8) : 1 - easeInOut((t - plan.finale) / 0.8);
    const caption: Caption =
        t < plan.intro ? { kind: 'title' } : t >= plan.finale ? { kind: 'end' } : { kind: 'none' };

    // Out and back within the act, holding in between; shut again before the closing card.
    const actLength = plan.finale - plan.turnEnd;
    const swing = Math.min(SHOWCASE_SWING, actLength / 3);
    const into = t - plan.turnEnd;
    const amount =
        into <= 0 || into >= actLength
            ? 0
            : Math.min(easeInOut(into / swing), easeInOut((actLength - into) / swing));
    const open = plan.act === 'open' ? amount : 0;
    const explode = plan.act === 'explode' ? 0.5 * amount : 0;
    return { arrival: new Map(), explode, props: 1, orbit, framing, open, caption };
}

/** Angles round the whole piece, for fitting it in frame through the showcase's turn. */
export const SHOWCASE_ORBITS: readonly number[] = Array.from({ length: 24 }, (_, i) => i * 15);

/** The build film's camera path, which the build film fits the piece to. */
export const BUILD_ORBITS: readonly number[] = [0, 20, 40, 60, 80, 100, 110];
