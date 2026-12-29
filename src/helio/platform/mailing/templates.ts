import { Logging } from "@antelopejs/interface-core/logging";
import {
  DeclareTemplate,
  DeclareTemplateCategory,
} from "@antelopejs/interface-dms-mailing";
import { HELIO_MAIL_CATEGORY } from "./format";
import { BILLING_TEMPLATES } from "./templates-billing";
import { SALES_TEMPLATES } from "./templates-sales";
import { SERVICE_TEMPLATES } from "./templates-service";

const TEMPLATES = [
  ...SALES_TEMPLATES,
  ...BILLING_TEMPLATES,
  ...SERVICE_TEMPLATES,
];

/** Declares Helio's e-mail templates in a workspace; the ones it holds are kept as they are. */
export async function declareTemplates(tenantId: string): Promise<void> {
  await DeclareTemplateCategory({
    tenantId,
    id: HELIO_MAIL_CATEGORY,
    label: { en: "Helio", fr: "Helio" },
    icon: "i-ph-sun",
  });
  const created: string[] = [];
  for (const template of TEMPLATES) {
    const { outcome } = await DeclareTemplate({
      ...template,
      tenantId,
      category: HELIO_MAIL_CATEGORY,
      author: "Helio",
    });
    if (outcome === "created") created.push(template.slug);
  }
  if (created.length > 0)
    Logging.Info(
      `[helio] mail templates created in ${tenantId}: ${created.join(", ")}`,
    );
}
