import type { JSX } from "@solidjs/web";
import ArrowDown from "lucide-solid/icons/arrow-down";
import ArrowUp from "lucide-solid/icons/arrow-up";
import ChevronsUpDown from "lucide-solid/icons/chevrons-up-down";

export type SortDirection = "asc" | "desc" | "none";

export const ariaSortOf = (sort: SortDirection): "none" | "ascending" | "descending" => {
  if (sort === "asc") return "ascending";
  if (sort === "desc") return "descending";
  return "none";
};

export const sortIcon = (sort: SortDirection, size: number): JSX.Element => {
  if (sort === "asc") return <ArrowUp size={size} aria-hidden="true" />;
  if (sort === "desc") return <ArrowDown size={size} aria-hidden="true" />;
  return <ChevronsUpDown size={size} aria-hidden="true" class="opacity-50" />;
};
