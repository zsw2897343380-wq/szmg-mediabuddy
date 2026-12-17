import { Field } from "@/components/ui";
import { INTEGER_FIELD_KEYS } from "../model/constants";

export function StudioInputs({ items }: { items: Record<string, string> }) {
  return (
    <div className="studio-fields">
      {Object.entries(items).map(([key, label]) => (
        <Field key={key} label={label}>
          <input
            name={key}
            type={key === "sceneUrl" ? "url" : "text"}
            pattern={INTEGER_FIELD_KEYS.has(key) ? "[0-9]+" : undefined}
          />
        </Field>
      ))}
    </div>
  );
}
