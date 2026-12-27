import { useId, useState } from "react";

interface Props {
  label: string;
  value: string;
  choices: { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
  empty?: string;
}

export default function ChoicePicker({ label, value, choices, onChange, disabled, empty = "No options available." }: Props) {
  const name = useId();
  const [query, setQuery] = useState("");
  const searchable = choices.length > 6;
  const filtered = searchable ? choices.filter((choice) => choice.label.toLowerCase().includes(query.trim().toLowerCase())) : choices;
  const selected = choices.find((choice) => choice.value === value);
  return (
    <fieldset className="choice-field" disabled={disabled}>
      <legend>{label}</legend>
      {searchable && (
        <label className="field choice-search">
          <span className="sr-only">Search {label}</span>
          <input type="search" placeholder={`Search ${label.toLowerCase()}`} value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      )}
      {filtered.length > 0 ? (
        <div className="choices">
          {filtered.map((choice) => (
            <label className="choice" key={choice.value}>
              <input type="radio" name={name} value={choice.value} checked={value === choice.value} onChange={() => onChange(choice.value)} />
              {choice.label}
            </label>
          ))}
        </div>
      ) : <p className="helper" role="status">{choices.length ? "No matching options." : empty}</p>}
      {selected && !filtered.includes(selected) && <p className="helper">Selected {selected.label}</p>}
    </fieldset>
  );
}

export function namedChoices(values: readonly string[]) {
  return values.map((value) => ({ value, label: value.toUpperCase() }));
}
