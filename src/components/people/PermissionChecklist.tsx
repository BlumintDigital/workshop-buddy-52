import { Checkbox } from "@/components/ui/checkbox";
import { PERMISSIONS, type Permission } from "@/lib/permissions";

/**
 * The "what they can do" ticks, used on a person and on a team. `locked` marks ticks that
 * come from a team (shown ticked and greyed out, with the team's name).
 */
export function PermissionChecklist({
  value,
  onChange,
  locked,
  only,
  disabled,
  idPrefix = "perm",
  legend = "Can do",
}: {
  value: Permission[];
  onChange: (v: Permission[]) => void;
  locked?: Map<Permission, string[]>;
  /** Limit the list (a field worker can only be given Take payment). */
  only?: Permission[];
  disabled?: boolean;
  idPrefix?: string;
  legend?: string;
}) {
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {PERMISSIONS.filter((p) => !only || only.includes(p.key)).map((p) => {
        const from = locked?.get(p.key);
        const id = `${idPrefix}-${p.key}`;
        return (
          <label key={p.key} htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[:disabled]:cursor-default">
            <Checkbox
              id={id}
              checked={value.includes(p.key) || !!from}
              disabled={disabled || !!from}
              onCheckedChange={(c) => onChange(c ? [...value, p.key] : value.filter((v) => v !== p.key))}
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-medium">{p.label}</span>
              <span className="block text-xs text-muted-foreground">{from ? `From the ${from.join(", ")} team${from.length > 1 ? "s" : ""}` : p.description}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
