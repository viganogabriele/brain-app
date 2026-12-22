/** Slower than this is below 25 fps. A display or battery saver capped at 30 Hz stays clear of it. */
const tooSlow = 40;

/** Longer than this is a suspended tab or a stalled page, which says nothing about the GPU. */
const stalled = 1000;

/** A browser queues GPU work, so an overloaded one shows as quick frames with a long one among them. */
const memory = 1500;
const tolerated = 400;

/**
 * Decides when movement should trade sharpness for smoothness. It times how long the browser takes to come
 * back after a drawn frame, never the wait for the next event: a slow hand is not a slow GPU.
 */
export class Pace {
  /** Draw a coarser picture until `rest`. */
  draft = false;
  private eager: boolean;
  private drawnAt?: number;
  private slow: { at: number; cost: number }[] = [];

  /** `eager`: known to be slow, so the first slow frame is enough. */
  constructor(eager: boolean) {
    this.eager = eager;
  }

  /** Every animation frame, whether or not it is going to draw. */
  tick(now: number, drawing: boolean) {
    const cost = this.drawnAt === undefined ? 0 : now - this.drawnAt;
    this.drawnAt = drawing ? now : undefined;

    if (cost <= tooSlow || cost >= stalled) return;
    this.slow = [...this.slow.filter(({ at }) => now - at < memory), { at: now, cost }];
    const lost = this.slow.reduce((sum, frame) => sum + frame.cost, 0);

    // A single hitch, however long, is not a pattern.
    if (this.eager || (this.slow.length > 1 && lost >= tolerated)) this.draft = true;
  }

  /** Movement ended: the next picture is a sharp one. */
  rest() {
    this.draft = false;
    this.slow = [];
  }

  /** Frames stop arriving, so the next one measures nothing. */
  pause() {
    this.drawnAt = undefined;
  }
}
