/**
 * The operator's grant of the licence on an account (from its file, or on a quote accepted), recorded under the name of
 * what it does, so the console never reads one act as another.
 */

"use strict";

const store = require("./store");
const { recordEvent, extractReqMeta, hashEmail } = require("../eventLogger");

/** `changes`: { studio, edit, until, kind }. The account as it stands after. */
const applyGrant = (req, before, changes) => {
  const user = store.setEntitlements(before.id, changes);
  const had = (before.entitlements || []).length > 0;
  const has = (user.entitlements || []).length > 0;
  const kind = user.grant_kind || "client";
  const action = !has ? "account.revoke" : had ? "account.extend" : "account.grant";
  if (action === "account.grant" && kind === "client") require("../admin/funnel").record(null, "licence.started", "quote", { userId: user.id });
  const opsData = require("../admin/opsData");
  if (action === "account.revoke") opsData.licenceEnded(user.id);
  opsData.logAdminAction(
    req.admin,
    action,
    user.id,
    has ? { until: user.grant_until, kind, previous_until: had ? before.grant_until || null : undefined, previous_kind: had && before.grant_kind !== user.grant_kind ? before.grant_kind || "client" : undefined } : { kind: before.grant_kind || "client" },
  );
  return user;
};

/** The account's rights as an event of the log: what it holds now, its address hashed. */
const recordRights = (req, user) =>
  recordEvent("account.entitlements", { ...extractReqMeta(req), user_id: user.id, email_hash: hashEmail(user.email), entitlements: user.entitlements, grant_until: user.grant_until, grant_kind: user.grant_kind || "client", disabled: user.disabled });

module.exports = { applyGrant, recordRights };
