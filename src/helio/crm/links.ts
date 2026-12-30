import { HELIO_PAGES } from "../dashboard/links";

/**
 * Opens a customer's quick view: the customers page reads `?record=<id>`.
 * A relation column lists the related row (`{ _id, name }`), not its id, so
 * the link names its `_id`.
 */
export const CUSTOMER_QUICK_VIEW_URL = `${HELIO_PAGES.customers}?record={{row.customer._id}}`;

/** The CRM routes' base path. */
export const CRM_API = "/api/helio/crm";
/** The delete dialog of a customer, worded by the server for that row. */
export const CUSTOMER_DELETE_CONFIRM_URL = `${CRM_API}/customers/{{row._id}}/delete-confirm`;
