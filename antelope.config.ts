import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { defineConfig } from "@antelopejs/interface-core/config";
import { config as loadDotenv } from "dotenv";

loadDotenv({ path: resolve(__dirname, ".env") });

/**
 * The secret that hashes visitor ids, derived from `HELIO_NOW` when it is set so the imported traffic gets the same ids
 * on every run. Empty keeps the module's own generated secret.
 */
const visitorHashSecret = process.env.HELIO_NOW
  ? createHash("sha256")
      .update(`helio-secret:${process.env.HELIO_NOW}:marketing-visitor-hash`)
      .digest("hex")
  : "";

/** The address the API listens on. Unset listens on every interface, as a deployment does; a capture run sets it. */
const apiHost = process.env.HELIO_API_HOST?.trim();

const apiPort = { protocol: "http" as const, port: 5010 };
const apiServer = apiHost ? { ...apiPort, host: apiHost } : apiPort;

export default defineConfig({
  name: "template-dms-demo",
  logging: {
    channelFilter: {
      "*": "trace",
    },
  },
  envOverrides: {
    DMS_API_PUBLIC_BASE_URL: "modules.api.config.publicBaseUrl",
    DMS_BOOTSTRAP_SECRET: "modules.dms.config.frontend.bootstrapSecret",
    DMS_CLIENT_BASE_URL: "modules.dms.config.clientBaseUrl",
    /** Set by AntelopeJS Cloud (X-Client-IP): the header its gateway overwrites with the client address. */
    DMS_CLIENT_IP_HEADER: "modules.dms.config.auth.clientIpHeader",
    DMS_HTML_RENDER_SECRET: "modules.dms.config.htmlRender.serviceSecret",
    /** One secret signs and verifies the dashboard's tokens, so it feeds both modules. */
    JWT_SECRET: [
      "modules.dms.config.auth.jwtSecret",
      "modules.auth-jwt.config.secret",
    ],
    /** The variable AntelopeJS Cloud publishes for a managed PostgreSQL database. */
    DATABASE_URL: "modules.postgres.config.url",
    /** Where uploaded files live; a read-only container needs a writable path. */
    FILE_STORAGE_PATH: "modules.file-storage-local.config.storagePath",
    SMTP_HOST: "modules.nodemailer.config.host",
    SMTP_USER: "modules.nodemailer.config.auth.user",
    SMTP_PASSWORD: "modules.nodemailer.config.auth.pass",
    SMTP_FROM: "modules.nodemailer.config.defaults.from",
    STRIPE_SECRET_KEY: "modules.dms-saas.config.stripe.secretKey",
    STRIPE_PUBLISHABLE_KEY: "modules.dms-saas.config.stripe.publishableKey",
    STRIPE_WEBHOOK_SECRET: "modules.dms-saas.config.stripe.webhookSecret",
    ANTELOPE_CLOUD_SECRET_KEY: "modules.dms-antelope-cloud.config.secretKey",
    ANTELOPE_CLOUD_API_URL: "modules.dms-antelope-cloud.config.apiUrl",
    ANTELOPE_CLOUD_TOKEN: "modules.dms-antelope-cloud.config.managed.token",
    ANTELOPE_CLOUD_PROJECT_ID:
      "modules.dms-antelope-cloud.config.managed.projectId",
  },
  /**
   * Overrides applied by `ajs project build/start -e production`: dms refuses to start until
   * JWT_SECRET, DMS_HTML_RENDER_SECRET and DMS_CLIENT_BASE_URL are set.
   */
  environments: {
    production: {
      modules: {
        /** auth-jwt has no such check, so the public "dev" secret is blanked: never sign with it. */
        "auth-jwt": { config: { secret: "" } },
        /**
         * Ethereal creates an account over the internet at every start, so production turns it off
         * and sends through the SMTP relay SMTP_HOST names.
         */
        nodemailer: { config: { ethereal: false, port: 587 } },
      },
    },
  },
  modules: {
    "template-dms-demo": {
      source: {
        type: "local",
        path: ".",
        watchDir: ["src"],
        installCommand: ["pnpm install", "pnpm run build"],
        /** Not `pnpm build`: it starts with `rimraf dist`, and the running module is loaded from dist. */
        reloadCommand: ["pnpm exec antelopejs-tsc"],
      },
    },

    /** Each DMS module stays on one minor, the one that reads interface-dms 0.21, so they all resolve on one copy. */
    dms: {
      source: {
        type: "package",
        package: "@antelopejs/dms",
        version: "0.31.16",
      },
      config: {
        apiBaseUrl: "${@api.API_PUBLIC_BASE_URL}",
        /** The MCP bridge runs on this host, so it reaches the API over loopback and never sends its token to the public URL. */
        mcp: { backendUrl: "${@api.API_LOCAL_BASE_URL}" },
        builder: { projectRoot: __dirname },
        homepage: "/home",
        meta: {
          title: "Template DMS Demo",
          description: "AntelopeJS DMS demo template",
        },
        auth: {
          jwtSecret: "dev",
        },
        frontend: {
          /** Generated in .antelope/dms-dev.json in development; set DMS_BOOTSTRAP_SECRET for builds. */
          bootstrapSecret: "",
        },
      },
    },
    "dms-api": {
      source: {
        type: "package",
        package: "@antelopejs/dms-api",
        version: "0.13.1",
      },
    },
    "dms-database": {
      source: {
        type: "package",
        package: "@antelopejs/dms-database",
        version: "0.12.2",
      },
    },
    "dms-automation": {
      source: {
        type: "package",
        package: "@antelopejs/dms-automation",
        version: "0.17.2",
      },
    },
    "dms-saas": {
      source: {
        type: "package",
        package: "@antelopejs/dms-saas",
        version: "0.20.2",
      },
      config: {
        stripe: {
          secretKey: "sk_test_placeholder",
          publishableKey: "pk_test_placeholder",
          webhookSecret: "whsec_placeholder",
        },
      },
    },
    "dms-assistant": {
      source: {
        type: "package",
        package: "@antelopejs/dms-assistant",
        version: "0.10.6",
      },
      config: {
        /** The sidecar runs on this host, so it reaches the API over loopback. */
        backendUrl: "${@api.API_LOCAL_BASE_URL}",
      },
    },
    "dms-lang": {
      source: {
        type: "package",
        package: "@antelopejs/dms-lang",
        version: "0.13.1",
      },
      config: {
        editable: true,
      },
    },
    "dms-media": {
      source: {
        type: "package",
        package: "@antelopejs/dms-media",
        version: "0.13.3",
      },
    },
    "dms-marketing": {
      source: {
        type: "package",
        package: "@antelopejs/dms-marketing",
        version: "0.16.0",
      },
      config: {
        visitorHashSecret,
        /** Tracks the dashboard itself, so Marketing shows how the demo is used. */
        dashboardTracking: {
          enabled: true,
          /** Draws the click heatmaps over snapshots of the dashboard pages. */
          snapshots: true,
        },
        /** Every visit records its clicks and scrolls, so the demo heatmaps fill quickly. */
        heatmapSampleRate: 1,
      },
    },
    "dms-mailing": {
      source: {
        type: "package",
        package: "@antelopejs/dms-mailing",
        version: "0.15.1",
      },
    },

    "dms-antelope-cloud": {
      source: {
        type: "package",
        package: "@antelopejs/dms-antelope-cloud",
        version: "0.6.0",
      },
      config: {
        repositoryPath: __dirname,
      },
    },

    postgres: {
      source: {
        type: "package",
        package: "@antelopejs/postgres",
        version: "0.4.13",
      },
      config: {
        url: "postgres://postgres@localhost:5432/template_dms_demo",
      },
    },
    "event-store-database": {
      source: {
        type: "package",
        package: "@antelopejs/event-store-database",
        version: "0.1.0",
      },
    },
    "auth-jwt": {
      source: {
        type: "package",
        package: "@antelopejs/auth-jwt",
        version: "1.3.1",
      },
      config: {
        secret: "dev",
      },
    },
    api: {
      source: {
        type: "package",
        package: "@antelopejs/api",
        /**
         * 1.3.0 publishes the API_* variables the config references; 1.3.3 ends open
         * connections on stop, so Ctrl+C does not wait for a dashboard tab;
         * 1.4.0 answers 503 until every module has started (core 1.17.0); 1.5.0
         * declares configVarsFile, which dms-frontend 0.9 reads at build.
         */
        version: "1.8.1",
      },
      config: {
        servers: [apiServer],
      },
    },
    "file-storage-local": {
      source: {
        type: "package",
        package: "@antelopejs/file-storage-local",
        version: "0.3.0",
      },
      config: {
        storagePath: ".antelope/file-storage",
        baseUrl: "${@api.API_PUBLIC_BASE_URL}",
        defaultVisibility: "private",
        stagingExpiration: 24 * 60 * 60,
      },
    },
    nodemailer: {
      source: {
        type: "package",
        package: "@antelopejs/nodemailer",
        version: "0.0.17",
      },
      config: {
        ethereal: true,
      },
    },
  },
});
