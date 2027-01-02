import { useId, type ComponentProps } from "react";

import { useMeaning } from "@/components/term";

type Props = Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "min" | "max"> & { value: number; set: (next: number) => void; min?: number; max?: number };
const known = (value?: number) => Number.isFinite(value) ? value : undefined;

/** A number box that leaves alone what is being typed. An empty box, or a lone minus sign, is NaN until the number is complete. */
export function NumberInput({ value, set, min, max, ...rest }: Props) {
  return <input step="any" required {...rest} type="number" min={known(min)} max={known(max)} value={Number.isNaN(value) ? "" : value} onChange={(event) => set(event.target.valueAsNumber)} />;
}

/**
 * A number box under its name and unit, for the tools that build their own forms. The "?" stands beside the label and not in it:
 * a label belongs to the first control inside it, so a click on the name would open the explanation instead of the box.
 */
export function NumberField({ label, unit, ...input }: Props & { label: string; unit: string }) {
  const id = useId(), meaning = useMeaning(label);
  return <div className="number-field"><b className="explained"><label htmlFor={id}>{label}</label>{meaning.button}</b>{meaning.text}
    <span id={`${id}-unit`}>{unit}</span><NumberInput {...input} id={id} aria-describedby={[`${id}-unit`, meaning.id].filter(Boolean).join(" ")} /></div>;
}
