import { useState, type ReactElement } from "react";

import { hexFromHsl, hslFromHex } from "../../lib/colour.ts";
import { styleVars } from "../../lib/style-vars.ts";
import { Input } from "./input.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./popover.tsx";
import { Slider } from "./slider.tsx";

/** A colour as hue, saturation and lightness, or typed as a hex value. `children` is the button. */
export function ColorPicker({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  children: ReactElement;
}) {
  // Kept apart from `value`: a grey has no hue of its own, and the slider must not jump to zero.
  const [channels, setChannels] = useState(() => hslFromHex(value));
  const [text, setText] = useState(value);
  const [hue, saturation, light] = channels;

  function show(hex: string) {
    setChannels(hslFromHex(hex));
    setText(hex);
  }

  function set(next: [number, number, number]) {
    const hex = hexFromHsl(...next);

    setChannels(next);
    setText(hex);
    onChange(hex);
  }

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) show(value);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8} className="w-72">
        <div
          data-color-picker
          ref={styleVars({
            "--picked": hexFromHsl(hue, saturation, light),
            "--picked-hue": String(Math.round(hue)),
          })}
          className="space-y-3"
        >
          <p className="text-sm font-medium">{label}</p>
          <div data-color-sample aria-hidden="true" />
          <Slider
            label="Hue"
            tone="hue"
            max={359}
            value={Math.round(hue)}
            onChange={(next) => set([next, saturation, light])}
          />
          <Slider
            label="Saturation"
            tone="saturation"
            max={100}
            value={Math.round(saturation * 100)}
            onChange={(next) => set([hue, next / 100, light])}
          />
          <Slider
            label="Lightness"
            tone="lightness"
            max={100}
            value={Math.round(light * 100)}
            onChange={(next) => set([hue, saturation, next / 100])}
          />
          <Input
            aria-label={`${label}, hex value`}
            value={text}
            spellCheck={false}
            maxLength={7}
            onChange={(event) => {
              const typed = event.target.value;
              const hex = `#${typed.replace(/^#/, "").toLowerCase()}`;

              setText(typed);

              if (/^#[0-9a-f]{6}$/.test(hex)) {
                setChannels(hslFromHex(hex));
                onChange(hex);
              }
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
