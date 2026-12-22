import { Slider as SliderPrimitive } from "radix-ui";

export function Slider({
  label,
  value,
  min = 0,
  max,
  onChange,
  tone,
}: {
  label: string;
  value: number;
  min?: number;
  max: number;
  onChange: (value: number) => void;
  /** Paints the track instead of filling it, for the channels of a colour. */
  tone?: "hue" | "saturation" | "lightness";
}) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      data-tone={tone}
      className="relative flex h-11 w-full touch-none items-center select-none md:h-6"
      min={min}
      max={max}
      value={[value]}
      onValueChange={([next]) => {
        if (next !== undefined) onChange(next);
      }}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-raised-strong"
      >
        {!tone && <SliderPrimitive.Range className="absolute h-full bg-primary" />}
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        className="block size-5 rounded-full border-2 border-primary bg-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring/40"
      />
    </SliderPrimitive.Root>
  );
}
