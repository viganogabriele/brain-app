/** Slower than this is below 25 fps. A display or battery saver capped at 30 Hz stays clear of it. */
const tooSlow = 40;

/** Longer than this is a suspended tab or a stalled page, which says nothing about the GPU. */
const stalled = 1000;

/**
 * Decides when movement should trade sharpness for smoothness. It times how long the browser takes to come
 * back after a drawn frame, never the wait for the next event: a slow hand is not a slow GPU.
 */
export class Pace {
  /** Draw a coarser picture until `rest`. */
  draft = false;
  private drawnAt?: number;
  private slow = 0;

  /** How many slow frames in a row it takes. */
  private patience: number;

  constructor(patience: number) {
    this.patience = patience;
  }

  /** Every animation frame, whether or not it is going to draw. */
  tick(now: number, drawing: boolean) {
    if (this.drawnAt !== undefined) {
      const cost = now - this.drawnAt;
      this.slow = cost > tooSlow && cost < stalled ? this.slow + 1 : 0;

      if (this.slow >= this.patience) this.draft = true;
    }

    if (!drawing) this.slow = 0;
    this.drawnAt = drawing ? now : undefined;
  }

  /** Movement ended: the next picture is a sharp one. */
  rest() {
    this.draft = false;
    this.slow = 0;
  }

  /** Frames stop arriving, so the next one measures nothing. */
  pause() {
    this.drawnAt = undefined;
  }
}
