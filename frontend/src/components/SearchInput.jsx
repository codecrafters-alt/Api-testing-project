import { Search } from "lucide-react";

export default function SearchInput({
  value,
  onChange,
  placeholder = "Search APIs",
}) {
  return (
    <label className="search-input">
      <Search size={16} aria-hidden="true" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </label>
  );
}
