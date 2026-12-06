/**
 * Joined parameter names, such as `home;type` for `TEL;HOME;TYPE=a,b`
 * (DECISIONS.md 068), and how ical.js reads and writes their lists.
 */

import ICAL from "ical.js";
import type { RawProperty } from "../model/contact";

type ParameterDesign = {
  multiValue?: string;
  multiValueSeparateDQuote?: boolean;
};
export type ParameterDesignSet = { param: Record<string, ParameterDesign | undefined> };

/**
 * Gives a joined name such as `home;type` the design of its last name, so
 * ical.js reads and writes `TEL;HOME;TYPE=a,b` with the two types `a` and
 * `b` rather than one value `a,b`. ical.js looks a design up by the name it
 * holds, on reading and on writing, so it goes in the design set itself.
 */
export const joinedDesign = (designSet: ParameterDesignSet, name: string): void => {
  const key = name.toLowerCase();
  const own = designSet.param[key.slice(key.lastIndexOf(";") + 1)];
  // Only a list needs it: the shared set grows with the joined names of lists
  // read or written, not with every name.
  if (key.includes(";") && own?.multiValue && !(key in designSet.param)) designSet.param[key] = own;
};

/** Sets a parameter on `prop`, writing a list of types under a joined name such as `home;type`. */
export function setParameter(prop: RawProperty, key: string, value: string | string[]): void {
  if (Array.isArray(value)) {
    for (const design of [ICAL.design.vcard, ICAL.design.vcard3]) {
      joinedDesign(design as unknown as ParameterDesignSet, key);
    }
  }
  prop.setParameter(key, value);
}
