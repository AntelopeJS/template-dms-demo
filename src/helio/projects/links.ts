import { HELIO_PAGES } from "../dashboard/links";

/**
 * The projects list (planning, grid and board). The URLs of this file are kept
 * apart from the page classes so the routes and the pages can both read them
 * without importing each other.
 */
export const PROJECTS_PAGE_URL = HELIO_PAGES.projects;

/** The detail page of one project, its `_id` in the path. */
export const PROJECT_PAGE_URL = HELIO_PAGES.project;

/** A link to one project's detail page, for a row action or a feed entry. */
export function projectPageUrl(projectId: string): string {
  return `${PROJECT_PAGE_URL}/${encodeURIComponent(projectId)}`;
}

/** The routes of the detail page, scoped by the project `_id`. */
export const PROJECT_DETAIL_API = "/api/helio/project-detail";

/** A detail route of the project the page URL names (`{{params.id}}`). */
export function projectDetailRoute(route: string): string {
  return `${PROJECT_DETAIL_API}/{{params.id}}/${route}`;
}

const RECORD_PAGES = {
  customer: HELIO_PAGES.customers,
  quote: HELIO_PAGES.quotes,
  invoice: HELIO_PAGES.invoices,
  member: HELIO_PAGES.team,
} as const;

/** A link opening a record of another Helio page (`?record=<id>`). */
export function recordLink(
  kind: keyof typeof RECORD_PAGES,
  id: string,
): string {
  return `${RECORD_PAGES[kind]}?record=${encodeURIComponent(id)}`;
}

/** Driving directions to a site address, in Google Maps. */
export function directionsUrl(address: string): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;
}
