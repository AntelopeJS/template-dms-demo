import {
  Context,
  Controller,
  Get,
  HTTPResult,
  Parameter,
  Post,
  type RequestContext,
} from "@antelopejs/interface-api";
import { GetModel } from "@antelopejs/interface-database-decorators";
import type { User } from "@antelopejs/interface-dms/auth/db";
import { tableViewRowTopic } from "@antelopejs/interface-dms/base/table-view";
import type { ConfirmDialog } from "@antelopejs/interface-dms/base/types";
import { AuthUserWithPermission } from "@antelopejs/interface-dms/guards";
import { PublishMessage } from "@antelopejs/interface-dms/realtime";
import { logProjectStatus } from "./activity-log";
import { countActivity, projectActivity } from "./detail-activity";
import {
  addressLine,
  assertAccess,
  callerAccess,
  countTasks,
  loadCustomer,
  loadInvoices,
  loadProject,
  loadQuote,
  loadTasks,
  loadTeam,
} from "./detail-data";
import {
  customerContact,
  invoicingMeter,
  projectBanner,
  projectFacts,
  projectStats,
  taskMeter,
} from "./detail-facts";
import { PageHelioProject } from "./detail-page";
import { quoteFacts, quoteLines } from "./detail-quote";
import { type Project, ProjectModel, ProjectTaskModel } from "./database";
import { directionsUrl, PROJECT_DETAIL_API, PROJECTS_PAGE_URL } from "./links";
import { PageHelioProjects } from "./list-page";
import { assertClosable, closingRefused } from "./project-rules";
import { PROJECTS_LOCATION, TASKS_LOCATION } from "./topics";
import { isBilled } from "../finance/kpis";
import { helioNow } from "../shared/clock";
import { WorkspaceId } from "../shared/workspace";

/**
 * The permission to mark a project done, which changes it like an edit from
 * its table: only who may edit projects may do it.
 */
const editProjects =
  PageHelioProjects.table.getAction("edit") ?? PageHelioProjects;

/**
 * Writes a project done, with `patch`, from the status it was read in. Two
 * requests may have read it open: the database lets the first one through, and
 * the other is refused like one that read it done.
 */
async function closeProject(
  tenantId: string,
  project: Project,
  patch: Partial<Project>,
): Promise<void> {
  const outcome = await GetModel(ProjectModel, tenantId)
    .table.atomicMutation(project._id, {
      type: "update",
      revisionField: "status",
      expectedRevision: project.status,
      nextRevision: "done",
      patch,
    })
    .run();
  if (outcome === "unknown")
    throw new Error(`Project ${project._id}: write outcome unknown`);
  if (outcome !== "applied") throw closingRefused();
}

/**
 * Tells the tables and blocks watching projects and tasks that rows changed
 * outside their data routes, so they read them again.
 */
async function announceChanges(
  tenantId: string,
  projectId: string,
  taskIds: string[],
) {
  await PublishMessage(tableViewRowTopic(PROJECTS_LOCATION), "updated", {
    payload: { ids: [projectId] },
    tenantId,
  });
  if (taskIds.length > 0) {
    await PublishMessage(tableViewRowTopic(TASKS_LOCATION), "updated", {
      payload: { ids: taskIds },
      tenantId,
    });
  }
}

/**
 * A page that only forwards the browser to `url`, escaped for the attribute and
 * the script string.
 */
function redirectPage(url: string): string {
  const attribute = url.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${attribute}"><script>location.replace(${JSON.stringify(url)})</script>`;
}

/**
 * The routes of the project detail page, all scoped by the project `_id`
 * the page reads from its URL (`{{params.id}}`). Each answers 404 for an
 * unknown project, which the page's Guard turns into its "not found" state.
 * What a route shows of the customer, the quote and the invoices takes the
 * permission to list them in their own table: a route made of them refuses the
 * others (403), and a route that mixes them with the project leaves them out.
 */
export class HelioProjectDetailApi extends Controller(PROJECT_DETAIL_API) {
  @WorkspaceId()
  declare tenantId: string;

  @Get(":id")
  async summary(
    @AuthUserWithPermission(PageHelioProject) _user: User,
    @Parameter("id", "param") id: string,
  ) {
    const project = await loadProject(this.tenantId, id);
    return { _id: project._id, code: project.code, name: project.name };
  }

  @Get(":id/stats")
  async stats(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    const access = await callerAccess(ctx, user);
    const project = await loadProject(this.tenantId, id);
    const [tasks, invoices] = await Promise.all([
      loadTasks(this.tenantId, id),
      access.invoices ? loadInvoices(this.tenantId, id) : [],
    ]);
    return { items: projectStats({ access, project, tasks, invoices }) };
  }

  @Get(":id/banner")
  async banner(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await callerAccess(ctx, user);
    return projectBanner({ project: await loadProject(this.tenantId, id) });
  }

  @Get(":id/facts")
  async facts(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    const access = await callerAccess(ctx, user);
    const project = await loadProject(this.tenantId, id);
    const [customer, quote, team] = await Promise.all([
      loadCustomer(this.tenantId, project.customer),
      access.quotes ? loadQuote(this.tenantId, project.quote) : undefined,
      loadTeam(this.tenantId),
    ]);
    return { items: projectFacts({ access, project, customer, quote, team }) };
  }

  @Get(":id/contact")
  async contact(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await assertAccess(ctx, user, "customers");
    const project = await loadProject(this.tenantId, id);
    const customer = await loadCustomer(this.tenantId, project.customer);
    return { items: customerContact({ customer }) };
  }

  @Get(":id/progress")
  async progress(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await callerAccess(ctx, user);
    await loadProject(this.tenantId, id);
    return taskMeter({ tasks: await loadTasks(this.tenantId, id) });
  }

  @Get(":id/invoicing")
  async invoicing(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await assertAccess(ctx, user, "invoices");
    const project = await loadProject(this.tenantId, id);
    const invoices = await loadInvoices(this.tenantId, id);
    return invoicingMeter({ project, invoices });
  }

  /**
   * The tab counters: tasks, history entries, the invoices its table lists
   * (the archived ones left out) and the quote, which counts as one or none,
   * not as its line count.
   */
  @Get(":id/badges")
  async badges(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    const access = await callerAccess(ctx, user);
    const project = await loadProject(this.tenantId, id);
    const [tasks, quote, invoices] = await Promise.all([
      loadTasks(this.tenantId, id),
      access.quotes ? loadQuote(this.tenantId, project.quote) : undefined,
      access.invoices ? loadInvoices(this.tenantId, id) : [],
    ]);
    return {
      tasks: tasks.length,
      activity: await countActivity(this.tenantId, {
        project,
        quote,
        invoices,
      }),
      invoices: invoices.filter(({ isArchived }) => !isArchived).length,
      quote: quote ? 1 : 0,
    };
  }

  @Get(":id/activity")
  async activity(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    const access = await callerAccess(ctx, user);
    const project = await loadProject(this.tenantId, id);
    const [quote, invoices, team] = await Promise.all([
      access.quotes ? loadQuote(this.tenantId, project.quote) : undefined,
      access.invoices ? loadInvoices(this.tenantId, id) : [],
      loadTeam(this.tenantId),
    ]);
    return projectActivity(this.tenantId, { project, quote, invoices, team });
  }

  @Get(":id/quote")
  async quote(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await assertAccess(ctx, user, "quotes");
    const project = await loadProject(this.tenantId, id);
    return { items: quoteFacts(await loadQuote(this.tenantId, project.quote)) };
  }

  /** The lines of the project's quote, for a read-only source table. */
  @Get(":id/quote-lines")
  async quoteLines(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(PageHelioProject) user: User,
    @Parameter("id", "param") id: string,
  ) {
    await assertAccess(ctx, user, "quotes");
    const project = await loadProject(this.tenantId, id);
    const results = quoteLines(await loadQuote(this.tenantId, project.quote));
    return { results, total: results.length };
  }

  /**
   * Opened in a new tab by the "Route" header button, since the address is only
   * known here. It answers a page that sends the browser on to Google Maps
   * itself, because the DMS frontend proxy follows a 302 server-side instead of
   * relaying it. The header buttons stay on a page whose project is gone (the
   * layout cannot know the path's id), so a missing project leads back to the
   * projects list instead of answering 404.
   */
  @Get(":id/directions")
  async directions(
    @AuthUserWithPermission(PageHelioProject) _user: User,
    @Parameter("id", "param") id: string,
  ) {
    const project = await GetModel(ProjectModel, this.tenantId).get(id);
    const target = project
      ? directionsUrl(addressLine(project))
      : PROJECTS_PAGE_URL;
    return new HTTPResult(
      200,
      redirectPage(target),
      "text/html; charset=utf-8",
    );
  }

  /**
   * The dialog "Mark as done" asks in, worded for this project: what it closes,
   * or why it cannot run. The header buttons stay on a page whose project is
   * gone, so a missing project is a blocked dialog saying so, not a 404.
   */
  @Get(":id/done-confirm")
  async doneConfirm(
    @Context() ctx: RequestContext,
    @AuthUserWithPermission(editProjects) user: User,
    @Parameter("id", "param") id: string,
  ): Promise<ConfirmDialog> {
    const project = await GetModel(ProjectModel, this.tenantId).get(id);
    if (!project) {
      return {
        title: "$helio.projects.detail.notFoundTitle",
        description: "$helio.projects.detail.notFoundDescription",
        icon: "i-ph-solar-panel",
        blocked: true,
      };
    }
    const params = { code: project.code, name: project.name };
    if (project.status === "done") {
      return {
        title: "$helio.projects.detail.done.alreadyTitle",
        description: "$helio.projects.detail.done.alreadyDescription",
        params,
        icon: "i-ph-check-circle",
        blocked: true,
      };
    }
    if (project.status === "planned" || project.status === "scheduled") {
      return {
        title: "$helio.projects.detail.done.notStartedTitle",
        description: "$helio.projects.detail.done.notStartedDescription",
        params,
        icon: "i-ph-calendar-x",
        blocked: true,
      };
    }
    const counts = countTasks(await loadTasks(this.tenantId, id));
    const access = await callerAccess(ctx, user);
    const unpaid = access.invoices
      ? (await loadInvoices(this.tenantId, id)).filter(
          (invoice) => isBilled(invoice) && invoice.amountDue > 0,
        ).length
      : undefined;
    return {
      title: "$helio.projects.detail.done.title",
      description: "$helio.projects.detail.done.description",
      params,
      icon: "i-ph-check-circle",
      color: "success",
      confirmLabel: "$helio.projects.detail.done.confirm",
      impact: [
        {
          icon: "i-ph-list-checks",
          label: "$helio.projects.detail.done.impactTasks",
          count: counts.todo + counts.doing,
        },
        {
          icon: "i-ph-calendar-check",
          label: "$helio.projects.detail.done.impactEnd",
        },
        ...(unpaid === undefined
          ? []
          : [
              {
                icon: "i-ph-receipt",
                label: "$helio.projects.detail.done.impactInvoices",
                count: unpaid,
              },
            ]),
      ],
    };
  }

  /**
   * Closes the project: its open tasks are done and its end date becomes today,
   * the day the installation was handed over. A start still ahead (a project
   * put on site early) moves to today too, so the project never ends before it
   * starts.
   */
  @Post(":id/done")
  async markDone(
    @AuthUserWithPermission(editProjects) _user: User,
    @Parameter("id", "param") id: string,
  ) {
    const project = await loadProject(this.tenantId, id);
    assertClosable(project.status);
    const now = new Date(helioNow());
    const changes: Partial<Project> = { plannedEnd: now };
    if (new Date(project.plannedStart).getTime() > now.getTime()) {
      changes.plannedStart = now;
    }
    await closeProject(this.tenantId, project, changes);
    const open = (await loadTasks(this.tenantId, id)).filter(
      (task) => task.status !== "done",
    );
    const tasks = GetModel(ProjectTaskModel, this.tenantId);
    await Promise.all(
      open.map((task) => tasks.update(task._id, { status: "done" })),
    );
    await announceChanges(
      this.tenantId,
      id,
      open.map((task) => task._id),
    );
    await logProjectStatus(this.tenantId, id, "done");
    return { ok: true };
  }
}
