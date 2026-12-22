// Landschaft neben und zwischen den Elementen: Bäume, Felsen, Häuser, Tribünen.
import type { Course, Section } from './course';

export type Clear = (u0: number, u1: number, s0: number, s1: number) => boolean;

export function decorate(c: Course, sec: Section, r: () => number, clear: Clear) {
  void c; void sec; void r; void clear;
}
