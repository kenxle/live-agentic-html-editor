/*
 * read-when: Finding Lahe's host element, its light or dark attribute, or the rail's width from another file.
 */

import { OVERLAY_ROOT_ID } from "../../../contract/markers.ts";

export const SURFACE_ID: "lahe-surface-root" = OVERLAY_ROOT_ID;
export const SCHEME_ATTR = "data-lahe-scheme" as const;
export const RAIL_ALLOWANCE_PROP = "--lahe-rail-allowance" as const;
