import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> & { value: number; set: (next: number) => void; min?: number; max?: number };
const known = (value?: number) => Number.isFinite(value) ? value : undefined;

/** A number box that leaves alone what is being typed. An empty box, or a lone minus sign, is NaN until the number is complete. */
export function NumberInput({ value, set, min, max, ...rest }: Props) {
  return <input step="any" required {...rest} type="number" min={known(min)} max={known(max)} value={Number.isNaN(value) ? "" : value} onChange={(event) => set(event.target.valueAsNumber)} />;
}
