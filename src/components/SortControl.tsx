export type SortValue = "renewal-asc" | "renewal-desc" | "name-asc" | "paid-desc" | "created-desc";

const OPTIONS: { value: SortValue; label: string }[] = [
  { value: "renewal-asc", label: "Renewal · soonest" },
  { value: "renewal-desc", label: "Renewal · latest" },
  { value: "name-asc", label: "Name · A to Z" },
  { value: "paid-desc", label: "Highest paid" },
  { value: "created-desc", label: "Newest added" },
];

export default function SortControl({
  value,
  onChange,
}: {
  value: SortValue;
  onChange: (value: SortValue) => void;
}) {
  return (
    <select
      className="select select--compact"
      value={value}
      onChange={(event) => onChange(event.target.value as SortValue)}
      aria-label="Sort subscribers"
    >
      {OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
