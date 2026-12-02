#!/usr/bin/env node
// The sweep on a Spring Boot repository — lib/java.mjs.
//
// A two-module Maven layout with the shapes a real Spring project has: an
// import across modules, a static import, a nested class, a wildcard import,
// `@Value` into application.yml, `@ConfigurationProperties` into a profile's
// .properties file, a package literally named `build`, and build output that
// must never be proposed.
//
//   npm run test:java

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { load } from "../lib/store.mjs";
import { identifiers, propose } from "../lib/propose.mjs";
import { configKeys, javaImports, relaxed } from "../lib/java.mjs";

const run = promisify(execFile);

let failures = 0;
function assert(ok, what) {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${what}`);
  if (!ok) failures++;
}

const root = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-java-"));
const put = async (path, text) => {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text, "utf8");
};

try {
  await run("git", ["init", "-q", "-b", "main", "."], { cwd: root });

  const J = "src/main/java/com/acme";
  await put(
    `orders/${J}/order/OrderService.java`,
    `package com.acme.order;

import com.acme.payment.PaymentClient;
import com.acme.payment.PaymentClient.Receipt;
import static com.acme.shared.Money.round;
import com.acme.shared.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

@Service
public class OrderService {
  @Value("\${acme.payment.timeout-ms:3000}")
  private int timeoutMs;

  private final PaymentClient payments;
}
`,
  );
  await put(
    `orders/${J}/order/OrderProperties.java`,
    `package com.acme.order;

@ConfigurationProperties(prefix = "acme.orders")
public record OrderProperties(int maxLines) {}
`,
  );
  await put(`payments/${J}/payment/PaymentClient.java`, "package com.acme.payment;\npublic class PaymentClient { public static class Receipt {} }\n");
  await put(`payments/${J}/shared/Money.java`, "package com.acme.shared;\npublic final class Money { public static long round(long v) { return v; } }\n");
  await put(`payments/${J}/shared/Unrelated.java`, "package com.acme.shared;\npublic class Unrelated {}\n");
  await put(`orders/${J}/build/BuildInfo.java`, "package com.acme.build;\npublic class BuildInfo { /* OrderService */ }\n");
  await put(
    "orders/src/main/resources/application.yml",
    "acme:\n  payment:\n    timeoutMs: 5000\n---\nspring:\n  config:\n    activate:\n      on-profile: test\n",
  );
  await put("orders/src/main/resources/application-prod.properties", "# prod\nacme.orders.max-lines=50\n");
  await put("orders/src/main/resources/application-dev.properties", "server.port=8081\n");
  await put("orders/target/classes/OrderService.txt", "OrderService copy in build output\n");
  await put("orders/build/generated/OrderService.java", "class OrderService {}\n");
  await put("mvnw", "# OrderService mentioned in a wrapper\n");

  await run("git", ["add", "-A", "-f"], { cwd: root });
  await run("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "one"], { cwd: root });

  const store = await load(root);
  const result = await propose(store, { seeds: [`orders/${J}/order/OrderService.java`], limit: 100 });
  const by = new Map(result.candidates.map((c) => [c.path, c]));
  const imported = (p) => by.get(p)?.imported === true;

  // 1 — imports.
  assert(imported(`payments/${J}/payment/PaymentClient.java`), "a Java import resolves to its file, across modules");
  assert(imported(`payments/${J}/shared/Money.java`), "a static import resolves to the class, not the member");
  assert(!imported(`payments/${J}/shared/Unrelated.java`), "a wildcard import names a package and makes no edge");
  assert(
    (by.get(`payments/${J}/payment/PaymentClient.java`)?.score ?? 0) >= 10,
    "and an import outranks shared vocabulary",
  );

  // 2 — Spring configuration.
  assert(imported("orders/src/main/resources/application.yml"), "@Value reaches the YAML that defines its key, under relaxed binding");
  assert(!imported("orders/src/main/resources/application-dev.properties"), "and not a config file that does not define it");

  const props = await propose(store, { seeds: [`orders/${J}/order/OrderProperties.java`], limit: 100 });
  const propsImported = new Set(props.candidates.filter((c) => c.imported).map((c) => c.path));
  assert(propsImported.has("orders/src/main/resources/application-prod.properties"), "@ConfigurationProperties reaches a profile's .properties by prefix");
  assert(!propsImported.has("orders/src/main/resources/application.yml"), "and only files under that prefix");

  // 3 — build output and wrappers stay out; a package named `build` stays in.
  assert(!by.has("orders/target/classes/OrderService.txt"), "Maven's target/ is never proposed");
  assert(!by.has("orders/build/generated/OrderService.java"), "nor Gradle's build/");
  assert(!by.has("mvnw"), "nor the Maven wrapper");
  assert(by.has(`orders/${J}/build/BuildInfo.java`), "but a Java package named build is still searched");

  // 4 — the pieces, directly.
  assert(
    JSON.stringify(javaImports("import a.b.C;\nimport static a.b.D.e;\nimport a.b.*;\n").map((i) => i.name)) ===
      JSON.stringify(["a.b.C", "a.b.D.e"]),
    "imports are read, wildcards are not",
  );
  assert(relaxed("acme.payment.timeout-ms") === relaxed("acme.payment.timeoutMs"), "relaxed binding ignores case and dashes");
  assert(configKeys("x.yml", "a:\n  b: 1\n").has("a.b"), "YAML keys flatten to dotted form");
  assert(configKeys("x.yml", "a: [\n").size === 0, "an unparseable YAML file yields nothing rather than throwing");

  // 4a — methods. Public and protected names are the surface other classes
  // reach for; a private helper stays inside its class.
  const ids = identifiers(
    "src/main/java/com/acme/billing/InvoiceService.java",
    `package com.acme.billing;

@Service
public class InvoiceService {
  @Transactional
  public BigDecimal settleInvoice(Invoice invoice) { return reconcileLedger(invoice); }

  protected static <T> List<T> pendingInvoices(Class<T> type) { return List.of(); }

  public InvoiceService(InvoiceRepository repository) {}

  private BigDecimal reconcileLedger(Invoice invoice) { return null; }

  public static final String INVOICE_TOPIC = "billing.invoices";
  private final static int RETRY_LIMIT = 3;
}
`,
  );
  assert(ids.includes("INVOICE_TOPIC"), "a Java constant is proposed, past its modifiers");
  assert(ids.includes("RETRY_LIMIT"), "with final and static in either order");
  assert(
    identifiers("Topics.kt", "object Topics {\n  const val PAYMENT_TOPIC = \"payments\"\n}\n").includes("PAYMENT_TOPIC"),
    "and a Kotlin const val",
  );
  assert(ids.includes("settleInvoice"), "a public method name is proposed as an identifier");
  assert(ids.includes("pendingInvoices"), "and a protected one, past static and a generic return type");
  assert(!ids.includes("reconcileLedger"), "but a private method is not");
  assert(ids.includes("InvoiceService"), "and the class still is");
  assert(
    identifiers("Billing.kt", "class Billing {\n  fun settleInvoice(id: Long) = id\n}\n").includes("settleInvoice"),
    "a Kotlin fun is proposed too",
  );

  // 5 — JavaScript is not handled: its imports make no edge.
  const js = await mkdtemp(join(tmpdir(), "spring-java-agent-kit-java-js-"));
  await run("git", ["init", "-q", "-b", "main", "."], { cwd: js });
  await writeFile(join(js, "a.js"), "import { thingHere } from './b.js';\n");
  await writeFile(join(js, "b.js"), "export const thingHere = 1;\n");
  await run("git", ["add", "-A"], { cwd: js });
  await run("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", "commit", "-qm", "one"], { cwd: js });
  const jsResult = await propose(await load(js), { seeds: ["a.js"] });
  assert(!jsResult.candidates.some((c) => c.path === "b.js" && c.imported), "a JavaScript import from './b.js' produces no edge");
  await rm(js, { recursive: true, force: true });
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? "\njava holds.\n" : `\n${failures} assertions failed.\n`);
process.exit(failures === 0 ? 0 : 1);
