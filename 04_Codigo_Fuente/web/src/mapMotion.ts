import type { Point } from "./contracts";
import {
  motionFraction,
  pointAt,
  turnHeading,
  type RouteMeasure,
} from "./routeMotion";

export type MotionTarget = {
  point: Point;
  route?: RouteMeasure;
  progress?: number;
  heading?: number;
  sampleAt?: number;
  stale?: boolean;
};

type Pose = { point: Point; progress?: number; heading: number };
export type Travel = {
  target: MotionTarget;
  start: number;
  duration: number;
  from?: Pose;
};

export function poseAt(
  { target, start, duration, from }: Travel,
  now: number,
  reduced: boolean,
) {
  const fraction = motionFraction(now - start, duration, reduced);
  const progress =
    from?.progress !== undefined && target.progress !== undefined
      ? from.progress + (target.progress - from.progress) * fraction
      : target.progress;
  const alongRoute =
    target.route && progress !== undefined
      ? pointAt(target.route, progress)
      : undefined;
  const heading =
    target.heading === undefined
      ? (alongRoute?.heading ?? from?.heading ?? 0)
      : from
        ? turnHeading(from.heading, target.heading, fraction)
        : target.heading;
  return {
    point: alongRoute?.point ?? target.point,
    progress,
    heading,
    moving: fraction < 1,
  };
}

export function travelTo(
  previous: Travel | undefined,
  target: MotionTarget,
  now: number,
  reduced: boolean,
): Travel {
  if (
    previous &&
    previous.target.route === target.route &&
    previous.target.progress === target.progress &&
    previous.target.point.lng === target.point.lng &&
    previous.target.point.lat === target.point.lat &&
    previous.target.heading === target.heading &&
    previous.target.stale === target.stale
  )
    return previous;
  const canSlide =
    previous &&
    !target.stale &&
    !previous.target.stale &&
    target.route &&
    target.route === previous.target.route &&
    previous.target.progress !== undefined &&
    target.progress !== undefined;
  const delay = (target.sampleAt ?? 0) - (previous?.target.sampleAt ?? 0);
  return {
    target,
    start: now,
    duration:
      canSlide && !reduced ? Math.min(1500, Math.max(180, delay || 850)) : 0,
    from: canSlide ? poseAt(previous, now, reduced) : undefined,
  };
}
