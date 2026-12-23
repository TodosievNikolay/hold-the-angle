/** A damped spring: kick it, then draw `value`. Safe to kick again halfway through. */
export class Spring {
  value = 0;
  velocity = 0;

  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}

  kick(velocity: number): void {
    this.velocity += velocity;
  }

  update(dt: number): number {
    // Small slices keep a stiff spring stable when a frame takes long.
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += (-this.stiffness * this.value - this.damping * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }

  reset(): void {
    this.value = this.velocity = 0;
  }
}
