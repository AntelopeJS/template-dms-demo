import { pageRoutePath } from "@antelopejs/interface-dms/page";

const SETTINGS_SLUG = "/helio/settings";

export const SETTINGS_VALUES_URL = pageRoutePath(SETTINGS_SLUG, "/values");
export const SETTINGS_ROTATE_URL = pageRoutePath(
  SETTINGS_SLUG,
  "/api-key/rotate",
);
export const SETTINGS_DANGER_URL = pageRoutePath(SETTINGS_SLUG, "/danger-zone");
export const SETTINGS_RESET_URL = pageRoutePath(SETTINGS_SLUG, "/reset");
