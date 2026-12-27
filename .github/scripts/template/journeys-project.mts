import {
  equal,
  exitIs,
  interrupted,
  refused,
  type Journey,
  type JourneyContext,
} from "./harness.mts";
import { isNumber, items, pick, text } from "./json.mts";
import {
  call,
  createDatabase,
  createOwner,
  databases,
  DATABASE,
  TENANT_SCHEMA,
  PASSWORD,
  query,
  scaffolded,
  startBackend,
  type Backend,
} from "./project.mts";
import { provisioned } from "./provisioning.mts";

const OWNER = "owner@example.com";
const MAPPED = "verify_mapped";
const scaffoldDev: Journey = {
  title:
    "a project scaffolded from the template installs, starts with `ajs project dev --watch` against the run's PostgreSQL until it prints the onboarding address, and Ctrl+C exits 130 and frees the API port (the pack's `scaffold-dev` with `DATABASE_URL` set, which a DMS needs)",
  entryPoint:
    '`ajs project init --template "DMS Demo"`, `pnpm install`, then `ajs project dev --watch` (what `pnpm dev` runs) with `DATABASE_URL` set as the README\'s optional `.env` does',
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project);
    const stopped = await context.stop("Ctrl+C", backend.app);
    const after = await context.http(
      "the API after Ctrl+C",
      `${backend.api}/api/system-state`,
    );
    context.expect(stopped.step, [interrupted(stopped), refused(after)]);
  },
};

async function usersCount(
  context: JourneyContext,
  name: string,
): Promise<number> {
  const read = await query(
    context,
    name,
    `(select count(*) from "dms-core".users)`,
  );
  return isNumber(read.value) ? read.value : -1;
}

/** The wizard refuses a wrong token and passwords outside the policy, and creates no user for them. */
async function checkRefusedRegistrations(
  context: JourneyContext,
  backend: Backend,
): Promise<void> {
  const before = await call(
    context,
    backend,
    "onboarding state before",
    "/api/onboarding/informations",
  );
  const owner = {
    email: OWNER,
    firstName: "Ada",
    lastName: "Owner",
    setupToken: backend.setupToken,
  };
  const wrongToken = await call(
    context,
    backend,
    "register with a wrong token",
    "/api/onboarding/register",
    {
      body: {
        ...owner,
        password: PASSWORD,
        setupToken: "not-the-printed-token",
      },
    },
  );
  const weak = await call(
    context,
    backend,
    "register with a password without a capital or a special character",
    "/api/onboarding/register",
    { body: { ...owner, password: "verify1pass" } },
  );
  const hash = await call(
    context,
    backend,
    "register with a control character in the password",
    "/api/onboarding/register",
    { body: { ...owner, password: "Verify1#pa\tss" } },
  );
  context.expect(hash.step, [
    equal(
      "the address the log prints is the dashboard's development origin",
      backend.onboarding,
      "http://localhost:3001",
    ),
    equal(
      "the instance is not onboarded yet",
      pick(before.body, "has_onboarded") ?? null,
      false,
    ),
    equal("a wrong setup token is a 403", wrongToken.status, 403),
    equal("a password outside the policy is a 400", weak.status, 400),
    equal("a password with a control character is a 400", hash.status, 400),
    equal(
      "no refused request created a user",
      await usersCount(context, "psql counts the users"),
      0,
    ),
  ]);
}

/** The printed token creates the owner once; the owner logs in and PostgreSQL keeps only a hash of the password. */
async function checkOwner(
  context: JourneyContext,
  backend: Backend,
): Promise<void> {
  const owner = {
    email: OWNER,
    firstName: "Ada",
    lastName: "Owner",
    setupToken: backend.setupToken,
  };
  const created = await createOwner(context, backend, OWNER);
  const again = await call(
    context,
    backend,
    "register a second owner",
    "/api/onboarding/register",
    { body: { ...owner, email: "second@example.com", password: PASSWORD } },
  );
  const after = await call(
    context,
    backend,
    "onboarding state after",
    "/api/onboarding/informations",
  );
  const me = await call(
    context,
    backend,
    "the owner's profile",
    "/api/auth/me",
    { token: created.token },
  );
  const anonymous = await call(
    context,
    backend,
    "the profile without a token",
    "/api/auth/me",
  );
  const wrong = await call(
    context,
    backend,
    "log in with a wrong password",
    "/api/auth/login",
    { body: { email: OWNER, password: "Wrong1!pass" } },
  );
  const stored = await query(
    context,
    "psql reads the owner",
    `(select coalesce(json_agg(to_jsonb(users)), '[]') from "dms-core".users)`,
  );
  context.expect(stored.step, [
    equal("a second owner is a 400", again.status, 400),
    equal(
      "the instance is onboarded",
      pick(after.body, "has_onboarded") ?? null,
      true,
    ),
    equal(
      "the token opens the owner's profile",
      [
        me.status,
        pick(me.body, "email") ?? null,
        pick(me.body, "owner") ?? null,
      ],
      [200, OWNER, true],
    ),
    equal("the profile without a token is a 401", anonymous.status, 401),
    equal("a wrong password is a 401", wrong.status, 401),
    equal(
      "PostgreSQL holds the one owner, without the password in clear",
      [
        items(stored.value).length,
        pick(stored.value, 0, "email") ?? null,
        JSON.stringify(stored.value).includes(PASSWORD),
      ],
      [1, OWNER, false],
    ),
  ]);
}

const onboarding: Journey = {
  title:
    "the first start prints the README's onboarding address on the dashboard's origin; the wizard refuses a wrong setup token and passwords outside the README's policy, creates the owner once with the printed token, and the owner logs in",
  entryPoint:
    "the `[DMS] No owner exists yet` line of `pnpm dev`, then `/api/onboarding/register`, `/api/auth/login` and `/api/auth/me`, which the dashboard's wizard and login screen call",
  async run(context) {
    const project = await scaffolded(context);
    const backend = await startBackend(context, project);
    await checkRefusedRegistrations(context, backend);
    await checkOwner(context, backend);
  },
};

const TABLES = `(select coalesce(json_agg(table_schema || '.' || table_name order by table_schema collate "C", table_name collate "C"), '[]') from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema'))`;
const PLANS = `(select coalesce(json_agg(json_build_array(slug, "isPublic") order by slug collate "C"), '[]') from "dms-core".plans)`;
/** The plans Helio's first write provisions: four on sale and the hidden internal one. */
const PROVISIONED_PLANS = [
  ["business", true],
  ["enterprise", true],
  ["helio-hq", false],
  ["pro", true],
  ["starter", true],
];

const databaseMapping: Journey = {
  title:
    "with `DATABASE_URL` naming another database, the DMS and Helio write every table into it and none into the `template_dms_demo` database the README names; the next start with the default `DATABASE_URL` writes the same tables into `template_dms_demo` and leaves the other database as it was",
  entryPoint:
    "`pnpm dev` with `DATABASE_URL` naming another database, then again with the README's default `DATABASE_URL`, the variable its Environment table maps",
  async run(context) {
    const project = await scaffolded(context);
    await createDatabase(context, `psql creates ${MAPPED}`, MAPPED);
    const first = await startBackend(context, project, {
      env: {
        HELIO_SIMULATORS: "off",
        DATABASE_URL: context.databaseUrl(MAPPED),
      },
    });
    await provisioned(
      context,
      first.app,
      "psql reads the provisioning of the configured database",
      MAPPED,
    );
    const mappedPlans = await query(
      context,
      `psql lists the plans of ${MAPPED}`,
      PLANS,
      MAPPED,
    );
    const mapped = await query(
      context,
      `psql lists the tables of ${MAPPED}`,
      TABLES,
      MAPPED,
    );
    const left = await query(
      context,
      `psql lists the tables of ${DATABASE}`,
      TABLES,
    );
    const names = items(mapped.value).map((name) => text(name));
    context.expect(left.step, [
      equal(
        "the first write provisioned the plans, the internal one hidden",
        mappedPlans.value,
        PROVISIONED_PLANS,
      ),
      equal(
        "the DMS users and Helio customers are in the configured database",
        ["dms-core.users", `${TENANT_SCHEMA}.helio_customers`].filter(
          (name) => !names.includes(name),
        ),
        [],
      ),
      equal("the default database holds no table", left.value, []),
    ]);
    const stopped = await context.stop("Ctrl+C", first.app);
    context.expect(stopped.step, [interrupted(stopped)], { critical: true });
    const second = await startBackend(context, project, {
      env: { HELIO_SIMULATORS: "off" },
    });
    await provisioned(
      context,
      second.app,
      "psql reads the provisioning of the default tenant",
    );
    const plans = await query(
      context,
      `psql lists the plans of ${DATABASE}`,
      PLANS,
    );
    const written = await query(
      context,
      `psql lists the tables of ${DATABASE} again`,
      TABLES,
    );
    const kept = await query(
      context,
      `psql lists the tables of ${MAPPED} again`,
      TABLES,
      MAPPED,
    );
    const both = await databases(context, "psql lists the databases");
    context.expect(kept.step, [
      equal("only the two databases exist", both.names, [DATABASE, MAPPED]),
      equal(
        "the default database's first write provisioned the same plans",
        plans.value,
        PROVISIONED_PLANS,
      ),
      equal(
        "it holds the same tables as the configured one",
        written.value,
        mapped.value,
      ),
      equal(
        "the configured database kept its tables",
        kept.value,
        mapped.value,
      ),
    ]);
  },
};

const scaffoldChecks: Journey = {
  title: "a project scaffolded from the template passes its own checks",
  entryPoint:
    '`ajs project init --template "DMS Demo"`, `pnpm install`, then `pnpm run checks`',
  withoutDatabase: true,
  async run(context) {
    const project = await scaffolded(context);
    const checks = await context.command(
      "pnpm run checks",
      "pnpm",
      ["run", "checks"],
      { cwd: project },
    );
    context.expect(checks.step, [exitIs(checks, 0)]);
  },
};

export const smokeJourneys = {
  "scaffold-dev": scaffoldDev,
  "scaffold-checks": scaffoldChecks,
};

export const projectJourneys = {
  onboarding,
  "database-mapping": databaseMapping,
};
