/**
 * What src/vcard/ sees inside a `RawCard`: the members of ical.js's component
 * and property it uses.
 */

import type { RawCard } from "../model/contact";

/** Minimal structural type for a vCard property. Only methods used by src/vcard/ are declared. */
export interface RawProperty {
  /** Lower case, as ical.js stores it. */
  readonly name: string;
  toJSON(): unknown;
  getFirstValue(): unknown;
  /** All values of a multi-value property (e.g. CATEGORIES). */
  getValues(): unknown[];
  setValues(values: unknown[]): void;
  resetType(type: string): void;
  getDefaultType(): string;
  setValue(value: unknown): void;
  setParameter(name: string, value: string | string[]): void;
  removeParameter(name: string): void;
}

/**
 * Minimal structural type for a vCard component.
 * Only methods and return shapes used by src/vcard/ are declared.
 */
export interface RawComponent {
  getFirstPropertyValue(name: string): unknown;
  getFirstProperty(name: string): RawProperty | null;
  getAllProperties(name?: string): RawProperty[];
  getAllSubcomponents(name?: string): RawComponent[];
  removeAllProperties(name: string): void;
  removeProperty(nameOrProp: string | RawProperty): boolean;
  addProperty(prop: RawProperty): unknown;
  toString(): string;
}

/** The component a `RawCard` holds. */
export function componentOf(card: RawCard): RawComponent {
  return card as unknown as RawComponent;
}

/** A parsed component, sealed for the `Contact`. */
export function rawCardOf(component: RawComponent): RawCard {
  return component as unknown as RawCard;
}
