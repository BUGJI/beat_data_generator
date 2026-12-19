import type { Component } from "vue";

/**
 * Shared model for the declarative settings rows.
 *
 * Each category is described once as a list of `RowDef`s; the category section
 * renders them and the search index is derived from the same list, so the two
 * cannot drift.
 */

export type CatKey =
  | "general"
  | "edit"
  | "audio"
  | "display"
  | "theme"
  | "shortcuts"
  | "plugins"
  | "network"
  | "experimental"
  | "advanced"
  | "about";

/** Category order shared by the navigation groups and the search results. */
export const CAT_ORDER: readonly CatKey[] = [
  "general",
  "display",
  "theme",
  "edit",
  "audio",
  "shortcuts",
  "plugins",
  "network",
  "experimental",
  "advanced",
  "about",
];

export type ColOption = { value: string; label: string; icon?: Component };
export type RefLike<T> = { value: T };

/** A searchable setting: a row key plus optional synonyms and group. */
export type SearchEntry = {
  cat: CatKey;
  group?: string;
  key: string;
  keywords?: string[];
  /** Hidden from results while simple mode is on. */
  expert?: boolean;
  /** A whole-page target: jumping to it switches category without scrolling. */
  page?: boolean;
  /** Visibility predicate for rows gated by another setting (showIf). */
  visible?: () => boolean;
};

export type FieldControl =
  | {
      type: "switch";
      get: () => boolean;
      set: (v: boolean) => void;
      disabled?: () => boolean;
      /** Optional one-line note shown under the control. */
      hint?: () => string;
    }
  | {
      type: "radio";
      get: () => string;
      set: (v: string) => void;
      options: () => ColOption[];
      /** Optional one-line hint (e.g. a live example) shown under the group. */
      hint?: () => string;
    }
  | {
      type: "number";
      get: () => number;
      set: (v: number) => void;
      min?: () => number | undefined;
      max?: () => number | undefined;
      step?: number;
      unitKey?: string;
      /** Quick-pick values rendered as chips under the input. */
      presets?: () => Array<{ value: number; label: string }>;
    }
  | {
      type: "slider";
      get: () => number;
      set: (v: number) => void;
      /** Live, non-persisting repaint while dragging (optional). */
      preview?: (v: number) => void;
      min: number;
      max: number;
      step?: number;
      suffix?: string;
    };

export type RowDef =
  | { kind: "subhead"; key: string }
  | { kind: "custom"; id: string; searchKey?: string }
  | {
      kind: "field";
      key: string;
      col?: boolean;
      showIf?: () => boolean;
      /** Hidden while simple mode is on. */
      expert?: boolean;
      control: FieldControl;
    };

export type GroupDef = {
  key: string;
  rows: RowDef[];
  expert?: boolean;
};

export const sw = (
  m: RefLike<boolean>,
  disabled?: () => boolean,
  hint?: () => string,
): FieldControl => ({
  type: "switch",
  get: () => m.value,
  set: (v) => {
    m.value = v;
  },
  disabled,
  hint,
});

export const radio = (
  m: RefLike<string>,
  options: () => ColOption[],
  hint?: () => string,
): FieldControl => ({
  type: "radio",
  get: () => m.value,
  set: (v) => {
    m.value = v;
  },
  options,
  hint,
});

export const num = (
  m: RefLike<number>,
  opts: {
    min?: () => number | undefined;
    max?: () => number | undefined;
    step?: number;
    unitKey?: string;
    presets?: () => Array<{ value: number; label: string }>;
  } = {},
): FieldControl => ({
  type: "number",
  get: () => m.value,
  set: (v) => {
    m.value = v;
  },
  ...opts,
});

export const slider = (
  m: RefLike<number>,
  min: number,
  max: number,
  suffix?: string,
  step?: number,
  preview?: (v: number) => void,
): FieldControl => ({
  type: "slider",
  get: () => m.value,
  set: (v) => {
    m.value = v;
  },
  preview,
  min,
  max,
  suffix,
  step,
});

// Typed setters: the discriminated union can't be narrowed inside a template
// event handler, so dispatch through these helpers.
export function setSwitch(c: FieldControl, v: boolean): void {
  if (c.type === "switch") c.set(v);
}
export function setRadio(c: FieldControl, v: string): void {
  if (c.type === "radio") c.set(v);
}
export function setNumber(c: FieldControl, v: number): void {
  if (c.type === "number" || c.type === "slider") c.set(v);
}
