import assert from "node:assert/strict";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectToDB } from "../src/db/db.js";
import Incident from "../src/model/incident.model.js";
import Monitor from "../src/model/monitor.model.js";
import MonitoringResult from "../src/model/monitoring-result.model.js";
import User from "../src/model/user.model.js";

dotenv.config();

const tag = process.env.STAGE7_TEST_TAG || "";
assert.match(
  tag,
  /^stage7-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  "Set STAGE7_TEST_TAG to the exact stage7 UUID tag printed by the validator",
);

try {
  await connectToDB();
  const expected = [
    { email: `${tag}@example.invalid`, name: "Stage 7 test owner" },
    { email: `${tag}-empty@example.invalid`, name: "Stage 7 empty test owner" },
  ];
  const users = await User.find({
    $or: expected.map(({ email, name }) => ({ email, name, emailVerified: true })),
  }).select("_id email name");
  assert.ok(users.length <= 2, "Cleanup matched an unexpected number of test users");
  for (const user of users) {
    const expectedAccount = expected.find(
      (candidate) => candidate.email === user.email && candidate.name === user.name,
    );
    assert.ok(expectedAccount, "Cleanup refused an unexpected user record");
    await Monitor.deleteMany({ userId: user._id });
    await MonitoringResult.deleteMany({ userId: user._id });
    await Incident.deleteMany({ userId: user._id });
    await User.deleteOne({ _id: user._id, email: expectedAccount.email });
  }
  const ownedIds = users.map((user) => user._id);
  const remainingOwned = await Promise.all([
    Monitor.countDocuments({ userId: { $in: ownedIds } }),
    MonitoringResult.countDocuments({ userId: { $in: ownedIds } }),
    Incident.countDocuments({ userId: { $in: ownedIds } }),
    User.countDocuments({ _id: { $in: ownedIds } }),
  ]);
  const taggedMonitorIds = await Monitor.find({
    name: new RegExp(`^${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `),
  }).distinct("_id");
  const remainingTagged = await Promise.all([
    MonitoringResult.countDocuments({ monitorId: { $in: taggedMonitorIds } }),
    Incident.countDocuments({
      monitorName: new RegExp(`^${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} `),
    }),
  ]);
  assert.ok(
    [...remainingOwned, ...remainingTagged].every((count) => count === 0),
    "Cleanup left matching temporary records behind",
  );
  console.log(`[CLEANUP] Removed ${users.length} exact Stage 7 test accounts and owned records`);
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
